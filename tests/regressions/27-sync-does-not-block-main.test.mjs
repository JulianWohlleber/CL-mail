// REGRESSION TEST: the sync cycle must not do heavy synchronous work every tick
// BUG: every 60s sync cycle (×7 accounts) re-exported EVERY thread to the vault
//      (mkdirSync+writeFileSync per thread) and recomputed all thread aggregates,
//      all on the synchronous better-sqlite3 main process → IPC (MAIL_LIST) queued
//      behind it → the app showed the spinner and felt sluggish.
// FIXED: 2026-08-01
// CONTRACT:
//   - sync-manager exports only CHANGED threads (vaultSync.syncThread), never a
//     per-cycle vaultSync.syncAll().
//   - syncAllFolders returns the touched-thread set and only recomputes aggregates
//     when something changed.
//   - the thread-list query is covered by a (folder_id, last_message_date) index.
//   - the renderer doesn't poll settings on an interval, debounces search, and
//     sync-triggered list refreshes never toggle the loading spinner.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p) => readFileSync(join(root, p), 'utf-8')

const syncMgr = read('src/main/services/sync/sync-manager.ts')
assert(!/vaultSync\.syncAll\(\)/.test(syncMgr),
  'sync-manager must NOT full-export the vault every cycle (vaultSync.syncAll)')
assert(/vaultSync\.syncThread\(/.test(syncMgr),
  'sync-manager must export only changed threads via syncThread')
assert(/await client\.syncAllFolders\(\)/.test(syncMgr))

const imap = read('src/main/services/sync/imap-client.ts')
assert(/syncAllFolders\(\):\s*Promise<Set<string>>/.test(imap),
  'syncAllFolders must return the touched-thread set')
assert(/if \(anyDirty && touchedThreads\.size > 0\)/.test(imap),
  'recomputeThreads must be gated on something having changed this cycle')

const conn = read('src/main/services/database/connection.ts')
assert(/idx_threads_folder_date ON threads\(folder_id, last_message_date/.test(conn),
  'missing composite index for the MAIL_LIST query')
assert(/013_perf_indexes/.test(conn), 'migration 013 must be registered so existing DBs get the index')

const kbd = read('src/renderer/src/hooks/useKeyboard.ts')
assert(!/setInterval\(loadBindings/.test(kbd),
  'useKeyboard must not poll settings on an interval')

const searchBar = read('src/renderer/src/components/search/SearchBar.tsx')
assert(/setTimeout\(\(\) => search\(val\)/.test(searchBar),
  'search input must debounce the FTS IPC')

const mailStore = read('src/renderer/src/stores/mail.store.ts')
assert(/opts\?\.background/.test(mailStore) && /!hasExisting && !background/.test(mailStore),
  'loadThreads must support a background mode that never toggles the spinner')
// Auto-mark-read must be debounced so j/k navigation doesn't fire a DB write +
// IMAP push per thread skimmed past (the reported keyboard-nav hang).
assert(/markReadTimer/.test(mailStore) && /setTimeout\(/.test(mailStore),
  'selectThread must debounce mark-read')
assert(!/await window\.api\.markRead\(threadId\)/.test(mailStore),
  'mark-read must not be awaited on the select critical path')

// The full '1:*' reconcile scan must be throttled, not run every 60s cycle.
assert(/lastReconcile/.test(imap) && /dueForPeriodicReconcile/.test(imap),
  'the reconcile scan must be throttled (skip when unchanged + reconciled recently)')

console.log('ok')
