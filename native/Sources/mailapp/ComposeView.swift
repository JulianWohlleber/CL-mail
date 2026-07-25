import SwiftUI

// Compose / reply / forward editor. Pre-filled by AppModel for replies and
// forwards; Send hands off to SMTP via AppModel.sendCompose.
struct ComposeView: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss

    @State private var to: String
    @State private var subject: String
    @State private var messageBody: String

    init(draft: AppModel.ComposeDraft) {
        _to = State(initialValue: draft.to)
        _subject = State(initialValue: draft.subject)
        _messageBody = State(initialValue: draft.body)
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text("New message").font(Typo.duo(15, .bold)).foregroundStyle(Palette.ink)
                Spacer()
                Text("⌘↩ to send").font(Typo.mono(11)).foregroundStyle(Palette.inkTertiary)
            }
            .padding(.horizontal, 20).padding(.vertical, 14)
            HDivider()

            headerField("To", text: $to, prompt: "name@example.com, …")
            HDivider()
            headerField("Subject", text: $subject, prompt: "Subject")
            HDivider()

            TextEditor(text: $messageBody)
                .font(Typo.duo(14))
                .foregroundStyle(Palette.ink)
                .scrollContentBackground(.hidden)
                .padding(.horizontal, 16).padding(.vertical, 12)
                .frame(minHeight: 240)

            HDivider()
            HStack(spacing: 12) {
                CarbonIcon("CarbonAttachment", size: 14).foregroundStyle(Palette.inkTertiary)
                Spacer()
                Button("Cancel") { dismiss() }
                    .buttonStyle(.plain).font(Typo.duo(13)).foregroundStyle(Palette.inkSecondary)
                    .padding(.horizontal, 14).padding(.vertical, 7)
                Button("Send") { send() }
                    .buttonStyle(.plain).font(Typo.duo(13, .bold))
                    .foregroundStyle(canSend ? Palette.paper : Palette.inkTertiary)
                    .padding(.horizontal, 16).padding(.vertical, 7)
                    .background(canSend ? Palette.accent : Palette.paperRaised)
                    .clipShape(RoundedRectangle(cornerRadius: 6))
                    .keyboardShortcut(.return, modifiers: [.command])
                    .disabled(!canSend)
            }
            .padding(.horizontal, 20).padding(.vertical, 12)
        }
        .frame(width: 560, height: 520)
        .background(Palette.paper)
    }

    private var canSend: Bool { to.contains("@") }

    private func headerField(_ label: String, text: Binding<String>, prompt: String) -> some View {
        HStack(spacing: 12) {
            Text(label).font(Typo.mono(11)).foregroundStyle(Palette.inkTertiary).frame(width: 56, alignment: .leading)
            TextField(prompt, text: text)
                .textFieldStyle(.plain).font(Typo.duo(14)).foregroundStyle(Palette.ink)
        }
        .padding(.horizontal, 20).padding(.vertical, 12)
    }

    private func send() {
        model.sendCompose(to: to, subject: subject, body: messageBody)
        dismiss()
    }
}
