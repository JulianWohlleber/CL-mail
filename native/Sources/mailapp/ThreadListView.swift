import SwiftUI

struct ThreadListView: View {
    @EnvironmentObject var model: AppModel
    @FocusState private var searchFocused: Bool

    var body: some View {
        VStack(spacing: 0) {
            searchBar
            HDivider()
            ScrollView {
                LazyVStack(spacing: 0) {
                    ForEach(model.visibleThreads) { t in
                        ThreadRow(thread: t, selected: model.selectedThreadID == t.id)
                            .contentShape(Rectangle())
                            .onTapGesture { model.select(t.id) }
                        HDivider()
                    }
                    if model.visibleThreads.isEmpty { emptyState }
                }
            }
        }
        .background(Palette.paper)
        // Focus plumbing: mirror the field's focus into the model, and let the
        // model request focus ("/") or blur (Esc) via bumped tokens.
        .onChange(of: searchFocused) { _, v in model.searchFocused = v }
        .onChange(of: model.focusSearchToken) { _, _ in searchFocused = true }
        .onChange(of: model.blurSearchToken) { _, _ in searchFocused = false; model.searchText = "" }
    }

    private var searchBar: some View {
        HStack(spacing: 12) {
            Text("⌕").font(Typo.duo(12)).foregroundStyle(Palette.inkTertiary).opacity(0.6)
            TextField("Search mail…", text: $model.searchText)
                .textFieldStyle(.plain)
                .font(Typo.duo(13))
                .foregroundStyle(Palette.ink)
                .focused($searchFocused)
            if !model.searchText.isEmpty {
                Button { model.searchText = "" } label: {
                    Text("✕").font(Typo.duo(12)).foregroundStyle(Palette.inkTertiary)
                }.buttonStyle(.plain)
            } else {
                Kbd("/")
            }
        }
        .padding(.horizontal, 16).padding(.vertical, 8)
        .background(Palette.paperRaised)
        .overlay(
            RoundedRectangle(cornerRadius: 8)
                .stroke(searchFocused ? Palette.accent : Palette.border)
        )
        .clipShape(RoundedRectangle(cornerRadius: 8))
        .padding(.horizontal, 24).padding(.vertical, 16)
    }

    private var emptyState: some View {
        Text("No messages")
            .font(Typo.duo(13)).foregroundStyle(Palette.inkTertiary)
            .frame(maxWidth: .infinity)
            .padding(.top, 48)
    }
}

struct ThreadRow: View {
    let thread: MailThread
    let selected: Bool
    @State private var hover = false

    var body: some View {
        HStack(alignment: .top, spacing: 0) {
            VStack(alignment: .leading, spacing: 3) {
                // Row 1 — sender · replied · date
                HStack(spacing: 12) {
                    if thread.replied {
                        Text("↩").font(Typo.mono(11, .bold)).foregroundStyle(Palette.accent)
                    }
                    Text(thread.senderName)
                        .font(Typo.duo(15, thread.unread ? .bold : .regular))
                        .foregroundStyle(thread.unread ? Palette.ink : Palette.inkSecondary)
                        .lineLimit(1)
                    if thread.replied { repliedChip }
                    Spacer(minLength: 8)
                    Text(thread.date)
                        .font(Typo.mono(12)).foregroundStyle(Palette.inkTertiary)
                }
                // Row 2 — subject
                Text(thread.subject)
                    .font(Typo.duo(14))
                    .foregroundStyle(thread.unread ? Palette.ink : Palette.inkSecondary)
                    .lineLimit(1)
                // Row 3 — snippet
                Text(thread.snippet)
                    .font(Typo.duo(13))
                    .foregroundStyle(Palette.inkTertiary)
                    .lineLimit(1)
            }

            // Right indicator column
            VStack(spacing: 4) {
                if thread.starred {
                    CarbonIcon("CarbonStarFilled", size: 13).foregroundStyle(Palette.star)
                }
                if thread.hasAttachment {
                    CarbonIcon("CarbonAttachment", size: 13).foregroundStyle(Palette.inkTertiary)
                }
                if thread.unread {
                    Circle().fill(Palette.accent).frame(width: 7, height: 7)
                }
                if thread.messageCount > 1 {
                    Text("\(thread.messageCount)")
                        .font(Typo.mono(12)).foregroundStyle(Palette.inkTertiary)
                }
            }
            .padding(.leading, 16)
            .frame(minWidth: 16)
        }
        .padding(.horizontal, 32).padding(.vertical, 24)
        .background(selected ? Palette.accentSubtle : (hover ? Palette.paperRaised : .clear))
        .overlay(alignment: .leading) {
            if thread.replied {
                Rectangle().fill(Palette.accent).frame(width: 3)
            }
        }
        .onHover { hover = $0 }
    }

    private var repliedChip: some View {
        Text("REPLIED")
            .font(Typo.mono(10))
            .tracking(0.5)
            .foregroundStyle(Palette.accent)
            .padding(.horizontal, 6).padding(.vertical, 1)
            .overlay(RoundedRectangle(cornerRadius: 6).stroke(Palette.accent).opacity(0.85))
            .fixedSize()
    }
}
