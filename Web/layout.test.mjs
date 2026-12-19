// Run with: node --test Web/
import test from 'node:test';
import assert from 'node:assert/strict';
import { suggestLayout } from './layout.js';

const near = (actual, expected, tolerance = 0.11, message = '') =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${message} expected ${expected}, got ${actual}`);

// The editor's rule for how far a divider extends: from its anchor it runs to the nearest earlier
// perpendicular divider (or the wall) on each side. Copied here so the layout is checked against it.
function simulate(dividers, W, D, frame, inset) {
  const i = inset;
  const planks = frame
    ? [{ o: 'h', pos: i, a: i, b: W - i }, { o: 'h', pos: D - i, a: i, b: W - i }, { o: 'v', pos: i, a: i, b: D - i }, { o: 'v', pos: W - i, a: i, b: D - i }]
    : [];
  const placed = [];
  for (const d of dividers) {
    let lo = 0, hi = d.o === 'v' ? D : W;
    for (const q of planks) {
      if (q.o === d.o || d.pos < q.a - 0.01 || d.pos > q.b + 0.01) continue;
      if (q.pos <= d.anchor) lo = Math.max(lo, q.pos); else hi = Math.min(hi, q.pos);
    }
    const plank = { o: d.o, pos: d.pos, a: lo, b: hi };
    planks.push(plank);
    placed.push(plank);
  }
  return placed;
}

// Every divider must stop where the layout meant it to, and every item must fit its compartment
function checkLayout(result, input) {
  assert.ok(result.ok, result.message);
  const { W, D, T, frame = false, frameInset = 0, room = 4 } = input;
  const placed = simulate(result.dividers, W, D, frame, frameInset);
  result.dividers.forEach((d, i) => {
    near(placed[i].a, d.expect[0], 0.01, `divider ${i} start`);
    near(placed[i].b, d.expect[1], 0.01, `divider ${i} end`);
  });
  for (const cell of result.cells) {
    assert.ok(cell.x0 >= -0.01 && cell.y0 >= -0.01 && cell.x1 <= W + 0.01 && cell.y1 <= D + 0.01, 'cell inside the drawer');
    if (cell.empty) continue;
    assert.ok(cell.x1 - cell.x0 >= cell.item.w + room - 0.11, `${cell.name} wide enough: ${cell.x1 - cell.x0} for ${cell.item.w}`);
    assert.ok(cell.y1 - cell.y0 >= cell.item.h + room - 0.11, `${cell.name} deep enough: ${cell.y1 - cell.y0} for ${cell.item.h}`);
  }
  // Compartments don't overlap
  const c = result.cells;
  for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) {
    const overlapX = Math.min(c[i].x1, c[j].x1) - Math.max(c[i].x0, c[j].x0);
    const overlapY = Math.min(c[i].y1, c[j].y1) - Math.max(c[i].y0, c[j].y0);
    assert.ok(overlapX <= 0.01 || overlapY <= 0.01, `${c[i].name} overlaps ${c[j].name}`);
  }
}

test('four 100 mm squares in 400 x 300 make an even 2 x 2 grid (worked out by hand)', () => {
  // Each cell needs 100 + 4 plank = 104. The 2 x 2 arrangement stretches least.
  // A strip pitch is 404 / 2 = 202, so the vertical divider is at 202 - 2 = 200.
  // A cell pitch is 304 / 2 = 152, so the horizontal dividers are at 152 - 2 = 150.
  const input = { W: 400, D: 300, T: 4, room: 0, mode: 'fill', items: Array.from({ length: 4 }, (_, i) => ({ name: `Box ${i}`, length: 100, width: 100 })) };
  const result = suggestLayout(input);
  checkLayout(result, input);
  assert.equal(result.dividers.length, 3);
  const sorted = [...result.dividers].sort((a, b) => a.o.localeCompare(b.o) || a.pos - b.pos);
  assert.deepEqual(sorted.map(d => [d.o, d.pos]), [['h', 150], ['h', 150], ['v', 200]]);
  assert.equal(result.stats.emptyCells, 0);
  // Inside each compartment: from the wall to half a plank before the divider at 200, so 198 wide
  const widths = result.cells.map(c => +(c.x1 - c.x0).toFixed(1)).sort((a, b) => a - b);
  assert.deepEqual(widths, [198, 198, 198, 198]);
});

test('fill mode makes one compartment per item and n - 1 dividers', () => {
  const input = {
    W: 420, D: 300, T: 4, room: 4, mode: 'fill',
    items: [
      { name: 'Fork', length: 190, width: 30 }, { name: 'Spoon', length: 190, width: 40 },
      { name: 'Knife', length: 220, width: 30 }, { name: 'Whisk', length: 280, width: 60 },
      { name: 'Peeler', length: 160, width: 45 }, { name: 'Tape', length: 80, width: 80 },
    ],
  };
  const result = suggestLayout(input);
  checkLayout(result, input);
  assert.equal(result.cells.length, 6);
  assert.equal(result.stats.emptyCells, 0);
  assert.equal(result.dividers.length, 5);
  // The compartments fill the drawer: pitches add up to the whole drawer
  const area = result.cells.reduce((s, c) => s + (c.x1 - c.x0 + 4) * (c.y1 - c.y0 + 4), 0);
  near(area, (420 + 4) * (300 + 4), 1, 'compartments cover the drawer');
});

test('snug mode: any space left around an item is either too small to use or its own open compartment', () => {
  const input = {
    W: 400, D: 300, T: 4, room: 4, mode: 'snug',
    items: [{ name: 'Pen', length: 150, width: 20 }, { name: 'Ruler', length: 200, width: 30 }],
  };
  const result = suggestLayout(input);
  checkLayout(result, input);
  assert.ok(result.stats.emptyCells >= 1, 'leftover becomes an open compartment');
  assert.equal(result.dividers.length, result.cells.length - 1);
  // 30 mm inside plus a plank is the smallest leftover worth an open compartment
  for (const cell of result.cells.filter(c => !c.empty)) {
    const slackX = cell.x1 - cell.x0 - cell.item.w - 4, slackY = cell.y1 - cell.y0 - cell.item.h - 4;
    assert.ok(slackX < 34 + 0.11 && slackY < 34 + 0.11, `${cell.name} has slack ${slackX.toFixed(1)} x ${slackY.toFixed(1)}`);
  }
});

test('snug mode gives a lone item exactly its own size and two open compartments (worked out by hand)', () => {
  // One 100 x 50 item in 300 x 200 with no extra room: its cell needs 104 x 54 (or turned, 54 x 104).
  // What is left over, 250 or 100 mm, is big enough to be open compartments.
  const input = { W: 300, D: 200, T: 4, room: 0, mode: 'snug', items: [{ name: 'Item', length: 100, width: 50 }] };
  const result = suggestLayout(input);
  checkLayout(result, input);
  assert.equal(result.cells.length, 3);
  assert.equal(result.stats.emptyCells, 2);
  assert.equal(result.dividers.length, 2);
  const item = result.cells.find(c => !c.empty);
  near(item.x1 - item.x0, item.item.w, 0.11, 'width is exactly the item');
  near(item.y1 - item.y0, item.item.h, 0.11, 'depth is exactly the item');
});

test('snug mode splits the space under a short item into an open compartment', () => {
  // Ruler 300 x 30 and Pen 60 x 20 in a 400 x 300 drawer share a row when laid along X. The pen is far
  // shorter than the ruler, so it gets its own size with an open compartment next to it.
  const input = { W: 400, D: 300, T: 4, room: 0, mode: 'snug', items: [{ name: 'Ruler', length: 300, width: 30 }, { name: 'Pen', length: 60, width: 20 }] };
  const result = suggestLayout(input);
  checkLayout(result, input);
  const pen = result.cells.find(c => c.name === 'Pen');
  near(pen.x1 - pen.x0, pen.item.w, 0.11, 'pen width');
  near(pen.y1 - pen.y0, pen.item.h, 0.11, 'pen depth');
  assert.equal(result.dividers.length, result.cells.length - 1);
});

test('snug mode needs no more dividers than fill mode plus the open compartments it makes', () => {
  const items = [{ name: 'A', length: 120, width: 60 }, { name: 'B', length: 100, width: 50 }, { name: 'C', length: 90, width: 90 }];
  const base = { W: 300, D: 200, T: 4, room: 4, items };
  const fill = suggestLayout({ ...base, mode: 'fill' });
  const snug = suggestLayout({ ...base, mode: 'snug' });
  assert.equal(fill.dividers.length, 2);
  assert.equal(snug.dividers.length, snug.cells.length - 1);
  assert.ok(snug.dividers.length >= fill.dividers.length);
});

test('a plank frame shifts the first compartment half a plank in from the wall', () => {
  const input = { W: 400, D: 300, T: 4, room: 0, frame: true, mode: 'fill', items: Array.from({ length: 4 }, (_, i) => ({ name: `Box ${i}`, length: 100, width: 100 })) };
  const result = suggestLayout(input);
  checkLayout(result, input);
  // The frame is a plank centred on the wall, so the inside runs from 2 to 398: 396 wide, split into two
  // compartments of (396 - 4) / 2 = 196
  const widths = result.cells.map(c => +(c.x1 - c.x0).toFixed(1));
  assert.deepEqual(widths, [196, 196, 196, 196]);
  near(Math.min(...result.cells.map(c => c.x0)), 2, 0.01, 'inside starts half a plank from the wall');
});

test('a count makes that many compartments of the same size', () => {
  const input = { W: 400, D: 300, T: 4, room: 4, mode: 'fill', items: [{ name: 'Battery box', length: 100, width: 60, count: 3 }] };
  const result = suggestLayout(input);
  checkLayout(result, input);
  assert.equal(result.cells.length, 3);
  assert.deepEqual(result.cells.map(c => c.name), ['Battery box 1', 'Battery box 2', 'Battery box 3']);
});

test('an item longer than the drawer depth only fits when it may be turned', () => {
  const items = [{ name: 'Rolling pin', length: 350, width: 60 }];
  const base = { W: 420, D: 300, T: 4, room: 4, mode: 'fill', items };
  const stuck = suggestLayout({ ...base, rotate: false });
  assert.equal(stuck.ok, false);
  assert.match(stuck.message, /Rolling pin/);
  const turned = suggestLayout({ ...base, rotate: true });
  checkLayout(turned, base);
  assert.equal(turned.stats.rotated, 1);
});

test('items that do not fit are reported', () => {
  const tooBig = suggestLayout({ W: 200, D: 150, T: 4, items: [{ name: 'Giant', length: 500, width: 400 }] });
  assert.equal(tooBig.ok, false);
  assert.match(tooBig.message, /Giant.*too big/);

  const tooMany = suggestLayout({ W: 200, D: 150, T: 4, items: Array.from({ length: 12 }, (_, i) => ({ name: `Item ${i}`, length: 80, width: 60 })) });
  assert.equal(tooMany.ok, false);
  assert.match(tooMany.message, /doesn't fit/);
});

test('bad input is reported instead of throwing', () => {
  for (const input of [
    { W: 0, D: 300, T: 4, items: [{ name: 'x', length: 1, width: 1 }] },
    { W: 400, D: 300, T: 4, items: [] },
    { W: 400, D: 300, T: 4, items: [{ name: 'Fork', length: 0, width: 20 }] },
    { W: 400, D: 300, T: 4, mode: 'nonsense', items: [{ name: 'x', length: 10, width: 10 }] },
    { W: 400, D: 300, T: 4, room: -1, items: [{ name: 'x', length: 10, width: 10 }] },
  ]) {
    const result = suggestLayout(input);
    assert.equal(result.ok, false);
    assert.ok(result.message.length > 0);
  }
});

test('a single item needs no dividers', () => {
  const input = { W: 400, D: 300, T: 4, mode: 'fill', items: [{ name: 'Tray', length: 100, width: 100 }] };
  const result = suggestLayout(input);
  checkLayout(result, input);
  assert.equal(result.dividers.length, 0);
});

test('many items give valid layouts and the same answer every time', () => {
  const items = Array.from({ length: 14 }, (_, i) => ({ name: `Tool ${i}`, length: 60 + (i * 37) % 140, width: 25 + (i * 19) % 45 }));
  const input = { W: 520, D: 400, T: 4, room: 4, mode: 'fill', items };
  const first = suggestLayout(input);
  checkLayout(first, input);
  assert.deepEqual(suggestLayout(input).dividers, first.dividers);
  const snug = suggestLayout({ ...input, mode: 'snug' });
  checkLayout(snug, input);
});

test('a frame inset moves the compartments in from the wall and the dividers stop at the frame (worked out by hand)', () => {
  // Frame planks run 3.7 mm in from each wall, so they cover 3.7 + 2 = 5.7 mm. The room left, 400 - 11.4 = 388.6,
  // is shared by two compartments and the divider between them: (388.6 - 4) / 2 = 192.3 each, divider at 200.
  const input = { W: 400, D: 300, T: 4, room: 0, frame: true, frameInset: 3.7, mode: 'fill', items: Array.from({ length: 4 }, (_, i) => ({ name: `Box ${i}`, length: 100, width: 100 })) };
  const result = suggestLayout(input);
  checkLayout(result, input);
  assert.deepEqual(result.cells.map(c => +(c.x1 - c.x0).toFixed(1)), [192.3, 192.3, 192.3, 192.3]);
  near(Math.min(...result.cells.map(c => c.x0)), 5.7, 0.01, 'inside starts at the frame plank');
  near(Math.max(...result.cells.map(c => c.x1)), 394.3, 0.01, 'and ends at the opposite one');
  const vertical = result.dividers.find(d => d.o === 'v');
  assert.equal(vertical.pos, 200);
  assert.deepEqual(vertical.expect, [3.7, 296.3]);
});

test('messages can be written in other units', () => {
  const format = { length: v => `${(v / 25.4).toFixed(1)} in`, area: v => `${Math.round(v / 645.16)} in²` };
  const tooBig = suggestLayout({ W: 200, D: 150, T: 4, items: [{ name: 'Giant', length: 508, width: 254 }], format });
  assert.match(tooBig.message, /\(20\.0 in × 10\.0 in\) is too big/);
  const tooMany = suggestLayout({ W: 200, D: 150, T: 4, format, items: Array.from({ length: 12 }, (_, i) => ({ name: `Item ${i}`, length: 80, width: 60 })) });
  assert.match(tooMany.message, /in² of the \d+ in² available/);
  // without a format it is millimetres and square centimetres, as before
  assert.match(suggestLayout({ W: 200, D: 150, T: 4, items: [{ name: 'Giant', length: 500, width: 400 }] }).message, /\(500 mm × 400 mm\) is too big/);
});

// The item compartments whose long side runs against the orientation, from their real sizes
const countAgainst = (result, orientation) => result.cells.filter(c => !c.empty).filter(c => {
  const w = c.x1 - c.x0, d = c.y1 - c.y0;
  return orientation === 'depth' ? w > d + 0.2 : d > w + 0.2;
}).length;

// Checks the count and the message of a result agree with its compartments
function checkOrientation(result, orientation) {
  const against = countAgainst(result, orientation);
  assert.equal(result.stats.againstOrientation, against, `compartments running against ${orientation}`);
  if (against) assert.match(result.message, /compartments? runs? (front to back|left to right): no layout/);
  else assert.doesNotMatch(result.message, /no layout/);
  return against;
}

test('a preferred direction never leaves more compartments the other way than the default layout, and none when they fit', () => {
  const boxes = Array.from({ length: 4 }, (_, i) => ({ name: `Box ${i}`, length: 100, width: 100 }));
  const tools = Array.from({ length: 9 }, (_, i) => ({ name: `Tool ${i}`, length: 60 + (i * 37) % 140, width: 25 + (i * 19) % 45 }));
  const cases = [
    { W: 400, D: 300, T: 4, room: 0, items: boxes },
    { W: 520, D: 400, T: 4, room: 4, items: tools, allFit: true },
    { W: 520, D: 400, T: 4, room: 4, items: tools, frame: true, frameInset: 3, allFit: true },
  ];
  for (const { allFit, ...base } of cases) for (const mode of ['fill', 'snug']) {
    // Either way is the default, and gives the same layout as before
    const any = suggestLayout({ ...base, mode, orientation: 'any' });
    assert.deepEqual(any.dividers, suggestLayout({ ...base, mode }).dividers);
    assert.equal(any.stats.againstOrientation, 0);
    for (const orientation of ['depth', 'width']) {
      const input = { ...base, mode, orientation };
      const result = suggestLayout(input);
      checkLayout(result, input);
      const against = checkOrientation(result, orientation), label = `${mode}, ${base.items.length} items, ${orientation}: ${result.message}`;
      assert.ok(against <= countAgainst(any, orientation), label);
      if (allFit) assert.equal(against, 0, label);
    }
  }
});

test('an item too long to run front to back runs across, and the message counts it (worked out by hand)', () => {
  // The ladle needs 320 + 4 = 324 mm along its length, but the drawer is 300 deep, so its compartment has to run
  // left to right. The knife, 238 mm with its room and plank, then has nowhere to run front to back either.
  const input = { W: 420, D: 300, T: 4, room: 4, mode: 'fill', orientation: 'depth', items: [
    { name: 'Fork', length: 200, width: 35 }, { name: 'Spoon', length: 200, width: 45 }, { name: 'Knife', length: 230, width: 30 }, { name: 'Ladle', length: 320, width: 90 }] };
  const result = suggestLayout(input);
  checkLayout(result, input);
  assert.equal(checkOrientation(result, 'depth'), 2);
  const across = result.cells.filter(c => !c.empty && c.x1 - c.x0 > c.y1 - c.y0).map(c => c.name).sort();
  assert.deepEqual(across, ['Knife', 'Ladle']);
  assert.match(result.message, / 2 compartments run left to right: no layout with them front to back was found\.$/);
  // without a preference, three of the four run left to right
  assert.equal(countAgainst(suggestLayout({ ...input, orientation: 'any' }), 'depth'), 3);
});

test('when nothing fits the preferred way, the message says how many compartments run the other way (worked out by hand)', () => {
  // Each tray needs 150 + 4 = 154 across and 90 + 4 = 94 front to back, in 404 x 104 of centre-line room. Turning
  // is not allowed and the drawer is only 100 deep, so both compartments are wider than deep whatever the layout.
  const input = { W: 400, D: 100, T: 4, room: 0, rotate: false, mode: 'fill', items: [{ name: 'A', length: 90, width: 150 }, { name: 'B', length: 90, width: 150 }] };
  const depth = suggestLayout({ ...input, orientation: 'depth' });
  checkLayout(depth, input);
  assert.equal(checkOrientation(depth, 'depth'), 2);
  assert.deepEqual(depth.dividers.map(d => [d.o, d.pos]), [['v', 200]]);
  assert.match(depth.message, / 2 compartments run left to right: no layout with them front to back was found\.$/);
  const width = suggestLayout({ ...input, orientation: 'width' });
  assert.equal(checkOrientation(width, 'width'), 0);
  assert.deepEqual(width.dividers, depth.dividers);
  const one = suggestLayout({ ...input, orientation: 'depth', items: input.items.slice(0, 1) });
  assert.match(one.message, / 1 compartment runs left to right: no layout with it front to back was found\.$/);
});

test('an unknown compartment direction is reported', () => {
  const result = suggestLayout({ W: 400, D: 300, T: 4, orientation: 'diagonal', items: [{ name: 'Tray', length: 100, width: 100 }] });
  assert.deepEqual(result, { ok: false, message: 'Unknown compartment direction.' });
});

test('with a step, every divider sits on a whole step and every item still gets its extra room', () => {
  const tools = Array.from({ length: 12 }, (_, i) => ({ name: `Tool ${i}`, length: 60 + (i * 37) % 140, width: 25 + (i * 19) % 45 }));
  const cutlery = [{ name: 'Fork', length: 200, width: 35 }, { name: 'Spoon', length: 200, width: 45 }, { name: 'Knife', length: 230, width: 30 }, { name: 'Ladle', length: 320, width: 90 }];
  const sixteenth = 25.4 / 16;
  for (const step of [1, sixteenth]) for (const mode of ['fill', 'snug']) for (const orientation of ['any', 'depth', 'width']) {
    for (const base of [
      { W: 520, D: 400, T: 4, room: 4, items: tools },
      { W: 420, D: 300, T: 4, room: 4, items: cutlery },
      { W: 523.7, D: 371.3, T: 6.35, room: 0, frame: true, frameInset: 4.875, items: tools },
    ]) {
      const input = { ...base, mode, orientation, step };
      const result = suggestLayout(input);
      checkLayout(result, input);
      for (const d of result.dividers) near((d.pos / step) % 1 > 0.5 ? (d.pos / step) % 1 - 1 : (d.pos / step) % 1, 0, 1e-6, `divider at ${d.pos} is not on a ${step} mm step:`);
    }
  }
});

test('a step that is not a length is reported', () => {
  const result = suggestLayout({ W: 400, D: 300, T: 4, step: -1, items: [{ name: 'Tray', length: 100, width: 100 }] });
  assert.deepEqual(result, { ok: false, message: 'The rounding step must be zero or more.' });
});
