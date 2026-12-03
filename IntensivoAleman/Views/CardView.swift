import SwiftUI

/// La tarjeta: arriba la definición Y con su dibujo, abajo las tres frases.
struct CardView: View {
    @EnvironmentObject private var model: StudyModel
    let card: Card

    var body: some View {
        ScrollView {
            VStack(spacing: 20) {
                top
                VStack(spacing: 12) {
                    ForEach(Array(card.options.enumerated()), id: \.offset) { index, sentence in
                        OptionButton(card: card, index: index, sentence: sentence)
                    }
                }
                if model.answered { reveal }
            }
            .padding()
        }
        .safeAreaInset(edge: .bottom) {
            if model.answered {
                Button {
                    withAnimation(.easeInOut(duration: 0.25)) { model.next() }
                } label: {
                    Text("Siguiente").font(.headline).frame(maxWidth: .infinity).padding(.vertical, 6)
                }
                .buttonStyle(.borderedProminent)
                .padding()
                .background(.bar)
            }
        }
    }

    private var top: some View {
        VStack(spacing: 10) {
            Text(card.word.emoji ?? "🗂️")
                .font(.system(size: 88))
                .accessibilityHidden(true)
            Text(card.word.definitionEn)
                .font(.title3.weight(.semibold))
                .multilineTextAlignment(.center)
            if let theme = card.word.theme {
                Text(theme).font(.caption).foregroundStyle(.secondary)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 24)
        .padding(.horizontal)
        .background(RoundedRectangle(cornerRadius: 20).fill(Color(.secondarySystemGroupedBackground)))
    }

    /// Lo que aparece al contestar: la palabra X y las traducciones de Z.
    private var reveal: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Image(systemName: model.answeredCorrectly ? "checkmark.circle.fill" : "xmark.circle.fill")
                    .foregroundStyle(model.answeredCorrectly ? .green : .red)
                Text(card.word.displayWord).font(.headline)
                if let plural = card.word.plural, !plural.isEmpty {
                    Text("pl. \(plural)").font(.subheadline).foregroundStyle(.secondary)
                }
                Spacer()
                Button { model.speak(card.word.sentenceDe) } label: { Image(systemName: "speaker.wave.2") }
                    .accessibilityLabel("Escuchar la frase")
            }
            ForEach(Array(card.word.translationsEn.prefix(2).enumerated()), id: \.offset) { _, t in
                Text("“\(t)”").foregroundStyle(.secondary)
            }
            Text("Pulsa la palabra en negrita para ver cómo se usa.")
                .font(.caption).foregroundStyle(.secondary)
            if !model.answeredCorrectly {
                Text("Volverá después de \(StudyQueue.missPosition - 1) tarjeta.").font(.caption).foregroundStyle(.secondary)
            } else {
                let i = model.queue.streak(of: card.word.id)
                Text("Aciertos seguidos: \(i). Volverá dentro de \(StudyQueue.hitPosition(streak: i) - 1) tarjetas.")
                    .font(.caption).foregroundStyle(.secondary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding()
        .background(RoundedRectangle(cornerRadius: 16).fill(Color(.secondarySystemGroupedBackground)))
    }
}

private struct OptionButton: View {
    @EnvironmentObject private var model: StudyModel
    let card: Card
    let index: Int
    let sentence: String

    private var isCorrect: Bool { index == card.correctIndex }
    private var isSelected: Bool { model.selected == index }

    var body: some View {
        if model.answered {
            // Ya contestada: la palabra en negrita es un enlace que abre la pantalla de uso.
            label
                .environment(\.openURL, OpenURLAction { _ in
                    model.usageWord = card.word
                    return .handled
                })
        } else {
            Button {
                withAnimation(.easeOut(duration: 0.2)) { model.select(index) }
            } label: { label }
            .buttonStyle(.plain)
        }
    }

    private var label: some View {
        Text(text)
            .font(.body)
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding()
            .background(RoundedRectangle(cornerRadius: 14).fill(fill))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(stroke, lineWidth: 2))
    }

    static let usageURL = URL(string: "intensivo://usage")!

    /// Z con X en negrita una vez contestada la tarjeta.
    private var text: AttributedString {
        var s = AttributedString(sentence)
        guard model.answered, isCorrect else { return s }
        for r in card.word.highlightRanges(in: sentence) {
            let lower = sentence.distance(from: sentence.startIndex, to: r.lowerBound)
            let length = sentence.distance(from: r.lowerBound, to: r.upperBound)
            let start = s.characters.index(s.startIndex, offsetBy: lower)
            let end = s.characters.index(start, offsetBy: length)
            s[start..<end].inlinePresentationIntent = .stronglyEmphasized
            s[start..<end].link = Self.usageURL
            s[start..<end].underlineStyle = .single
        }
        return s
    }

    private var fill: Color {
        guard model.answered else { return Color(.secondarySystemGroupedBackground) }
        if isCorrect { return .green.opacity(0.18) }
        if isSelected { return .red.opacity(0.18) }
        return Color(.secondarySystemGroupedBackground)
    }

    private var stroke: Color {
        guard model.answered else { return .clear }
        if isCorrect { return .green }
        if isSelected { return .red }
        return .clear
    }
}
