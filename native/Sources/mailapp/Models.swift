import Foundation

// UI-facing value models. Backed by GRDB rows in the store (see Store/MailStore.swift)
// and mapped to/from these. IDs are stable strings so selection survives reloads.

struct Account: Identifiable, Hashable {
    var id: String
    var email: String
}

enum FolderRole: String, Codable, Hashable {
    case inbox, sent, drafts, archive, spam, trash, starred, custom
}

struct MailFolder: Identifiable, Hashable {
    var id: String
    var role: FolderRole
    var name: String
    var unread: Int = 0
}

struct Message: Identifiable, Hashable {
    var id: String
    var fromName: String
    var fromEmail: String
    var to: String
    var date: String
    var body: String
}

struct MailThread: Identifiable, Hashable {
    var id: String
    var senderName: String
    var subject: String
    var snippet: String
    var date: String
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
