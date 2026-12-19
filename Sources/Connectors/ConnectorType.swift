import Cadova

/// The kinds of connector the organizer needs. Raw values name the models in the web page.
public enum ConnectorType: String, CaseIterable, Sendable {
    /// Four planks meeting in an X.
    case centre
    /// Like the centre connector, but one plank runs straight through and a plank ends on each side of it.
    case centreThrough
    /// Three planks meeting in a T.
    case edge
    /// Two planks meeting at a right angle.
    case corner
    /// Two planks in a line, extending the length.
    case straight
    /// A bulkhead joining a plank that continues through, so that plank is not shortened.
    case ongoing
    /// One plank end, with a flat back to be taped to the drawer.
    case end

    /// Name shown to people, for example as a model title.
    public var title: String {
        switch self {
        case .centre: "Centre connector"
        case .centreThrough: "Centre connector, one plank through"
        case .edge: "Edge connector"
        case .corner: "Corner connector"
        case .straight: "Straight connector"
        case .ongoing: "Ongoing connector"
        case .end: "End connector"
        }
    }

    /// One line explaining where the connector is used.
    public var summary: String {
        switch self {
        case .centre: "Joins four planks meeting in an X."
        case .centreThrough: "Keeps one plank whole as it runs straight through, with a plank ending on each side of it."
        case .edge: "Joins three planks meeting in a T."
        case .corner: "Joins two planks meeting at a right angle."
        case .straight: "Joins two planks in a line, to make a longer divider."
        case .ongoing: "Attaches a bulkhead to a plank that runs straight through."
        case .end: "Holds one plank end against a drawer wall, with a flat back for duct tape."
        }
    }

    /// Directions of the arms, measured from the +X axis.
    var armAngles: [Angle] {
        switch self {
        case .centre, .centreThrough: [0°, 90°, 180°, 270°]
        case .edge, .ongoing: [0°, 90°, 180°]
        case .corner: [0°, 90°]
        case .straight: [0°, 180°]
        case .end: [0°]
        }
    }

    /// Arms that end in a slot at their tip, where a plank butts against the connector.
    var tipSlotAngles: [Angle] {
        switch self {
        case .ongoing: [90°]
        case .centreThrough: [90°, 270°]
        default: armAngles
        }
    }

    /// True when one plank runs straight through the connector along the X axis.
    var hasThroughSlot: Bool { self == .ongoing || self == .centreThrough }

    /// True when the connector has a flat plate on its back for duct tape.
    var hasTapePlate: Bool { self == .end }
}
