// REGRESSION TEST: Cmd+Arrow mailbox switching
// FEATURE (2026-08-01): Cmd+Down / Cmd+Up cycle the active mailbox (account);
//   Cmd+Left selects the unified "All Inboxes" view.
// CONTRACT: the superhuman keymap binds Cmd+Arrow{Down,Up,Left} to
//   navigate.{next-account,prev-account,all-inboxes}; App.tsx handles all three;
//   and Cmd+Arrow inside a text field stays native cursor navigation (must NOT
//   fire the global shortcut, or the caret jumps + the account switches while
//   typing).
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p) => readFileSync(join(root, p), 'utf-8')

const keymap = read('src/renderer/src/keymaps/superhuman.keymap.ts')
assert(/key: 'Cmd\+ArrowDown', action: 'navigate\.next-account'/.test(keymap), 'Cmd+ArrowDown → next-account missing')
assert(/key: 'Cmd\+ArrowUp', action: 'navigate\.prev-account'/.test(keymap), 'Cmd+ArrowUp → prev-account missing')
assert(/key: 'Cmd\+ArrowLeft', action: 'navigate\.all-inboxes'/.test(keymap), 'Cmd+ArrowLeft → all-inboxes missing')

const app = read('src/renderer/src/App.tsx')
assert(/'navigate\.next-account':\s*\(\)\s*=>\s*switchAccount\(1\)/.test(app), 'next-account handler missing')
assert(/'navigate\.prev-account':\s*\(\)\s*=>\s*switchAccount\(-1\)/.test(app), 'prev-account handler missing')
assert(/'navigate\.all-inboxes':[\s\S]{0,80}ALL_INBOXES_ID/.test(app), 'all-inboxes handler must select ALL_INBOXES_ID')
assert(/const switchAccount =/.test(app), 'switchAccount helper missing')

const kbd = read('src/renderer/src/hooks/useKeyboard.ts')
// Cmd+Arrow must be treated like native edit keys inside inputs (passed through).
assert(/isArrow[\s\S]{0,120}return/.test(kbd),
  'Cmd+Arrow inside an input must return (native cursor nav), not fire a global shortcut')

console.log('ok')
