import Cadova

/// Measurements shared by every connector. All values are in millimetres.
public struct ConnectorDimensions: Sendable, Equatable {
    public var plankThickness: Double
    public var height: Double
    public var armLength: Double
    /// Thickness of the walls beside each slot, and of the top over it.
    public var wallThickness: Double
    /// Radius of the convex (outside) corners. Limited to the wall thickness, so the rounding never
    /// reaches the plank slots.
    public var outerCornerRadius: Double
    /// Radius of the concave (inside) corners where two arms meet. Makes the part stronger.
    public var innerCornerRadius: Double

    public init(
        plankThickness: Double,
        height: Double,
        armLength: Double,
        wallThickness: Double,
        outerCornerRadius: Double = 0,
        innerCornerRadius: Double = 0
    ) {
        self.plankThickness = plankThickness
        self.height = height
        self.armLength = armLength
        self.wallThickness = wallThickness
        self.outerCornerRadius = outerCornerRadius
        self.innerCornerRadius = innerCornerRadius
    }
}

/// How far the bottom edges of every slot are cut back, at 45°. The first printed layer squashes outwards and would
/// narrow the slot just where the plank goes in; the chamfer takes that lip away and guides the plank.
let slotChamfer = 0.5

/// A cutter for the chamfer along both bottom edges of a slot `width` wide, running along +X from x = 0 for `length`,
/// centred on y = 0. It starts below z = 0, so it cuts through the bottom face.
func slotChamferCutter(width: Double, length: Double) -> any Geometry3D {
    let half = width / 2, size = slotChamfer, below = 0.5
    return Polygon([[-half - size - below, -below], [half + size + below, -below], [half, size], [-half, size]])
        .extruded(height: length)
        .rotated(x: 90°)
        .rotated(z: 90°)
}

/// A connector for planks, seen from above: a square hub with an arm for each plank.
/// Each plank end sits in a slot along an arm, against the hub. The slots are closed on top and open at the
/// bottom, so the connector is pressed down over the planks until its top rests on them.
public struct Connector: Geometry3D {
    var type: ConnectorType
    var dimensions: ConnectorDimensions

    public init(type: ConnectorType, dimensions: ConnectorDimensions) {
        self.type = type
        self.dimensions = dimensions
    }

    @Environment(\.tolerance) var tolerance

    public var body: any Geometry3D {
        let height = dimensions.height
        let slotWidth = dimensions.plankThickness + tolerance
        let hubWidth = slotWidth + dimensions.wallThickness * 2
        let armLength = dimensions.armLength
        // Slot cutters run a little past the arm tips. Rounding moves the tips by a tiny amount, and a
        // cutter that ends exactly at the old tip would leave a paper-thin skin across the slot mouth.
        let overshoot = 1.0
        let throughLength = hubWidth + armLength * 2 + overshoot * 2
        let tapePlateWidth = hubWidth * 3

        // Rounding happens before the slots are cut, so the slots keep their square corners and the
        // planks seat fully.
        let outerRadius = min(dimensions.outerCornerRadius, dimensions.wallThickness)
        let innerRadius = dimensions.innerCornerRadius

        Rectangle(x: hubWidth, y: hubWidth)
            .aligned(at: .center)
            .adding {
                // Arms
                for angle in type.armAngles {
                    Rectangle(x: hubWidth / 2 + armLength, y: hubWidth)
                        .aligned(at: .centerY, .minX)
                        .rotated(angle)
                }

                // Flat back plate for duct tape
                if type.hasTapePlate {
                    Rectangle(x: dimensions.wallThickness, y: tapePlateWidth)
                        .aligned(at: .centerY, .maxX)
                        .translated(x: -hubWidth / 2)
                }
            }
            .rounded(
                insideRadius: innerRadius > 0 ? innerRadius : nil,
                outsideRadius: outerRadius > 0 ? outerRadius : nil
            )
            .extruded(height: height)
            .subtracting {
                // Every slot stops one wall thickness short of the top, leaving a top that rests on the
                // plank. They start below the bottom face, so they are open there and the connector can be
                // pressed down over the planks.
                let slotHeight = height - dimensions.wallThickness

                // Slots at the arm tips, with their bottom edges chamfered
                for angle in type.tipSlotAngles {
                    Rectangle(x: armLength + overshoot, y: slotWidth)
                        .aligned(at: .centerY, .minX)
                        .translated(x: hubWidth / 2)
                        .rotated(angle)
                        .extruded(height: slotHeight + overshoot)
                        .translated(z: -overshoot)
                    slotChamferCutter(width: slotWidth, length: armLength + overshoot)
                        .translated(x: hubWidth / 2)
                        .rotated(z: angle)
                }

                // A plank passing straight through. The top joins the walls on either side of it.
                if type.hasThroughSlot {
                    Rectangle(x: throughLength, y: slotWidth)
                        .aligned(at: .center)
                        .extruded(height: slotHeight + overshoot)
                        .translated(z: -overshoot)
                    slotChamferCutter(width: slotWidth, length: throughLength)
                        .translated(x: -throughLength / 2)
                }
            }
    }
}
