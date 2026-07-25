import SwiftUI

struct SidebarView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // 1 — Unified inbox
            VStack(spacing: 0) {
                Row(glyph: FolderGlyph.allInboxes, glyphOpacity: 0.6,
                    label: "All Inboxes", bold: true, unread: model.inboxUnread)
            }
            .padding(.horizontal, 8)
            .padding(.bottom, 8)
            HDivider()

            // 2 — Accounts
            VStack(spacing: 0) {
                ForEach(model.accounts) { a in
                    HStack(spacing: 12) {
                        Text(FolderGlyph.account)
                            .font(Typo.duo(12)).foregroundStyle(Palette.inkTertiary).opacity(0.4)
                            .frame(width: 16)
                        Text(a.email)
                            .font(Typo.duo(13)).foregroundStyle(Palette.inkSecondary)
                            .lineLimit(1).truncationMode(.tail)
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 16).padding(.vertical, 6)
                }
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 8)
            HDivider()

            // 3 — Folders
            ScrollView {
                VStack(spacing: 0) {
                    ForEach(model.folders) { f in
                        Button {
                            model.selectFolder(f.role)
                        } label: {
                            Row(glyph: FolderGlyph.of(f.role), glyphOpacity: 0.6,
                                label: f.name,
                                bold: model.selectedFolderRole == f.role,
                                active: model.selectedFolderRole == f.role,
                                unread: model.unreadCount(for: f))
                        }
                        .buttonStyle(SidebarButtonStyle())
                    }
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 4)
            }

            HDivider()
            // 4 — Bottom
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 12) {
                    Text(FolderGlyph.settings)
                        .font(Typo.duo(12)).foregroundStyle(Palette.inkSecondary).opacity(0.6)
                        .frame(width: 16)
                    Text("Settings").font(Typo.duo(13)).foregroundStyle(Palette.inkSecondary)
                    Spacer()
                    Text("⌘,").font(Typo.mono(11)).foregroundStyle(Palette.inkFaint)
                }
                .padding(.horizontal, 16).padding(.vertical, 6)
                Text("⌘K  Command palette")
                    .font(Typo.mono(11)).foregroundStyle(Palette.inkFaint)
                    .padding(.horizontal, 16).padding(.bottom, 4)
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 8)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(Palette.paperSunken)
    }

    // The `.sidebar-item` primitive.
    struct Row: View {
        let glyph: String
        var glyphOpacity: Double = 0.6
        let label: String
        var bold: Bool = false
        var active: Bool = false
        var unread: Int = 0

        var body: some View {
            HStack(spacing: 12) {
                Text(glyph)
                    .font(Typo.duo(12))
                    .foregroundStyle(active ? Palette.ink : Palette.inkSecondary)
                    .opacity(glyphOpacity)
                    .frame(width: 16)
                Text(label)
                    .font(Typo.duo(13, bold ? .bold : .regular))
                    .foregroundStyle(active || bold ? Palette.ink : Palette.inkSecondary)
                    .lineLimit(1)
                Spacer(minLength: 4)
                if unread > 0 {
                    Text("\(unread)")
                        .font(Typo.mono(11)).foregroundStyle(Palette.inkTertiary)
                }
            }
            .padding(.horizontal, 16).padding(.vertical, 6)
            .contentShape(Rectangle())
        }
    }
}

// Hover raises the row (bg paper-raised); active state is carried by text, not fill.
private struct SidebarButtonStyle: ButtonStyle {
    @State private var hover = false
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .background(hover ? Palette.paperRaised : .clear)
            .clipShape(RoundedRectangle(cornerRadius: 4))
            .onHover { hover = $0 }
    }
}
