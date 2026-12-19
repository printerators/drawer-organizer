import Cadova
import Connectors

await Project(options: .format3D(.stl)) {
    Metadata(
        title: "Drawer organizer connectors",
        description: "Printable connectors for wooden drawer dividers. Set your plank thickness, then download the connectors you need.",
        license: "MIT"
    )

    // Shared by every connector, so changing one on a tab changes it everywhere
    @Parameter("Plank thickness", in: 1...25, step: 0.05, unit: "mm", description: "Thickness of the wood or acrylic you will slide in")
    var plankThickness = 4.0

    @Parameter("Connector height", in: 10...100, step: 1, unit: "mm", description: "How far each connector reaches down over the planks. Plank height plus the wall thickness reaches the drawer floor.")
    var height = 30.0

    @Parameter("Arm length", in: 8...60, step: 1, unit: "mm", description: "How far each plank slides into the connector")
    var armLength = 20.0

    @Parameter("Wall thickness", in: 1.2...4, step: 0.1, unit: "mm", description: "Thickness of the printed walls around each plank, and of the top over it")
    var wallThickness = 1.6

    @Parameter("Clearance", in: 0...1, step: 0.05, unit: "mm", description: "Extra room in the slot. 0.3 suits PLA; start PETG at 0.4 to 0.5. Print the fit test to find yours.")
    var clearance = 0.3

    @Parameter("Outer corner radius", in: 0...3, step: 0.1, unit: "mm", description: "Rounds the outside corners. Limited to the wall thickness.")
    var outerCornerRadius = 1.0

    @Parameter("Inner corner radius", in: 0...6, step: 0.5, unit: "mm", description: "Rounds the inside corners where two arms meet, which makes the connector stronger.")
    var innerCornerRadius = 2.0

    let dimensions = ConnectorDimensions(
        plankThickness: plankThickness,
        height: height,
        armLength: armLength,
        wallThickness: wallThickness,
        outerCornerRadius: outerCornerRadius,
        innerCornerRadius: innerCornerRadius
    )

    for type in ConnectorType.allCases {
        // Named after the type, so the web page can find each model without a second list of names
        await Model(type.rawValue) {
            Metadata(title: type.title, description: type.summary)
            Connector(type: type, dimensions: dimensions)
                .withTolerance(clearance)
        }
    }

    // Not a connector: a block of slots in five widths, to find the right clearance before a full print
    await Model("fit-test") {
        Metadata(
            title: "Fit test",
            description: "Five slots, 0.1 to 0.5 mm wider than your plank in steps of 0.1 mm, narrowest next to the cut corner. Slide a scrap of your plank into each and enter the clearance of the one that fits best."
        )
        FitTest(plankThickness: plankThickness, armLength: armLength, wallThickness: wallThickness)
    }
}
