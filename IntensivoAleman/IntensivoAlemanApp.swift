import SwiftUI

@main
struct IntensivoAlemanApp: App {
    @StateObject private var model = StudyModel()

    var body: some Scene {
        WindowGroup {
            StudyView()
                .environmentObject(model)
        }
    }
}
