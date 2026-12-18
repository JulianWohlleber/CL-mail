// REGRESSION TEST: always-on performance logging is wired
// FEATURE (2026-08): pinpoint resource-intense moments. A main-process stall
//   detector logs event-loop blocks (with the activity that caused them); IPC
//   handlers, recomputeThreads, and vault writes are timed; renderer long-tasks
//   are forwarded. Output: <userData>/perf.log (one JSON line per event).
// CONTRACT: keep the instrumentation attached so a future refactor can't quietly
//   drop our visibility into hiccups.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p) => readFileSync(join(root, p), 'utf-8')

// ---- perf-log module: stall detector + timers + file output ----
const perf = read('src/main/services/perf/perf-log.ts')
assert(/setInterval\(\(\) => this\.tick\(\)/.test(perf), 'stall-detector tick timer missing')
assert(/drift >= STALL_THRESHOLD_MS/.test(perf), 'stall detector must compare drift to a threshold')
assert(/during: this\.current/.test(perf), 'a stall must record the activity that caused it')
assert(/createWriteStream\(/.test(perf) && /perf\.log/.test(perf), 'must write to a perf.log file')
assert(/\btime<T>\(/.test(perf) && /timeAsync<T>\(/.test(perf), 'time()/timeAsync() wrappers missing')

// ---- main: start + generic IPC wrap + longtask receiver ----
const index = read('src/main/index.ts')
assert(/perf\.start\(\)/.test(index), 'perf.start() must run at app ready')
assert(/originalHandle\(channel[\s\S]{0,120}perf\.timeAsync\(`ipc:\$\{channel\}`/.test(index),
  'ipcMain.handle must be wrapped so every IPC handler is timed/labelled')
assert(/ipcMain\.on\('perf:longtask'/.test(index), 'renderer longtask receiver missing')

// ---- hot paths instrumented ----
assert(/perf\.time\(`recomputeThreads:\$\{this\.accountId\}`/.test(read('src/main/services/sync/imap-client.ts')),
  'recomputeThreads (prime staller) must be timed')
assert(/perf\.event\('sync-cycle'/.test(read('src/main/services/sync/sync-manager.ts')),
  'sync cycle timing event missing')
assert(/perf\.time\('vault:write'/.test(read('src/main/services/vault/vault-sync.ts')),
  'the synchronous vault write must be timed')

// ---- renderer jank capture ----
assert(/initPerfObserver\(\)/.test(read('src/renderer/src/main.tsx')), 'renderer perf observer not initialized')
assert(/entryTypes: \['longtask'\]/.test(read('src/renderer/src/perf.ts')), 'longtask observer missing')
assert(/perfLongTask:/.test(read('src/preload/index.ts')), 'preload must expose perfLongTask')

console.log('ok')
