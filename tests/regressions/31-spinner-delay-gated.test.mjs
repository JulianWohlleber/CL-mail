// REGRESSION TEST: the list spinner is delay-gated (no flash after archive→navigate)
// BUG (2026-08): After archiving the last visible thread the list went empty,
//   and the next foreground navigation (folder click, or the new Cmd+digit /
//   Cmd+arrow account switch) called setCurrentFolder → loadThreads WITHOUT
//   {background:true}. With the list empty, hasExisting was false and loading
//   flipped true IMMEDIATELY, flashing the full-height "Loading…" for the whole
//   (main-thread, possibly sync-queued) listMail query. The user saw "the
//   spinner shows up" after archiving.
// FIXED: loadThreads delay-gates the spinner — it only flips `loading` true if
//   the query hasn't resolved within SPINNER_DELAY_MS, so a fast query never
//   flashes it. Background loads still never toggle loading at all.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '../..')
const src = readFileSync(join(root, 'src/renderer/src/stores/mail.store.ts'), 'utf-8')

// The immediate, synchronous "flip loading true" must be GONE.
assert(!/if \(!hasExisting && !background\) set\(\{ loading: true \}\)/.test(src),
  'loadThreads still flips loading:true synchronously — the spinner will flash on every empty foreground load')

// A delay constant governs the gate.
assert(/SPINNER_DELAY_MS\s*=\s*\d+/.test(src), 'SPINNER_DELAY_MS constant missing')

// The gate is a timer, still guarded by (!hasExisting && !background), that
// only flips loading when we're still on this folder with nothing to show.
const gate = src.match(/if \(!hasExisting && !background\) \{[\s\S]{0,400}?SPINNER_DELAY_MS/)
assert(gate, 'delay-gated spinner timer (guarded by !hasExisting && !background) not found')
assert(/setTimeout\(/.test(gate[0]), 'spinner gate must use setTimeout')
assert(/currentFolderId === id[\s\S]{0,60}set\(\{ loading: true \}\)/.test(gate[0]),
  'the delayed spinner must re-check we are still on this folder before flipping loading')

// The timer is cancelled once the query resolves, so it can never flash after.
assert(/settleSpinner\(\)/.test(src), 'settleSpinner() (timer cancel) missing')
assert(/listMail\(listOptions\)\n\s*\/\/[\s\S]{0,80}settleSpinner\(\)/.test(src) ||
       /await window\.api\.listMail\(listOptions\)[\s\S]{0,120}settleSpinner\(\)/.test(src),
  'settleSpinner() must be called right after listMail resolves')

console.log('ok')
