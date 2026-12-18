// REGRESSION TEST: archive/trash update the UI BEFORE awaiting the IPC
// BUG (2026-08): archive() did `await Promise.all(ids.map(window.api.archive))`
//   and only THEN removed the thread from the list. The archive IPC handler ran
//   a synchronous vault writeFileSync (to a possibly cloud-synced folder) before
//   returning, so the thread lingered on screen and the app felt frozen until
//   disk I/O finished — worst on multi-select (N serial writes).
// FIXED: the optimistic set() (remove + advance cursor) runs BEFORE the await;
//   the IPCs fire without blocking the visual update; a total failure rolls the
//   removal back. (Handler-side, the vault write is also deferred — see test 33.)
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const src = readFileSync(join(root, 'src/renderer/src/stores/mail.store.ts'), 'utf-8')

function body(name) {
  const m = src.match(new RegExp(`${name}: async \\([^)]*\\) => \\{[\\s\\S]*?\\n  \\},`))
  assert(m, `${name}() body not found`)
  return m[0]
}

for (const [name, api] of [['archive', 'window.api.archive'], ['trash', 'window.api.trash']]) {
  const b = body(name)
  const optimisticIdx = b.search(/set\(\(state\) => \(\{\s*\n\s*threads: state\.threads\.filter\(\(t\) => !idSet\.has\(t\.id\)\)/)
  const awaitIdx = b.search(new RegExp(`await Promise\\.all\\(ids\\.map\\(\\(id\\) => ${api.replace(/\./g, '\\.')}`))
  assert(optimisticIdx !== -1, `${name}(): optimistic removal set() not found`)
  assert(awaitIdx !== -1, `${name}(): await Promise.all(${api}) not found`)
  assert(optimisticIdx < awaitIdx,
    `${name}() still removes the thread AFTER awaiting the IPC — the UI will lag behind the (blocking) handler`)
  // The optimistic removal must STAY on a reported success:false (e.g. an account
  // with no Archive folder) — matching long-standing behavior, the next sync
  // reconciles. Re-adding here is the regression the user hit ("archive did
  // nothing"), so assert we do NOT roll back on successCount === 0.
  assert(!/successCount === 0[\s\S]{0,120}threads: prevThreads/.test(b),
    `${name}() must NOT re-add the thread on success:false — that re-introduces the "archive did nothing" bug`)
  // We DO re-add on a hard throw (IPC/channel error), inside catch.
  assert(/catch \(err\)[\s\S]{0,200}set\(\{ threads: prevThreads/.test(b),
    `${name}() must restore prevThreads on a hard throw (catch block)`)
}

console.log('ok')
