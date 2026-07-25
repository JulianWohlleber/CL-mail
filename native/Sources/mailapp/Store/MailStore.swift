import Foundation
import GRDB

// MARK: - GRDB row records (flat, normalized)

struct AccountRecord: Codable, FetchableRecord, PersistableRecord {
    static let databaseTableName = "account"
    var id: String
    var email: String
    var sortOrder: Int
    // Server settings for real accounts (nil for the seeded demo account).
    var imapHost: String? = nil
    var imapPort: Int? = nil
    var smtpHost: String? = nil
    var smtpPort: Int? = nil
}

struct FolderRecord: Codable, FetchableRecord, PersistableRecord {
    static let databaseTableName = "folder"
    var id: String
    var role: String
    var name: String
    var unread: Int
    var sortOrder: Int
}

struct ThreadRecord: Codable, FetchableRecord, PersistableRecord {
    static let databaseTableName = "thread"
    var id: String
    var folderId: String
    var senderName: String
    var subject: String
    var snippet: String
    var date: String
    var unread: Bool
    var replied: Bool
    var starred: Bool
    var hasAttachment: Bool
    var messageCount: Int
    var sortOrder: Int
}

struct MessageRecord: Codable, FetchableRecord, PersistableRecord {
    static let databaseTableName = "message"
    var id: String
    var threadId: String
    var fromName: String
    var fromEmail: String
    var toField: String
    var date: String
    var body: String
    var sortOrder: Int
}

// MARK: - Store

/// The local mail database: SQLite (via GRDB) + FTS5 full-text search.
/// This is the single source of truth the UI reads from; the sync engine
/// (Step 2/3) writes into the same tables.
final class MailStore {
    let dbQueue: DatabaseQueue

    init(path: String) throws {
        dbQueue = try DatabaseQueue(path: path)
        try Self.migrator.migrate(dbQueue)
    }

    /// In-memory store for tests.
    static func inMemory() throws -> MailStore {
        let store = try MailStore(path: ":memory:")
        return store
    }

    /// Default on-disk location: Application Support/mail_/mail.sqlite
    static func makeDefault() throws -> MailStore {
        let fm = FileManager.default
        let dir = try fm.url(for: .applicationSupportDirectory, in: .userDomainMask,
                             appropriateFor: nil, create: true)
            .appendingPathComponent("mail_", isDirectory: true)
        try fm.createDirectory(at: dir, withIntermediateDirectories: true)
        return try MailStore(path: dir.appendingPathComponent("mail.sqlite").path)
    }

    // MARK: Schema

    private static var migrator: DatabaseMigrator {
        var m = DatabaseMigrator()
        m.registerMigration("v1") { db in
            try db.create(table: "account") { t in
                t.primaryKey("id", .text)
                t.column("email", .text).notNull()
                t.column("sortOrder", .integer).notNull()
            }
            try db.create(table: "folder") { t in
                t.primaryKey("id", .text)
                t.column("role", .text).notNull()
                t.column("name", .text).notNull()
                t.column("unread", .integer).notNull().defaults(to: 0)
                t.column("sortOrder", .integer).notNull()
            }
            try db.create(table: "thread") { t in
                t.primaryKey("id", .text)
                t.column("folderId", .text).notNull().indexed()
                t.column("senderName", .text).notNull()
                t.column("subject", .text).notNull()
                t.column("snippet", .text).notNull()
                t.column("date", .text).notNull()
                t.column("unread", .boolean).notNull().defaults(to: false)
                t.column("replied", .boolean).notNull().defaults(to: false)
                t.column("starred", .boolean).notNull().defaults(to: false)
                t.column("hasAttachment", .boolean).notNull().defaults(to: false)
                t.column("messageCount", .integer).notNull().defaults(to: 1)
                t.column("sortOrder", .integer).notNull()
            }
            try db.create(table: "message") { t in
                t.primaryKey("id", .text)
                t.column("threadId", .text).notNull().indexed()
                t.column("fromName", .text).notNull()
                t.column("fromEmail", .text).notNull()
                t.column("toField", .text).notNull()
                t.column("date", .text).notNull()
                t.column("body", .text).notNull()
                t.column("sortOrder", .integer).notNull()
            }
            // Full-text search over each thread's combined text.
            try db.create(virtualTable: "thread_fts", using: FTS5()) { t in
                t.column("threadId")
                t.column("text")
            }
        }
        m.registerMigration("v2-account-server-config") { db in
            try db.alter(table: "account") { t in
                t.add(column: "imapHost", .text)
                t.add(column: "imapPort", .integer)
                t.add(column: "smtpHost", .text)
                t.add(column: "smtpPort", .integer)
            }
        }
        return m
    }

    // MARK: Seeding

    /// Populate the DB from demo data on first run so the UI is identical.
    func seedIfEmpty(accounts: [Account], folders: [MailFolder], threads: [MailThread]) throws {
        try dbQueue.write { db in
            let count = try Int.fetchOne(db, sql: "SELECT COUNT(*) FROM folder") ?? 0
            guard count == 0 else { return }

            for (i, a) in accounts.enumerated() {
                try AccountRecord(id: a.id, email: a.email, sortOrder: i).insert(db)
            }
            for (i, f) in folders.enumerated() {
                try FolderRecord(id: f.id, role: f.role.rawValue, name: f.name,
                              unread: f.unread, sortOrder: i).insert(db)
            }
            for (i, t) in threads.enumerated() {
                try insertThread(db, t, folderId: FolderRole.inbox.rawValue, order: i)
            }
        }
    }

    /// Insert-or-update a thread + its messages + its FTS row (keyed on thread id).
    /// Used by seeding and by the sync engine. Idempotent: re-syncing the same UID
    /// replaces in place rather than duplicating.
    private func insertThread(_ db: Database, _ t: MailThread, folderId: String, order: Int) throws {
        try ThreadRecord(id: t.id, folderId: folderId, senderName: t.senderName,
                      subject: t.subject, snippet: t.snippet, date: t.date,
                      unread: t.unread, replied: t.replied, starred: t.starred,
                      hasAttachment: t.hasAttachment, messageCount: t.messageCount,
                      sortOrder: order).save(db)   // insert or update on primary key
        try db.execute(sql: "DELETE FROM message WHERE threadId = ?", arguments: [t.id])
        for (j, m) in t.messages.enumerated() {
            try MessageRecord(id: m.id, threadId: t.id, fromName: m.fromName,
                           fromEmail: m.fromEmail, toField: m.to, date: m.date,
                           body: m.body, sortOrder: j).insert(db)
        }
        try db.execute(sql: "DELETE FROM thread_fts WHERE threadId = ?", arguments: [t.id])
        let text = ([t.subject, t.senderName, t.snippet] + t.messages.map(\.body)).joined(separator: " ")
        try db.execute(sql: "INSERT INTO thread_fts (threadId, text) VALUES (?, ?)",
                       arguments: [t.id, text])
    }

    // MARK: Sync writes

    /// The folder id backing a role (e.g. .archive → "archive"), if it exists.
    func folderId(for role: FolderRole) throws -> String? {
        try dbQueue.read { db in
            try FolderRecord.filter(Column("role") == role.rawValue).fetchOne(db)?.id
        }
    }

    /// Upsert a batch of synced threads into a folder in one transaction.
    func upsert(threads: [MailThread], folderId: String) throws {
        try dbQueue.write { db in
            let base = try Int.fetchOne(db, sql: "SELECT COUNT(*) FROM thread WHERE folderId = ?",
                                        arguments: [folderId]) ?? 0
            for (i, t) in threads.enumerated() {
                try insertThread(db, t, folderId: folderId, order: base + i)
            }
        }
    }

    /// Ensure an account row exists (used when the user adds a real account),
    /// optionally with its IMAP/SMTP server settings.
    func upsertAccount(_ account: Account, config: MailServerConfig? = nil) throws {
        try dbQueue.write { db in
            let existing = try AccountRecord.fetchOne(db, key: account.id)
            let order = try existing?.sortOrder ?? AccountRecord.fetchCount(db)
            try AccountRecord(id: account.id, email: account.email, sortOrder: order,
                              imapHost: config?.imapHost, imapPort: config?.imapPort,
                              smtpHost: config?.smtpHost, smtpPort: config?.smtpPort).save(db)
        }
    }

    /// The stored server config for an account (nil for accounts without one).
    func config(for accountId: String) throws -> MailServerConfig? {
        try dbQueue.read { db in
            guard let a = try AccountRecord.fetchOne(db, key: accountId),
                  let imapHost = a.imapHost, let smtpHost = a.smtpHost else { return nil }
            return MailServerConfig(email: a.email, imapHost: imapHost,
                                    imapPort: a.imapPort ?? 993,
                                    smtpHost: smtpHost, smtpPort: a.smtpPort ?? 465)
        }
    }

    // MARK: Reads

    func accounts() throws -> [Account] {
        try dbQueue.read { db in
            try AccountRecord.order(Column("sortOrder")).fetchAll(db)
                .map { Account(id: $0.id, email: $0.email) }
        }
    }

    func folders() throws -> [MailFolder] {
        try dbQueue.read { db in
            try FolderRecord.order(Column("sortOrder")).fetchAll(db).map {
                MailFolder(id: $0.id, role: FolderRole(rawValue: $0.role) ?? .custom,
                           name: $0.name, unread: $0.unread)
            }
        }
    }

    /// Threads in the given folder role, optionally filtered by a prefix search.
    func threads(role: FolderRole, search: String = "") throws -> [MailThread] {
        try dbQueue.read { db in
            var ids: Set<String>?
            let trimmed = search.trimmingCharacters(in: .whitespaces)
            if !trimmed.isEmpty {
                ids = Set(try searchThreadIDs(db, trimmed))
                if ids!.isEmpty { return [] }
            }

            let rows: [ThreadRecord]
            if role == .starred {
                rows = try ThreadRecord.filter(Column("starred") == true)
                    .order(Column("sortOrder")).fetchAll(db)
            } else {
                let folderIds = try FolderRecord.filter(Column("role") == role.rawValue)
                    .fetchAll(db).map(\.id)
                rows = try ThreadRecord.filter(folderIds.contains(Column("folderId")))
                    .order(Column("sortOrder")).fetchAll(db)
            }

            return try rows
                .filter { ids?.contains($0.id) ?? true }
                .map { try assemble(db, $0) }
        }
    }

    private func assemble(_ db: Database, _ r: ThreadRecord) throws -> MailThread {
        let messages = try MessageRecord.filter(Column("threadId") == r.id)
            .order(Column("sortOrder")).fetchAll(db)
            .map { Message(id: $0.id, fromName: $0.fromName, fromEmail: $0.fromEmail,
                           to: $0.toField, date: $0.date, body: $0.body) }
        return MailThread(id: r.id, senderName: r.senderName, subject: r.subject,
                          snippet: r.snippet, date: r.date, unread: r.unread,
                          replied: r.replied, starred: r.starred,
                          hasAttachment: r.hasAttachment, messageCount: r.messageCount,
                          messages: messages)
    }

    /// FTS5 prefix search (each token matched as a prefix, all required) — mirrors
    /// the Electron app's `term*` behavior.
    private func searchThreadIDs(_ db: Database, _ query: String) throws -> [String] {
        let tokens = query.lowercased()
            .components(separatedBy: CharacterSet.alphanumerics.inverted)
            .filter { !$0.isEmpty }
        guard !tokens.isEmpty else { return [] }
        let pattern = tokens.map { "\($0)*" }.joined(separator: " ")
        return try String.fetchAll(db,
            sql: "SELECT threadId FROM thread_fts WHERE text MATCH ?", arguments: [pattern])
    }

    func unreadCount(role: FolderRole) throws -> Int {
        try dbQueue.read { db in
            if role == .starred {
                return try ThreadRecord.filter(Column("starred") == true && Column("unread") == true)
                    .fetchCount(db)
            }
            let folderIds = try FolderRecord.filter(Column("role") == role.rawValue)
                .fetchAll(db).map(\.id)
            return try ThreadRecord.filter(folderIds.contains(Column("folderId")) && Column("unread") == true)
                .fetchCount(db)
        }
    }

    // MARK: Mutations

    func setUnread(_ threadId: String, _ unread: Bool) throws {
        try dbQueue.write { db in
            try db.execute(sql: "UPDATE thread SET unread = ? WHERE id = ?",
                           arguments: [unread, threadId])
        }
    }

    func setStarred(_ threadId: String, _ starred: Bool) throws {
        try dbQueue.write { db in
            try db.execute(sql: "UPDATE thread SET starred = ? WHERE id = ?",
                           arguments: [starred, threadId])
        }
    }

    /// Move a thread to the first folder with the given role (archive/trash/…).
    func move(_ threadId: String, toRole role: FolderRole) throws {
        try dbQueue.write { db in
            guard let dest = try FolderRecord.filter(Column("role") == role.rawValue).fetchOne(db) else { return }
            try db.execute(sql: "UPDATE thread SET folderId = ? WHERE id = ?",
                           arguments: [dest.id, threadId])
        }
    }
}
