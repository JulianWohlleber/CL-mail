import Foundation

// A message to send, independent of SMTP library (like RemoteEnvelope for reads).
struct OutgoingMessage: Equatable {
    var from: String
    var to: [String]
    var cc: [String] = []
    var subject: String
    var body: String
    var inReplyTo: String? = nil
    var references: [String] = []
}

protocol MailSender {
    func send(_ message: OutgoingMessage, config: MailServerConfig, password: String) async throws
}

// Pure construction of reply/forward drafts from a thread — the testable core
// (subject prefixing, recipient selection, quoting). No SMTP dependency.
enum Composer {
    static func replySubject(_ subject: String) -> String {
        subject.range(of: "^re:\\s*", options: [.regularExpression, .caseInsensitive]) != nil
            ? subject : "Re: \(subject)"
    }

    static func forwardSubject(_ subject: String) -> String {
        subject.range(of: "^(fwd?|fw):\\s*", options: [.regularExpression, .caseInsensitive]) != nil
            ? subject : "Fwd: \(subject)"
    }

    static func quote(_ message: Message) -> String {
        let attribution = "On \(message.date), \(message.fromName) wrote:"
        let quoted = message.body
            .split(separator: "\n", omittingEmptySubsequences: false)
            .map { "> \($0)" }
            .joined(separator: "\n")
        return "\(attribution)\n\(quoted)"
    }

    static func reply(to thread: MailThread, from: String, all: Bool) -> OutgoingMessage {
        let last = thread.messages.last
        var recipients: [String] = []
        if let sender = last?.fromEmail, !sender.isEmpty { recipients.append(sender) }
        if all, let to = last?.to, !to.isEmpty { recipients.append(to) }
        recipients = dedupe(recipients.filter { $0.caseInsensitiveCompare(from) != .orderedSame })

        return OutgoingMessage(
            from: from,
            to: recipients,
            subject: replySubject(thread.subject),
            body: "\n\n" + (last.map(quote) ?? "")
        )
    }

    static func forward(_ thread: MailThread, from: String) -> OutgoingMessage {
        let last = thread.messages.last
        let header = """
        ---------- Forwarded message ----------
        From: \(last?.fromName ?? "") <\(last?.fromEmail ?? "")>
        Subject: \(thread.subject)
        Date: \(last?.date ?? "")

        """
        return OutgoingMessage(
            from: from,
            to: [],
            subject: forwardSubject(thread.subject),
            body: "\n\n" + header + (last?.body ?? "")
        )
    }

    private static func dedupe(_ xs: [String]) -> [String] {
        var seen = Set<String>(); var out: [String] = []
        for x in xs where seen.insert(x.lowercased()).inserted { out.append(x) }
        return out
    }
}
