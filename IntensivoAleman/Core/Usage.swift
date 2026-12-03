import Foundation

/// Lo que enseña la pantalla de uso de una palabra.
struct UsageInfo: Equatable {
    var usage: String
    var examples: [ExampleSentence]
    var family: [Word]
}

enum UsageBuilder {
    /// Notas de uso (si la lista las trae), ejemplos y palabras de la misma familia.
    /// Los ejemplos son los de la lista (`examples`), la frase de la tarjeta y otras frases
    /// de la lista que contienen la palabra.
    static func info(for word: Word, in deck: [Word], maxExamples: Int = 6, maxFamily: Int = 12) -> UsageInfo {
        var examples: [ExampleSentence] = []
        var seen = Set<String>()
        func add(_ de: String, _ en: String?) {
            guard !de.isEmpty, examples.count < maxExamples, seen.insert(de).inserted else { return }
            examples.append(ExampleSentence(de: de, en: en))
        }
        for ex in word.examples { add(ex.de, ex.en) }
        add(word.sentenceDe, word.translationsEn.first)
        for other in deck where examples.count < maxExamples {
            if other.id != word.id, word.appearsAsWord(in: other.sentenceDe) {
                add(other.sentenceDe, other.translationsEn.first)
            }
        }
        var family: [Word] = []
        if let root = word.root?.lowercased(), !root.isEmpty {
            family = Array(deck.filter { $0.id != word.id && $0.root?.lowercased() == root }.prefix(maxFamily))
        }
        return UsageInfo(usage: word.usageEn ?? "", examples: examples, family: family)
    }
}
