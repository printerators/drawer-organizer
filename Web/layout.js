// Suggests divider positions for a list of items. No DOM, so it can be tested on its own.
//
// Dividers in the editor are full-length lines: a divider runs until it meets a wall or an earlier
// perpendicular divider. That is exactly a layout made of rows, each split into cells, so the layout
// is built from rows. Dividers between rows come first, then the dividers inside each row.
//
// Each item needs a cell: its size, plus some extra room, plus the plank thickness (half a plank on
// each side). All sizes are in millimetres, and dividers are positioned by their centre line.

const EPS = 1e-6;
const MIN_COMPARTMENT = 30; // smallest inside size worth making an open compartment from leftover space

/**
 * @param {object} options
 * @param {number} options.W drawer inside width (X)
 * @param {number} options.D drawer inside depth (Y)
 * @param {number} options.T plank thickness
 * @param {boolean} [options.frame] planks along the drawer walls
 * @param {number} [options.frameInset] how far the middle of those frame planks is from the wall
 * @param {{name:string, length:number, width:number, count?:number}[]} options.items
 *        length runs front to back (along Y) unless the item is rotated
 * @param {boolean} [options.rotate] items may be turned by 90 degrees
 * @param {{length: (mm:number)=>string, area: (mm2:number)=>string}} [options.format] how lengths and areas are written in
 *        messages. The default is millimetres and square centimetres.
 * @param {number} [options.room] extra inside room per item, in total, added to both sizes
 * @param {'fill'|'snug'} [options.mode]
 *        fill: one compartment per item, stretched to fill the drawer (fewest dividers).
 *        snug: compartments only as big as the item, leftover space becomes open compartments.
 * @param {'any'|'depth'|'width'} [options.orientation] which way the compartments should run, by their long side:
 *        front to back (depth) or left to right (width). A preference: when they can't all run that way, as few as
 *        possible run the other way and the message says how many.
 * @param {number} [options.step] put the dividers on whole multiples of this, in mm, such as 1 mm or 1/16 in. Each
 *        compartment gets one step of room more, so rounding a divider never takes an item below its extra room.
 *        0, the default, leaves them where they fall, to a tenth of a millimetre.
 * @returns {{ok:false, message:string} | {ok:true, dividers:object[], cells:object[], stats:object, message:string}}
 */
export function suggestLayout(options) {
  const { W, D, T, frame = false, frameInset = 0, items, rotate = true, room = 4, mode = 'fill', orientation = 'any', step = 0 } = options;
  const format = options.format ?? { length: v => `${v} mm`, area: v => `${Math.round(v / 100)} cm²` };

  const invalid = validate({ W, D, T, items, room, mode, orientation, step });
  if (invalid) return { ok: false, message: invalid };

  const units = [];
  for (const item of items) {
    const count = Math.max(1, Math.round(item.count ?? 1));
    for (let k = 0; k < count; k++) {
      units.push({ name: count > 1 ? `${item.name} ${k + 1}` : item.name, length: +item.length, width: +item.width });
    }
  }

  const wallRelief = frame ? frameInset + T / 2 : 0; // a frame plank takes its inset plus half its thickness
  const availableX = W + T - 2 * wallRelief;       // centre-line room: cells are measured in pitches of size + T
  const availableY = D + T - 2 * wallRelief;
  const extra = room + T + step;

  // An item that fits nowhere, in any allowed turn, can't be helped by a better search
  for (const u of units) {
    const upright = u.width + extra <= availableX + EPS && u.length + extra <= availableY + EPS;
    const turned = rotate && u.length + extra <= availableX + EPS && u.width + extra <= availableY + EPS;
    if (!upright && !turned) {
      return { ok: false, message: `"${u.name}" (${format.length(u.length)} × ${format.length(u.width)}) is too big for this drawer${rotate ? '' : ' unless rotating items is allowed'}.` };
    }
  }

  let best = null;
  const turnPlans = rotate ? turnVectors(units.length) : [new Array(units.length).fill(false)];
  for (const swap of [false, true]) {
    const [availableU, availableV] = swap ? [availableY, availableX] : [availableX, availableY];
    for (const turned of turnPlans) {
      const dx = units.map((u, i) => (turned[i] ? u.length : u.width) + extra);
      const dy = units.map((u, i) => (turned[i] ? u.width : u.length) + extra);
      const us = swap ? dy : dx, vs = swap ? dx : dy;
      for (const order of ['depth', 'across']) {
        const packed = packRows(us, vs, availableU, availableV, order);
        if (!packed) continue;
        const plan = planRows(packed, us, vs, availableU, availableV, mode, MIN_COMPARTMENT + T);
        const score = evaluate(plan, mode);
        // Compartments running the other way count before anything else
        const against = orientation === 'any' ? 0 : countAgainst(plan.rows, swap, orientation);
        if (orientation !== 'any') score.unshift(against);
        if (!best || isBetter(score, best.score)) best = { score, rows: plan.rows, swap, turned, availableU, availableV, against };
      }
    }
  }

  if (!best) {
    const need = units.reduce((s, u) => s + (u.length + extra) * (u.width + extra), 0);
    const have = availableX * availableY;
    return {
      ok: false,
      message: `Everything doesn't fit. The items need about ${format.area(need)} of the ${format.area(have)} available `
        + `(${need > have ? 'more than the drawer holds' : 'the shapes do not pack'}). Try fewer items, less extra room, or rotating items.`,
    };
  }
  return build(best, { W, D, T, wallRelief, lo: frame ? frameInset : 0, mode, units, extra, room, orientation, step });
}

// How many item compartments have their long side the other way. Square ones count as either way, open ones not at all.
// Pitches are compared rather than inside sizes: both lose one plank thickness.
function countAgainst(rows, swap, orientation) {
  let against = 0;
  for (const row of rows) {
    for (const cell of row.cells) {
      if (cell.unit === null) continue;
      const u = cell.pitch, v = cell.split ? cell.split.item : row.pitch;
      const [x, y] = swap ? [v, u] : [u, v];
      if (orientation === 'depth' ? x > y + EPS : y > x + EPS) against++;
    }
  }
  return against;
}

function validate({ W, D, T, items, room, mode, orientation, step }) {
  const positive = v => Number.isFinite(+v) && +v > 0;
  if (![W, D, T].every(positive)) return 'Drawer size and plank thickness must be positive numbers.';
  if (!Number.isFinite(+room) || +room < 0) return 'Extra room must be zero or more.';
  if (mode !== 'fill' && mode !== 'snug') return 'Unknown layout mode.';
  if (!['any', 'depth', 'width'].includes(orientation)) return 'Unknown compartment direction.';
  if (!Number.isFinite(+step) || +step < 0) return 'The rounding step must be zero or more.';
  if (!Array.isArray(items) || items.length === 0) return 'Add at least one item first.';
  for (const item of items) {
    if (!positive(item.length) || !positive(item.width)) return `"${item.name || 'Item'}" needs a length and a width above zero.`;
  }
  return null;
}

// Every way to turn or not turn the items when there are few of them, otherwise a fixed sample
function turnVectors(count) {
  if (count <= 10) {
    return Array.from({ length: 2 ** count }, (_, bits) => Array.from({ length: count }, (_, i) => Boolean((bits >> i) & 1)));
  }
  const random = mulberry32(12345);
  const plans = [new Array(count).fill(false), new Array(count).fill(true)];
  for (let n = 0; n < 1500; n++) plans.push(Array.from({ length: count }, () => random() < 0.5));
  return plans;
}

function mulberry32(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// First-fit shelf packing. Rows run along u and stack along v.
function packRows(us, vs, availableU, availableV, order) {
  const indices = us.map((_, i) => i).sort((a, b) => order === 'depth'
    ? vs[b] - vs[a] || us[b] - us[a] || a - b
    : us[b] - us[a] || vs[b] - vs[a] || a - b);
  const rows = [];
  for (const i of indices) {
    if (us[i] > availableU + EPS) return null;
    let row = rows.find(r => r.used + us[i] <= availableU + EPS);
    if (!row) { row = { height: 0, used: 0, items: [] }; rows.push(row); }
    row.items.push(i);
    row.used += us[i];
    row.height = Math.max(row.height, vs[i]);
  }
  const total = rows.reduce((s, r) => s + r.height, 0);
  return total <= availableV + EPS ? { rows, total } : null;
}

// Turns a packing into pitches: how much room each row and each compartment gets.
//   fill: everything is stretched evenly so the compartments fill the drawer.
//   snug: compartments keep their size. Space left at the end of a row, or below the last row, becomes
//         an open compartment when it is big enough to be useful, and is otherwise spread over the row.
//         Space left under a short item in a tall row becomes an open compartment below it.
function planRows({ rows, total }, us, vs, availableU, availableV, mode, minPitch) {
  const extraRow = mode === 'snug' && availableV - total >= minPitch - EPS;
  const rowScale = mode === 'fill' || !extraRow ? availableV / total : 1;
  const planned = rows.map(row => {
    const items = [...row.items].sort((a, b) => a - b);
    const left = availableU - row.used;
    const openCell = mode === 'snug' && left >= minPitch - EPS;
    const cellScale = mode === 'fill' || !openCell ? availableU / row.used : 1;
    const pitch = row.height * rowScale;
    const cells = items.map(i => {
      const cell = { pitch: us[i] * cellScale, unit: i, split: null };
      if (mode === 'snug' && pitch - vs[i] >= minPitch - EPS) cell.split = { item: vs[i], open: pitch - vs[i] };
      return cell;
    });
    if (openCell) cells.push({ pitch: left, unit: null, split: null });
    return { pitch, cells };
  });
  if (extraRow) planned.push({ pitch: availableV - total, cells: [{ pitch: availableU, unit: null, split: null }] });
  return { rows: planned, rowScale, stretch: stretchOf(rows, total, availableU, availableV, mode, minPitch, extraRow) };
}

function stretchOf(rows, total, availableU, availableV, mode, minPitch, extraRow) {
  let stretch = mode === 'fill' || !extraRow ? availableV / total : 1;
  for (const r of rows) {
    const openCell = mode === 'snug' && availableU - r.used >= minPitch - EPS;
    if (mode === 'fill' || !openCell) stretch = Math.max(stretch, availableU / r.used);
  }
  return stretch;
}

// Lower is better, compared one value at a time
function evaluate({ rows, stretch }, mode) {
  if (mode === 'fill') return [stretch, rows.length];
  let open = 0;
  for (const row of rows) for (const cell of row.cells) open += (cell.unit === null ? 1 : 0) + (cell.split ? 1 : 0);
  return [open, rows.length, stretch];
}

function isBetter(a, b) {
  for (let i = 0; i < a.length; i++) {
    if (a[i] < b[i] - 1e-9) return true;
    if (a[i] > b[i] + 1e-9) return false;
  }
  return false;
}

const round = v => Math.round(v * 10) / 10;

function build(best, { W, D, T, wallRelief, lo, mode, units, extra, room, orientation, step }) {
  const { rows, swap, turned, availableU, availableV, against } = best;
  // Where a divider goes: on a whole step when there is one. Each compartment has a step to spare for it.
  const place = v => step ? +(Math.round(v / step) * step).toFixed(4) : round(v);

  // Positions of the centre lines. The first compartment starts wallRelief inside the wall, and each
  // divider sits half a plank before the end of the pitch it closes.
  const lengthU = swap ? D : W, lengthV = swap ? W : D;
  const centres = pitches => {
    const cuts = [];
    let sum = wallRelief;
    for (const p of pitches.slice(0, -1)) { sum += p; cuts.push(place(sum - T / 2)); }
    return cuts;
  };
  const vCuts = centres(rows.map(r => r.pitch));
  const vBounds = [lo, ...vCuts, lengthV - lo];   // where dividers stop: the walls, or the frame planks

  const dividers = [];
  // Dividers between rows run the full length of the drawer
  for (const cut of vCuts) {
    dividers.push(swap
      ? { o: 'v', pos: cut, anchor: round(D / 2), expect: [lo, D - lo] }
      : { o: 'h', pos: cut, anchor: round(W / 2), expect: [lo, W - lo] });
  }

  const cells = [];
  const toCell = (unitIndex, [u0, u1], [v0, v1]) => {
    const [x0, x1, y0, y1] = swap ? [v0, v1, u0, u1] : [u0, u1, v0, v1];
    const unit = unitIndex === null ? null : units[unitIndex];
    const isTurned = unitIndex !== null && turned[unitIndex];
    return {
      name: unit ? unit.name : null,
      empty: unit === null,
      x0: round(x0), x1: round(x1), y0: round(y0), y1: round(y1),
      item: unit ? { w: isTurned ? unit.length : unit.width, h: isTurned ? unit.width : unit.length, rotated: isTurned } : null,
    };
  };

  let rowStart = wallRelief; // where this row's pitch begins, along v
  rows.forEach((row, r) => {
    const uCuts = centres(row.cells.map(c => c.pitch));
    const uBounds = [lo, ...uCuts, lengthU - lo];
    const rowMid = round((vBounds[r] + vBounds[r + 1]) / 2);
    const flat = (axisU, pos, anchor, expect) =>
      swap ? { o: 'h', pos, anchor, expect } : { o: 'v', pos, anchor, expect };
    for (const cut of uCuts) dividers.push(flat(true, cut, rowMid, [vBounds[r], vBounds[r + 1]]));

    // Inside edges of each compartment: half a plank from every divider, wallRelief from a wall
    const inside = (bounds, cuts, j) => [
      j === 0 ? wallRelief : cuts[j - 1] + T / 2,
      j === cuts.length ? bounds.at(-1) + lo - wallRelief : cuts[j] - T / 2,   // bounds end at the frame, so add its inset back
    ];
    const rowInside = inside(vBounds, vCuts, r);

    row.cells.forEach((cell, j) => {
      const across = inside(uBounds, uCuts, j);
      if (!cell.split) {
        cells.push(toCell(cell.unit, across, rowInside));
        return;
      }
      // The item gets its own size and the space below it becomes an open compartment
      const cut = place(rowStart + cell.split.item - T / 2);
      const cellMid = round((uBounds[j] + uBounds[j + 1]) / 2);
      dividers.push(swap
        ? { o: 'v', pos: cut, anchor: cellMid, expect: [uBounds[j], uBounds[j + 1]] }
        : { o: 'h', pos: cut, anchor: cellMid, expect: [uBounds[j], uBounds[j + 1]] });
      cells.push(toCell(cell.unit, across, [rowInside[0], cut - T / 2]));
      cells.push(toCell(null, across, [cut + T / 2, rowInside[1]]));
    });
    rowStart += row.pitch;
  });

  const itemArea = units.reduce((s, u) => s + u.length * u.width, 0);
  const emptyCells = cells.filter(c => c.empty).length;
  const stats = {
    dividers: dividers.length, cells: cells.length, emptyCells,
    rotated: units.filter((_, i) => turned[i]).length,
    itemArea, drawerArea: W * D, rows: rows.length, rowsRunAlong: swap ? 'depth' : 'width', againstOrientation: against,
  };
  const direction = { depth: 'front to back', width: 'left to right' };
  const other = { depth: 'width', width: 'depth' };
  const message = `${units.length} compartment${units.length === 1 ? '' : 's'}`
    + (emptyCells ? ` plus ${emptyCells} open compartment${emptyCells === 1 ? '' : 's'}` : '')
    + `, ${dividers.length} divider${dividers.length === 1 ? '' : 's'}`
    + (stats.rotated ? `. ${stats.rotated} item${stats.rotated === 1 ? ' is' : 's are'} turned sideways` : '') + '.'
    + (against ? ` ${against} compartment${against === 1 ? ' runs' : 's run'} ${direction[other[orientation]]}: no layout with `
      + `${against === 1 ? 'it' : 'them'} ${direction[orientation]} was found.` : '');
  return { ok: true, dividers, cells, stats, message, extra, room };
}
