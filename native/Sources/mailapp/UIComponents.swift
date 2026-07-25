import SwiftUI

// Exact 1px separators (SwiftUI's Divider is ~0.5pt and system-tinted).
struct HDivider: View {
    var body: some View { Palette.border.frame(height: 1) }
}
struct VDivider: View {
    var body: some View { Palette.border.frame(width: 1) }
}

// The `.kbd` chip from globals.css: mono 11, 20×20 min, border, paper-raised.
struct Kbd: View {
    let label: String
    init(_ label: String) { self.label = label }
    var body: some View {
        Text(label)
            .font(Typo.mono(11))
            .foregroundStyle(Palette.inkSecondary)
            .padding(.horizontal, 6)
            .frame(minWidth: 20, minHeight: 20)
            .background(Palette.paperRaised)
            .overlay(RoundedRectangle(cornerRadius: 6).stroke(Palette.border))
            .clipShape(RoundedRectangle(cornerRadius: 6))
    }
}

// Carbon (IBM) icon rendered as a tintable template image from Assets.xcassets.
// Carbon icons are Apache-2.0 (see Resources/LICENSE-carbon-icons-Apache-2.0.txt);
// they give the app one coherent, geometric icon set.
struct CarbonIcon: View {
    let name: String
    var size: CGFloat = 16
    init(_ name: String, size: CGFloat = 16) { self.name = name; self.size = size }
    var body: some View {
        Image(name)
            .renderingMode(.template)
            .resizable()
            .scaledToFit()
            .frame(width: size, height: size)
    }
}

// Reading-pane toolbar button — 30×30, radius 6, Carbon icon at 16pt, hover raise.
struct ActionButton: View {
    let icon: String
    var active: Bool = false
    let action: () -> Void
    @State private var hover = false

    var body: some View {
        Button(action: action) {
            CarbonIcon(icon, size: 16)
                .foregroundStyle(active ? Palette.star : Palette.inkTertiary)
                .frame(width: 30, height: 30)
                .background(hover ? Palette.paperRaised : .clear)
                .clipShape(RoundedRectangle(cornerRadius: 6))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .onHover { hover = $0 }
    }
}

struct ToastView: View {
    let toast: AppModel.Toast
    var body: some View {
        HStack(spacing: 14) {
            Text(toast.text).font(Typo.duo(13)).foregroundStyle(Palette.ink).lineLimit(1)
            if let undo = toast.undoLabel {
                Text(undo).font(Typo.mono(12)).foregroundStyle(Palette.accent)
            }
        }
        .padding(.horizontal, 16).padding(.vertical, 10)
        .background(Palette.paperOverlay)
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(Palette.border))
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .shadow(color: .black.opacity(0.18), radius: 16, y: 6)
        .padding(.bottom, 20)
    }
}

struct ShortcutsHelpOverlay: View {
    let close: () -> Void
    private let rows: [(String, String)] = [
        ("j / k · ↓ ↑", "Move between threads"),
        ("Enter", "Open thread"),
        ("e", "Archive"),
        ("#  ·  ⌫", "Trash"),
        ("s", "Star"),
        ("u", "Toggle read/unread"),
        ("⇧I", "Mark read"),
        ("m", "Move to folder"),
        ("c", "Compose"),
        ("r  ·  ⇧R  ·  f", "Reply · Reply all · Forward"),
        ("/", "Search"),
        ("g then i/s/d/a/t/r", "Go to folder"),
        ("Esc", "Back / clear selection"),
        ("?", "This help")
    ]
    var body: some View {
        ZStack {
            Color.black.opacity(0.35).ignoresSafeArea().onTapGesture(perform: close)
            VStack(alignment: .leading, spacing: 0) {
                HStack {
                    Text("Keyboard shortcuts").font(Typo.duo(15, .bold)).foregroundStyle(Palette.ink)
                    Spacer()
                    Text("Esc").font(Typo.mono(11)).foregroundStyle(Palette.inkTertiary)
                }
                .padding(.horizontal, 20).padding(.vertical, 16)
                HDivider()
                VStack(spacing: 0) {
                    ForEach(rows, id: \.0) { row in
                        HStack(spacing: 16) {
                            Text(row.0).font(Typo.mono(12)).foregroundStyle(Palette.accent)
                                .frame(width: 150, alignment: .leading)
                            Text(row.1).font(Typo.duo(13)).foregroundStyle(Palette.inkSecondary)
                            Spacer()
                        }
                        .padding(.horizontal, 20).padding(.vertical, 7)
                    }
                }
                .padding(.vertical, 8)
            }
            .frame(width: 460)
            .background(Palette.paperOverlay)
            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Palette.border))
            .clipShape(RoundedRectangle(cornerRadius: 12))
            .shadow(color: .black.opacity(0.25), radius: 30, y: 12)
        }
    }
}
