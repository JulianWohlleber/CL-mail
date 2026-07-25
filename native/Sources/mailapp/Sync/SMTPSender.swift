import Foundation
import SwiftMail

// Real SMTP sender backed by SwiftMail. Connects, authenticates, builds an
// RFC-compliant Email (SwiftMail handles MIME encoding), sends, disconnects.
actor SMTPSender: MailSender {
    func send(_ message: OutgoingMessage, config: MailServerConfig, password: String) async throws {
        let server = SMTPServer(host: config.smtpHost, port: config.smtpPort)
        try await server.connect()
        try await server.login(username: config.email, password: password)
        defer { Task { try? await server.disconnect() } }

        var email = Email(
            senderName: nil,
            senderAddress: message.from,
            recipientNames: nil,
            recipientAddresses: message.to,
            subject: message.subject,
            textBody: message.body
        )
        if !message.cc.isEmpty {
            email.ccRecipients = message.cc.map { EmailAddress(address: $0) }
        }
        var headers: [String: String] = [:]
        if let inReplyTo = message.inReplyTo { headers["In-Reply-To"] = inReplyTo }
        if !message.references.isEmpty { headers["References"] = message.references.joined(separator: " ") }
        if !headers.isEmpty { email.additionalHeaders = headers }

        try await server.sendEmail(email)
    }
}
