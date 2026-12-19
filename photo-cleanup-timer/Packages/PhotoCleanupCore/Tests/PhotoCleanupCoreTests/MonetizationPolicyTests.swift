import XCTest
@testable import PhotoCleanupCore

final class MonetizationPolicyTests: XCTestCase {
    func testEverythingIsFreeWhileMonetizationIsOff() {
        let policy = MonetizationPolicy(isEnabled: false, freeSessionCount: 3)
        XCTAssertEqual(policy.access(isSubscribed: false, sessionsCompleted: 500), .unlimited)
    }

    func testFreeSessionsCountDownThenRequireASubscription() {
        let policy = MonetizationPolicy(isEnabled: true, freeSessionCount: 3)
        XCTAssertEqual(policy.access(isSubscribed: false, sessionsCompleted: 0), .freeSessions(remaining: 3))
        XCTAssertEqual(policy.access(isSubscribed: false, sessionsCompleted: 2), .freeSessions(remaining: 1))
        XCTAssertEqual(policy.access(isSubscribed: false, sessionsCompleted: 3), .subscriptionRequired)
        XCTAssertEqual(policy.access(isSubscribed: false, sessionsCompleted: 10), .subscriptionRequired)
        XCTAssertFalse(SessionAccess.subscriptionRequired.canStartSession)
        XCTAssertTrue(SessionAccess.freeSessions(remaining: 1).canStartSession)
    }

    func testSubscribersAreUnlimited() {
        let policy = MonetizationPolicy(isEnabled: true, freeSessionCount: 3)
        XCTAssertEqual(policy.access(isSubscribed: true, sessionsCompleted: 99), .unlimited)
        XCTAssertTrue(SessionAccess.unlimited.canStartSession)
    }

    func testNoFreeSessionsMeansAHardPaywall() {
        let policy = MonetizationPolicy(isEnabled: true, freeSessionCount: -2)
        XCTAssertEqual(policy.freeSessionCount, 0)
        XCTAssertEqual(policy.access(isSubscribed: false, sessionsCompleted: 0), .subscriptionRequired)
    }
}
