// REGRESSION TEST: A foreground overlay suppresses background shortcuts
// BUG: Typing into an empty field inside a modal (e.g. the "Connect a calendar"
//      dialog's Server URL / Username / Password) lost focus and fired a global
//      shortcut in the background. The keyboard handler's "empty input fires a
//      shortcut" passthrough treated modal fields like the main mail view, so the
//      first shortcut-bound letter blurred the field and ran the action.
// FIXED: 2026-07-30
// SYMPTOM: You start typing a URL/username/password in a modal, the caret jumps
//          out, characters vanish, and something archives/stars in the background.
// PRINCIPLE: Foreground elements (modals, dialogs, popovers, focused inputs
//   within them) must always capture the keyboard — never let global shortcuts
//   fire underneath them.
// CONTRACT: useKeyboard must detect a mounted overlay and, for plain keys, bail
//   out WITHOUT preventDefault (so typing flows into the field) before it can
//   reach the shortcut dispatcher. Escape and Cmd/Ctrl combos still pass through.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const src = readFileSync(join(root, 'src/renderer/src/hooks/useKeyboard.ts'), 'utf-8')

// It must query the DOM for a foreground overlay.
assert(
  /document\.querySelector\(\s*['"`][^'"`]*(shadow-overlay|role="dialog"|data-overlay)/.test(src),
  'useKeyboard no longer detects a foreground overlay (.shadow-overlay / [role=dialog] / [data-overlay])'
)

// Isolate the overlay guard and assert it returns for plain keys while letting
// Escape and Cmd/Ctrl combos through.
const idx = src.indexOf('overlayPresent')
assert(idx >= 0, 'overlayPresent guard is missing')
const guard = src.slice(idx, idx + 260)
assert(/e\.key !== 'Escape'/.test(guard), 'overlay guard must let Escape pass through')
assert(/!e\.metaKey/.test(guard) && /!e\.ctrlKey/.test(guard),
  'overlay guard must let Cmd/Ctrl combos pass through (native edit + toggles)')
assert(/\breturn\b/.test(guard), 'overlay guard must return (suppress) for plain keys')

// The guard must run BEFORE the shortcut dispatcher (single-key binding lookup).
assert(idx < src.indexOf('singleBindings.get(normalized)'),
  'overlay guard must run before the shortcut dispatcher')

// And it must NOT preventDefault (typing must reach the field).
assert(!/overlayPresent[\s\S]{0,200}preventDefault/.test(src),
  'overlay guard must not call preventDefault — that would swallow the character being typed')

console.log('ok')
