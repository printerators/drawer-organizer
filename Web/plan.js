// The geometry of a layout, with no page in it: which planks the dividers make, where they have to be cut,
// which connector goes where, how big each compartment is, and how a divider can be moved. Everything is a
// plain function of its inputs, so it can be tested on its own (see plan.test.mjs).
//
// Coordinates are millimetres from the drawer's top left corner, x to the right and y down. A divider is
// {id, o: 'h' | 'v', pos, anchor}, and a free divider also has its ends {a, b}. Planks have `pos` for the
// line they run along and a..b for the stretch they cover. `p` holds the settings:
// W, D (drawer), T (plank thickness), CL (clearance), CW (connector wall), FRAME, SPLIT, CUT (the step cut lengths
// come in: 1 mm unless set, or 1/16 in for inches), and the derived HUB (width of a connector's centre block) and
// INSET (how far in the frame planks run).

export const EPS = 0.01;

// The settings, with the two values that follow from them added
export function withDerived(raw) {
  const p = {...raw};
  p.CUT ??= 1;
  p.HUB = p.T + p.CL + 2 * p.CW;
  // Connectors always sit inside the drawer with their outer face against the wall, so with a frame the
  // frame planks run along the middle of a connector at the wall: half a hub in.
  p.INSET = p.FRAME ? p.HUB / 2 : 0;
  return p;
}

// extent of a plank (along its own axis) limited by walls and earlier perpendicular planks
export function extent(pl, earlier, p) {
  let lo = 0, hi = pl.o === 'v' ? p.D : p.W;
  // A free divider stops exactly where it was drawn, whatever is around it
  if (pl.a !== undefined) { lo = Math.max(lo, pl.a); hi = Math.min(hi, pl.b); return hi - lo > EPS ? [lo, hi] : null; }
  for (const q of earlier) {
    if (q.o === pl.o) continue;
    if (pl.pos < q.a - EPS || pl.pos > q.b + EPS) continue;
    if (q.pos <= pl.anchor) lo = Math.max(lo, q.pos); else hi = Math.min(hi, q.pos);
  }
  return hi - lo > EPS ? [lo, hi] : null;
}

export function buildPlanks(p, user) {
  const out = [];
  if (p.FRAME) {
    const i = p.INSET;
    out.push({o:'h',pos:i,a:i,b:p.W-i,frame:true}, {o:'h',pos:p.D-i,a:i,b:p.W-i,frame:true},
             {o:'v',pos:i,a:i,b:p.D-i,frame:true}, {o:'v',pos:p.W-i,a:i,b:p.D-i,frame:true});
  }
  for (const u of user) {
    const e = extent(u, out, p);
    if (e) out.push({id:u.id,o:u.o,pos:u.pos,a:e[0],b:e[1]});
  }
  return out;
}

// Cuts every plank into the pieces you have to saw. A plank is cut where other planks meet it:
//   - a plank crossing it: by default both are cut, around a centre connector that joins four planks.
//     The junction can instead keep one of them whole ("h" or "v", by its direction): the other is cut into two
//     planks ending on it, and the connector is a centre connector with one plank through.
//   - planks ending on both of its sides: cut by default, again a centre connector. Set to "through" the plank
//     stays whole, with the same centre connector with one plank through.
//   - one plank ending on one side (a T): cut only when that junction is set to "cut", or by default when the
//     checkbox is on. Otherwise the plank runs through and gets an ongoing connector.
// `tees` collects the junctions that have a choice, so the page can offer it: {cut} for a T, {kind: 'twoSided', cut}
// for planks on both sides, and {kind: 'crossing', keep} for a crossing, where keep is 'h', 'v' or null.
export function buildSegments(planks, p, junctions, tees = new Map()) {
  const segs = [];
  for (const pl of planks) {
    const cuts = [pl.a, pl.b];
    const contacts = new Map(); // position along pl -> which sides other planks come from
    for (const q of planks) {
      if (q.o === pl.o || !(q.pos > pl.a + EPS && q.pos < pl.b - EPS)) continue;
      const plus = Math.abs(q.a - pl.pos) < EPS;                  // q leaves pl towards larger coordinates
      const minus = Math.abs(q.b - pl.pos) < EPS;                 // q arrives from smaller coordinates
      const crossing = q.a < pl.pos - EPS && q.b > pl.pos + EPS;
      if (!plus && !minus && !crossing) continue;
      const c = contacts.get(+q.pos.toFixed(2)) ?? {plus: false, minus: false, crossing: false};
      c.plus ||= plus; c.minus ||= minus; c.crossing ||= crossing;
      contacts.set(+q.pos.toFixed(2), c);
    }
    for (const [at, c] of contacts) {
      const k = key(pl.o === 'h' ? {x: at, y: pl.pos} : {x: pl.pos, y: at});
      const choice = junctions[k];
      if (c.crossing) {
        const keep = choice === 'h' || choice === 'v' ? choice : null;
        tees.set(k, {kind: 'crossing', keep});
        if (keep !== pl.o) cuts.push(at);                        // the plank that is kept whole is not cut
        continue;
      }
      if (c.plus && c.minus) {
        const cut = choice !== 'through';
        tees.set(k, {kind: 'twoSided', cut});
        if (cut) cuts.push(at);
        continue;
      }
      const cut = (choice === 'cut' || choice === 'through' ? choice : p.SPLIT ? 'cut' : 'through') === 'cut';
      tees.set(k, {cut});
      if (cut) cuts.push(at);
    }
    const c = [...new Set(cuts.map(v => +v.toFixed(2)))].sort((x, y) => x - y);
    for (let i = 0; i < c.length - 1; i++) segs.push({o:pl.o, pos:pl.pos, a:c[i], b:c[i+1], pid:pl.id});
  }
  joinAtTees(segs, junctions, tees);
  return segs;
}

// Two separate planks that meet end to end where a third plank ends on one side are a T made of three
// pieces. They can be joined into one long plank, so the junction becomes an ongoing connector instead
// of an edge one. Joined only where you ask for it ("through"), never by default.
function joinAtTees(segs, junctions, tees) {
  const at = (s, end) => key(pt(s, end));
  for (let i = 0; i < segs.length; i++) for (let j = 0; j < segs.length; j++) {
    const first = segs[i], second = segs[j];
    if (i === j || first.o !== second.o || Math.abs(first.pos - second.pos) > EPS) continue;
    if (Math.abs(first.b - second.a) > EPS || (first.pid !== undefined && first.pid === second.pid)) continue;
    const point = at(first, first.b);
    const arriving = segs.filter(r => r.o !== first.o && (at(r, r.a) === point || at(r, r.b) === point));
    if (arriving.length !== 1) continue;       // one plank ending on one side makes the T
    const joined = junctions[point] === 'through';
    tees.set(point, {cut: !joined, join: true});
    if (!joined) continue;
    first.b = second.b;
    segs.splice(j, 1);
    i = -1; break;                              // start over: indexes have changed
  }
}
export const pt = (s, end) => s.o === 'h' ? {x:end, y:s.pos} : {x:s.pos, y:end};
export const key = q => q.x.toFixed(1) + ',' + q.y.toFixed(1);
const OPP = {N:'S', S:'N', E:'W', W:'E'};

export function buildNodes(segs) {
  const nodes = new Map();
  const get = q => { const k = key(q); if (!nodes.has(k)) nodes.set(k, {x:q.x, y:q.y, arms:[], through:[]}); return nodes.get(k); };
  for (const s of segs) {
    get(pt(s, s.a)).arms.push(s.o === 'h' ? 'E' : 'S');
    get(pt(s, s.b)).arms.push(s.o === 'h' ? 'W' : 'N');
  }
  for (const n of nodes.values()) for (const s of segs) {
    if (s.o === 'h' && Math.abs(n.y - s.pos) < EPS && n.x > s.a + EPS && n.x < s.b - EPS) n.through.push(s);
    if (s.o === 'v' && Math.abs(n.x - s.pos) < EPS && n.y > s.a + EPS && n.y < s.b - EPS) n.through.push(s);
  }
  for (const n of nodes.values()) n.type = classify(n);
  return [...nodes.values()];
}

function classify(n) {
  const e = n.arms.length, t = n.through.length;
  if (t === 0) {
    if (e === 1) return 'end';
    if (e === 2) return n.arms[0] === OPP[n.arms[1]] ? 'straight' : 'corner';
    return e === 3 ? 'edge' : 'centre';
  }
  if (t === 1 && e === 1) return 'ongoing';
  // One plank through, and a plank ending on each side of it
  if (t === 1 && e === 2 && n.arms[0] === OPP[n.arms[1]]) return 'centreThrough';
  return 'centre';
}

// How far a plank stops short of the point where its connector is. A plank slides into the connector's
// slot until it meets the centre block, which is half a hub from the middle. An end connector sits with
// its back plate against the wall, so its middle is a plate thickness further in.
const setback = (node, p) => node.type === 'end' ? p.HUB + p.CW : p.HUB / 2;

// Everything about a layout: the planks, the pieces to saw, the connectors and the T junctions that can be
// switched. `user` is the list of dividers, `junctions` the per-junction choices, `p` the settings.
export function computePlan({p, user, junctions}) {
  const planks = buildPlanks(p, user);
  const tees = new Map();
  const segs = buildSegments(planks, p, junctions, tees);
  const nodes = buildNodes(segs);
  const byKey = new Map(nodes.map(n => [key(n), n]));
  for (const s of segs) {
    const length = s.b - s.a - setback(byKey.get(key(pt(s, s.a))), p) - setback(byKey.get(key(pt(s, s.b))), p);
    // The length to saw, rounded down to a whole step: a plank a little short still seats in its slots, one a
    // little long would not fit between connectors that are against the walls
    s.len = Math.max(0, +(Math.floor(length / p.CUT + 1e-6) * p.CUT).toFixed(4));
  }
  return {p, planks, segs, nodes, tees};
}

// The compartments the dividers make. The drawer is cut into a grid at every divider position, and
// neighbouring grid cells are joined unless a divider runs along the edge between them. Dividers
// always end on a wall or another divider, so every region comes out as a rectangle.
// Inside sizes leave out half a plank at each divider, and at the walls when there is a frame.
export function compartments(m) {
  const {p, planks} = m;
  const unique = values => values.sort((a, b) => a - b).filter((v, i, all) => i === 0 || v - all[i - 1] > EPS);
  const [x0, x1, y0, y1] = [p.INSET, p.W - p.INSET, p.INSET, p.D - p.INSET]; // the frame planks, or the walls
  // The grid is cut where dividers run and where they end, so a divider that stops half way splits it too
  const lines = (along, lo, hi) => planks.flatMap(q => q.o === along ? [q.pos] : [q.a, q.b]).filter(v => v > lo + EPS && v < hi - EPS);
  const xs = unique([x0, x1, ...lines('v', x0, x1)]);
  const ys = unique([y0, y1, ...lines('h', y0, y1)]);
  const nx = xs.length - 1, ny = ys.length - 1;
  const parent = Array.from({length: nx * ny}, (_, i) => i);
  const find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const covers = (o, pos, from, to) => planks.some(q => q.o === o && Math.abs(q.pos - pos) < EPS && q.a <= from + EPS && q.b >= to - EPS);
  const edges = [];   // [cell, neighbour, whether a divider runs between them]
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    if (i + 1 < nx) edges.push([i * ny + j, (i + 1) * ny + j, covers('v', xs[i + 1], ys[j], ys[j + 1])]);
    if (j + 1 < ny) edges.push([i * ny + j, i * ny + j + 1, covers('h', ys[j + 1], xs[i], xs[i + 1])]);
  }
  for (const [a, b, divided] of edges) if (!divided) parent[find(a)] = find(b);
  // A divider between two cells that are joined some other way is a stub poking into the compartment
  const hasStub = new Set(edges.filter(([a, b, divided]) => divided && find(a) === find(b)).map(([a]) => find(a)));
  const regions = new Map();
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
    const r = regions.get(find(i * ny + j)) ?? {i0: i, i1: i, j0: j, j1: j, count: 0};
    r.i0 = Math.min(r.i0, i); r.i1 = Math.max(r.i1, i); r.j0 = Math.min(r.j0, j); r.j1 = Math.max(r.j1, j); r.count++;
    regions.set(find(i * ny + j), r);
  }
  // Half a plank is lost at every plank. Without a frame the walls themselves are the sides.
  const half = p.T / 2, edge = p.FRAME ? half : 0;
  const cells = [];
  for (const [root, r] of regions) {
    if (hasStub.has(root) || r.count !== (r.i1 - r.i0 + 1) * (r.j1 - r.j0 + 1)) continue; // not a clean rectangle: leave it out
    const ox0 = xs[r.i0], ox1 = xs[r.i1 + 1], oy0 = ys[r.j0], oy1 = ys[r.j1 + 1];
    const ix0 = ox0 + (ox0 <= EPS ? edge : half), ix1 = ox1 - (ox1 >= p.W - EPS ? edge : half);
    const iy0 = oy0 + (oy0 <= EPS ? edge : half), iy1 = oy1 - (oy1 >= p.D - EPS ? edge : half);
    cells.push({ox0, ox1, oy0, oy1, x0: ix0, x1: ix1, y0: iy0, y1: iy1, w: ix1 - ix0, h: iy1 - iy0});
  }
  return cells;
}
export function cellAt(m, q) {
  m.cells ??= compartments(m);
  return m.cells.find(c => q.x >= c.ox0 && q.x <= c.ox1 && q.y >= c.oy0 && q.y <= c.oy1);
}


// Planks that meet at a connector: those ending at its position, and the one passing through it
export function segmentsAt(m, n) {
  return m.segs.filter(s => n.through.includes(s)
    || key(pt(s, s.a)) === key(n) || key(pt(s, s.b)) === key(n));
}

// Planks grouped by cut length: [[length, quantity], ...], longest first
export function cutList(m) {
  const groups = new Map();
  for (const s of m.segs) {
    const len = s.len;
    groups.set(len, (groups.get(len) || 0) + 1);
  }
  return [...groups].sort((a, b) => b[0] - a[0]);
}

// Moving a divider sideways while keeping what is attached to it:
//   followers: free dividers with an end on this divider. That end moves with it (this is how corners stay corners).
//   limits:    where this divider may go. It can't leave the length of a divider its ends rest on, or it would
//              come loose. And a divider that stops at it and was placed on one side of it has to stay on that
//              side: moving across would flip it to the other side.
export function linksFor(user, planks, u) {
  const links = {followers: [], limits: []};
  const own = planks.find(q => q.id === u.id);
  if (!own) return links;
  for (const f of user) {
    if (f === u || f.o === u.o) continue;
    if (f.pos < own.a - EPS || f.pos > own.b + EPS) continue;
    if (f.a !== undefined) {                                   // a free divider
      if (Math.abs(f.a - u.pos) < EPS) links.followers.push({f, end: 'a'});
      else if (Math.abs(f.b - u.pos) < EPS) links.followers.push({f, end: 'b'});
    } else {                                                   // stops at the nearest divider on its side
      const stopped = planks.find(q => q.id === f.id);
      if (!stopped) continue;
      if (Math.abs(stopped.a - u.pos) < EPS) links.limits.push([-Infinity, f.anchor]);      // it runs away from u to larger values
      else if (Math.abs(stopped.b - u.pos) < EPS) links.limits.push([f.anchor, Infinity]);
    }
  }
  const following = new Set(links.followers.map(x => x.f.id));
  for (const q of planks) {
    if (q.o === u.o || following.has(q.id)) continue;
    const endsOnIt = Math.abs(q.pos - own.a) < EPS || Math.abs(q.pos - own.b) < EPS;
    if (endsOnIt && u.pos >= q.a - EPS && u.pos <= q.b + EPS) links.limits.push([q.a, q.b]);
  }
  return links;
}
export function moveAllowed(links, pos) {
  return links.limits.every(([a, b]) => pos >= a - EPS && pos <= b + EPS)
    && links.followers.every(({f, end}) => end === 'a' ? f.b - pos >= 1 : pos - f.a >= 1);
}
export function applyMove(u, links, pos) {
  u.pos = pos;
  for (const {f, end} of links.followers) { f[end] = pos; f.anchor = (f.a + f.b) / 2; }
}
