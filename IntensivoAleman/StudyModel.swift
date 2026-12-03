import AVFoundation
import SwiftUI

/// Estado de la app: el mazo, la cola y la tarjeta que se está mostrando.
@MainActor
final class StudyModel: ObservableObject {
    /// Objetivo diario de palabras nuevas (10 000 palabras en 8 semanas ≈ 179 al día).
    static let dailyGoal = 179

    @Published private(set) var card: Card?
    /// Opción que ha pulsado el usuario (nil mientras no ha contestado).
    @Published private(set) var selected: Int?
    @Published private(set) var queue: StudyQueue
    @Published var loadError: String?
    /// Cambia con cada tarjeta nueva (para la animación de transición).
    @Published private(set) var cardNumber = 0
    /// Palabra cuya pantalla de uso está abierta.
    @Published var usageWord: Word?

    private(set) var words: [Word] = []
    private var byID: [String: Word] = [:]
    private var indexByID: [String: Int] = [:]
    private let store = ProgressStore()
    private let speech = AVSpeechSynthesizer()

    init() {
        queue = StudyQueue(wordIDs: [])
        loadDeck()
        if var saved = store.load() {
            saved.sync(with: words.map(\.id))
            queue = saved
        } else {
            queue = StudyQueue(wordIDs: words.map(\.id))
        }
        showCurrent()
    }

    var answered: Bool { selected != nil }
    var answeredCorrectly: Bool { selected != nil && selected == card?.correctIndex }
    var newToday: Int { queue.newWords(on: Date()) }
    var answersToday: Int { queue.answers(on: Date()) }
    var totalWords: Int { words.count }
    var startedWords: Int { queue.startedCount }
    var streakOfCurrent: Int { card.map { queue.streak(of: $0.word.id) } ?? 0 }

    func select(_ index: Int) {
        guard let card, selected == nil else { return }
        selected = index
        queue.answer(correct: index == card.correctIndex)
        save()
        speak(card.word.sentenceDe)
    }

    func usage(for word: Word) -> UsageInfo {
        UsageBuilder.info(for: word, in: words)
    }

    func next() {
        selected = nil
        showCurrent()
    }

    func speak(_ text: String) {
        speech.stopSpeaking(at: .immediate)
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = AVSpeechSynthesisVoice(language: "de-DE")
        utterance.rate = AVSpeechUtteranceDefaultSpeechRate * 0.9
        speech.speak(utterance)
    }

    func resetProgress() {
        store.reset()
        queue = StudyQueue(wordIDs: words.map(\.id))
        selected = nil
        showCurrent()
    }

    private func showCurrent() {
        guard let id = queue.current, let word = byID[id] else { card = nil; return }
        card = CardBuilder.makeCard(for: word, in: words, index: indexByID[id])
        cardNumber += 1
    }

    private func save() {
        do { try store.save(queue) } catch { loadError = "No se pudo guardar el progreso: \(error.localizedDescription)" }
    }

    private func loadDeck() {
        guard let url = Bundle.main.url(forResource: "words", withExtension: "json") else {
            loadError = "No se encuentra words.json en la app."
            return
        }
        do {
            words = try DeckLoader.decode(Data(contentsOf: url))
            for (i, w) in words.enumerated() {
                byID[w.id] = w
                indexByID[w.id] = i
            }
        } catch {
            loadError = "words.json no es válido: \(error)"
        }
    }
}
