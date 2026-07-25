import Foundation
import SwiftMail

// Real IMAP transport backed by SwiftMail (BSD-2), which wraps swift-nio-imap and
// handles TLS, the command/response state machine, and MIME decoding. This adapter
// maps SwiftMail's types onto our library-independent MailTransport protocol.
//
// An actor so the single IMAPServer connection is accessed serially.
actor IMAPTransport: MailTransport {
    private var server: IMAPServer?

    func connect(_ config: MailServerConfig, password: String) async throws {
        let s = IMAPServer(host: config.imapHost, port: config.imapPort)
        try await s.connect()
        try await s.login(username: config.email, password: password)
        server = s
    }

    func listFolders() async throws -> [RemoteFolder] {
        guard let server else { throw MailTransportError.notConnected }
        let special = try await server.listSpecialUseMailboxes()
        var folders: [RemoteFolder] = []
        func add(_ mailbox: Mailbox.Info?, _ role: FolderRole) {
            if let mailbox { folders.append(RemoteFolder(name: mailbox.name, role: role)) }
        }
        add(special.inbox, .inbox)
        add(special.sent, .sent)
        add(special.drafts, .drafts)
        add(special.archive, .archive)
        add(special.trash, .trash)
        add(special.junk, .spam)
        return folders
    }

    func fetchEnvelopes(mailbox: String, limit: Int) async throws -> [RemoteEnvelope] {
        guard let server else { throw MailTransportError.notConnected }
        let selection = try await server.selectMailbox(mailbox)
        let count = selection.messageCount
        guard count > 0 else { return [] }

        let lo = max(1, count - limit + 1)
        let infos = try await server.fetchMessageInfos(
            sequenceRange: SequenceNumber(lo)...SequenceNumber(count))

        // Newest first.
        return infos.reversed().map { info in
            let (name, email) = IMAPMapping.parseAddress(info.from)
            return RemoteEnvelope(
                uid: info.uid.map { Int($0.value) } ?? Int(info.sequenceNumber.value),
                fromName: name,
                fromEmail: email,
                to: info.to.first ?? "",
                subject: info.subject ?? "(no subject)",
                date: IMAPMapping.shortDate(info.date, now: Date()),
                snippet: "",
                seen: info.flags.contains(.seen),
                answered: info.flags.contains(.answered),
                flagged: info.flags.contains(.flagged),
                hasAttachment: info.parts.count > 1
            )
        }
    }

    func fetchBody(mailbox: String, uid: Int) async throws -> String {
        guard let server else { throw MailTransportError.notConnected }
        _ = try await server.selectMailbox(mailbox)
        guard let set = MessageIdentifierSet<UID>(string: "\(uid)") else { return "" }
        for try await message in server.fetchMessages(using: set) {
            if let text = message.textBody, !text.isEmpty { return text }
            if let html = message.htmlBody { return IMAPMapping.plainText(fromHTML: html) }
            return ""
        }
        return ""
    }

    func disconnect() async {
        try? await server?.disconnect()
        server = nil
    }
}
