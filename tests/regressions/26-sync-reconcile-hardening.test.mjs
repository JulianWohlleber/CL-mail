// REGRESSION TEST: safety guards on the two-way sync reconciliation
// These guard against issues found in adversarial review of the reconcile change
// (24/25). Each protects against a data-loss or flag-flicker regression.
// FIXED: 2026-08-01
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const imap = readFileSync(join(root, 'src/main/services/sync/imap-client.ts'), 'utf-8')

// #1 UIDVALIDITY guard: on a renumber, purge + reset watermark instead of the
// reconcile mass-deleting every row against mismatched UIDs.
assert(/uidValidity/.test(imap), 'syncFolder must read the server UIDVALIDITY')
assert(/UIDVALIDITY changed/.test(imap) && /DELETE FROM messages WHERE folder_id = \?/.test(imap),
  'UIDVALIDITY change must purge the folder cache')
assert(/UPDATE folders SET highestmodseq = NULL/.test(imap),
  'UIDVALIDITY change must reset the UID watermark so the folder re-pulls from scratch')
// The stored uidvalidity must be coerced to String before comparison — the column
// has INTEGER affinity, so a number-vs-string mismatch would misfire the guard on
// EVERY sync and purge/re-pull every folder each cycle.
assert(/String\(uvRow\.uidvalidity\)/.test(imap),
  'stored uidvalidity must be coerced to String to avoid a number/string false-positive')

// #2/#4 Monotonic flag reconcile: never revert a local read/star from the server
// (avoids a just-read mail flickering back to unread on a sync race / offline).
assert(/local\.unread === 1 && !serverSeen/.test(imap),
  'flag reconcile must be monotonic for unread (local read is never reverted)')
assert(/local\.starred === 1 \|\| serverFlagged/.test(imap),
  'flag reconcile must be monotonic for starred (local star is never reverted)')

// #9 Incomplete-scan guard: never delete unless the '1:*' scan returned at least
// as many UIDs as the mailbox reports messages. A short/interrupted scan on a
// large folder once cut a 4,784-message Archive down to 13.
assert(/serverUids\.size >= serverExists/.test(imap),
  'removal must be guarded by serverUids.size >= mailbox exists (not just > 0)')
assert(/mailboxStatus\.exists/.test(imap),
  'the removal guard must compare against the server-reported message count')

// #3 Account-scoped thread resolution: thread ids must never span accounts.
assert(/message_id_header = \? AND account_id = \?/.test(imap),
  'resolveThreadId must scope its lookups by account_id')

console.log('ok')
