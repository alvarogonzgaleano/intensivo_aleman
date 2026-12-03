import Foundation

/// Progreso de una palabra.
struct WordProgress: Codable, Equatable {
    /// `i`: aciertos seguidos. Vuelve a 0 con cada fallo.
    var streak: Int = 0
    var seen: Int = 0
    var correct: Int = 0
    var wrong: Int = 0
    var lastSeen: Date?
}

/// La cola de estudio. Es una única lista con TODAS las palabras: delante las que ya
/// se están repasando y detrás las nuevas, en el orden del archivo (tema y raíz).
/// Siempre se pregunta la primera.
///
/// Reglas (posiciones contadas desde 1, la tarjeta recién contestada ya no cuenta):
/// - **Fallo**: `i = 0` y la palabra vuelve en la posición 2, es decir, sale otra vez
///   después de una sola tarjeta. `[a, b, c, d]` + fallo `a` → `[b, a, c, d]`.
/// - **Acierto**: `i += 1` y la palabra vuelve en la posición `2^i + 2` (4, 6, 10, 18, 34…).
///   `[a, b, c, d, e]` + acierto `a` (i=1) → `[b, c, d, a, e]`.
///
/// Como la palabra fallada vuelve casi enseguida, las palabras nuevas solo entran
/// cuando se acierta: para avanzar en la lista hay que acertar.
struct StudyQueue: Codable, Equatable {
    private(set) var order: [String]
    private(set) var progress: [String: WordProgress]
    /// Palabras vistas por primera vez, por día ("2026-12-02" → 179).
    private(set) var newWordsByDay: [String: Int]
    private(set) var answersByDay: [String: Int]

    static let missPosition = 2
    static func hitPosition(streak i: Int) -> Int { (1 << min(max(i, 0), 30)) + 2 }

    init(wordIDs: [String]) {
        order = Self.unique(wordIDs)
        progress = [:]
        newWordsByDay = [:]
        answersByDay = [:]
    }

    var current: String? { order.first }

    func streak(of id: String) -> Int { progress[id]?.streak ?? 0 }

    /// Palabras ya vistas al menos una vez.
    var startedCount: Int { progress.values.filter { $0.seen > 0 }.count }

    /// Palabras con al menos `n` aciertos seguidos.
    func count(withStreakAtLeast n: Int) -> Int { progress.values.filter { $0.streak >= n }.count }

    func newWords(on date: Date) -> Int { newWordsByDay[Self.dayKey(date)] ?? 0 }
    func answers(on date: Date) -> Int { answersByDay[Self.dayKey(date)] ?? 0 }

    /// Registra la respuesta a la primera palabra de la cola y la recoloca.
    @discardableResult
    mutating func answer(correct: Bool, date: Date = Date()) -> String? {
        guard !order.isEmpty else { return nil }
        let id = order.removeFirst()
        var p = progress[id] ?? WordProgress()
        let day = Self.dayKey(date)
        if p.seen == 0 { newWordsByDay[day, default: 0] += 1 }
        answersByDay[day, default: 0] += 1
        p.seen += 1
        p.lastSeen = date
        if correct {
            p.streak += 1
            p.correct += 1
        } else {
            p.streak = 0
            p.wrong += 1
        }
        progress[id] = p
        let position = correct ? Self.hitPosition(streak: p.streak) : Self.missPosition
        order.insert(id, at: min(position - 1, order.count))
        return id
    }

    /// Adapta la cola a una nueva lista de palabras (p. ej. cuando llega la lista completa).
    /// Las palabras ya empezadas conservan su sitio; los huecos de palabras nuevas se rellenan
    /// con las palabras nuevas en el orden del archivo; las que sobran van al final.
    /// Las palabras que ya no existen desaparecen.
    mutating func sync(with wordIDs: [String]) {
        let ids = Self.unique(wordIDs)
        let valid = Set(ids)
        let isStarted: (String) -> Bool = { [progress] in (progress[$0]?.seen ?? 0) > 0 }
        var unseen = ids.filter { !isStarted($0) }[...]
        var result: [String] = []
        result.reserveCapacity(ids.count)
        var placed = Set<String>()
        for id in order where valid.contains(id) {
            if isStarted(id) {
                result.append(id)
                placed.insert(id)
            } else if let next = unseen.popFirst() {
                result.append(next)
                placed.insert(next)
            }
        }
        for id in ids where !placed.contains(id) { result.append(id) }
        order = result
        progress = progress.filter { valid.contains($0.key) }
    }

    static func dayKey(_ date: Date, calendar: Calendar = .current) -> String {
        let c = calendar.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    private static func unique(_ ids: [String]) -> [String] {
        var seen = Set<String>()
        return ids.filter { seen.insert($0).inserted }
    }
}
