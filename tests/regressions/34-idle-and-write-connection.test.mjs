// REGRESSION TEST: near-live IDLE + dedicated write connection
// FEATURE (2026-08): Two IMAP reliability/latency fixes.
//  (a) NEAR-LIVE: the sync/idle connection re-selects INBOX after each sync so
//      ImapFlow idles on it; the server's 'exists' push triggers an immediate
//      (debounced) sync instead of waiting up to the 60s poll.
//  (b) DEDICATED WRITE CONNECTION: moveMessage/setFlags run on a SEPARATE
//      connection so a user's archive never queues behind a long sync fetch's
//      mailbox lock and never breaks INBOX IDLE. On a failed move (stale UID),
//      a resync is requested so stuck threads self-heal.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p) => readFileSync(join(root, p), 'utf-8')

// ---- ImapClient ----
const client = read('src/main/services/sync/imap-client.ts')

// Dedicated write connection exists and the writes use it (NOT this.client).
assert(/private writeClient: ImapFlow \| null/.test(client), 'writeClient field missing')
assert(/private async ensureWriteClient\(\): Promise<ImapFlow>/.test(client), 'ensureWriteClient() missing')

const move = client.match(/async moveMessage\([\s\S]*?\n  \}/)
assert(move, 'moveMessage not found')
// Writes go through writeOrSyncClient(): dedicated write connection, or the sync
// connection as a fallback on connection-capped servers (never a hard failure).
assert(/writeOrSyncClient\(\)/.test(move[0]), 'moveMessage must use writeOrSyncClient()')
assert(!/this\.client\.messageMove/.test(move[0]), 'moveMessage must NOT hardcode the sync/idle connection')

const flags = client.match(/async setFlags\([\s\S]*?\n  \}/)
assert(flags, 'setFlags not found')
assert(/writeOrSyncClient\(\)/.test(flags[0]), 'setFlags must use writeOrSyncClient()')
assert(!/this\.client\.messageFlags/.test(flags[0]), 'setFlags must NOT hardcode the sync/idle connection')

// The write connect is guarded against concurrent first-writes (no leaked sockets)
// and falls back to the sync connection when a 2nd connection is refused.
assert(/private writeConnecting: Promise<ImapFlow> \| null/.test(client),
  'ensureWriteClient must share one in-flight connect (writeConnecting guard)')
assert(/private async writeOrSyncClient\(\)[\s\S]{0,260}await this\.connect\(\)/.test(client),
  'writeOrSyncClient must fall back to the sync connection on a capped server')
// Orphaned write clients must not flip the live connection's flag.
assert(/wc\.on\('close', \(\) => \{ if \(this\.writeClient === wc\)/.test(client),
  "write 'close' handler must be identity-scoped")

// IDLE: 'exists' push wired to onNewMail, and startIdle idles on INBOX.
assert(/onNewMail:\s*\(\(\) => void\)\s*\| null/.test(client), 'onNewMail hook missing')
assert(/\.on\('exists'[\s\S]{0,80}onNewMail\?\.\(\)/.test(client),
  "the 'exists' IDLE push must invoke onNewMail")
assert(/async startIdle\(\)[\s\S]{0,260}getMailboxLock\('INBOX'\)/.test(client),
  'startIdle() must select INBOX so ImapFlow idles on it')
// Must fire IDLE explicitly (ImapFlow's auto-idle waits ~15s, leaving a push gap).
assert(/void this\.client\.idle\(\)/.test(client),
  'startIdle() must fire idle() explicitly (void, not awaited) to close the ~15s auto-idle gap')

// Reconnecting the read connection must NOT tear down the write connection.
assert(/async connect\(\)[\s\S]{0,200}this\.teardownRead\(\)/.test(client),
  'connect() must only teardownRead(), preserving the write connection')

// ---- SyncManager ----
const sm = read('src/main/services/sync/sync-manager.ts')
assert(/client\.onNewMail = \(\) => this\.onNewMailForAccount/.test(sm),
  'SyncManager must set client.onNewMail')
assert(/private onNewMailForAccount\([\s\S]{0,400}setTimeout\(/.test(sm),
  'onNewMailForAccount must debounce the push-triggered sync')
assert(/await client\.startIdle\(\)/.test(sm),
  'runSync must resume INBOX IDLE after each sync')
assert(/requestSync\(accountId: string\): void/.test(sm), 'public requestSync() missing')

// A read-side sync error/timeout must tear down ONLY the read connection — never
// forceDisconnect() (which would kill an in-flight archive on the write conn and
// lose the row). stopAccount() may still forceDisconnect (full shutdown), so scope
// the check to the runSync body. And the timeout must not release the guard mid-run.
const runSyncBody = sm.match(/private async runSync\([\s\S]*?\n  \}\n/)
assert(runSyncBody, 'runSync body not found')
assert(!/forceDisconnect\(\)/.test(runSyncBody[0]),
  'runSync error/timeout must use client.teardownRead(), not forceDisconnect()')
assert((runSyncBody[0].match(/client\.teardownRead\(\)/g) || []).length >= 2,
  'both the sync-error path and the timeout must call client.teardownRead()')
const timeoutCb = sm.match(/setTimeout\(\(\) => \{[\s\S]*?\}, 120_000\)/)
assert(timeoutCb && !/this\.syncing\.delete/.test(timeoutCb[0]),
  'the 120s timeout must NOT delete the syncing guard (the finally owns it)')

// ---- mail.ipc.ts: only a HARD move failure requests a reconcile ----
// A resync is a full syncAllFolders — doing it after every archive floods the
// main process and rebrings the spinner. The dedicated write connection already
// lands the happy-path move, so only a thrown failure needs reconciling.
const ipc = read('src/main/ipc/mail.ipc.ts')
assert(/if \(anyFailed\)[\s\S]{0,120}sm\.requestSync\(accountId\)/.test(ipc),
  'a hard move failure must request a resync (and only then)')

console.log('ok')
