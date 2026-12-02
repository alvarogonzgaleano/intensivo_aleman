// swift-tools-version:5.9
// Solo para ejecutar los tests de la lógica (cola, tarjetas) con `swift test`,
// en Mac o Linux, sin abrir Xcode. La app iOS se abre con IntensivoAleman.xcodeproj.
import PackageDescription

let package = Package(
    name: "FlashcardCore",
    platforms: [.macOS(.v13), .iOS(.v17)],
    targets: [
        .target(name: "FlashcardCore", path: "IntensivoAleman/Core"),
        .testTarget(name: "FlashcardCoreTests", dependencies: ["FlashcardCore"],
                    path: "Tests/FlashcardCoreTests"),
    ]
)
