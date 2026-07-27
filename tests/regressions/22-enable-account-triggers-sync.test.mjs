// REGRESSION TEST: Enabling a "Needs password" account starts syncing immediately
// BUG: SetPasswordInline (Settings → disabled account → enter password → Enable)
//      called setAccountPassword (which sets enabled=1 server-side) then only
//      reloaded the account list. The sync-manager only picks up enabled accounts
//      at startup via startAll(), so the freshly-enabled account fetched NOTHING
//      until the next app restart — it looked like "the account doesn't receive".
// FIXED: 2026-07-27
// SYMPTOM: User adds the password for a disabled (e.g. Mailspring-imported)
//          account, the "Needs password" badge clears, but no mail ever arrives
//          until the app is relaunched.
// CONTRACT: On a successful setAccountPassword, SetPasswordInline must call
//   window.api.triggerSync(accountId) — mirroring AccountSetup — so the
//   sync-manager starts the now-enabled account right away.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const src = readFileSync(
  join(root, 'src/renderer/src/components/settings/SettingsPanel.tsx'),
  'utf-8'
)

// Isolate the SetPasswordInline component.
const start = src.indexOf('function SetPasswordInline')
assert(start >= 0, 'SetPasswordInline component is missing')
const body = src.slice(start, start + 1800)

// It must invoke setAccountPassword and, on success, trigger a sync.
assert(body.includes('setAccountPassword'), 'SetPasswordInline no longer calls setAccountPassword')
assert(
  /triggerSync\s*\(\s*accountId\s*\)/.test(body),
  'SetPasswordInline no longer calls triggerSync(accountId) after enabling — a ' +
  'newly-enabled account would not sync until the next app restart.'
)

// The triggerSync call must be on the success path (after the password is set),
// not unconditionally before it.
const successIdx = body.indexOf('res?.success')
const triggerIdx = body.search(/triggerSync\s*\(\s*accountId/)
assert(successIdx >= 0 && triggerIdx > successIdx,
  'triggerSync must run on the success branch of setAccountPassword')

console.log('ok')
