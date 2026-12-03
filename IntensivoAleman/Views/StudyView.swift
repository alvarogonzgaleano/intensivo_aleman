import SwiftUI

struct StudyView: View {
    @EnvironmentObject private var model: StudyModel
    @State private var showingStats = false

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                header
                if let card = model.card {
                    CardView(card: card)
                        .id(model.cardNumber)
                        .transition(.asymmetric(insertion: .move(edge: .trailing), removal: .opacity))
                } else {
                    ContentUnavailableView("Sin tarjetas",
                                           systemImage: "rectangle.stack",
                                           description: Text(model.loadError ?? "No hay palabras cargadas."))
                }
            }
            .background(Color(.systemGroupedBackground))
            .navigationTitle("Intensivo")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showingStats = true } label: { Image(systemName: "chart.bar") }
                        .accessibilityLabel("Progreso")
                }
            }
            .sheet(isPresented: $showingStats) { StatsView() }
            .sheet(item: $model.usageWord) { word in UsageView(word: word) }
            .alert("Error", isPresented: Binding(get: { model.loadError != nil && model.card != nil },
                                                 set: { if !$0 { model.loadError = nil } })) {
                Button("OK", role: .cancel) {}
            } message: { Text(model.loadError ?? "") }
        }
    }

    private var header: some View {
        VStack(spacing: 6) {
            ProgressView(value: Double(min(model.newToday, StudyModel.dailyGoal)),
                         total: Double(StudyModel.dailyGoal))
            HStack {
                Text("Nuevas hoy: \(model.newToday)/\(StudyModel.dailyGoal)")
                Spacer()
                Text("\(model.startedWords)/\(model.totalWords) palabras")
            }
            .font(.caption)
            .foregroundStyle(.secondary)
        }
        .padding(.horizontal)
        .padding(.vertical, 8)
    }
}
