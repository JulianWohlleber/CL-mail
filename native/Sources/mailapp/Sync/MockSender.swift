import Foundation

// Records sent messages instead of hitting the network, so the compose → send
// pipeline is testable offline.
actor MockSender: MailSender {
    private(set) var sent: [OutgoingMessage] = []

    func send(_ message: OutgoingMessage, config: MailServerConfig, password: String) async throws {
        guard !password.isEmpty else { throw MailTransportError.authFailed }
        sent.append(message)
    }
}
