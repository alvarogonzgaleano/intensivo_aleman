import XCTest
@testable import FlashcardCore

final class StudyQueueTests: XCTestCase {
    /// Ejemplo de fallos del usuario:
    /// [a, b, c, d] (fallo a) → [_, b, a, c, d] (fallo b) → [_, _, a, b, c, d]
    func testMissExample() {
        var q = StudyQueue(wordIDs: ["a", "b", "c", "d"])
        q.answer(correct: false)
        XCTAssertEqual(q.order, ["b", "a", "c", "d"])
        q.answer(correct: false)
        XCTAssertEqual(q.order, ["a", "b", "c", "d"])
        XCTAssertEqual(q.streak(of: "a"), 0)
        XCTAssertEqual(q.streak(of: "b"), 0)
    }

    /// Ejemplo de aciertos del usuario (con más palabras nuevas detrás de `e`).
    func testHitExample() {
        var q = StudyQueue(wordIDs: ["a", "b", "c", "d", "e", "f", "g", "h", "i"])
        q.answer(correct: true)   // acierto a (i=1 → posición 4)
        XCTAssertEqual(Array(q.order.prefix(5)), ["b", "c", "d", "a", "e"])
        q.answer(correct: false)  // fallo b (posición 2)
        XCTAssertEqual(Array(q.order.prefix(5)), ["c", "b", "d", "a", "e"])
        q.answer(correct: true)   // acierto c
        XCTAssertEqual(Array(q.order.prefix(5)), ["b", "d", "a", "c", "e"])
        q.answer(correct: true)   // acierto b (tras su fallo, i=1)
        XCTAssertEqual(Array(q.order.prefix(5)), ["d", "a", "c", "b", "e"])
        q.answer(correct: true)   // acierto d
        XCTAssertEqual(Array(q.order.prefix(5)), ["a", "c", "b", "d", "e"])
        q.answer(correct: true)   // acierto a, segundo seguido: i=2 → posición 6
        XCTAssertEqual(q.streak(of: "a"), 2)
        XCTAssertEqual(q.order, ["c", "b", "d", "e", "f", "a", "g", "h", "i"])
    }

    func testHitPositionFormula() {
        XCTAssertEqual(StudyQueue.hitPosition(streak: 1), 4)
        XCTAssertEqual(StudyQueue.hitPosition(streak: 2), 6)
        XCTAssertEqual(StudyQueue.hitPosition(streak: 3), 10)
        XCTAssertEqual(StudyQueue.hitPosition(streak: 4), 18)
        XCTAssertEqual(StudyQueue.hitPosition(streak: 5), 34)
    }

    /// Tres aciertos seguidos: la palabra vuelve en las posiciones 4, 6 y 10 (2^i + 2).
    func testHitIntervalsGrowAsPowersOfTwo() {
        var q = StudyQueue(wordIDs: (0..<30).map(String.init))
        q.answer(correct: true)
        XCTAssertEqual(q.order.firstIndex(of: "0"), 3)
        while q.current != "0" { q.answer(correct: true) }
        q.answer(correct: true)
        XCTAssertEqual(q.order.firstIndex(of: "0"), 5)
        while q.current != "0" { q.answer(correct: true) }
        q.answer(correct: true)
        XCTAssertEqual(q.order.firstIndex(of: "0"), 9)
        XCTAssertEqual(q.streak(of: "0"), 3)
        XCTAssertEqual(StudyQueue.hitPosition(streak: 100), (1 << 30) + 2)   // sin desbordarse
    }

    func testMissResetsStreak() {
        var q = StudyQueue(wordIDs: (0..<20).map(String.init))
        q.answer(correct: true)          // "0": i=1, posición 4
        q.answer(correct: true); q.answer(correct: true); q.answer(correct: true)  // 1, 2, 3
        XCTAssertEqual(q.current, "0")
        q.answer(correct: true)          // i=2
        XCTAssertEqual(q.streak(of: "0"), 2)
        while q.current != "0" { q.answer(correct: true) }
        q.answer(correct: false)
        XCTAssertEqual(q.streak(of: "0"), 0)
        XCTAssertEqual(q.order[1], "0")
    }

    func testShortQueueAppendsAtEnd() {
        var q = StudyQueue(wordIDs: ["a", "b"])
        q.answer(correct: true)
        XCTAssertEqual(q.order, ["b", "a"])
        var single = StudyQueue(wordIDs: ["a"])
        single.answer(correct: false)
        XCTAssertEqual(single.order, ["a"])
    }

    func testDailyCounters() {
        let day = Date(timeIntervalSince1970: 1_800_000_000)
        var q = StudyQueue(wordIDs: ["a", "b", "c"])
        q.answer(correct: false, date: day)  // a nueva
        q.answer(correct: true, date: day)   // b nueva
        q.answer(correct: true, date: day)   // a repetida
        XCTAssertEqual(q.newWords(on: day), 2)
        XCTAssertEqual(q.answers(on: day), 3)
        XCTAssertEqual(q.startedCount, 2)
    }

    func testSyncKeepsStartedWordsAndAdoptsNewOrder() {
        var q = StudyQueue(wordIDs: ["a", "b", "c", "d"])
        q.answer(correct: true)                    // [b, c, d, a]
        q.sync(with: ["a", "x", "y", "b", "z"])    // c y d desaparecen; llegan x, y, z
        // Las palabras empezadas (a) mantienen su hueco; los huecos de nuevas se rellenan
        // en el orden del archivo.
        XCTAssertEqual(q.order, ["x", "a", "y", "b", "z"])
        XCTAssertEqual(q.streak(of: "a"), 1)
        XCTAssertEqual(Set(q.order).count, 5)
    }

    func testStoreRoundTrip() throws {
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent(UUID().uuidString).appendingPathComponent("progress.json")
        let store = ProgressStore(url: url)
        var q = StudyQueue(wordIDs: ["a", "b", "c"])
        q.answer(correct: true, date: Date(timeIntervalSince1970: 1_800_000_000))
        try store.save(q)
        XCTAssertEqual(store.load(), q)
        store.reset()
        XCTAssertNil(store.load())
    }
}
