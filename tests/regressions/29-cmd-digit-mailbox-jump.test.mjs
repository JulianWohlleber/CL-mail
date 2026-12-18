// REGRESSION TEST: Cmd+digit mailbox jump
// FEATURE (2026-08-01): Cmd+1..9 jump to the Nth account's inbox; Cmd+0 selects
//   the unified "All Inboxes" view. The number shown next to each sidebar
//   account matches its Cmd+N shortcut.
// CONTRACT:
//   • useKeyboard handles Cmd/Ctrl+digit itself (0–9) and calls options.onMailboxNumber.
//   • It must NOT fire while a text field is focused (digits aren't edit keys, so
//     the keystroke reaches useKeyboard — switching mailbox mid-typing is wrong).
//   • App.tsx maps 0 → ALL_INBOXES_ID, N → accounts[N-1] via setActiveAccount.
//   • The macOS menu must NOT swallow Cmd+0..3 (registerAccelerator:false), or the
//     renderer would never see them. A menu click still navigates via IPC.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p) => readFileSync(join(root, p), 'utf-8')

// --- useKeyboard: Cmd+digit special-case, guarded against inputs ---
const kbd = read('src/renderer/src/hooks/useKeyboard.ts')
assert(/onMailboxNumber/.test(kbd), 'useKeyboard must accept an onMailboxNumber option')
const digitBranch = kbd.match(/if \(\s*\(e\.metaKey[\s\S]{0,400}\/\^\[0-9\]\$\/\.test\(e\.key\)[\s\S]{0,300}/)
assert(digitBranch, 'useKeyboard has no Cmd+digit branch matching /^[0-9]$/')
assert(/!isInput/.test(digitBranch[0]),
  'Cmd+digit must be skipped when focus is in a text field (!isInput guard missing)')
assert(/preventDefault\(\)[\s\S]{0,80}onMailboxNumber\(parseInt/.test(digitBranch[0]),
  'Cmd+digit branch must preventDefault and call onMailboxNumber(parseInt(...))')

// --- App.tsx: wiring + 0→all-inboxes, N→accounts[N-1] ---
const app = read('src/renderer/src/App.tsx')
assert(/onMailboxNumber:\s*goToMailboxNumber/.test(app),
  'App must pass goToMailboxNumber to useKeyboard as onMailboxNumber')
const helper = app.match(/const goToMailboxNumber =[\s\S]{0,400}?\n\s*\},/)
assert(helper, 'goToMailboxNumber helper not found')
assert(/n === 0[\s\S]{0,120}ALL_INBOXES_ID/.test(helper[0]),
  'goToMailboxNumber must map 0 → ALL_INBOXES_ID')
assert(/accs\[n - 1\][\s\S]{0,120}setActiveAccount/.test(helper[0]),
  'goToMailboxNumber must map N → accounts[N-1] via setActiveAccount')
// Menu-click path is also wired.
assert(/onNavigateMailbox\(\(n: number\) => goToMailboxNumber\(n\)\)/.test(app),
  'App must handle the navigate:mailbox menu IPC')

// --- menu.ts: Cmd+0..3 must not be registered as accelerators ---
const menu = read('src/main/menu.ts')
assert(/registerAccelerator:\s*false/.test(menu),
  'menu.ts must use registerAccelerator:false so Cmd+digit reaches the renderer')
// The old folder-bound Cmd+1..4 accelerators must be gone (they intercepted the keys).
assert(!/accelerator:\s*'Cmd\+4'/.test(menu),
  'Stale Cmd+4 folder accelerator still present — it would block the renderer')
assert(/navigate:mailbox/.test(menu), 'menu must send navigate:mailbox on click')

// --- preload: the IPC bridge exists ---
const preload = read('src/preload/index.ts')
assert(/onNavigateMailbox/.test(preload), 'preload must expose onNavigateMailbox')

console.log('ok')
