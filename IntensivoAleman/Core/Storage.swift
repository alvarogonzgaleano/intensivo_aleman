import Foundation

enum DeckLoader {
    /// Lee `words.json`. Ignora palabras sin frase y desduplica los `id`.
    static func decode(_ data: Data) throws -> [Word] {
        let deck = try JSONDecoder().decode(WordDeck.self, from: data)
        var seen = Set<String>()
        var words: [Word] = []
        for var w in deck.words where !w.sentenceDe.isEmpty {
            var id = w.id, n = 2
            while seen.contains(id) { id = "\(w.id)_\(n)"; n += 1 }
            w.id = id
            seen.insert(id)
            words.append(w)
        }
        return words
    }
}

/// Guarda la cola y el progreso en un archivo JSON local del dispositivo.
struct ProgressStore {
    let url: URL

    static var defaultURL: URL {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return dir.appendingPathComponent("progress.json")
    }

    init(url: URL = ProgressStore.defaultURL) { self.url = url }

    func load() -> StudyQueue? {
        guard let data = try? Data(contentsOf: url) else { return nil }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return try? decoder.decode(StudyQueue.self, from: data)
    }

    func save(_ queue: StudyQueue) throws {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(),
                                                withIntermediateDirectories: true)
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        try encoder.encode(queue).write(to: url, options: .atomic)
    }

    func reset() { try? FileManager.default.removeItem(at: url) }
}
