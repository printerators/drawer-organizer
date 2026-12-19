import Cadova
import Connectors

await Project(options: .format3D(.stl)) {
    Metadata(
        title: "Drawer organizer connectors",
        description: "Printable connectors for wooden drawer dividers. Set your plank thickness, then download the connectors you need.",
        license: "MIT"
    )

    // Shared by every connector, so changing one on a tab changes it everywhere
    @Parameter("Plank thickness", in: 1...25, step: 0.5, unit: "mm", description: "Thickness of the wood or acrylic you will slide in")
    var plankThickness = 4.0

    @Parameter("Connector height", in: 5...100, step: 1, unit: "mm")
    var height = 30.0

    @Parameter("Arm length", in: 8...60, step: 1, unit: "mm", description: "How far each plank slides into the connector")
    var armLength = 20.0

    @Parameter("Wall thickness", in: 0.8...4, step: 0.1, unit: "mm", description: "Thickness of the printed walls around each plank")
    var wallThickness = 1.6

    @Parameter("Clearance", in: 0...1, step: 0.05, unit: "mm", description: "Extra room in the slot. Increase it if planks are too tight.")
    var clearance = 0.2

    @Parameter("Outer corner radius", in: 0...3, step: 0.1, unit: "mm", description: "Rounds the outside corners. Limited to the wall thickness.")
    var outerCornerRadius = 1.0

    @Parameter("Inner corner radius", in: 0...6, step: 0.5, unit: "mm", description: "Rounds the inside corners where two arms meet, which makes the connector stronger.")
    var innerCornerRadius = 2.0

    @Parameter("Closed top", description: "Closes the top of every slot with a roof, so planks slide in from the arm tip. Set the connector height to the plank height plus the wall thickness.")
    var closedTop = false

    let dimensions = ConnectorDimensions(
        plankThickness: plankThickness,
        height: height,
        armLength: armLength,
        wallThickness: wallThickness,
        outerCornerRadius: outerCornerRadius,
        innerCornerRadius: innerCornerRadius,
        closedTop: closedTop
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
            description: "Five slots, 0.0 to 0.4 mm wider than your plank in steps of 0.1 mm, narrowest next to the cut corner. Slide a scrap of your plank into each and enter the clearance of the one that fits best."
        )
        FitTest(plankThickness: plankThickness, armLength: armLength, wallThickness: wallThickness)
    }
}
