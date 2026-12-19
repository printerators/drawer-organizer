import Cadova

/// Measurements shared by every connector. All values are in millimetres.
public struct ConnectorDimensions: Sendable, Equatable {
    public var plankThickness: Double
    public var height: Double
    public var armLength: Double
    public var wallThickness: Double
    /// Radius of the convex (outside) corners. Limited to the wall thickness, so the rounding never
    /// reaches the plank slots.
    public var outerCornerRadius: Double
    /// Radius of the concave (inside) corners where two arms meet. Makes the part stronger.
    public var innerCornerRadius: Double
    /// Closes the top of every slot with a roof one wall thick, so a plank slides in from the arm tip
    /// instead of dropping in from above. The slots keep their full depth only if `height` includes
    /// the roof, so the connector should be the plank height plus the wall thickness.
    public var closedTop: Bool

    public init(
        plankThickness: Double,
        height: Double,
        armLength: Double,
        wallThickness: Double,
        outerCornerRadius: Double = 0,
        innerCornerRadius: Double = 0,
        closedTop: Bool = false
    ) {
        self.plankThickness = plankThickness
        self.height = height
        self.armLength = armLength
        self.wallThickness = wallThickness
        self.outerCornerRadius = outerCornerRadius
        self.innerCornerRadius = innerCornerRadius
        self.closedTop = closedTop
    }
}

/// A connector for planks, seen from above: a square hub with an arm for each plank.
/// Each plank slides into a slot at the tip of its arm and stops against the hub.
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
                // With a closed top the slots stop one wall thickness short of the top. They start
                // below the bottom face, so the cut is clean there as well.
                let roof = dimensions.closedTop ? dimensions.wallThickness : 0
                let slotHeight = height - roof

                // Slots at the arm tips
                for angle in type.tipSlotAngles {
                    Rectangle(x: armLength + overshoot, y: slotWidth)
                        .aligned(at: .centerY, .minX)
                        .translated(x: hubWidth / 2)
                        .rotated(angle)
                        .extruded(height: slotHeight + overshoot)
                        .translated(z: -overshoot)
                }

                // A plank passing straight through. Open on top, a floor of one wall thickness is
                // left at the bottom, otherwise the slot would split the connector into two
                // separate walls. With a closed top the roof joins the walls instead.
                if type.hasThroughSlot {
                    Rectangle(x: throughLength, y: slotWidth)
                        .aligned(at: .center)
                        .extruded(height: dimensions.closedTop ? slotHeight + overshoot : height - dimensions.wallThickness)
                        .translated(z: dimensions.closedTop ? -overshoot : dimensions.wallThickness)
                }
            }
    }
}
