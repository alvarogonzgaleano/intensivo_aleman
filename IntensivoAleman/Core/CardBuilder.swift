import Foundation

/// Una tarjeta lista para mostrar: la palabra y tres frases (Z, V, W) desordenadas.
struct Card: Equatable {
    let word: Word
    let options: [String]
    let correctIndex: Int
}

enum CardBuilder {
    /// Cuántas palabras alrededor (en el orden de estudio) se miran primero para sacar
    /// distractores: así V y W suelen ser del mismo tema que Z y la tarjeta cuesta más.
    static let neighbourhood = 60

    /// Construye la tarjeta de `word`. V y W son frases de otras tarjetas que no contienen X
    /// ni comparten raíz con X.
    static func makeCard<R: RandomNumberGenerator>(
        for word: Word,
        in deck: [Word],
        index: Int?,
        distractorCount: Int = 2,
        using rng: inout R
    ) -> Card {
        func usable(_ other: Word) -> Bool {
            guard other.id != word.id, other.sentenceDe != word.sentenceDe else { return false }
            if word.appears(in: other.sentenceDe) { return false }
            if let r = word.root?.lowercased(), !r.isEmpty, r == other.root?.lowercased() { return false }
            return true
        }

        var chosen: [String] = []
        func take(from candidates: [Word]) {
            for w in candidates.shuffled(using: &rng) where chosen.count < distractorCount {
                if usable(w), !chosen.contains(w.sentenceDe) { chosen.append(w.sentenceDe) }
            }
        }

        if let i = index, !deck.isEmpty {
            let lo = max(0, i - neighbourhood), hi = min(deck.count, i + neighbourhood + 1)
            take(from: Array(deck[lo..<hi]))
        }
        if chosen.count < distractorCount, !deck.isEmpty {
            // Muestra aleatoria del resto del mazo (sin recorrer 10 000 palabras enteras).
            let sample = (0..<min(400, deck.count)).map { _ in deck[Int.random(in: 0..<deck.count, using: &rng)] }
            take(from: sample)
            if chosen.count < distractorCount { take(from: deck) }
        }

        var options = chosen + [word.sentenceDe]
        options.shuffle(using: &rng)
        let correctIndex = options.firstIndex(of: word.sentenceDe) ?? 0
        return Card(word: word, options: options, correctIndex: correctIndex)
    }

    static func makeCard(for word: Word, in deck: [Word], index: Int?) -> Card {
        var rng = SystemRandomNumberGenerator()
        return makeCard(for: word, in: deck, index: index, using: &rng)
    }
}
