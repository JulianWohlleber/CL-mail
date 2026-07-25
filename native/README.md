# mail_ — native (SwiftUI)

The native macOS rebuild of **mail_**, on the `mac-app-store` branch. It reproduces
the Electron app's exact look — warm-paper light/dark theme, iA Writer type, the
three-pane keyboard-first layout — as a pure SwiftUI app that can ship through the
Mac App Store without the Electron sandbox workarounds.

Right now this is the **visual + interaction shell**: the full UI and the keyboard
layer, driven by mock data, so the look and feel can be verified 1:1 against the
Electron app before the mail engine is wired in.

## Status

| Layer | State |
|-------|-------|
| Design tokens (colors, type) | ✅ ported 1:1 from `src/renderer/src/styles/tokens/*` |
| **iA Writer fonts** | ✅ **bundled** (OFL 1.1) + registered at launch — no system install needed |
| Three-pane layout (custom, fixed 220 · 380 · flex) | ✅ pixel-matched to the Electron px spec |
| Sidebar (unified inbox, accounts, folders) | ✅ typographic Unicode glyphs, exact spacing |
| Thread list (search, REPLIED chip, accent bar, indicators) | ✅ |
| Reading pane (action toolbar, white email island, reply bar) | ✅ |
| **Keyboard shortcuts** (superhuman keymap) | ✅ j/k · e · #/⌫ · s · u · m · c · r · ⇧R · f · / · g-seq · ⇧I · ? |
| Local store + search | ✅ GRDB.swift (SQLite + FTS5), seeded from mock, persistent |
| IMAP sync | ✅ SwiftMail (wraps swift-nio-imap); MailTransport protocol + MockTransport |
| Add account (Keychain) | ✅ user-entered credentials → Keychain; live sync via IMAPTransport |
| SMTP send (reply/forward/compose) | ✅ SwiftMail SMTPServer; Composer + ComposeView |
| Calendar | ⬜ planned — EventKit |
| Contacts autocomplete | ⬜ planned — CNContactStore |

The mail engine is layered behind a library-independent `MailTransport` / `MailSender`
protocol so it's fully unit-testable offline (31 tests). Live IMAP/SMTP against a
real mailbox is exercised by adding an account (⌘⇧N) — credentials go straight to
the Keychain. **Sandbox note:** a Mac App Store build needs
`com.apple.security.network.client` for outgoing IMAP/SMTP.

## Fonts & licensing

The iA Writer **Duo** (UI/prose) and **Mono** (metadata/dates/counts) fonts are
bundled under the **SIL Open Font License 1.1** — the license files ship alongside
them in `Resources/Fonts/` and are copied into the app bundle. They are the
canonical static faces from [`iaolo/iA-Fonts`](https://github.com/iaolo/iA-Fonts),
used unmodified (so the reserved name "iA Writer" is retained per the OFL). The
Electron app relies on a *system install* of these fonts and silently falls back to
San Francisco when they are absent; bundling makes the native app render identically
on any Mac and satisfies App Store distribution. Credit: iA Writer / Information
Architects, based on IBM Plex.

The **IBM Carbon icons** are **Apache License 2.0**
([`carbon-design-system/carbon`](https://github.com/carbon-design-system/carbon));
the license text ships in `Resources/LICENSE-carbon-icons-Apache-2.0.txt`. Apache 2.0
permits commercial use and sale; we use the generic UI glyphs (no IBM brand/logo
marks) and don't imply IBM endorsement.

## Icon language

The Electron app is itself a mix of four icon systems (Unicode glyphs + hand-inlined
Feather SVGs + one Carbon file + emoji). The native rebuild consolidates to a
coherent set:

- **Sidebar / folders** — the exact typographic Unicode marks from the Electron
  `FOLDER_ICONS` (`↓ ↑ ✎ ▣ ⚠ ✕ ★ ∀ ▸`), rendered in iA Writer Duo. These *are* the
  app's iA-Writer character, so they're kept verbatim. Reply-bar arrows
  (`↩ ↩↩ →`) and the search mark (`⌕`) are likewise typographic.
- **Actions & indicators** — **IBM Carbon icons** (Apache-2.0), bundled as template
  SVGs in `Resources/Assets.xcassets` and tinted at runtime. Reading-pane toolbar:
  `archive`, `trash-can`, `folder`, `email`/`email--new`, `star`/`star--filled`,
  `alarm`. Thread list: `attachment` (replacing the emoji 📎) and `star--filled`.
  One coherent, geometric set — this is what removes the "mash."

## Build

Requires Xcode 15+ and [XcodeGen](https://github.com/yonaskolb/XcodeGen)
(`brew install xcodegen`).

```bash
cd native
xcodegen generate        # writes mail_.xcodeproj from project.yml
open mail_.xcodeproj      # or build headless:
xcodebuild -project mail_.xcodeproj -scheme mail_ -configuration Debug build
```

`mail_.xcodeproj` is generated and git-ignored — regenerate it from `project.yml`,
the source of truth for build settings.

## Keyboard shortcuts (superhuman keymap)

Matches the only preset live at runtime in the Electron app, including its focus
rules (shortcuts suppress while typing in the search field; `Esc` runs the escape
chain; `g` opens a 500 ms folder-jump window).

| Keys | Action |
|------|--------|
| `j` `k` · `↓` `↑` | Move between threads (auto-opens + marks read) |
| `Enter` | Open (no-op — selection already opens it) |
| `e` | Archive (moves thread, advances cursor, undo toast) |
| `#` · `⌫` | Trash |
| `s` / `u` / `⇧I` | Star / toggle read / mark read |
| `m` | Move to folder |
| `c` / `r` / `⇧R` / `f` | Compose / Reply / Reply All / Forward |
| `/` | Focus search |
| `g` then `i s d a t r` | Go to Inbox/Sent/Drafts/Archive/Trash/Starred |
| `Esc` | Back / clear selection / exit search |
| `?` | Shortcuts help |

## Layout

```
native/
  project.yml                 XcodeGen spec (bundle id, deployment target, Info.plist)
  Resources/Fonts/            bundled iA Writer Duo + Mono (.ttf) + OFL licenses
  Sources/mailapp/
    App.swift                 @main, RootView (custom 3-pane), TitleStrip
    Theme.swift               Palette + Typo — ported tokens, bundled-font faces
    Fonts.swift               registers the bundled fonts at launch
    Models.swift              Account / MailFolder / Message / MailThread + FolderGlyph
    MockData.swift            demo data mirroring the redacted README hero
    AppModel.swift            app state + keyboard actions (superhuman keymap)
    KeyMonitor.swift          NSEvent key monitor + window chrome configurator
    UIComponents.swift        dividers, kbd chip, action button, toast, shortcuts overlay
    SidebarView.swift         unified inbox · accounts · folders
    ThreadListView.swift      search bar + ThreadRow list
    ReadingPaneView.swift     action toolbar · message + white email island · reply bar
```

## Notes

- `Palette` colors are dynamic (light/dark) via `NSColor` dynamic providers, so the
  whole UI tracks the system appearance — matching the Electron `.dark` token toggle.
- The expanded message renders on a permanent **white "island"** with hard-coded dark
  ink in both themes — intentional and faithful (`--email-canvas` is `#ffffff` in the
  Electron dark theme too, because email HTML assumes white).
- Window is frameless (`hiddenTitleBar`, movable by background) with a 52px wordmark
  strip, matching the Electron `hiddenInset` chrome.
- Deployment target is macOS 14.0.
