import SwiftUI

struct ReadingPaneView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        Group {
            if let thread = model.selectedThread {
                content(thread)
            } else {
                EmptyReadingState()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Palette.paper)
    }

    private func content(_ thread: MailThread) -> some View {
        VStack(spacing: 0) {
            header(thread)
            HDivider()
            ScrollView {
                VStack(spacing: 16) {
                    ForEach(thread.messages) { m in MessageView(message: m) }
                }
                .padding(.horizontal, 48).padding(.vertical, 40)
            }
            HDivider()
            replyBar
        }
    }

    private func header(_ thread: MailThread) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 24) {
                Text(thread.subject)
                    .font(Typo.duo(20, .bold))
                    .foregroundStyle(Palette.ink)
                    .frame(maxWidth: .infinity, alignment: .leading)
                HStack(spacing: 8) {
                    ActionButton(icon: "CarbonArchive") { model.archiveSelected() }
                    ActionButton(icon: "CarbonTrash") { model.trashSelected() }
                    ActionButton(icon: "CarbonFolder") { model.moveToFolder() }
                    ActionButton(icon: thread.unread ? "CarbonEmail" : "CarbonEmailNew") { model.toggleRead() }
                    ActionButton(icon: thread.starred ? "CarbonStarFilled" : "CarbonStar", active: thread.starred) { model.toggleStar() }
                    ActionButton(icon: "CarbonAlarm") { }
                }
            }
            Text("\(thread.messageCount) message\(thread.messageCount == 1 ? "" : "s")")
                .font(Typo.mono(12)).foregroundStyle(Palette.inkTertiary)
        }
        .padding(.horizontal, 48).padding(.vertical, 32)
    }

    private var replyBar: some View {
        HStack(spacing: 16) {
            replyButton("↩", "Reply") { model.reply() }
            replyButton("↩↩", "Reply All") { model.replyAll() }
            replyButton("→", "Forward") { model.forward() }
            Spacer()
        }
        .padding(.horizontal, 48).padding(.vertical, 24)
    }

    private func replyButton(_ symbol: String, _ label: String, _ action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 8) {
                Text(symbol).font(Typo.mono(13))
                Text(label).font(Typo.duo(14))
            }
            .foregroundStyle(Palette.inkSecondary)
            .padding(.horizontal, 16).padding(.vertical, 10)
            .background(Palette.paperRaised)
            .overlay(RoundedRectangle(cornerRadius: 8).stroke(Palette.border))
            .clipShape(RoundedRectangle(cornerRadius: 8))
        }
        .buttonStyle(.plain)
    }
}

struct MessageView: View {
    let message: Message

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // Header sits on the paper, above the white card.
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    Text(message.fromName).font(Typo.duo(15, .bold)).foregroundStyle(Palette.ink)
                    Text("<\(message.fromEmail)>").font(Typo.duo(13)).foregroundStyle(Palette.inkTertiary)
                    Spacer(minLength: 8)
                    Text(message.date).font(Typo.mono(12)).foregroundStyle(Palette.inkTertiary)
                }
                Text("to \(message.to)").font(Typo.duo(13)).foregroundStyle(Palette.inkTertiary)
            }
            .padding(.bottom, 12)

            // The rendered-email "light island": white in both themes, dark ink.
            Text(message.body)
                .font(Typo.duo(15))
                .foregroundStyle(Palette.onEmailInk)
                .lineSpacing(6)
                .frame(maxWidth: .infinity, alignment: .leading)
                .textSelection(.enabled)
                .padding(.horizontal, 24).padding(.vertical, 20)
                .background(Palette.emailCanvas)
                .overlay(RoundedRectangle(cornerRadius: 8).stroke(Palette.border))
                .clipShape(RoundedRectangle(cornerRadius: 8))
        }
    }
}

struct EmptyReadingState: View {
    var body: some View {
        VStack(spacing: 8) {
            Text("Select a conversation to read")
                .font(Typo.duo(15)).foregroundStyle(Palette.inkTertiary)
            Text("j / k or arrows to navigate · Enter to open · c to compose")
                .font(Typo.mono(12)).foregroundStyle(Palette.inkFaint)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}
