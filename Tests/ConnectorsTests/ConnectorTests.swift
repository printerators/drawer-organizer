import Cadova
import Testing
@testable import Connectors

/// Reference dimensions: plank 4, clearance 0.2, wall 1.6, arm 20, height 30.
/// Derived by hand: slot width 4.2, hub width 7.4, arm 20 + half hub 3.7 = 23.7 from the centre.
private let dimensions = ConnectorDimensions(plankThickness: 4, height: 30, armLength: 20, wallThickness: 1.6)

private struct Expected {
    var type: ConnectorType
    var width: Double   // X size
    var depth: Double   // Y size
    var area: Double    // footprint area, mm²
    var extraVolume: Double = 0  // volume not accounted for by area × height
}

private let hub = 7.4 * 7.4          // 54.76
private let arm = 20 * 7.4           // 148 per arm (beyond the hub)
private let slot = 20 * 4.2          // 84 per tip slot
private let top = slot * 1.6         // 134.4: the 1.6 top left over each tip slot, which the area leaves out
private let throughSlot = 47.4 * 4.2 * (30 - 1.6)   // the through slot, from the bottom up to its top
// The 0.5 mm chamfers along both bottom edges of a slot: two triangles of 0.5 x 0.5 / 2, so 0.25 mm² along the slot
private let tipChamfer = 0.25 * 20          // 5 along a 20 mm tip slot
private let throughChamfer = 0.25 * 47.4    // 11.85 along the through slot, which runs the full 47.4

private let cases: [Expected] = [
    .init(type: .centre,   width: 47.4, depth: 47.4, area: hub + 4 * arm - 4 * slot, extraVolume: 4 * (top - tipChamfer)),
    // One plank runs through (a 47.4 x 4.2 slot under a 1.6 top) and a plank ends on each side: two tip slots
    .init(type: .centreThrough, width: 47.4, depth: 47.4, area: hub + 4 * arm - 2 * slot,
          extraVolume: 2 * (top - tipChamfer) - throughSlot - throughChamfer),
    .init(type: .edge,     width: 47.4, depth: 27.4, area: hub + 3 * arm - 3 * slot, extraVolume: 3 * (top - tipChamfer)),
    .init(type: .corner,   width: 27.4, depth: 27.4, area: hub + 2 * arm - 2 * slot, extraVolume: 2 * (top - tipChamfer)),
    .init(type: .straight, width: 47.4, depth: 7.4,  area: hub + 2 * arm - 2 * slot, extraVolume: 2 * (top - tipChamfer)),
    // Through slot spans the full 47.4 length under a 1.6 top, plus one tip slot for the bulkhead
    .init(type: .ongoing,  width: 47.4, depth: 27.4, area: hub + 3 * arm - slot,
          extraVolume: top - tipChamfer - throughSlot - throughChamfer),
    // Back plate: 1.6 thick and 22.2 (3 hub widths) wide, against the back of the hub
    .init(type: .end,      width: 29.0, depth: 22.2, area: hub + arm - slot + 1.6 * 22.2, extraVolume: top - tipChamfer),
]

@Test(arguments: cases)
private func `connector has expected size and volume`(expected: Expected) async throws {
    let (bounds, volume, pieces) = try await ModelFileGenerator.evaluate(environment: { $0.tolerance = 0.2 }) { evaluator in
        let geometry = Connector(type: expected.type, dimensions: dimensions)
        return (
            await evaluator.bounds(of: geometry),
            await evaluator.measurements(of: geometry).volume,
            await evaluator.components(of: geometry).count
        )
    }
    let size = try #require(bounds).size
    #expect(abs(size.x - expected.width) < 0.01)
    #expect(abs(size.y - expected.depth) < 0.01)
    #expect(abs(size.z - 30) < 0.01)
    #expect(abs(volume - (expected.area * 30 + expected.extraVolume)) < 1)
    #expect(pieces == 1)
}

@Test func `all connector types are covered`() {
    #expect(Set(cases.map(\.type)) == Set(ConnectorType.allCases))
}

/// Each rounded corner removes (1 - π/4) r² from a convex corner and adds the same to a concave one.
/// A corner connector (an L) has 5 convex corners (the outer corner of the hub, and two on each arm tip)
/// and 1 concave corner.
@Test func `rounding corners changes the volume as calculated`() async throws {
    let outer = 1.0, inner = 2.0
    var rounded = dimensions
    rounded.outerCornerRadius = outer
    rounded.innerCornerRadius = inner

    func volume(_ dimensions: ConnectorDimensions) async throws -> Double {
        try await ModelFileGenerator.evaluate(environment: { $0.tolerance = 0.2 }) { evaluator in
            await evaluator.measurements(of: Connector(type: .corner, dimensions: dimensions)).volume
        }
    }
    let corner = 1 - Double.pi / 4
    let expectedChange = corner * (-5 * outer * outer + 1 * inner * inner) * 30
    let change = try await volume(rounded) - volume(dimensions)
    #expect(abs(change - expectedChange) < 1)
}

@Test func `outer radius is limited to the wall thickness`() async throws {
    func volume(outerRadius: Double) async throws -> Double {
        var modified = dimensions
        modified.outerCornerRadius = outerRadius
        let d = modified
        return try await ModelFileGenerator.evaluate(environment: { $0.tolerance = 0.2 }) { evaluator in
            await evaluator.measurements(of: Connector(type: .centre, dimensions: d)).volume
        }
    }
    // The wall is 1.6, so asking for 5 gives the same part as asking for 1.6
    let limited = try await volume(outerRadius: 5)
    let atWall = try await volume(outerRadius: 1.6)
    #expect(abs(limited - atWall) < 0.01)
    #expect(limited < (try await volume(outerRadius: 0)))
}

@Test func `rounded connectors stay in one piece`() async throws {
    var modified = dimensions
    modified.outerCornerRadius = 1.5
    modified.innerCornerRadius = 3
    let rounded = modified
    for type in ConnectorType.allCases {
        let pieces = try await ModelFileGenerator.evaluate(environment: { $0.tolerance = 0.2 }) { evaluator in
            await evaluator.components(of: Connector(type: type, dimensions: rounded)).count
        }
        #expect(pieces == 1, "\(type) should be one solid")
    }
}

/// A ray fired from outside into each slot, along its centre line at mid height, must travel the full
/// slot and first hit the hub wall. A thin skin across the slot mouth would stop it at the arm tip.
@Test(arguments: ConnectorType.allCases)
private func `slot mouths are open`(type: ConnectorType) async throws {
    var modified = dimensions
    modified.outerCornerRadius = 1
    modified.innerCornerRadius = 2
    let rounded = modified
    let hubFace = 7.4 / 2          // where the slot ends, measured from the centre
    let start = 30.0               // outside the arm tip (23.7)

    let results = try await ModelFileGenerator.evaluate(environment: { $0.tolerance = 0.2 }) { evaluator in
        var firstHits: [Double?] = []
        for angle in type.tipSlotAngles {
            let (c, s) = (cos(angle), sin(angle))
            let hits = await evaluator.surfaces(
                of: Connector(type: type, dimensions: rounded),
                from: Vector3D(start * c, start * s, 15),
                in: Direction3D(x: -c, y: -s)
            )
            firstHits.append(hits.first?.distance)
        }
        return firstHits
    }
    for distance in results {
        #expect(abs((distance ?? -1) - (start - hubFace)) < 0.05, "slot of \(type) is blocked at \(String(describing: distance))")
    }
}

/// The through slot of an ongoing connector must open at both ends: a ray along it meets nothing.
@Test(arguments: [ConnectorType.ongoing, .centreThrough])
private func `through slot is open at both ends`(type: ConnectorType) async throws {
    var modified = dimensions
    modified.outerCornerRadius = 1
    modified.innerCornerRadius = 2
    let rounded = modified
    let crossings = try await ModelFileGenerator.evaluate(environment: { $0.tolerance = 0.2 }) { evaluator in
        await evaluator.surfaces(
            of: Connector(type: type, dimensions: rounded),
            from: Vector3D(30, 0, 15),
            in: .negativeX
        ).count
    }
    #expect(crossings == 0)
}

// MARK: - Top

/// From above, a ray over a slot hits the top (at 30, underside at 28.4) and then nothing more.
/// Slots are open at the arm tip and at the bottom, so a ray along or up into a slot finds no top until 28.4.
@Test(arguments: ConnectorType.allCases)
private func `every slot is closed on top and open at the tip and the bottom`(type: ConnectorType) async throws {
    var modified = dimensions
    modified.outerCornerRadius = 1
    modified.innerCornerRadius = 2
    let rounded = modified
    let hubFace = 7.4 / 2
    let start = 30.0
    let slotMiddle = hubFace + 10      // 13.7 along the slot

    let (fromAbove, along, fromBelow) = try await ModelFileGenerator.evaluate(environment: { $0.tolerance = 0.2 }) { evaluator in
        let geometry = Connector(type: type, dimensions: rounded)
        var above: [[SurfaceCrossing]] = [], along: [Double?] = [], below: [[SurfaceCrossing]] = []
        for angle in type.tipSlotAngles {
            let (c, s) = (cos(angle), sin(angle))
            above.append(await evaluator.surfaces(of: geometry, from: Vector3D(slotMiddle * c, slotMiddle * s, 40), in: .negativeZ))
            below.append(await evaluator.surfaces(of: geometry, from: Vector3D(slotMiddle * c, slotMiddle * s, -10), in: .positiveZ))
            along.append(await evaluator.surfaces(of: geometry, from: Vector3D(start * c, start * s, 15), in: Direction3D(x: -c, y: -s)).first?.distance)
        }
        return (above, along, below)
    }
    for crossings in fromAbove {
        #expect(crossings.count == 2)
        #expect(abs((crossings.first?.position.z ?? 0) - 30) < 0.01)
        #expect(abs((crossings.last?.position.z ?? 0) - 28.4) < 0.01)
    }
    for distance in along { #expect(abs((distance ?? -1) - (start - hubFace)) < 0.05) }
    // From below the ray enters the slot, and meets the underside of the top at 28.4 before leaving at 30
    for crossings in fromBelow {
        #expect(crossings.count == 2)
        #expect(abs((crossings.first?.position.z ?? 0) - 28.4) < 0.01)
    }
}

/// The through slot is covered too: from above, a ray over it meets only the top, and from below only its underside.
@Test(arguments: [ConnectorType.ongoing, .centreThrough])
private func `through slot is closed on top and open at the bottom`(type: ConnectorType) async throws {
    let (fromAbove, fromBelow) = try await ModelFileGenerator.evaluate(environment: { $0.tolerance = 0.2 }) { evaluator in
        let geometry = Connector(type: type, dimensions: dimensions)
        // 15 along the through slot, beyond the hub, where no other slot crosses it
        return (
            await evaluator.surfaces(of: geometry, from: Vector3D(15, 0, 40), in: .negativeZ).map(\.position.z),
            await evaluator.surfaces(of: geometry, from: Vector3D(15, 0, -10), in: .positiveZ).map(\.position.z)
        )
    }
    #expect(fromAbove.count == 2 && abs(fromAbove[0] - 30) < 0.01 && abs(fromAbove[1] - 28.4) < 0.01)
    #expect(fromBelow.count == 2 && abs(fromBelow[0] - 28.4) < 0.01)
}

/// Across a slot near the bottom, the chamfer makes it wider: at 0.2 above the bed the slot is 4.2 + 2 x (0.5 - 0.2)
/// = 4.8 wide, and from 0.5 up it is the plain 4.2. Checked across a tip slot and across the through slot.
@Test(arguments: [(ConnectorType.straight, 13.7), (.ongoing, 13.7)])
private func `the bottom edges of every slot are chamfered`(type: ConnectorType, along: Double) async throws {
    func width(at z: Double) async throws -> Double? {
        let crossings = try await ModelFileGenerator.evaluate(environment: { $0.tolerance = 0.2 }) { evaluator in
            // across the arm at x = 13.7, from outside: in at the wall, out into the slot, in at the far wall, out
            await evaluator.surfaces(of: Connector(type: type, dimensions: dimensions), from: Vector3D(along, -30, z), in: .positiveY).map(\.position.y)
        }
        // the slot is the gap between the two walls closest to y = 0
        let inside = crossings.filter { abs($0) < 3.7 - 0.01 }
        guard inside.count == 2 else { return nil }
        return inside[1] - inside[0]
    }
    let near = try await width(at: 0.2), above = try await width(at: 1)
    #expect(abs((near ?? 0) - 4.8) < 0.01, "\(type) slot at z 0.2 is \(String(describing: near)) wide")
    #expect(abs((above ?? 0) - 4.2) < 0.01, "\(type) slot at z 1 is \(String(describing: above)) wide")
}

/// The top is as thick as the walls: with 2.4 mm walls, its underside is at 30 - 2.4 = 27.6.
@Test func `the top follows the wall thickness`() async throws {
    var modified = dimensions
    modified.wallThickness = 2.4
    let thick = modified
    let crossings = try await ModelFileGenerator.evaluate(environment: { $0.tolerance = 0.2 }) { evaluator in
        // The hub is 4.2 + 2 x 2.4 = 9, so the slot of the first arm runs from 4.5 to 24.5
        await evaluator.surfaces(of: Connector(type: .straight, dimensions: thick), from: Vector3D(14.5, 0, 40), in: .negativeZ).map(\.position.z)
    }
    #expect(crossings.count == 2)
    #expect(abs((crossings.last ?? 0) - 27.6) < 0.01)
}


// MARK: - Fit test

/// Plank 4, wall 1.6, arm 20, five slots 4.1 to 4.5 wide (21.5 mm in all), block height 12.
///   length  = 6 left margin + 21.5 + 5 walls of 1.6         = 35.5
///   depth   = arm + back wall                               = 21.6
///   volume  = 35.5 x 21.6 x 12                              = 9201.6
///           - slots 21.5 x 20 x (12 - 1.6 top)              = 4472
///           - the cut corner, a 4 x 4 triangle over the full height = 8 x 12 = 96
///           - the chamfers, 0.25 mm² along each 20 mm slot  = 5 x 5 = 25
private let fitTestVolume: Double = 9201.6 - 4472 - 96 - 25

private func fitTest() -> FitTest { FitTest(plankThickness: 4, armLength: 20, wallThickness: 1.6) }

@Test func `fit test has the calculated size and volume and is one solid`() async throws {
    let (bounds, volume, pieces) = try await ModelFileGenerator.evaluate(environment: { _ in }) { evaluator in
        (await evaluator.bounds(of: fitTest()), await evaluator.measurements(of: fitTest()).volume, await evaluator.components(of: fitTest()).count)
    }
    let size = try #require(bounds).size
    #expect(abs(size.x - 35.5) < 0.01)
    #expect(abs(size.y - 21.6) < 0.01)
    #expect(abs(size.z - 12) < 0.01)
    #expect(abs(volume - fitTestVolume) < 1)
    #expect(pieces == 1)
}

/// A ray across the block at mid height crosses each slot: its width must be the plank plus the clearance.
@Test func `fit test slots are a tenth to half a millimetre wider than the plank`() async throws {
    let crossings = try await ModelFileGenerator.evaluate(environment: { _ in }) { evaluator in
        await evaluator.surfaces(of: fitTest(), from: Vector3D(-5, 10, 6), in: .positiveX)
    }
    // in at the left end, then out and in for each slot, then out at the right end
    #expect(crossings.count == 12)
    let widths: [Double] = stride(from: 1, to: crossings.count - 1, by: 2).map { crossings[$0 + 1].position.x - crossings[$0].position.x }
    let expected: [Double] = [4.1, 4.2, 4.3, 4.4, 4.5]
    #expect(widths.count == 5)
    for (width, wanted) in zip(widths, expected) { #expect(abs(width - wanted) < 0.01) }
    // the narrowest slot is next to the wide left margin: it starts at x = 6
    #expect(abs(crossings[1].position.x - 6) < 0.01)
}

/// The first slot runs from x 6 to 10.1 and is 20 deep. Like a connector's slots it is open at the front, so a ray
/// along it only stops at the slot's end, closed on top, so a ray from above meets the top (12 down to 10.4), and
/// open at the bottom, so a ray from below meets nothing until the underside of the top at 10.4. Near the bed the
/// chamfer widens it to 4.1 + 2 x (0.5 - 0.2) = 4.7.
@Test func `fit test slots are made like the connectors'`() async throws {
    let (front, above, below, nearBed) = try await ModelFileGenerator.evaluate(environment: { _ in }) { evaluator in
        (
            await evaluator.surfaces(of: fitTest(), from: Vector3D(8, -5, 6), in: .positiveY).first?.position.y,
            await evaluator.surfaces(of: fitTest(), from: Vector3D(8, 10, 30), in: .negativeZ).map(\.position.z),
            await evaluator.surfaces(of: fitTest(), from: Vector3D(8, 10, -5), in: .positiveZ).map(\.position.z),
            await evaluator.surfaces(of: fitTest(), from: Vector3D(-5, 10, 0.2), in: .positiveX).map(\.position.x)
        )
    }
    #expect(abs((front ?? -1) - 20) < 0.01)
    #expect(above.count == 2 && abs(above[0] - 12) < 0.01 && abs(above[1] - 10.4) < 0.01)
    #expect(below.count == 2 && abs(below[0] - 10.4) < 0.01)
    #expect(nearBed.count >= 3 && abs(nearBed[2] - nearBed[1] - 4.7) < 0.01)
}
