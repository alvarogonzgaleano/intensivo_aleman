import XCTest
@testable import FlashcardCore

/// Generador determinista para los tests.
struct SeededRNG: RandomNumberGenerator {
    var state: UInt64
    mutating func next() -> UInt64 {
        state &+= 0x9E3779B97F4A7C15
        var z = state
        z = (z ^ (z >> 30)) &* 0xBF58476D1CE4E5B9
        z = (z ^ (z >> 27)) &* 0x94D049BB133111EB
        return z ^ (z >> 31)
    }
}

final class CardTests: XCTestCase {
    let json = """
    {"version": 1, "words": [
     {"id": "haus", "word": "Haus", "article": "das", "plural": "Häuser", "pos": "noun",
      "definition_en": "house", "emoji": "🏠", "sentence_de": "Unser Haus hat einen Garten.",
      "highlight": "Haus", "translations_en": ["Our house has a garden."], "root": "haus", "theme": "Casa"},
     {"id": "haushalt", "word": "Haushalt", "article": "der", "definition_en": "household",
      "sentence_de": "Im Haushalt hilft er nie.", "highlight": ["Haushalt"],
      "translations_en": ["He never helps with the housework."], "root": "haus"},
     {"id": "zuhause", "word": "zu Hause", "definition_en": "at home",
      "sentence_de": "Ich bleibe heute daheim.", "highlight": ["daheim"],
      "translations_en": ["I'm staying home today."], "root": "haus"},
     {"id": "anrufen", "word": "anrufen", "definition_en": "to call",
      "sentence_de": "Ich rufe dich morgen an.", "highlight": ["rufe", "an"],
      "translations_en": ["I'll call you tomorrow."], "root": "ruf"},
     {"id": "schlafen", "word": "schlafen", "definition_en": "to sleep",
      "sentence_de": "Das Baby schläft schon.", "highlight": ["schläft"], "translations_en": "The baby is asleep."},
     {"word": "Zug", "definition_en": "train", "sentence_de": "Der Zug ist pünktlich.", "translations_en": ["The train is on time."]},
     {"id": "zug", "word": "Zug", "definition_en": "train (dup)", "sentence_de": "Wo hält der Zug?"},
     {"id": "fahren", "word": "fahren", "definition_en": "to drive", "sentence_de": "Wir fahren nach Hause.",
      "highlight": ["fahren"], "root": "fahr"}
    ]}
    """

    func deck() throws -> [Word] { try DeckLoader.decode(Data(json.utf8)) }

    func testDecodingIsTolerant() throws {
        let words = try deck()
        XCTAssertEqual(words.count, 8)
        XCTAssertEqual(words[0].highlight, ["Haus"])                 // texto → lista
        XCTAssertEqual(words[4].translationsEn, ["The baby is asleep."])
        XCTAssertEqual(words[5].id, "zug")                            // id por defecto
        XCTAssertEqual(words[6].id, "zug_2")                          // id duplicado
        XCTAssertEqual(words[0].displayWord, "das Haus")
    }

    func testHighlightSeparableVerb() throws {
        let w = try deck()[3]
        let parts = w.highlightRanges(in: w.sentenceDe).map { String(w.sentenceDe[$0]) }
        XCTAssertEqual(parts, ["rufe", "an"])
    }

    func testHighlightInflectedForm() throws {
        let w = try deck()[4]
        XCTAssertEqual(w.highlightRanges(in: w.sentenceDe).map { String(w.sentenceDe[$0]) }, ["schläft"])
    }

    func testCardHasCorrectSentenceAndValidDistractors() throws {
        let words = try deck()
        for seed in 0..<50 {
            var rng = SeededRNG(state: UInt64(seed))
            let haus = words[0]
            let card = CardBuilder.makeCard(for: haus, in: words, index: 0, using: &rng)
            XCTAssertEqual(card.options.count, 3)
            XCTAssertEqual(card.options[card.correctIndex], haus.sentenceDe)
            XCTAssertEqual(Set(card.options).count, 3)
            for (i, s) in card.options.enumerated() where i != card.correctIndex {
                XCTAssertFalse(haus.appears(in: s), s)               // no contiene X
                XCTAssertNotEqual(s, words[1].sentenceDe)            // misma raíz
                XCTAssertNotEqual(s, words[2].sentenceDe)            // misma raíz
                XCTAssertNotEqual(s, words[7].sentenceDe)            // "nach Hause" contiene "Haus"
            }
        }
    }

    func testShortWordsMatchWholeWordsOnly() {
        let der = Word(id: "der", word: "der", definitionEn: "the", sentenceDe: "Der Hund schläft.", highlight: ["Der"])
        XCTAssertTrue(der.appears(in: "Wo ist der Bahnhof?"))
        XCTAssertFalse(der.appears(in: "Wir sind wieder zu Hause."))   // "wieder", "oder"…
        let es = Word(id: "es", word: "es", definitionEn: "it", sentenceDe: "Es regnet.")
        XCTAssertFalse(es.appears(in: "Das Essen ist gut."))
        XCTAssertTrue(es.appears(in: "Ist es kalt?"))
    }

    func testCorrectAnswerPositionVaries() throws {
        let words = try deck()
        var positions = Set<Int>()
        for seed in 0..<50 {
            var rng = SeededRNG(state: UInt64(seed))
            positions.insert(CardBuilder.makeCard(for: words[3], in: words, index: 3, using: &rng).correctIndex)
        }
        XCTAssertEqual(positions, [0, 1, 2])
    }

    func testBundledSampleDeckIsValid() throws {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("IntensivoAleman/Resources/words.json")
        let words = try DeckLoader.decode(Data(contentsOf: url))
        XCTAssertGreaterThan(words.count, 1000)
        for w in words {
            XCTAssertEqual(w.highlightRanges(in: w.sentenceDe).count, w.highlightForms.count,
                           "\(w.id): highlight no encontrado en la frase")
            XCTAssertFalse(w.translationsEn.isEmpty, w.id)
            var rng = SeededRNG(state: 1)
            let card = CardBuilder.makeCard(for: w, in: words, index: words.firstIndex(of: w), using: &rng)
            XCTAssertEqual(card.options.count, 3, w.id)
        }
    }

    func testUsageInfo() throws {
        let json = """
        {"version": 1, "words": [
         {"id": "fahren", "word": "fahren", "definition_en": "to drive", "sentence_de": "Wir fahren nach Berlin.",
          "highlight": ["fahren"], "translations_en": ["We are driving to Berlin."], "root": "fahr",
          "usage_en": "Takes mit for the vehicle.", "examples": [{"de": "Ich fahre mit dem Bus.", "en": "I go by bus."}]},
         {"id": "fahrer", "word": "Fahrer", "article": "der", "definition_en": "driver", "sentence_de": "Der Fahrer wartet.", "root": "fahr"},
         {"id": "zug", "word": "Zug", "definition_en": "train", "sentence_de": "Mit dem Zug fahren wir schneller.",
          "translations_en": ["By train we go faster."], "root": "zieh"},
         {"id": "rad", "word": "Fahrrad", "definition_en": "bike", "sentence_de": "Das Fahrrad ist neu.", "root": "rad"}
        ]}
        """
        let words = try DeckLoader.decode(Data(json.utf8))
        XCTAssertEqual(words[0].examples, [ExampleSentence(de: "Ich fahre mit dem Bus.", en: "I go by bus.")])
        let info = UsageBuilder.info(for: words[0], in: words)
        XCTAssertEqual(info.usage, "Takes mit for the vehicle.")
        XCTAssertEqual(info.examples.map(\.de),
                       ["Ich fahre mit dem Bus.", "Wir fahren nach Berlin.", "Mit dem Zug fahren wir schneller."])
        XCTAssertEqual(info.examples[2].en, "By train we go faster.")
        XCTAssertEqual(info.family.map(\.id), ["fahrer"])
        XCTAssertTrue(words[1].examples.isEmpty)
    }
}
