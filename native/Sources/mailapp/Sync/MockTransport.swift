import Foundation

// A canned transport used for offline demos and tests. It exercises the entire
// sync → store → UI pipeline without a network or real credentials, so Step 2's
// logic is fully verifiable before the real swift-nio-imap client is wired in.
final class MockTransport: MailTransport {
    private var connected = false

    // Deterministic fixtures (uid-keyed).
    private let envelopes: [RemoteEnvelope] = [
        RemoteEnvelope(uid: 101, fromName: "CI Bot", fromEmail: "ci@build.example.com",
                       to: "lucas@design-space.studio", subject: "Build #482 passed",
                       date: "8 Jul", snippet: "All 21 checks green on main…",
                       seen: false, answered: false, flagged: false, hasAttachment: false),
        RemoteEnvelope(uid: 102, fromName: "Mara Oliveira", fromEmail: "mara@studio.example",
                       to: "lucas@design-space.studio", subject: "Contract — final draft",
                       date: "7 Jul", snippet: "Attached the final version for your…",
                       seen: true, answered: false, flagged: true, hasAttachment: true)
    ]

    private let bodies: [Int: String] = [
        101: "All 21 checks green on main.\n\nBuild #482 finished in 3m 12s.\n\n— CI",
        102: """
        Hi Lucas,

        Attached the final version for your signature. Nothing changed since the
        last review except the start date on page 2.

        Best,
        Mara
        """
    ]

    func connect(_ config: MailServerConfig, password: String) async throws {
        guard !password.isEmpty else { throw MailTransportError.authFailed }
        connected = true
    }

    func listFolders() async throws -> [RemoteFolder] {
        guard connected else { throw MailTransportError.notConnected }
        return [
            RemoteFolder(name: "INBOX", role: .inbox),
            RemoteFolder(name: "Sent", role: .sent),
            RemoteFolder(name: "Archive", role: .archive)
        ]
    }

    func fetchEnvelopes(mailbox: String, limit: Int) async throws -> [RemoteEnvelope] {
        guard connected else { throw MailTransportError.notConnected }
        guard mailbox == "INBOX" else { return [] }
        return Array(envelopes.prefix(limit))
    }

    func fetchBody(mailbox: String, uid: Int) async throws -> String {
        guard connected else { throw MailTransportError.notConnected }
        return bodies[uid] ?? ""
    }

    func disconnect() async { connected = false }
}
