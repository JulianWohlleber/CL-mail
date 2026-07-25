import XCTest

final class IMAPMappingTests: XCTestCase {

    private func utcCalendar() -> Calendar {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "UTC")!
        return cal
    }
    private func day(_ y: Int, _ m: Int, _ d: Int, _ cal: Calendar) -> Date {
        cal.date(from: DateComponents(year: y, month: m, day: d))!
    }

    func testParseAddressWithName() {
        let r = IMAPMapping.parseAddress("Alice Bergström <alice@example.com>")
        XCTAssertEqual(r.name, "Alice Bergström")
        XCTAssertEqual(r.email, "alice@example.com")
    }

    func testParseAddressQuotedNameWithComma() {
        let r = IMAPMapping.parseAddress("\"Weber, Jonas\" <jonas@x.com>")
        XCTAssertEqual(r.name, "Weber, Jonas")
        XCTAssertEqual(r.email, "jonas@x.com")
    }

    func testParseBareEmailUsesItForBoth() {
        let r = IMAPMapping.parseAddress("bob@x.com")
        XCTAssertEqual(r.name, "bob@x.com")
        XCTAssertEqual(r.email, "bob@x.com")
    }

    func testParseAngleOnlyFallsBackToEmailAsName() {
        let r = IMAPMapping.parseAddress("<solo@x.com>")
        XCTAssertEqual(r.name, "solo@x.com")
        XCTAssertEqual(r.email, "solo@x.com")
    }

    func testParseEmptyAndNil() {
        XCTAssertEqual(IMAPMapping.parseAddress(nil).email, "")
        XCTAssertEqual(IMAPMapping.parseAddress("   ").name, "")
    }

    func testShortDateSameYear() {
        let cal = utcCalendar()
        let s = IMAPMapping.shortDate(day(2026, 7, 6, cal), now: day(2026, 7, 25, cal), calendar: cal)
        XCTAssertEqual(s, "6 Jul")
    }

    func testShortDateOtherYear() {
        let cal = utcCalendar()
        let s = IMAPMapping.shortDate(day(2025, 3, 2, cal), now: day(2026, 7, 25, cal), calendar: cal)
        XCTAssertEqual(s, "Mar 2025")
    }

    func testShortDateNilIsEmpty() {
        XCTAssertEqual(IMAPMapping.shortDate(nil, now: Date()), "")
    }

    func testPlainTextFromHTML() {
        let out = IMAPMapping.plainText(fromHTML: "<p>Hi&nbsp;<b>there</b></p><script>var x=1;</script>")
        XCTAssertTrue(out.contains("Hi there"))
        XCTAssertFalse(out.contains("var x"))   // script stripped
        XCTAssertFalse(out.contains("<"))
    }
}
