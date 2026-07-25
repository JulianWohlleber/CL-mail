import SwiftUI

// The user enters their own credentials here. The password goes straight to the
// Keychain via AppModel.addAccount — it is never logged or stored in the DB.
struct AddAccountView: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.dismiss) private var dismiss

    @State private var email = ""
    @State private var password = ""
    @State private var imapHost = ""
    @State private var imapPort = "993"
    @State private var smtpHost = ""
    @State private var smtpPort = "465"

    private var canSave: Bool {
        email.contains("@") && !password.isEmpty && !imapHost.isEmpty && !smtpHost.isEmpty
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("Add account")
                .font(Typo.duo(17, .bold)).foregroundStyle(Palette.ink)
                .padding(.horizontal, 24).padding(.top, 24).padding(.bottom, 4)
            Text("Credentials are stored in your macOS Keychain.")
                .font(Typo.mono(11)).foregroundStyle(Palette.inkTertiary)
                .padding(.horizontal, 24).padding(.bottom, 16)
            HDivider()

            VStack(spacing: 14) {
                field("Email", text: $email, prompt: "you@example.com")
                secureField("Password", text: $password)
                HStack(spacing: 12) {
                    field("IMAP host", text: $imapHost, prompt: "imap.example.com")
                    field("Port", text: $imapPort, prompt: "993").frame(width: 92)
                }
                HStack(spacing: 12) {
                    field("SMTP host", text: $smtpHost, prompt: "smtp.example.com")
                    field("Port", text: $smtpPort, prompt: "465").frame(width: 92)
                }
                presetRow
            }
            .padding(24)

            HDivider()
            HStack {
                Spacer()
                Button("Cancel") { dismiss() }
                    .buttonStyle(.plain)
                    .font(Typo.duo(13)).foregroundStyle(Palette.inkSecondary)
                    .padding(.horizontal, 14).padding(.vertical, 7)
                Button("Add & Sync") { save() }
                    .buttonStyle(.plain)
                    .font(Typo.duo(13, .bold))
                    .foregroundStyle(canSave ? Palette.paper : Palette.inkTertiary)
                    .padding(.horizontal, 14).padding(.vertical, 7)
                    .background(canSave ? Palette.accent : Palette.paperRaised)
                    .clipShape(RoundedRectangle(cornerRadius: 6))
                    .disabled(!canSave)
            }
            .padding(.horizontal, 24).padding(.vertical, 14)
        }
        .frame(width: 460)
        .background(Palette.paper)
    }

    private var presetRow: some View {
        HStack(spacing: 8) {
            Text("Quick fill").font(Typo.mono(11)).foregroundStyle(Palette.inkTertiary)
            presetButton("Gmail", imap: "imap.gmail.com", smtp: "smtp.gmail.com")
            presetButton("iCloud", imap: "imap.mail.me.com", smtp: "smtp.mail.me.com")
            presetButton("Fastmail", imap: "imap.fastmail.com", smtp: "smtp.fastmail.com")
            Spacer()
        }
    }

    private func presetButton(_ name: String, imap: String, smtp: String) -> some View {
        Button(name) { imapHost = imap; smtpHost = smtp; imapPort = "993"; smtpPort = "465" }
            .buttonStyle(.plain)
            .font(Typo.mono(11)).foregroundStyle(Palette.accent)
            .padding(.horizontal, 8).padding(.vertical, 3)
            .overlay(RoundedRectangle(cornerRadius: 5).stroke(Palette.border))
    }

    private func field(_ label: String, text: Binding<String>, prompt: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(Typo.mono(10)).foregroundStyle(Palette.inkTertiary)
            TextField(prompt, text: text)
                .textFieldStyle(.plain)
                .font(Typo.duo(13)).foregroundStyle(Palette.ink)
                .padding(.horizontal, 10).padding(.vertical, 7)
                .background(Palette.paperRaised)
                .overlay(RoundedRectangle(cornerRadius: 6).stroke(Palette.border))
                .clipShape(RoundedRectangle(cornerRadius: 6))
        }
    }

    private func secureField(_ label: String, text: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label).font(Typo.mono(10)).foregroundStyle(Palette.inkTertiary)
            SecureField("••••••••", text: text)
                .textFieldStyle(.plain)
                .font(Typo.duo(13)).foregroundStyle(Palette.ink)
                .padding(.horizontal, 10).padding(.vertical, 7)
                .background(Palette.paperRaised)
                .overlay(RoundedRectangle(cornerRadius: 6).stroke(Palette.border))
                .clipShape(RoundedRectangle(cornerRadius: 6))
        }
    }

    private func save() {
        model.addAccount(email: email.trimmingCharacters(in: .whitespaces),
                         imapHost: imapHost.trimmingCharacters(in: .whitespaces),
                         imapPort: Int(imapPort) ?? 993,
                         smtpHost: smtpHost.trimmingCharacters(in: .whitespaces),
                         smtpPort: Int(smtpPort) ?? 465,
                         password: password)
        dismiss()
    }
}
