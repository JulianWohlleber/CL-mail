import XCTest

final class ComposerTests: XCTestCase {

    private func thread(subject: String, from: String, to: String, body: String,
                        date: String = "6 Jul") -> MailThread {
        MailThread(id: "t", senderName: from, subject: subject, snippet: "", date: date,
                   messages: [Message(id: "m", fromName: from, fromEmail: from,
                                      to: to, date: date, body: body)])
    }

    func testReplySubjectPrefixing() {
        XCTAssertEqual(Composer.replySubject("Hello"), "Re: Hello")
        XCTAssertEqual(Composer.replySubject("Re: Hello"), "Re: Hello")       // no double
        XCTAssertEqual(Composer.replySubject("RE: Hello"), "RE: Hello")       // case-insensitive
    }

    func testForwardSubjectPrefixing() {
        XCTAssertEqual(Composer.forwardSubject("Hello"), "Fwd: Hello")
        XCTAssertEqual(Composer.forwardSubject("Fwd: Hello"), "Fwd: Hello")
        XCTAssertEqual(Composer.forwardSubject("FW: Hello"), "FW: Hello")
    }

    func testReplyGoesToSender() {
        let t = thread(subject: "Q3", from: "alice@example.com", to: "me@x.com", body: "Hi")
        let msg = Composer.reply(to: t, from: "me@x.com", all: false)
        XCTAssertEqual(msg.to, ["alice@example.com"])
        XCTAssertEqual(msg.subject, "Re: Q3")
        XCTAssertTrue(msg.body.contains("> Hi"))                 // quoted original
        XCTAssertTrue(msg.body.contains("alice@example.com wrote:"))
    }

    func testReplyAllAddsOtherRecipientsButNotSelf() {
        let t = thread(subject: "Q3", from: "alice@example.com", to: "team@x.com", body: "Hi")
        let msg = Composer.reply(to: t, from: "me@x.com", all: true)
        XCTAssertTrue(msg.to.contains("alice@example.com"))
        XCTAssertTrue(msg.to.contains("team@x.com"))
        XCTAssertFalse(msg.to.contains("me@x.com"))             // never reply to self
    }

    func testForwardHasNoRecipientAndQuotesOriginal() {
        let t = thread(subject: "Q3", from: "alice@example.com", to: "me@x.com", body: "Original body")
        let msg = Composer.forward(t, from: "me@x.com")
        XCTAssertTrue(msg.to.isEmpty)
        XCTAssertEqual(msg.subject, "Fwd: Q3")
        XCTAssertTrue(msg.body.contains("Forwarded message"))
        XCTAssertTrue(msg.body.contains("Original body"))
    }

    func testSendViaMockSenderRecordsMessage() async throws {
        let sender = MockSender()
        let cfg = MailServerConfig(email: "me@x.com", imapHost: "h", smtpHost: "h")
        let msg = OutgoingMessage(from: "me@x.com", to: ["a@b.com"], subject: "Hi", body: "Body")
        try await sender.send(msg, config: cfg, password: "pw")
        let sent = await sender.sent
        XCTAssertEqual(sent.count, 1)
        XCTAssertEqual(sent.first?.to, ["a@b.com"])
        XCTAssertEqual(sent.first?.subject, "Hi")
    }

    func testSendFailsWithEmptyPassword() async {
        let sender = MockSender()
        let cfg = MailServerConfig(email: "me@x.com", imapHost: "h", smtpHost: "h")
        let msg = OutgoingMessage(from: "me@x.com", to: ["a@b.com"], subject: "Hi", body: "B")
        do {
            try await sender.send(msg, config: cfg, password: "")
            XCTFail("expected auth failure")
        } catch {
            XCTAssertEqual(error as? MailTransportError, .authFailed)
        }
    }
}
