import Cadova

/// A small block with five slots of growing width, to find the clearance that suits your wood and printer
/// before printing a whole set of connectors. Slide a scrap of the plank into each slot: the snuggest slot
/// that still lets it in without force shows the clearance to use.
///
/// The slots are made like the connectors', so they fit the same: closed on top under a top one wall thick, open at
/// the front and at the bottom, with the same chamfer along their bottom edges. They go `armLength` deep. The wider
/// margin at the left, with its cut corner at the back, tells the ends apart: the narrowest slot is next to it.
public struct FitTest: Geometry3D {
    /// Extra width of each slot over the plank thickness, from the cut corner outwards, in millimetres.
    public static let clearances: [Double] = [0.1, 0.2, 0.3, 0.4, 0.5]
    public static let height = 12.0
    /// Space left of the first slot, so the cut corner never reaches a slot
    static let leftMargin = 6.0
    static let cornerCut = 4.0

    var plankThickness: Double
    var armLength: Double
    var wallThickness: Double

    public init(plankThickness: Double, armLength: Double, wallThickness: Double) {
        self.plankThickness = plankThickness
        self.armLength = armLength
        self.wallThickness = wallThickness
    }

    public var body: any Geometry3D {
        let wall = wallThickness
        let widths = Self.clearances.map { plankThickness + $0 }
        // Left edge of each slot: the margin, then each earlier slot and wall
        let starts = widths.indices.map { i in Self.leftMargin + widths[..<i].reduce(0) { $0 + $1 + wall } }
        let length = Self.leftMargin + widths.reduce(0) { $0 + $1 + wall }
        let depth = armLength + wall
        let cut = Self.cornerCut
        let overshoot = 1.0

        Rectangle(x: length, y: depth)
            .subtracting {
                // Cut corner at the back left
                Polygon([[-overshoot, depth - cut - overshoot], [cut + overshoot, depth + overshoot], [-overshoot, depth + overshoot]])
            }
            .extruded(height: Self.height)
            .subtracting {
                for (start, width) in zip(starts, widths) {
                    // A top of one wall thickness is left, and the slot is open at the front and the bottom
                    Box(x: width, y: armLength + overshoot, z: Self.height - wall + overshoot)
                        .translated(x: start, y: -overshoot, z: -overshoot)
                    slotChamferCutter(width: width, length: armLength + overshoot)
                        .rotated(z: 90°)
                        .translated(x: start + width / 2, y: -overshoot)
                }
            }
    }
}
