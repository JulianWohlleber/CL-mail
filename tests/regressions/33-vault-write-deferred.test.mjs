// REGRESSION TEST: the vault markdown export is deferred off the action handler
// BUG (2026-08): every mail-action IPC handler (archive/trash/move/star/read)
//   called refreshVault(threadId) SYNCHRONOUSLY before returning. refreshVault →
//   vaultSync.syncThread → a synchronous mkdirSync/writeFileSync to the account's
//   vault_path, which may live on a cloud-synced folder (Nextcloud) with fsync/
//   lock contention. That blocked the single main-process event loop for the
//   whole write, stalling the renderer's very next IPC and making actions janky.
// FIXED: refreshVault defers the export via setImmediate, so the handler returns
//   as soon as the DB writes (the source of truth) are committed.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const src = readFileSync(join(root, 'src/main/ipc/mail.ipc.ts'), 'utf-8')

const refresh = src.match(/const refreshVault = \(threadId: string\): void => \{[\s\S]*?\n  \}/)
assert(refresh, 'refreshVault helper not found')
assert(/setImmediate\(/.test(refresh[0]),
  'refreshVault must defer the vault write via setImmediate so the handler returns before disk I/O')
assert(/vaultSync\.syncThread\(threadId\)/.test(refresh[0]),
  'refreshVault must still call vaultSync.syncThread (inside the deferred callback)')
// The DB writes themselves must remain synchronous (source of truth committed
// before the reply): the archive handler still runs UPDATE threads synchronously.
assert(/UPDATE threads SET folder_id = \? WHERE id = \?'\)\.run\(archiveFolder\.id, threadId\)/.test(src),
  'archive handler must still commit the folder move to the DB synchronously')

console.log('ok')
