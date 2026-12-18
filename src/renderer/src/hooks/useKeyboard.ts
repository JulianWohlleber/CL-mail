import { useEffect, useRef } from 'react'
import type { ActionName, Keymap } from '../keymaps/keymap-types'
import { superhumanKeymap } from '../keymaps/superhuman.keymap'
import { mailspringKeymap } from '../keymaps/mailspring.keymap'
import { gmailKeymap } from '../keymaps/gmail.keymap'
import { appleMailKeymap } from '../keymaps/apple-mail.keymap'
import { useUIStore } from '../stores/ui.store'
import { useCommandStore } from '../stores/command.store'

type ActionHandler = () => void

const SEQUENCE_TIMEOUT = 500

const KEYMAPS: Record<string, Keymap> = {
  superhuman: superhumanKeymap,
  mailspring: mailspringKeymap,
  gmail: gmailKeymap,
  'apple-mail': appleMailKeymap
}

function normalizeKey(e: KeyboardEvent): string {
  const parts: string[] = []
  if (e.metaKey) parts.push('Cmd')
  if (e.ctrlKey) parts.push('Ctrl')
  if (e.altKey) parts.push('Alt')
  if (e.shiftKey && e.key.length > 1) parts.push('Shift')

  let key = e.key
  if (key === ' ') key = 'Space'

  // For single characters with Shift, use the actual character (e.g., '#', '!', '?')
  parts.push(key)

  return parts.join('+')
}

function buildBindingMaps(keymap: Keymap) {
  const singleBindings = new Map<string, ActionName>()
  const sequenceBindings = new Map<string, ActionName>()

  for (const binding of keymap) {
    if (binding.key.includes(' ') && !binding.key.includes('+')) {
      sequenceBindings.set(binding.key, binding.action)
    } else {
      singleBindings.set(binding.key, binding.action)
    }
  }

  return { singleBindings, sequenceBindings }
}

export function useKeyboard(
  handlers: Partial<Record<ActionName, ActionHandler>>,
  preset: string = 'superhuman',
  options: { onMailboxNumber?: (n: number) => void } = {}
) {
  const handlersRef = useRef(handlers)
  handlersRef.current = handlers
  // Options can change every render; keep them in a ref so the (preset-scoped)
  // keydown listener always sees the latest without re-subscribing.
  const optionsRef = useRef(options)
  optionsRef.current = options

  const sequenceBuffer = useRef('')
  const sequenceTimer = useRef<ReturnType<typeof setTimeout>>()

  // Store binding maps in a ref so they can be updated async
  const bindingsRef = useRef(buildBindingMaps(KEYMAPS[preset] || superhumanKeymap))

  useEffect(() => {
    // Load and apply bindings (including custom overrides)
    const loadBindings = () => {
      let keymap = [...(KEYMAPS[preset] || superhumanKeymap)]
      window.api.getSettings().then((settings: any) => {
        if (settings.customKeybindings && Object.keys(settings.customKeybindings).length > 0) {
          // For every custom binding: remove ALL existing entries for that action
          // (an action can have multiple default keys, e.g. `u` and `Shift+U` both
          // bound to mark-unread). Then add the new custom key. Also remove any
          // OTHER action that was previously using this key — the user's intent
          // is "this key now does X", so we must clear the previous binding for
          // that key, otherwise the order in the map decides which wins.
          for (const [action, key] of Object.entries(settings.customKeybindings)) {
            keymap = keymap.filter((b) => b.action !== action && b.key !== key)
            keymap.push({ key: key as string, action: action as ActionName })
          }
        }
        bindingsRef.current = buildBindingMaps(keymap)
        console.log('[Keyboard] Bindings loaded:', bindingsRef.current.singleBindings.size, 'single,', bindingsRef.current.sequenceBindings.size, 'sequence')
      })
    }

    loadBindings()

    // Reload when settings change (custom event fired by ShortcutsEditor). This
    // replaces a 5s poll that hit IPC+DB on the main process every 5 seconds for
    // the app's whole lifetime — pure overhead competing with sync.
    const onSettingsChanged = () => loadBindings()
    window.addEventListener('settings:changed', onSettingsChanged)

    const handleKeyDown = (e: KeyboardEvent) => {
      // If a blocking modal owns focus, skip all global shortcuts so every
      // keystroke (letters, numbers, etc.) flows into its search field.
      // The modal handles its own Arrow/Enter/Escape via React onKeyDown.
      const ui = useUIStore.getState()
      if (ui.moveToFolderOpen) {
        return
      }
      // Command palette: similar — block global shortcuts while it's open,
      // but allow the same Cmd+K that opened it to also close it.
      const cmd = useCommandStore.getState()
      if (cmd.isOpen) {
        const normalized = normalizeKey(e)
        if (normalized !== 'Cmd+k' && normalized !== 'Escape') {
          return
        }
      }

      // FOREGROUND-OVERLAY RULE: a modal / dialog / popover owns the keyboard.
      // If any overlay is mounted, NEVER fire background shortcuts underneath it —
      // otherwise typing a shortcut-bound letter into an (empty) overlay field
      // blurs it and triggers the action in the background. This is the general
      // guard for every current and future overlay (they all share `.shadow-overlay`,
      // plus role/aria/data hooks for anything that doesn't).
      //   • Plain keys → return WITHOUT preventDefault, so typing flows into the
      //     focused field normally (and non-input focus simply does nothing).
      //   • Cmd/Ctrl combos still pass through (native edit + Cmd+K toggle etc.).
      //   • Escape still passes through so the overlay can be closed.
      const overlayPresent = !!document.querySelector(
        '.shadow-overlay, [role="dialog"], [aria-modal="true"], [data-overlay]'
      )
      if (overlayPresent && e.key !== 'Escape' && !e.metaKey && !e.ctrlKey) {
        return
      }

      // Don't capture shortcuts when actively typing in inputs, with two
      // exceptions:
      //   • Standard edit shortcuts (Cmd+A/C/V/X/Z/Y) must always reach the input.
      //   • If the input is EMPTY and the pressed key is bound to a global
      //     shortcut, fire the shortcut and blur the input. This is critical
      //     for keys like 'a' (archive) / 'e' (archive) — users very often
      //     have the search bar focused but empty, and expect the shortcut to
      //     work without first having to click somewhere else.
      const target = e.target as HTMLElement
      const isInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable
      // Inputs that opt out of the "empty input fires a shortcut" passthrough
      // entirely. The search box does this: when it's focused the user is there
      // to TYPE, and a query like "ebay" must not archive the thread on the
      // first 'e'. Escape still passes through so it can blur/close search.
      const optsOutOfShortcuts = target.getAttribute?.('data-disable-shortcuts') === 'true'
      if (isInput) {
        if (e.metaKey || e.ctrlKey) {
          const editKeys = ['a', 'c', 'v', 'x', 'z', 'y']
          // Cmd+Arrow is native text navigation inside a field (line/document
          // start-end), so it must reach the input — never let it fire a global
          // shortcut (e.g. mailbox switch) or the caret would jump AND the app
          // would switch account while the user is typing.
          const isArrow = e.key.startsWith('Arrow')
          if (editKeys.includes(e.key.toLowerCase()) || isArrow) {
            return
          }
          // Other Cmd-shortcuts fall through to global handler
        } else if (e.key === 'Escape') {
          // Falls through so Escape can close modals or blur
        } else if (optsOutOfShortcuts) {
          // Search field (or any opt-out input): every non-Escape key belongs
          // to the input. Never blur, never fire a shortcut.
          return
        } else {
          const inputEl = target as HTMLInputElement | HTMLTextAreaElement
          const isEmpty = !('value' in inputEl) || !inputEl.value
          const normalizedNow = normalizeKey(e)
          const isBoundShortcut =
            bindingsRef.current.singleBindings.has(normalizedNow) ||
            Array.from(bindingsRef.current.sequenceBindings.keys()).some(
              (seq) => seq.startsWith(normalizedNow + ' ')
            )
          if (isEmpty && isBoundShortcut && e.key.length === 1) {
            // CRITICAL: prevent the character from being typed into the input
            // BEFORE we blur. Without this, the browser still delivers the
            // keystroke to the (still-focused-at-dispatch-time) input, and
            // the user sees their shortcut key appear as text instead of
            // firing the action.
            e.preventDefault()
            inputEl.blur()
            // Fall through to the shortcut dispatcher below.
          } else {
            return
          }
        }
      }

      // Cmd/Ctrl+digit → mailbox switching: 0 = All Inboxes, 1..9 = Nth account.
      // Kept as a fixed shortcut here instead of ten keymap entries. Skipped when
      // focus is in a text field (digits aren't native edit keys, so Cmd+digit
      // reaches here while typing — but switching mailbox mid-compose would yank
      // focus away, so leave it to the field).
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.shiftKey &&
        !e.altKey &&
        !isInput &&
        /^[0-9]$/.test(e.key)
      ) {
        const onMailboxNumber = optionsRef.current.onMailboxNumber
        if (onMailboxNumber) {
          e.preventDefault()
          onMailboxNumber(parseInt(e.key, 10))
          return
        }
      }

      const normalized = normalizeKey(e)
      const { singleBindings, sequenceBindings } = bindingsRef.current

      // Check for sequence continuation
      if (sequenceBuffer.current) {
        const sequence = `${sequenceBuffer.current} ${normalized}`
        const action = sequenceBindings.get(sequence)

        clearTimeout(sequenceTimer.current)
        sequenceBuffer.current = ''

        if (action && handlersRef.current[action]) {
          e.preventDefault()
          handlersRef.current[action]!()
          return
        }
      }

      // Check if this could be the start of a sequence
      const possibleSequence = Array.from(sequenceBindings.keys()).some(
        (seq) => seq.startsWith(normalized + ' ')
      )

      if (possibleSequence) {
        e.preventDefault()
        sequenceBuffer.current = normalized
        sequenceTimer.current = setTimeout(() => {
          sequenceBuffer.current = ''
        }, SEQUENCE_TIMEOUT)
        return
      }

      // Single key binding
      const action = singleBindings.get(normalized)
      if (action) {
        e.preventDefault()
        if (handlersRef.current[action]) {
          handlersRef.current[action]!()
        } else {
          console.warn(`[Keyboard] Action "${action}" has no handler`)
        }
      }
      // Unbound keys are silently ignored — logging every keystroke spammed
      // the console for users (sprint #7 cleanup).
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('settings:changed', onSettingsChanged)
      clearTimeout(sequenceTimer.current)
    }
  }, [preset])
}
