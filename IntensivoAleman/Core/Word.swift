import Foundation

/// Contenido de `words.json`: `{"version": 1, "words": [...]}`.
/// El orden del array `words` es el orden de estudio (por tema y raíz).
struct WordDeck: Codable {
    var version: Int
    var words: [Word]
}

/// Un ejemplo de uso con su traducción.
struct ExampleSentence: Codable, Hashable {
    var de: String
    var en: String?
}

/// Una palabra (una tarjeta).
///
/// - `word` es X (alemán), `definitionEn` es Y, `sentenceDe` es Z.
/// - `highlight` son las formas exactas de X tal como aparecen en Z
///   (p. ej. `["schläft"]` para *schlafen*, o `["rufe", "an"]` para *anrufen*).
struct Word: Codable, Identifiable, Hashable {
    var id: String
    var word: String
    var article: String?
    var plural: String?
    var pos: String?
    var definitionEn: String
    var emoji: String?
    var sentenceDe: String
    var highlight: [String]
    var translationsEn: [String]
    var root: String?
    var theme: String?
    var rank: Int?
    var day: Int?
    var familyRank: Int?
    /// Notas en inglés sobre cómo se usa la palabra (opcional).
    var usageEn: String?
    /// Ejemplos de uso aparte de `sentenceDe` (opcional).
    var examples: [ExampleSentence]

    enum CodingKeys: String, CodingKey {
        case id, word, article, plural, pos, emoji, highlight, root, theme, rank, day
        case definitionEn = "definition_en"
        case sentenceDe = "sentence_de"
        case translationsEn = "translations_en"
        case familyRank = "family_rank"
        case usageEn = "usage_en"
        case examples
    }

    init(id: String, word: String, article: String? = nil, plural: String? = nil, pos: String? = nil,
         definitionEn: String, emoji: String? = nil, sentenceDe: String, highlight: [String] = [],
         translationsEn: [String] = [], root: String? = nil, theme: String? = nil,
         rank: Int? = nil, day: Int? = nil, familyRank: Int? = nil,
         usageEn: String? = nil, examples: [ExampleSentence] = []) {
        self.id = id; self.word = word; self.article = article; self.plural = plural; self.pos = pos
        self.definitionEn = definitionEn; self.emoji = emoji; self.sentenceDe = sentenceDe
        self.highlight = highlight; self.translationsEn = translationsEn; self.root = root
        self.theme = theme; self.rank = rank; self.day = day; self.familyRank = familyRank
        self.usageEn = usageEn; self.examples = examples
    }

    /// Decodificación tolerante: `id` opcional, `highlight` puede ser texto o lista.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        word = try c.decode(String.self, forKey: .word)
        id = try c.decodeIfPresent(String.self, forKey: .id) ?? word.lowercased()
        article = try c.decodeIfPresent(String.self, forKey: .article)
        plural = try c.decodeIfPresent(String.self, forKey: .plural)
        pos = try c.decodeIfPresent(String.self, forKey: .pos)
        definitionEn = try c.decode(String.self, forKey: .definitionEn)
        emoji = try c.decodeIfPresent(String.self, forKey: .emoji)
        sentenceDe = try c.decode(String.self, forKey: .sentenceDe)
        if let list = try? c.decodeIfPresent([String].self, forKey: .highlight) {
            highlight = list
        } else if let single = try? c.decodeIfPresent(String.self, forKey: .highlight) {
            highlight = [single]
        } else {
            highlight = []
        }
        if let list = try? c.decodeIfPresent([String].self, forKey: .translationsEn) {
            translationsEn = list
        } else if let single = try? c.decodeIfPresent(String.self, forKey: .translationsEn) {
            translationsEn = [single]
        } else {
            translationsEn = []
        }
        root = try c.decodeIfPresent(String.self, forKey: .root)
        theme = try c.decodeIfPresent(String.self, forKey: .theme)
        rank = try? c.decodeIfPresent(Int.self, forKey: .rank)
        day = try? c.decodeIfPresent(Int.self, forKey: .day)
        familyRank = try? c.decodeIfPresent(Int.self, forKey: .familyRank)
        usageEn = try? c.decodeIfPresent(String.self, forKey: .usageEn)
        examples = (try? c.decodeIfPresent([ExampleSentence].self, forKey: .examples)) ?? []
    }

    /// "das Haus" / "wohnen".
    var displayWord: String {
        [article, word].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " ")
    }

    /// Formas a poner en negrita dentro de la frase (si no hay `highlight`, la propia palabra).
    var highlightForms: [String] {
        let forms = highlight.filter { !$0.isEmpty }
        return forms.isEmpty ? [word] : forms
    }

    /// Rangos de la frase que corresponden a X, para ponerlos en negrita.
    func highlightRanges(in sentence: String) -> [Range<String.Index>] {
        var result: [Range<String.Index>] = []
        var searchStart = sentence.startIndex
        for form in highlightForms {
            if let r = Self.wholeWordRange(of: form, in: sentence, from: searchStart)
                ?? Self.wholeWordRange(of: form, in: sentence, from: sentence.startIndex)
                ?? sentence.range(of: form, options: [.caseInsensitive]) {
                if !result.contains(where: { $0.overlaps(r) }) { result.append(r) }
                if r.upperBound > searchStart { searchStart = r.upperBound }
            }
        }
        return result.sorted { $0.lowerBound < $1.lowerBound }
    }

    /// Primera aparición de `form` como palabra completa (sin letras pegadas a los lados).
    static func wholeWordRange(of form: String, in sentence: String,
                               from start: String.Index) -> Range<String.Index>? {
        var lower = start
        while lower < sentence.endIndex,
              let r = sentence.range(of: form, options: [.caseInsensitive], range: lower..<sentence.endIndex) {
            let before = r.lowerBound > sentence.startIndex ? sentence[sentence.index(before: r.lowerBound)] : " "
            let after = r.upperBound < sentence.endIndex ? sentence[r.upperBound] : " "
            if !before.isLetter && !after.isLetter { return r }
            lower = sentence.index(after: r.lowerBound)
        }
        return nil
    }

    /// ¿Aparece alguna forma de la palabra en `sentence` como palabra completa?
    func appearsAsWord(in sentence: String) -> Bool {
        ([word] + highlight).filter { $0.count >= 2 }.contains {
            Self.wholeWordRange(of: $0, in: sentence, from: sentence.startIndex) != nil
        }
    }

    /// ¿Contiene `sentence` la palabra X (o una forma suya)? Sin distinguir mayúsculas.
    /// Las formas largas se buscan como texto (así "Haus" también excluye "Hausaufgabe"
    /// o "nach Hause"); las cortas ("in", "es", "der") solo como palabra completa,
    /// porque si no casi ninguna frase serviría de distractor.
    func appears(in sentence: String) -> Bool {
        let needles = ([word] + highlight).filter { $0.count >= 2 }
        return needles.contains { needle in
            needle.count <= 3
                ? Self.wholeWordRange(of: needle, in: sentence, from: sentence.startIndex) != nil
                : sentence.range(of: needle, options: [.caseInsensitive]) != nil
        }
    }
}
