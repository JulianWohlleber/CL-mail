import XCTest

final class MailStoreTests: XCTestCase {

    private func seededStore() throws -> MailStore {
        let store = try MailStore.inMemory()
        try store.seedIfEmpty(accounts: MockData.accounts,
                              folders: MockData.folders,
                              threads: MockData.threads)
        return store
    }

    func testSeedPopulatesAccountsAndFolders() throws {
        let store = try seededStore()
        XCTAssertEqual(try store.accounts().count, 4)
        XCTAssertEqual(try store.folders().count, 7)
        XCTAssertEqual(try store.folders().first?.role, .inbox)
    }

    func testSeedIsIdempotent() throws {
        let store = try seededStore()
        // Second seed must be a no-op (guarded on empty).
        try store.seedIfEmpty(accounts: MockData.accounts,
                              folders: MockData.folders,
                              threads: MockData.threads)
        XCTAssertEqual(try store.threads(role: .inbox).count, 5)
    }

    func testInboxThreadsAndMessagesLoad() throws {
        let store = try seededStore()
        let threads = try store.threads(role: .inbox)
        XCTAssertEqual(threads.count, 5)
        let alice = try XCTUnwrap(threads.first { $0.senderName == "Alice Bergström" })
        XCTAssertTrue(alice.hasAttachment)
        XCTAssertTrue(alice.unread)
        XCTAssertEqual(alice.messages.count, 1)
        XCTAssertTrue(alice.messages.first?.body.contains("v2 pass") ?? false)
    }

    func testInboxUnreadCount() throws {
        let store = try seededStore()
        XCTAssertEqual(try store.unreadCount(role: .inbox), 2)   // Alice + Product Team
    }

    func testMarkReadUpdatesCount() throws {
        let store = try seededStore()
        try store.setUnread("t-1", false)
        XCTAssertEqual(try store.unreadCount(role: .inbox), 1)
        let alice = try XCTUnwrap(try store.threads(role: .inbox).first { $0.id == "t-1" })
        XCTAssertFalse(alice.unread)
    }

    func testToggleStarAndStarredFolder() throws {
        let store = try seededStore()
        // Seed has exactly one starred thread (Sofia, t-3).
        XCTAssertEqual(try store.threads(role: .starred).count, 1)
        try store.setStarred("t-1", true)
        XCTAssertEqual(try store.threads(role: .starred).count, 2)
        try store.setStarred("t-3", false)
        XCTAssertEqual(try store.threads(role: .starred).map(\.id), ["t-1"])
    }

    func testArchiveMovesThreadOutOfInbox() throws {
        let store = try seededStore()
        try store.move("t-1", toRole: .archive)
        XCTAssertEqual(try store.threads(role: .inbox).count, 4)
        XCTAssertEqual(try store.threads(role: .archive).map(\.id), ["t-1"])
        XCTAssertFalse(try store.threads(role: .inbox).contains { $0.id == "t-1" })
    }

    func testFTSPrefixSearch() throws {
        let store = try seededStore()
        // "priv" should prefix-match "Privacy Policy" (Product Team thread).
        let priv = try store.threads(role: .inbox, search: "priv")
        XCTAssertEqual(priv.map(\.id), ["t-4"])
        // Search by sender.
        let alice = try store.threads(role: .inbox, search: "alice")
        XCTAssertEqual(alice.map(\.id), ["t-1"])
        // Multi-token requires all prefixes.
        XCTAssertEqual(try store.threads(role: .inbox, search: "privacy policy").map(\.id), ["t-4"])
        // Body text is indexed too.
        XCTAssertEqual(try store.threads(role: .inbox, search: "nudge").count, 1)
        // No match → empty.
        XCTAssertTrue(try store.threads(role: .inbox, search: "zznomatch").isEmpty)
    }

    func testSearchIsScopedToFolder() throws {
        let store = try seededStore()
        try store.move("t-4", toRole: .archive)   // Privacy Policy → Archive
        XCTAssertTrue(try store.threads(role: .inbox, search: "privacy").isEmpty)
        XCTAssertEqual(try store.threads(role: .archive, search: "privacy").map(\.id), ["t-4"])
    }
}
