// The symbols for the connector types, drawn as SVG. No page in here, so they can be looked at and tested alone.
//
// White is the connector, tan is the wooden planks that go into it, so a symbol reads as "planks meeting a
// connector". `arms` are the directions (N, E, S, W) a plank leaves in, `through` is 'h' or 'v' where a plank runs
// straight through the connector (ongoing connectors), and `r` is the radius of the coloured disc it sits on.
// The drawing is centred on 0,0.

export const DIRS = {N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0]};
const BODY = '#fff', PLANK = '#f6d9a8';

// A straight bar along an axis, from distance `from` to `to` out from the centre in direction (dx, dy)
function bar(dx, dy, from, to, width, fill, r, radius = 0.06) {
  const a = Math.min(from, to) * r, b = Math.max(from, to) * r, half = width * r / 2;
  const [x, y, w, h] = dx !== 0
    ? [dx > 0 ? a : -b, -half, b - a, 2 * half]
    : [-half, dy > 0 ? a : -b, 2 * half, b - a];
  return `<rect x="${+x.toFixed(2)}" y="${+y.toFixed(2)}" width="${+w.toFixed(2)}" height="${+h.toFixed(2)}" rx="${+(radius * r).toFixed(2)}" fill="${fill}"/>`;
}

export function glyph(type, arms, through, r) {
  const arm = 0.44;           // thickness of the connector's arms; the centre block is the same size
  const hub = arm;
  const tip = 0.5;            // where the connector arms end
  const plank = 0.28;         // thickness of a plank
  const end = 0.92;           // where the planks end
  let out = '';
  const square = fill => `<rect x="${+(-hub * r / 2).toFixed(2)}" y="${+(-hub * r / 2).toFixed(2)}" width="${+(hub * r).toFixed(2)}" height="${+(hub * r).toFixed(2)}" rx="${+(0.12 * r).toFixed(2)}" fill="${fill}"/>`;

  if (type === 'ongoing' || type === 'centreThrough') {
    const [tx, ty] = through === 'h' ? [1, 0] : [0, 1];
    for (const a of arms) {
      const [dx, dy] = DIRS[a];
      out += bar(dx, dy, 0, tip, arm, BODY, r) + bar(dx, dy, tip, end, plank, PLANK, r, 0.03);   // the bulkhead
    }
    out += square(BODY);
    out += bar(tx, ty, -end, end, plank, PLANK, r, 0.03);          // the plank running through, over the centre block
  } else {
    for (const a of arms) {
      const [dx, dy] = DIRS[a];
      out += bar(dx, dy, 0, tip, arm, BODY, r) + bar(dx, dy, tip, end, plank, PLANK, r, 0.03);
    }
    out += square(BODY);
    if (type === 'end') {                       // the flat plate behind the plank, which is taped to the wall
      const [dx, dy] = DIRS[arms[0]];
      out += bar(-dx, -dy, hub / 2 - 0.02, hub / 2 + 0.22, 1.0, BODY, r, 0.06);
    }
  }
  return `<g>${out}</g>`;
}

// The same symbols in a fixed pose, for the lists and cards
export const POSES = {
  centre:   {arms: ['N', 'E', 'S', 'W']},
  edge:     {arms: ['W', 'E', 'S']},
  corner:   {arms: ['N', 'E']},
  straight: {arms: ['W', 'E']},
  ongoing:  {arms: ['N'], through: 'h'},
  centreThrough: {arms: ['N', 'S'], through: 'h'},
  end:      {arms: ['E']},
};
