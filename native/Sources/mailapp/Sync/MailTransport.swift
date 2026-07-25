import Foundation

// Library-independent transport layer. The store and UI depend only on these
// types, so the concrete IMAP client (swift-nio-imap) is swappable and the whole
// sync pipeline can be exercised offline with MockTransport.

/// Connection settings for one account. The password is NEVER stored here — it is
/// read from the Keychain at connect time and passed in separately.
struct MailServerConfig: Equatable {
    var email: String
    var imapHost: String
    var imapPort: Int = 993
    var smtpHost: String
    var smtpPort: Int = 465
}

/// A mailbox as reported by the server, already mapped to a local role.
struct RemoteFolder: Equatable {
    var name: String        // server mailbox path, e.g. "INBOX", "[Gmail]/Sent Mail"
    var role: FolderRole
}

/// Message metadata from a FETCH ENVELOPE/FLAGS/BODYSTRUCTURE.
struct RemoteEnvelope: Equatable {
    var uid: Int
    var fromName: String
    var fromEmail: String
    var to: String
    var subject: String
    var date: String
    var snippet: String
    var seen: Bool
    var answered: Bool
    var flagged: Bool
    var hasAttachment: Bool
}

enum MailTransportError: Error, Equatable {
    case notConnected
    case authFailed
    case connectionFailed(String)
    case unsupported(String)
}

/// What any mail backend must provide. Async throughout. (No AnyObject so the
/// real transport can be an actor.)
protocol MailTransport {
    func connect(_ config: MailServerConfig, password: String) async throws
    func listFolders() async throws -> [RemoteFolder]
    func fetchEnvelopes(mailbox: String, limit: Int) async throws -> [RemoteEnvelope]
    func fetchBody(mailbox: String, uid: Int) async throws -> String
    func disconnect() async
}

// MARK: - Envelope → local model mapping

enum MailMapper {
    /// Deterministic, stable thread id for a synced message.
    static func threadID(account: Account, mailbox: String, uid: Int) -> String {
        "\(account.id)::\(mailbox)::\(uid)"
    }

    /// Map a server envelope + fetched body into a local thread (one message per
    /// thread for now; real conversation grouping by References comes later).
    static func thread(from env: RemoteEnvelope, body: String,
                       account: Account, mailbox: String) -> MailThread {
        let id = threadID(account: account, mailbox: mailbox, uid: env.uid)
        let sender = env.fromName.isEmpty ? env.fromEmail : env.fromName
        let snippet = env.snippet.isEmpty ? String(body.prefix(140)) : env.snippet
        return MailThread(
            id: id,
            senderName: sender,
            subject: env.subject,
            snippet: snippet,
            date: env.date,
            unread: !env.seen,
            replied: env.answered,
            starred: env.flagged,
            hasAttachment: env.hasAttachment,
            messageCount: 1,
            messages: [
                Message(id: "\(id)::msg", fromName: sender, fromEmail: env.fromEmail,
                        to: env.to, date: env.date, body: body)
            ]
        )
    }
}
