import SwiftUI

/// Pantalla (en inglés) que explica cómo se usa una palabra, con ejemplos.
/// Se abre al pulsar la palabra en negrita y se cierra con la ✕.
struct UsageView: View {
    @EnvironmentObject private var model: StudyModel
    @Environment(\.dismiss) private var dismiss
    let word: Word

    var body: some View {
        let info = model.usage(for: word)
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    header
                    if !info.usage.isEmpty {
                        section("How to use it") { Text(info.usage) }
                    }
                    section("Examples") {
                        VStack(alignment: .leading, spacing: 10) {
                            ForEach(info.examples, id: \.self) { ex in exampleRow(ex) }
                        }
                    }
                    if !info.family.isEmpty {
                        section("Same family (root “\(word.root ?? "")”)") {
                            VStack(alignment: .leading, spacing: 8) {
                                ForEach(info.family) { f in
                                    (Text(f.displayWord).bold() + Text(" — \(f.definitionEn)"))
                                }
                            }
                        }
                    }
                }
                .padding()
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { dismiss() } label: {
                        Image(systemName: "xmark.circle.fill")
                            .font(.title2)
                            .symbolRenderingMode(.hierarchical)
                    }
                    .accessibilityLabel("Close")
                }
            }
        }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("\(word.emoji.map { $0 + " " } ?? "")\(word.displayWord)")
                .font(.largeTitle.bold())
            let meta = [word.pos, word.plural.map { "plural: \($0)" }, word.theme].compactMap { $0 }
            if !meta.isEmpty {
                Text(meta.joined(separator: " · ")).font(.subheadline).foregroundStyle(.secondary)
            }
            Text(word.definitionEn).font(.title3.weight(.semibold)).padding(.top, 4)
        }
    }

    private func section<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title.uppercased()).font(.footnote.weight(.semibold)).foregroundStyle(.secondary)
            content()
        }
    }

    private func exampleRow(_ ex: ExampleSentence) -> some View {
        HStack(alignment: .top) {
            VStack(alignment: .leading, spacing: 4) {
                Text(bolded(ex.de))
                if let en = ex.en, !en.isEmpty {
                    Text(en).font(.subheadline).foregroundStyle(.secondary)
                }
            }
            Spacer(minLength: 8)
            Button { model.speak(ex.de) } label: { Image(systemName: "speaker.wave.2") }
                .accessibilityLabel("Listen")
        }
        .padding(12)
        .background(RoundedRectangle(cornerRadius: 12).fill(Color(.secondarySystemBackground)))
    }

    private func bolded(_ sentence: String) -> AttributedString {
        var s = AttributedString(sentence)
        for r in word.highlightRanges(in: sentence) where word.appearsAsWord(in: String(sentence[r])) {
            let lower = sentence.distance(from: sentence.startIndex, to: r.lowerBound)
            let length = sentence.distance(from: r.lowerBound, to: r.upperBound)
            let start = s.characters.index(s.startIndex, offsetBy: lower)
            let end = s.characters.index(start, offsetBy: length)
            s[start..<end].inlinePresentationIntent = .stronglyEmphasized
        }
        return s
    }
}
