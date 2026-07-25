import XCTest

final class SyncServiceTests: XCTestCase {

    private let config = MailServerConfig(email: "lucas@design-space.studio",
                                          imapHost: "mock", smtpHost: "mock")

    private func seededStore() throws -> MailStore {
        let store = try MailStore.inMemory()
        try store.seedIfEmpty(accounts: MockData.accounts,
                              folders: MockData.folders,
                              threads: MockData.threads)
        return store
    }

    func testMockSyncWritesInboxMessages() async throws {
        let store = try seededStore()
        let before = try store.threads(role: .inbox).count
        let svc = SyncService(store: store, transport: MockTransport())

        let written = try await svc.sync(account: MockData.accounts[0],
                                         config: config, password: "demo")
        XCTAssertEqual(written, 2)

        let after = try store.threads(role: .inbox)
        XCTAssertEqual(after.count, before + 2)
        XCTAssertTrue(after.contains { $0.subject == "Build #482 passed" })
    }

    func testSyncMapsFlagsAndBody() async throws {
        let store = try seededStore()
        try await SyncService(store: store, transport: MockTransport())
            .sync(account: MockData.accounts[0], config: config, password: "demo")

        let mara = try XCTUnwrap(try store.threads(role: .inbox).first { $0.subject.contains("Contract") })
        XCTAssertTrue(mara.starred)          // \Flagged
        XCTAssertFalse(mara.unread)          // \Seen
        XCTAssertTrue(mara.hasAttachment)
        XCTAssertTrue(mara.messages.first?.body.contains("final version") ?? false)

        let ci = try XCTUnwrap(try store.threads(role: .inbox).first { $0.senderName == "CI Bot" })
        XCTAssertTrue(ci.unread)             // not \Seen
        XCTAssertTrue(ci.messages.first?.body.contains("21 checks") ?? false)
    }

    func testSyncIsIdempotent() async throws {
        let store = try seededStore()
        let svc = SyncService(store: store, transport: MockTransport())
        try await svc.sync(account: MockData.accounts[0], config: config, password: "demo")
        let firstCount = try store.threads(role: .inbox).count
        try await svc.sync(account: MockData.accounts[0], config: config, password: "demo")
        let secondCount = try store.threads(role: .inbox).count
        XCTAssertEqual(firstCount, secondCount, "re-syncing the same UIDs must not duplicate")
    }

    func testSyncedMessageIsFullTextSearchable() async throws {
        let store = try seededStore()
        try await SyncService(store: store, transport: MockTransport())
            .sync(account: MockData.accounts[0], config: config, password: "demo")
        // "contract" is only in a synced message → proves sync updated the FTS index.
        XCTAssertEqual(try store.threads(role: .inbox, search: "contract").map(\.subject),
                       ["Contract — final draft"])
    }

    func testEmptyPasswordFailsAuth() async throws {
        let store = try seededStore()
        let svc = SyncService(store: store, transport: MockTransport())
        do {
            _ = try await svc.sync(account: MockData.accounts[0], config: config, password: "")
            XCTFail("expected auth failure")
        } catch {
            XCTAssertEqual(error as? MailTransportError, .authFailed)
        }
    }

    func testMapperBuildsStableThreadID() {
        let a = Account(id: "acc-1", email: "x@y.z")
        let id1 = MailMapper.threadID(account: a, mailbox: "INBOX", uid: 42)
        let id2 = MailMapper.threadID(account: a, mailbox: "INBOX", uid: 42)
        XCTAssertEqual(id1, id2)
        XCTAssertEqual(id1, "acc-1::INBOX::42")
    }
}
