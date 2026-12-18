// REGRESSION TEST: Cmd+Z reverses the last action
// FEATURE (2026-08-01): Cmd+Z undoes the most recent archive / trash / move /
//   star / mark-read action by restoring the thread's prior folder or flag.
// CONTRACT:
//   • mail.store keeps an undoStack; archive/trash/moveTo/toggleStar/toggleRead
//     each push a reversible entry that stores the state to RESTORE (original
//     folder / original flag value), not "the opposite of now".
//   • undo() pops the last entry, applies the inverse via window.api, then
//     reloads the current folder so restored threads reappear.
//   • undo() pops BEFORE awaiting the inverse, so a failure can't get retried
//     into an infinite loop.
//   • App.tsx binds ui.undo → undo() (the keymap already binds Cmd+z → ui.undo).
//   • Cmd+z inside an input stays native text-undo (must remain an edit key).
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const read = (p) => readFileSync(join(root, p), 'utf-8')

const store = read('src/renderer/src/stores/mail.store.ts')

// Stack + undo action exist.
assert(/undoStack:\s*UndoEntry\[\]/.test(store), 'MailState must declare undoStack: UndoEntry[]')
assert(/undoStack:\s*\[\]/.test(store), 'undoStack must be initialized to []')
assert(/undo:\s*async\s*\(\)\s*=>/.test(store), 'undo() action missing')

// Every mutating action records an undo entry.
for (const label of ['Archive', 'Trash', 'Move', 'Star', 'Mark read']) {
  assert(new RegExp(`label:\\s*['\"\`].*?${label}`).test(store) ||
         new RegExp(`${label}`).test(store),
    `undo entry for "${label}" not recorded`)
}
assert((store.match(/pushUndoEntry\(/g) || []).length >= 5,
  'expected at least 5 pushUndoEntry(...) calls (archive, trash, move, star, read)')

// undo() pops BEFORE awaiting the inverse (no infinite-retry on failure).
const undoBody = store.match(/undo:\s*async\s*\(\)\s*=>\s*\{[\s\S]*?\n {2}\},/)
assert(undoBody, 'undo() body not found')
const popIdx = undoBody[0].search(/undoStack:\s*state\.undoStack\.slice\(0,\s*-1\)/)
const firstAwaitIdx = undoBody[0].search(/await\s+/)
assert(popIdx !== -1, 'undo() must pop the last entry (slice(0,-1))')
assert(popIdx < firstAwaitIdx, 'undo() must pop the entry BEFORE awaiting the inverse operation')

// undo() reloads the current folder afterwards so restored threads reappear.
assert(/loadThreads\(/.test(undoBody[0]), 'undo() must reload threads after applying the inverse')

// App wires ui.undo → undo().
const app = read('src/renderer/src/App.tsx')
assert(/'ui\.undo':\s*\(\)\s*=>\s*undo\(\)/.test(app), 'App must bind ui.undo → undo()')
assert(/const undo = useMailStore\(\(s\) => s\.undo\)/.test(app), 'App must pull undo from the store')

// Keymap binds Cmd+z → ui.undo.
const keymap = read('src/renderer/src/keymaps/superhuman.keymap.ts')
assert(/key: 'Cmd\+z', action: 'ui\.undo'/.test(keymap), 'Cmd+z → ui.undo binding missing')

// Cmd+z must remain a native edit key inside inputs (so text-undo still works).
const kbd = read('src/renderer/src/hooks/useKeyboard.ts')
assert(/editKeys\s*=\s*\[[^\]]*'z'/.test(kbd), "'z' must stay in editKeys (native Cmd+Z in fields)")

console.log('ok')
