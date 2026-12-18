// REGRESSION TEST: recomputeThreads only rebuilds the CHANGED threads
// BUG (2026-08, caught by the perf log): recomputeThreads ran 6 correlated
//   subqueries over EVERY thread in the account (`WHERE account_id = ?`) on any
//   dirty cycle. On a 10k-message account with a cold 968MB DB that froze the
//   synchronous main process for 30–40s ("hangs immediately after start").
// FIXED: it takes the `touched` thread ids (which provably capture every insert/
//   flag-change/removal — `dirty` is only ever set alongside a touched.push) and
//   scopes both the DELETE and the UPDATE to just those via json_each (no SQL
//   param limit). A quiet cycle touches a handful → sub-second.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const src = readFileSync(join(root, 'src/main/services/sync/imap-client.ts'), 'utf-8')

// Signature takes the changed thread ids.
assert(/private recomputeThreads\(threadIds: string\[\]\): void/.test(src),
  'recomputeThreads must take the list of changed thread ids')
assert(/if \(threadIds\.length === 0\) return/.test(src),
  'recomputeThreads must no-op on an empty set')

// Caller passes ONLY the touched threads, and only when there are some.
assert(/anyDirty && touchedThreads\.size > 0/.test(src),
  'recompute must be gated on there being touched threads')
assert(/this\.recomputeThreads\(\[\.\.\.touchedThreads\]\)/.test(src),
  'caller must pass the touched thread ids, not recompute the whole account')

const body = src.match(/private recomputeThreads\(threadIds: string\[\]\): void \{[\s\S]*?\n  \}/)
assert(body, 'recomputeThreads body not found')

// The expensive UPDATE must be scoped by id (via json_each), NOT account-wide.
assert(/WHERE account_id = \? AND id IN \(SELECT value FROM json_each\(\?\)\)/.test(body[0]),
  'the aggregate UPDATE must be scoped to the changed threads via json_each')
// It must NOT fall back to an unscoped account-wide UPDATE.
assert(!/WHERE account_id = \?\s*`\s*\)\s*\.run\(this\.accountId\)\s*$/m.test(body[0]),
  'recomputeThreads must not run an account-wide UPDATE')
// The empty-thread DELETE is likewise scoped to the touched set.
assert(/DELETE FROM threads[\s\S]{0,160}json_each\(\?\)/.test(body[0]),
  'the empty-thread DELETE must be scoped to the touched threads')

console.log('ok')
