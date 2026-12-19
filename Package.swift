// swift-tools-version: 6.3
import PackageDescription

let package = Package(
    name: "DrawerOrganizer",
    platforms: [.macOS(.v15)],
    dependencies: [
        .package(url: "https://github.com/tomasf/Cadova.git", from: "1.0.0"),
    ],
    targets: [
        // Cadova models and STL generation. Cadova needs C++ interop on every target that imports it.
        .target(
            name: "Connectors",
            dependencies: ["Cadova"],
            swiftSettings: [.interoperabilityMode(.Cxx)]
        ),
        // Web customizer: `swift package generate-customizer --product Customizer` builds this to
        // WebAssembly, so the models run in the browser with no server.
        .executableTarget(
            name: "Customizer",
            dependencies: ["Connectors", "Cadova"],
            swiftSettings: [.interoperabilityMode(.Cxx)]
        ),
        .testTarget(
            name: "ConnectorsTests",
            dependencies: ["Connectors", "Cadova"],
            swiftSettings: [.interoperabilityMode(.Cxx)]
        ),
    ]
)
