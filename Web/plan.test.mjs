// Run with: npm test   (or: node --test Web/)
// Tests of the plank logic on its own. Expected values are worked out by hand; the comments show how.
import test from 'node:test';
import assert from 'node:assert/strict';
import { withDerived, computePlan, compartments, cellAt, cutList, linksFor, moveAllowed, applyMove } from './plan.js';

// Plank 4 mm thick, clearance 0.2, connector wall 1.6: the centre block of a connector is
// 4 + 0.2 + 2 x 1.6 = 7.4 mm wide, so a plank stops 3.7 mm short of a connector's middle.
const settings = (over = {}) => withDerived({ W: 420, D: 300, T: 4, CL: 0.2, CW: 1.6, SNAP: 10, FRAME: false, SPLIT: false, ...over });

// Dividers as [orientation, position, anchor] or, for free dividers, [orientation, position, anchor, from, to]
const dividers = list => list.map(([o, pos, anchor, a, b], i) => ({ id: i + 1, o, pos, anchor, ...(a === undefined ? {} : { a, b }) }));
const plan = (list, over = {}, junctions = {}) => computePlan({ p: settings(over), user: dividers(list), junctions });

const STARTER = [['v', 210, 150], ['h', 150, 100], ['h', 80, 320]];
const types = m => m.nodes.map(n => n.type).sort().join();
const nodeAt = (m, x, y) => m.nodes.find(n => n.x === x && n.y === y);
const lengths = m => m.segs.map(s => s.len).sort((a, b) => a - b).join();
const near = (a, b, tolerance = 0.01) => assert.ok(Math.abs(a - b) <= tolerance, `expected ${b}, got ${a}`);

test('derived values: hub 7.4, and the frame runs half a hub in', () => {
  near(settings().HUB, 7.4);
  assert.equal(settings().INSET, 0);
  near(settings({ FRAME: true }).INSET, 3.7);
});

test('dividers stop at the walls and at earlier dividers', () => {
  const m = plan(STARTER);
  const [v, h150, h80] = m.planks;
  assert.deepEqual([v.o, v.pos, v.a, v.b], ['v', 210, 0, 300]);
  assert.deepEqual([h150.pos, h150.a, h150.b], [150, 0, 210]);   // anchored left of the vertical one
  assert.deepEqual([h80.pos, h80.a, h80.b], [80, 210, 420]);     // anchored right of it
});

test('connector types of the starter layout', () => {
  const m = plan(STARTER);
  assert.equal(types(m), 'end,end,end,end,ongoing,ongoing');
  assert.equal(nodeAt(m, 210, 150).type, 'ongoing');
});

test('cut lengths follow the connector geometry (worked out by hand)', () => {
  // A plank ends 3.7 mm short of an ongoing connector's middle. An end connector has its 1.6 mm back plate on
  // the wall, so its middle is 1.6 + 3.7 in, and the plank ends a further 3.7: 9.0 from the wall.
  //   vertical divider, wall to wall:   300 - 9 - 9           = 282
  //   horizontal, wall to the vertical: 210 - 9 - 3.7         = 197.3, sawn at 197: lengths are rounded down to whole mm
  assert.equal(lengths(plan(STARTER)), '197,197,282');
  assert.deepEqual(cutList(plan(STARTER)), [[282, 1], [197, 2]]);
});

test('in inches, cut lengths are rounded down to a sixteenth (worked out by hand)', () => {
  // 197.3 mm is 7.768 in: 124.29 sixteenths, so 124/16 = 7 3/4 in = 196.85 mm. 282 mm is 11.102 in: 177.6 sixteenths,
  // so 177/16 = 11 1/16 in = 280.9875 mm. Rounding to the nearest would give 178/16, 0.6 mm longer than the space.
  const m = plan(STARTER, { CUT: 25.4 / 16 });
  assert.equal(lengths(m), '196.85,196.85,280.9875');
  for (const s of m.segs) near((s.len / 25.4 * 16) % 1, 0, 1e-6);
});

test('two planks end to end meet at a straight connector, each losing half a hub there', () => {
  const m = plan([['v', 100, 75, 0, 150], ['v', 100, 225, 150, 300]]);
  assert.equal(nodeAt(m, 100, 150).type, 'straight');
  assert.equal(lengths(m), '137,137');                           // 150 - 9 - 3.7 = 137.3
});

test('frame planks run 3.7 mm in and meet in corner connectors', () => {
  const m = plan([], { FRAME: true });
  assert.equal(types(m), 'corner,corner,corner,corner');
  for (const n of m.nodes) assert.ok([3.7, 416.3].includes(n.x) && [3.7, 296.3].includes(n.y));
  assert.equal(lengths(m), '285,285,405,405');                   // 420 - 2 x 7.4 = 405.2 and 300 - 2 x 7.4 = 285.2
});

test('a divider inside a frame stops at the frame planks', () => {
  const m = plan([['v', 210, 150]], { FRAME: true });
  const divider = m.planks.find(p => p.id);
  assert.deepEqual([divider.a, divider.b], [3.7, 296.3]);
  assert.equal(m.nodes.filter(n => n.type === 'ongoing').length, 2);
  assert.equal(m.segs.find(s => s.pos === 210).len, 285);        // 292.6 - 3.7 - 3.7 = 285.2
});

test('a free divider stops exactly where it was drawn, and two of them make a corner', () => {
  const m = plan([['v', 200, 50, 0, 100], ['h', 100, 310, 200, 420]]);
  assert.equal(nodeAt(m, 200, 100).type, 'corner');
  assert.equal(types(m), 'corner,end,end');
});

test('a T runs through by default, is cut when the checkbox is on, and a junction can differ', () => {
  const T = [['v', 200, 150, 0, 300], ['h', 150, 250, 200, 300]];
  assert.equal(nodeAt(plan(T), 200, 150).type, 'ongoing');
  assert.equal(plan(T).segs.length, 2);
  assert.equal(nodeAt(plan(T, { SPLIT: true }), 200, 150).type, 'edge');
  assert.equal(plan(T, { SPLIT: true }).segs.length, 3);
  assert.equal(nodeAt(plan(T, {}, { '200.0,150.0': 'cut' }), 200, 150).type, 'edge');
  assert.equal(nodeAt(plan(T, { SPLIT: true }, { '200.0,150.0': 'through' }), 200, 150).type, 'ongoing');
  assert.ok(plan(T).tees.has('200.0,150.0'));
});

test('a crossing, or planks on both sides, cut the long plank into a real centre connector by default', () => {
  const crossing = plan([['v', 200, 150, 0, 300], ['h', 150, 200, 100, 300]]);
  assert.equal(nodeAt(crossing, 200, 150).type, 'centre');
  assert.equal(crossing.segs.length, 4);
  assert.equal(crossing.tees.get('200.0,150.0').kind, 'crossing', 'and the junction offers a choice');
  const both = plan([['v', 200, 150, 0, 300], ['h', 150, 100, 0, 200], ['h', 150, 300, 200, 420]]);
  assert.equal(nodeAt(both, 200, 150).type, 'centre');
  assert.equal(both.segs.length, 4);
  // two halves of the vertical: 150 - 9 - 3.7 = 137.3; left horizontal: 200 - 9 - 3.7 = 187.3; right: 220 - 12.7 = 207.3
  assert.equal(lengths(both), '137,137,187,207');
});

test('three pieces meeting can be joined into one long plank, only when asked', () => {
  const pieces = [['v', 200, 75, 0, 150], ['v', 200, 225, 150, 300], ['h', 150, 250, 200, 300]];
  assert.equal(nodeAt(plan(pieces), 200, 150).type, 'edge');
  assert.equal(plan(pieces).tees.get('200.0,150.0').join, true);
  const joined = plan(pieces, {}, { '200.0,150.0': 'through' });
  assert.equal(nodeAt(joined, 200, 150).type, 'ongoing');
  assert.equal(joined.segs.length, 2);
  // 300 - 9 - 9 = 282 for the joined plank
  assert.ok(joined.segs.some(s => s.len === 282));
  // without anything ending on them they stay a straight connector, with no choice
  const straight = plan(pieces.slice(0, 2));
  assert.equal(nodeAt(straight, 200, 150).type, 'straight');
  assert.equal(straight.tees.size, 0);
});

test('compartment sizes (worked out by hand)', () => {
  // v at 210, h at 150 on the left (0..210) and at 80 on the right: four compartments, half a plank lost per divider
  const sizes = cells => cells.map(c => `${c.w} x ${c.h}`).sort().join('; ');
  assert.equal(sizes(compartments(plan(STARTER))), '208 x 148; 208 x 148; 208 x 218; 208 x 78');
  // inside a frame it starts at 3.7 + 2 = 5.7 from the wall: 208 - 5.7 = 202.3 and 148 - 5.7 = 142.3
  const framed = compartments(plan(STARTER, { FRAME: true }));
  assert.ok(framed.some(c => Math.abs(c.w - 202.3) < 0.01 && Math.abs(c.h - 142.3) < 0.01), sizes(framed));
  assert.equal(framed.length, 4);
});

test('cellAt finds the compartment under a point', () => {
  const m = plan(STARTER);
  const cell = cellAt(m, { x: 300, y: 40 });
  near(cell.w, 208); near(cell.h, 78);
  assert.equal(cellAt(m, { x: 1000, y: 1000 }), undefined);
});

test('a free divider that ends in the open leaves no closed rectangle to label', () => {
  assert.deepEqual(compartments(plan([['v', 200, 50, 0, 150]])), []);
});

test('moving a divider drags the free divider that ends on it', () => {
  const user = dividers([['v', 200, 50, 0, 100], ['h', 100, 310, 200, 420]]);
  const m = computePlan({ p: settings(), user, junctions: {} });
  const links = linksFor(user, m.planks, user[0]);
  assert.equal(links.followers.length, 1);
  assert.ok(moveAllowed(links, 250));
  assert.ok(!moveAllowed(links, 419.5), 'the follower would be shorter than 1 mm');
  applyMove(user[0], links, 250);
  assert.deepEqual([user[0].pos, user[1].a, user[1].b], [250, 250, 420]);
});

test('a divider cannot slide off the end of the one it rests on', () => {
  const user = dividers([['v', 300, 100, 0, 200], ['h', 100, 200, 100, 300]]);
  const m = computePlan({ p: settings(), user, junctions: {} });
  const links = linksFor(user, m.planks, user[1]);
  assert.ok(moveAllowed(links, 150));
  assert.ok(moveAllowed(links, 200), 'the end itself is still connected, as a corner');
  assert.ok(!moveAllowed(links, 250));
});

test('a divider stays on its side of the one it stops at: moving across would flip it', () => {
  // h at y 150 was placed left of the vertical divider (anchor x 100), so it stops at the vertical one from the left.
  const user = dividers(STARTER);
  const m = computePlan({ p: settings(), user, junctions: {} });
  const links = linksFor(user, m.planks, user[0]);
  assert.ok(moveAllowed(links, 120), 'moving right of its anchor 100 and left of 320 is fine');
  assert.ok(!moveAllowed(links, 90), 'moving left of the anchor (100) would put the divider on the other side');
  assert.ok(!moveAllowed(links, 330), 'and so would moving past the right-hand one (anchor 320)');
});

// MARK: - Centre connector with one plank through

const CROSSING = [['v', 200, 150, 0, 300], ['h', 150, 200, 100, 300]];                              // two planks crossing at (200, 150)
const BOTH_SIDES = [['v', 200, 150, 0, 300], ['h', 150, 100, 0, 200], ['h', 150, 300, 200, 420]]; // planks ending on both sides of a long one

test('a crossing can keep either plank whole, and the other is cut into two that end on it', () => {
  const both = plan(CROSSING);
  assert.equal(nodeAt(both, 200, 150).type, 'centre');
  assert.deepEqual(both.tees.get('200.0,150.0'), { kind: 'crossing', keep: null });

  // Keep the vertical plank whole: it stays 0..300, the horizontal one is cut into 100..200 and 200..300
  const keepV = plan(CROSSING, {}, { '200.0,150.0': 'v' });
  assert.equal(nodeAt(keepV, 200, 150).type, 'centreThrough');
  assert.equal(keepV.segs.length, 3);
  assert.deepEqual(keepV.tees.get('200.0,150.0'), { kind: 'crossing', keep: 'v' });
  //   vertical, wall to wall:           300 - 9 - 9      = 282
  //   each half of the horizontal one:  100 - 9 - 3.7    = 87.3
  assert.equal(lengths(keepV), '87,87,282');

  // Keep the horizontal plank whole instead: 200 long between its two ends (100..300), the vertical one in two halves
  const keepH = plan(CROSSING, {}, { '200.0,150.0': 'h' });
  assert.equal(nodeAt(keepH, 200, 150).type, 'centreThrough');
  assert.equal(keepH.segs.length, 3);
  //   horizontal whole: 200 - 9 - 9 = 182;  vertical halves: 150 - 9 - 3.7 = 137.3
  assert.equal(lengths(keepH), '137,137,182');
  assert.deepEqual(nodeAt(keepH, 200, 150).through.map(s => s.o), ['h']);
});

test('planks ending on both sides of a long one can keep it whole', () => {
  assert.equal(nodeAt(plan(BOTH_SIDES), 200, 150).type, 'centre');
  assert.deepEqual(plan(BOTH_SIDES).tees.get('200.0,150.0'), { kind: 'twoSided', cut: true });
  const whole = plan(BOTH_SIDES, {}, { '200.0,150.0': 'through' });
  assert.equal(nodeAt(whole, 200, 150).type, 'centreThrough');
  assert.equal(whole.segs.length, 3);
  assert.deepEqual(whole.tees.get('200.0,150.0'), { kind: 'twoSided', cut: false });
  //   vertical whole: 282;  left: 200 - 9 - 3.7 = 187.3;  right: 220 - 9 - 3.7 = 207.3
  assert.equal(lengths(whole), '187,207,282');
});

test('the checkbox does not decide these junctions, and a choice that does not fit is ignored', () => {
  assert.equal(nodeAt(plan(CROSSING, { SPLIT: true }), 200, 150).type, 'centre');
  assert.equal(nodeAt(plan(CROSSING, { SPLIT: false }, { '200.0,150.0': 'through' }), 200, 150).type, 'centre', '"through" means nothing at a crossing');
  assert.equal(nodeAt(plan(BOTH_SIDES, {}, { '200.0,150.0': 'h' }), 200, 150).type, 'centre', '"h" means nothing with planks on both sides');
  // and a leftover crossing choice on a plain T does nothing
  const T = [['v', 200, 150, 0, 300], ['h', 150, 250, 200, 300]];
  assert.equal(nodeAt(plan(T, {}, { '200.0,150.0': 'v' }), 200, 150).type, 'ongoing');
});

test('every plank still meets its connector: no plank is left uncut at a centre connector', () => {
  for (const [dividers, junctions] of [[CROSSING, { '200.0,150.0': 'v' }], [CROSSING, { '200.0,150.0': 'h' }], [BOTH_SIDES, { '200.0,150.0': 'through' }]]) {
    const m = plan(dividers, {}, junctions);
    const node = nodeAt(m, 200, 150);
    assert.equal(node.arms.length, 2, 'two planks end here');
    assert.equal(node.through.length, 1, 'one plank runs through');
    assert.equal(node.arms[0], { N: 'S', S: 'N', E: 'W', W: 'E' }[node.arms[1]], 'on opposite sides');
  }
});
