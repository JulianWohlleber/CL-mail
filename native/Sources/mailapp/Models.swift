import Foundation

// Plain value models for the scaffold. In the full build these are backed by
// GRDB (SQLite + FTS5) and populated by the IMAP sync engine (MailCore2).

struct Account: Identifiable, Hashable {
    let id = UUID()
    let email: String
}

enum FolderRole: Hashable {
    case inbox, sent, drafts, archive, spam, trash, starred, custom
}

struct MailFolder: Identifiable, Hashable {
    let id = UUID()
    let role: FolderRole
    let name: String
    var unread: Int = 0
}

struct Message: Identifiable, Hashable {
    let id = UUID()
    let fromName: String
    let fromEmail: String
    let to: String
    let date: String
    let body: String
}

struct MailThread: Identifiable, Hashable {
    let id = UUID()
    let senderName: String
    let subject: String
    let snippet: String
    let date: String
    var unread: Bool = false
    var replied: Bool = false
    var starred: Bool = false
    var hasAttachment: Bool = false
    var messageCount: Int = 1
    var messages: [Message] = []
}

// The exact Unicode glyphs from the Electron app's FOLDER_ICONS
// (src/shared/constants.ts) — typographic marks, not an icon set, which is
// what gives the sidebar its iA Writer character.
enum FolderGlyph {
    static func of(_ role: FolderRole) -> String {
        switch role {
        case .inbox:   return "↓"
        case .sent:    return "↑"
        case .drafts:  return "✎"
        case .archive: return "▣"
        case .spam:    return "⚠"
        case .trash:   return "✕"
        case .starred: return "★"
        case .custom:  return "▸"
        }
    }
    static let allInboxes = "∀"   // U+2200
    static let account    = "✉"   // U+2709
    static let settings   = "⚙"   // U+2699
}
