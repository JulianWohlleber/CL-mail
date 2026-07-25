import Foundation

// Pure, dependency-free helpers used by IMAPTransport to turn raw IMAP header
// strings into display values. Kept separate (Foundation only) so the parsing —
// where the bugs live — is unit-tested without linking SwiftMail.
enum IMAPMapping {

    /// Split an RFC-5322 address string ("Alice B <alice@x.com>", or a bare
    /// address) into a display name and email.
    static func parseAddress(_ raw: String?) -> (name: String, email: String) {
        guard let raw = raw?.trimmingCharacters(in: .whitespaces), !raw.isEmpty else {
            return ("", "")
        }
        if let lt = raw.lastIndex(of: "<"),
           let gt = raw[raw.index(after: lt)...].firstIndex(of: ">") {
            let email = String(raw[raw.index(after: lt)..<gt]).trimmingCharacters(in: .whitespaces)
            let name = String(raw[..<lt])
                .trimmingCharacters(in: .whitespaces)
                .trimmingCharacters(in: CharacterSet(charactersIn: "\""))
            return (name.isEmpty ? email : name, email)
        }
        return (raw, raw.contains("@") ? raw : "")
    }

    /// Short relative date matching the UI style: "6 Jul" in the current year,
    /// "Jul 2025" otherwise. `now` is injected so it's deterministically testable.
    static func shortDate(_ date: Date?, now: Date, calendar: Calendar = .current) -> String {
        guard let date = date else { return "" }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.calendar = calendar
        f.timeZone = calendar.timeZone
        f.dateFormat = calendar.component(.year, from: date) == calendar.component(.year, from: now)
            ? "d MMM" : "MMM yyyy"
        return f.string(from: date)
    }

    /// Crude HTML→text fallback for messages that only ship an HTML body.
    static func plainText(fromHTML html: String) -> String {
        var s = html.replacingOccurrences(of: "(?s)<(script|style)[^>]*>.*?</\\1>", with: " ",
                                          options: .regularExpression)
        s = s.replacingOccurrences(of: "<[^>]+>", with: " ", options: .regularExpression)
        let entities = ["&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": "\"", "&#39;": "'"]
        for (k, v) in entities { s = s.replacingOccurrences(of: k, with: v) }
        return s.replacingOccurrences(of: "[ \\t]*\\n[ \\t\\n]*", with: "\n", options: .regularExpression)
            .replacingOccurrences(of: "[ \\t]{2,}", with: " ", options: .regularExpression)
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
