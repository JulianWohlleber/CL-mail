# mail_ — Developer Handoff

_Last updated: 2026-12-18. Read this first before continuing work on the Electron
app. For the product story and feature list, see [`README.md`](../README.md); for
the running changelog, [`CHANGELOG.md`](../CHANGELOG.md); for build/install,
[`INSTALL.md`](../INSTALL.md); for keyboard & usage, [`GUIDE.md`](../GUIDE.md)._

mail_ is a keyboard-first macOS mail client: Electron 33 + electron-vite,
React 19 + TypeScript, Zustand, Tailwind, **better-sqlite3**. IMAP via ImapFlow,
SMTP via Nodemailer. There is a parallel native SwiftUI rewrite on the
`mac-app-store` branch (see the bottom of this file) — the Electron app on `main`
is the production app.

---

## 0. The one thing to internalise first

**better-sqlite3 is synchronous and runs on the single main-process event loop
that also serves every IPC call and the sync manager.** Any slow query, large
write, or synchronous filesystem write on that thread freezes the whole UI.
Every performance problem in this app so far has traced back to this. When you
add main-process work, assume it blocks the renderer until proven otherwise, and
measure it (the perf log, section 5, exists for exactly this).

---

## 1. Where the app actually runs (data directories)

The packaged app's `app.getName()` resolves to `package.json` → `name`, which is
**`mail-space`** (not `mail_`). So the live runtime data lives in:

```
~/Library/Application Support/mail-space/
  mail_space.db     # SQLite DB — currently ~1 GB (see follow-up #1)
  perf.log          # JSON-lines performance log (see section 5)
```

To inspect the DB while the app is running (it holds a WAL lock), open it
read-only and immutable so you don't contend with the app:

```bash
sqlite3 -readonly "file:$HOME/Library/Application Support/mail-space/mail_space.db?immutable=1"
```

> ⚠️ Note the misnamed column: the per-mailbox UID watermark is stored in a
> column literally called `highestmodseq` (historical name — it holds the UID
> high-water mark, not a MODSEQ).

---

## 2. Headline fix this session — the startup/hang freeze

**Symptom:** the app hung for tens of seconds, sometimes immediately after
launch.

**Evidence (from `perf.log` after a cold start):**

```
slow  recomputeThreads:63dc2f15…  33,640 ms
slow  recomputeThreads:63dc2f15…  40,696 ms
```

**Root cause:** `recomputeThreads()` in
[`src/main/services/sync/imap-client.ts`](../src/main/services/sync/imap-client.ts)
rebuilt **all** threads for the account (`WHERE account_id = ?` → ~9,784 threads)
with six correlated subqueries each, synchronously, on a cold ~968 MB DB. That is
~59k random disk seeks on the main thread → a 30–40 s freeze.

**Fix:** scope the recompute to only the threads actually touched by the current
sync cycle. The DELETE and aggregate UPDATE are now constrained to a json-array
of touched thread ids:

```ts
recomputeThreads(threadIds: string[]) {
  if (threadIds.length === 0) return
  const idsJson = JSON.stringify(threadIds)
  // DELETE empty threads: ... NOT EXISTS (SELECT 1 FROM messages m WHERE m.thread_id = threads.id)
  // UPDATE aggregates: ... WHERE account_id = ? AND id IN (SELECT value FROM json_each(?))
}
```

Caller only runs it when something is dirty **and** something was touched:

```ts
if (anyDirty && touchedThreads.size > 0) {
  perf.time(`recomputeThreads:${this.accountId}`, () =>
    this.recomputeThreads([...touchedThreads]))
}
```

`touched.push(...)` fires on every insert, flag change, and removal (always
alongside `dirty = true`), so the touched set is complete.

Warm-cache validation: all-threads 28 ms vs scoped-50 193 ms — confirming the
40 s was cold-cache disk I/O, not CPU. Regression test: `36-recompute-scoped-to-touched`.

> This masks but does **not** cure the underlying problem — the DB is too big
> (follow-up #1) and sync still runs on the main thread (follow-up #3).

---

## 3. IMAP write path + near-live IDLE rework

`imap-client.ts` previously used a single ImapFlow connection for both reading
(sync) and writing (moves/flags/append). ImapFlow allows one selected mailbox per
connection, so a write during a sync could collide, and a sync error that called
`forceDisconnect()` could kill a write mid-flight (→ silent archive loss).

What changed:

- **Dedicated write connection** — `writeClient` / `writeConnected` /
  `writeConnecting` (an in-flight-connect memo) + `ensureWriteClient()` with
  identity-scoped teardown handlers so a reconnect can't null out a newer client.
- **`writeOrSyncClient()`** falls back to the sync connection if the server
  refuses a second connection, so writes never hard-fail on connection limits.
  `moveMessage` / `setFlags` / `appendMessage` all go through it.
- **`teardownRead()` (public)** replaces `forceDisconnect()` on the sync
  error/timeout paths, so a sync failure never tears down a healthy write
  connection mid-write.
- **Near-live IDLE** — `startIdle()` selects INBOX and issues an explicit
  `idle()` so new-mail pushes arrive in ~1 s instead of waiting on the ~15 s
  auto-idle timer. The `exists` event calls `onNewMail`, which the sync manager
  debounces (1.5 s) into a `runSync`.

Regression test: `34-idle-and-write-connection`. This path was hardened against
six data-loss/correctness bugs found by an adversarial review workflow (see the
PR description / `docs/sprints/` for the trail).

---

## 4. Sent folder + honest send status

**Two bugs:** (a) a successfully-sent message was never appended to the Sent
folder and never written locally, so it "vanished"; (b) the compose window always
showed "Message sent" and deleted the draft even when the send actually failed
(the in-memory outbox swallows failures as `resolve(false)`).

Fixes:

- `MAIL_SEND` ([`src/main/ipc/mail.ipc.ts`](../src/main/ipc/mail.ipc.ts)) now
  stamps a stable `Message-ID`, and on success builds the raw MIME via
  `buildRawMessage()` ([`smtp-client.ts`](../src/main/services/send/smtp-client.ts),
  using `MailComposer`) and **APPENDs it to the `role='sent'` folder** with
  `\Seen`, then requests a sync so the Sent row materialises locally.
- The handler returns `{ success, messageId }`. The compose window
  ([`ComposeWindow.tsx`](../src/renderer/src/components/compose/ComposeWindow.tsx))
  only shows "Message sent" + deletes the draft on `success`; on failure it keeps
  the draft and says "Couldn't send — saved to drafts".

Regression test: `37-sent-mail-saved-and-honest-status`.

> Still open: the outbox is **in-memory** (5 s undo window) — a quit/crash in
> that window loses the queued send (follow-up #2).

---

## 5. UI responsiveness + always-on performance logging

- **Delay-gated spinner** (`mail.store.ts`): the loading spinner only appears if
  `listMail` hasn't resolved within `SPINNER_DELAY_MS = 150` and the folder is
  still empty — kills the flicker on fast loads. Test `31`.
- **Optimistic archive/trash** (`mail.store.ts`): the thread is removed from the
  list and the next thread selected **before** the IPC round-trip. On a hard
  throw it rolls back; on `success:false` it keeps the optimistic removal (the
  server move may simply be slow/retried) — only pushes undo + toast when
  `successCount > 0`. Test `32`. _(This rollback behaviour was deliberately
  tuned — see follow-up note; do not re-add a `successCount===0` rollback, it
  caused a visible "archive didn't work" regression.)_
- **Undo** (`Cmd+Z`): `undoStack` (cap 25) of `move`/`star`/`read` entries,
  inverted on undo. Test `30`.
- **Deferred vault write**: `refreshVault` wraps `vaultSync.syncThread` in
  `setImmediate`, and `writeThreadFile` is wrapped in `perf.time('vault:write')`
  (the vault path can be a cloud-synced folder → slow synchronous write). Test `33`.

**Performance log** — [`src/main/services/perf/perf-log.ts`](../src/main/services/perf/perf-log.ts):
a `perf` singleton that writes JSON lines to `<userData>/perf.log`. It has a
200 ms self-correcting stall detector (logs `stall` with `blockedMs`, a `during`
breadcrumb, and memory), `time()`/`timeAsync()` wrappers (log `slow` ≥60 ms),
`event()`, and a 30 s heartbeat. Every `ipcMain.handle` is monkey-patched in
[`src/main/index.ts`](../src/main/index.ts) to time the handler (`ipc:<channel>`).
The renderer side ([`src/renderer/src/perf.ts`](../src/renderer/src/perf.ts))
reports `longtask`s (≥80 ms) via a `PerformanceObserver` and sets breadcrumbs
(`setPerfContext`). Test `35`.

**To diagnose a hang:** reproduce, then
`tail -f "$HOME/Library/Application Support/mail-space/perf.log"` and look for
`stall` / `slow` lines and their `during` breadcrumb.

---

## 6. Keyboard navigation added

- **Cmd+0** → unified All Inboxes; **Cmd+1/2/3** → the Nth account's inbox
  (`useKeyboard.ts` `onMailboxNumber`, wired in `App.tsx`; the macOS menu "Go"
  submenu sends `navigate:mailbox` with `registerAccelerator:false` so the
  accelerators pass through to the renderer). Test `29`.
- **Cmd+Z** → undo last action (section 5). Cmd+Arrow mailbox cycling predates
  this session (commit `4a5fdab`).
- Sidebar now shows the account's number (1,2,3…) in a lighter tone instead of
  the ✉ icon; All Inboxes shows "0" and is not bold.

> **House rule (CLAUDE.md):** foreground overlays must own the keyboard — global
> shortcuts must never fire underneath a modal/dialog/focused field. Only
> `Escape` and native edit combos (`Cmd/Ctrl+A/C/V/X/Z/Y`) pass through. Guard
> this generically (detect any mounted overlay), not per-component. Test `23`.

---

## 7. Build · test · run

```bash
npm run lint    # tsc --noEmit (all four tsconfig projects)
npm test        # regression suite (tests/regressions/NN-*.test.mjs) — 37 tests
npm run build   # electron-vite build
```

Package + launch an unsigned local build:

```bash
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac --dir
open /Users/julianwohlleber/deskmail/dist/mac-arm64/mail_.app
```

> ⚠️ `open` on an already-running app just **foregrounds** the old process — it
> does **not** relaunch new code. To actually restart:
>
> ```bash
> osascript -e 'tell application "mail_" to quit' 2>/dev/null; sleep 2; \
>   pkill -f "mail_.app/Contents/MacOS/mail_" 2>/dev/null; \
>   open /Users/julianwohlleber/deskmail/dist/mac-arm64/mail_.app
> ```

**Regression tests** are source-assertion style: plain Node `assert` on file
contents via regex (runner `tests/regressions/_runner.mjs`). They are brittle to
refactors by design — if you move code a test asserts on, update the test's
regex in the same change. System Node is v26.

---

## 8. Open follow-ups (prioritised)

1. **DB bloat (~968 MB).** `messages.body_html` is ~862 MB, avg ~53 KB/msg, max
   16 MB — inline images stored as data-URIs. This is the root enabler of every
   cold-cache freeze. Plan: stop storing giant bodies / strip inline data-URIs to
   on-disk blobs, plus a migration to reclaim space.
2. **In-memory outbox durability.** Queued sends (the 5 s undo window) are lost on
   quit/crash. Persist the outbox to SQLite and retry on launch.
3. **Off-main-process sync.** The durable cure for freezes: move sync to a
   `utilityProcess`/worker so SQLite work never blocks the UI event loop. Sections
   2 & 5 are mitigations; this is the fix.
4. **Verify send→Sent end-to-end** with a real self-send against a live account
   (the fix in section 4 is covered by a source test, not an integration test).

---

## 9. The `native/` SwiftUI track

A native SwiftUI rewrite lives on the **`mac-app-store`** branch under `native/`
(it is tracked there). If you see `native/` as *untracked* on `main`, that's just
working-tree residue left behind by a branch switch (`.DS_Store` + an empty
`mail_.xcodeproj`) — **do not commit it to `main`.** Direction, font licensing
(iA fonts / OFL), and icon decisions for the native app are in the
`mac-app-store` branch docs.
