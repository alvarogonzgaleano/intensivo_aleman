import SwiftUI

struct StatsView: View {
    @EnvironmentObject private var model: StudyModel
    @Environment(\.dismiss) private var dismiss
    @State private var confirmingReset = false

    var body: some View {
        NavigationStack {
            List {
                Section("Hoy") {
                    row("Palabras nuevas", "\(model.newToday) de \(StudyModel.dailyGoal)")
                    row("Respuestas", "\(model.answersToday)")
                }
                Section("Total") {
                    row("Palabras en la lista", "\(model.totalWords)")
                    row("Palabras empezadas", "\(model.startedWords)")
                    row("Con 3+ aciertos seguidos", "\(model.queue.count(withStreakAtLeast: 3))")
                    row("Con 5+ aciertos seguidos", "\(model.queue.count(withStreakAtLeast: 5))")
                }
                Section {
                    Button("Borrar todo el progreso", role: .destructive) { confirmingReset = true }
                }
            }
            .navigationTitle("Progreso")
            .toolbar { Button("Cerrar") { dismiss() } }
            .confirmationDialog("¿Borrar todo el progreso?", isPresented: $confirmingReset, titleVisibility: .visible) {
                Button("Borrar", role: .destructive) { model.resetProgress(); dismiss() }
            }
        }
    }

    private func row(_ title: String, _ value: String) -> some View {
        HStack { Text(title); Spacer(); Text(value).foregroundStyle(.secondary).monospacedDigit() }
    }
}
