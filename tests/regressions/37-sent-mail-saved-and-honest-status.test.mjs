// REGRESSION TEST: sent mail is saved to Sent, and send status is honest
// BUG (2026-08): MAIL_SEND sent via SMTP but NEVER wrote a copy to the Sent
//   folder (no IMAP APPEND, no local row) — successfully-sent mail vanished from
//   view. Worse, the handler always returned a truthy messageId, so the compose
//   window showed "Message sent" and DELETED the draft even when the send
//   failed (the outbox swallows failures as resolve(false), never rejects).
// FIXED: on a confirmed send we APPEND a raw copy (shared Message-ID) to the
//   account's Sent folder and resync; the handler returns success:false when the
//   send failed; and the compose window keeps the draft + shows an accurate
//   message unless success is true.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p) => readFileSync(join(root, p), 'utf-8')

// ---- smtp-client: shared Message-ID + raw MIME builder ----
const smtp = read('src/main/services/send/smtp-client.ts')
assert(/messageId\?: string/.test(smtp), 'OutgoingMessage must carry a shared messageId')
assert(/export function buildRawMessage\(message: OutgoingMessage\): Promise<Buffer>/.test(smtp),
  'buildRawMessage (raw MIME for APPEND) missing')
assert(/MailComposer/.test(smtp), 'must build the raw MIME with MailComposer')

// ---- imap-client: APPEND on the write connection ----
const imap = read('src/main/services/sync/imap-client.ts')
assert(/async appendMessage\(folderPath: string, raw: Buffer/.test(imap), 'appendMessage() missing')
assert(/appendMessage[\s\S]{0,160}writeOrSyncClient\(\)[\s\S]{0,80}\.append\(/.test(imap),
  'appendMessage must APPEND via the write connection')

// ---- MAIL_SEND handler: save to Sent on success + honest status ----
const ipc = read('src/main/ipc/mail.ipc.ts')
const handler = ipc.match(/ipcMain\.handle\(IPC\.MAIL_SEND[\s\S]*?\n  \}\)/)
assert(handler, 'MAIL_SEND handler not found')
assert(/messageId: `<\$\{randomUUID\(\)\}@\$\{domain\}>`/.test(handler[0]),
  'send must set a stable Message-ID shared with the Sent copy')
assert(/if \(sent\) \{[\s\S]*appendMessage\(sentFolder\.imap_path, raw/.test(handler[0]),
  'a confirmed send must APPEND a copy to the Sent folder')
assert(/role = 'sent'/.test(handler[0]), 'must look up the account Sent folder')
assert(/return \{ success: sent, messageId: sent \? outgoing\.id : null \}/.test(handler[0]),
  'handler must report the real outcome (null messageId when the send failed)')

// ---- ComposeWindow: keep the draft unless the send truly succeeded ----
const compose = read('src/renderer/src/components/compose/ComposeWindow.tsx')
assert(/if \(result\?\.success\) \{[\s\S]{0,200}deleteDraft/.test(compose),
  'the draft may only be discarded when result.success is true')
assert(/else \{[\s\S]{0,240}saved to drafts/.test(compose),
  'a failed send must keep the draft and say so (not claim "Message sent")')

console.log('ok')
