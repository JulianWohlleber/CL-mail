// REGRESSION TEST: Local read/star changes are pushed to the IMAP server
// BUG: MAIL_MARK_READ / MARK_UNREAD / STAR / UNSTAR only updated the local DB.
//      The \Seen / \Flagged change never reached the server, so (a) it never
//      propagated to other devices, and (b) the next server-authoritative flag
//      reconciliation re-marked the message unread (server still showed it so).
// FIXED: 2026-07-30
// CONTRACT: imap-client exposes setFlags(uids, folder, flags, add|remove); the
//   four handlers push the matching flag to the server via imapSetThreadFlags.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const imap = readFileSync(join(root, 'src/main/services/sync/imap-client.ts'), 'utf-8')
const mail = readFileSync(join(root, 'src/main/ipc/mail.ipc.ts'), 'utf-8')

// imap-client can add/remove flags on the server via UID.
assert(/async setFlags\s*\(/.test(imap), 'imap-client.setFlags is missing')
assert(/messageFlagsAdd\(/.test(imap) && /messageFlagsRemove\(/.test(imap),
  'setFlags must call messageFlagsAdd / messageFlagsRemove')

// The four handlers push the change to the server.
assert(/const imapSetThreadFlags\s*=/.test(mail), 'imapSetThreadFlags helper is missing')
function pushes(handlerConst, flag, action) {
  const i = mail.indexOf(handlerConst)
  assert(i >= 0, `${handlerConst} handler missing`)
  const body = mail.slice(i, i + 400)
  const re = new RegExp(`imapSetThreadFlags\\([^)]*\\\\\\\\${flag}[^)]*['"\`]${action}['"\`]`)
  assert(re.test(body), `${handlerConst} must push \\${flag} ${action} to the server`)
}
pushes('IPC.MAIL_MARK_READ', 'Seen', 'add')
pushes('IPC.MAIL_MARK_UNREAD', 'Seen', 'remove')
pushes('IPC.MAIL_STAR', 'Flagged', 'add')
pushes('IPC.MAIL_UNSTAR', 'Flagged', 'remove')

console.log('ok')
