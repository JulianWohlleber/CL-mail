// REGRESSION TEST: Sync reconciles server-side state (flags + removals)
// BUG: syncFolder was append-only — it fetched UIDs above a watermark and
//      skipped any UID it already had. Messages read / starred / archived /
//      deleted on another device never updated here: stale unread counts and
//      "ghost" messages left in the inbox after being archived elsewhere.
// FIXED: 2026-07-30
// SYMPTOM: On computer B you read + archive everything; computer A still shows
//          them all unread in the inbox.
// CONTRACT: syncFolder must, in addition to appending new mail, fetch the
//   server's current UID set + flags, update local unread/starred to match, and
//   DELETE local messages whose UID is no longer on the server. syncAllFolders
//   must then recompute the denormalized thread aggregates.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const src = readFileSync(join(root, 'src/main/services/sync/imap-client.ts'), 'utf-8')

// (a) It re-fetches the whole folder's UIDs + flags (not just new mail).
assert(/fetch\(\s*\{\s*uid:\s*['"`]1:\*['"`]\s*\}\s*,\s*\{[^}]*flags:\s*true/.test(src),
  'syncFolder no longer fetches the full UID set with flags to reconcile')

// (b) It updates local flags to match the server.
assert(/UPDATE messages SET unread = \?, starred = \?, flags = \?/.test(src),
  'syncFolder no longer updates local unread/starred from server flags')

// (c) It deletes local messages that are gone from the server (moved/expunged).
assert(/serverUids\.has\(/.test(src) && /DELETE FROM messages WHERE folder_id = \? AND uid = \?/.test(src),
  'syncFolder no longer removes local messages missing from the server')

// (d) Thread aggregates are recomputed after syncing all folders.
assert(/recomputeThreads\(\[\.\.\.touchedThreads\]\)/.test(src), 'recomputeThreads is not called (scoped to touched)')
assert(/private\s+recomputeThreads\s*\(/.test(src), 'recomputeThreads is not defined')
// It rebuilds folder_id with inbox priority and drops empty threads.
assert(/DELETE FROM threads[\s\S]*NOT EXISTS \(SELECT 1 FROM messages m WHERE m\.thread_id = threads\.id\)/.test(src),
  'recomputeThreads must drop threads with no remaining messages')
assert(/WHEN 'inbox' THEN 4/.test(src),
  'recomputeThreads must pick thread folder_id by inbox>sent>drafts>other priority')

console.log('ok')
