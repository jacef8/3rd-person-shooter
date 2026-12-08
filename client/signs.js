// Which building each business on the map is in, and where on that building its name hangs: on a wall
// that faces the road, in the bare band interior.js nameBands finds on it, the names a building goes by
// side by side. Worked out once for the whole county, so that it is the same whichever part of town is
// drawn first. No three.js and no page here: client/towns.js draws the boards; the chunk builder
// (client/exterior.js) keeps what it hangs on the walls off them.
import { frameOf, wallRuns, roadPoint } from './geo.js';
import { nameBands, boardsAlong, signBoards } from './interior.js';

/** A business's name as its sign has it: without the branch or the department after a dash. */
export const signName = (name) => name.replace(/\s+-\s+.*$/, '');
/** How thick a name board on a wall is. */
export const BOARD = 0.1;

const isBuilding = (b) => /^(building|civic|warehouse|barn|home|farmhouse|housewall)$/.test(b.type) && b.h > 2;
/** A solid piece of the map as a box in its own frame: its middle, half its size each way, how it is turned. */
export const boxFrame = (b) => (b.ang != null ? { cx: b.cx, cz: b.cz, hw: b.hw, hd: b.hd, ca: b.ca ?? Math.cos(b.ang), sa: b.sa ?? Math.sin(b.ang) }
  : { cx: (b.minX + b.maxX) / 2, cz: (b.minZ + b.maxZ) / 2, hw: (b.maxX - b.minX) / 2, hd: (b.maxZ - b.minZ) / 2, ca: 1, sa: 0 });
/** The building a place on the map is in: the nearest solid piece of one within reach of it ({ box, d }: the piece, and how far off). Null without one. */
export function pieceAt(map, x, z) {
  let box = null, bd = 32;
  for (const b of map.grid.near(x, z, 40, [], true)) {
    if (!isBuilding(b)) continue;
    const f = boxFrame(b), lx = (x - f.cx) * f.ca + (z - f.cz) * f.sa, lz = -(x - f.cx) * f.sa + (z - f.cz) * f.ca;
    const d = Math.hypot(Math.max(0, Math.abs(lx) - f.hw), Math.max(0, Math.abs(lz) - f.hd));
    if (d < bd) { bd = d; box = b; }
  }
  return box ? { box, d: bd } : null;
}
/** The point of road a shop's glass front looks out on ({ x, z }): the nearest to its middle, within 60 m. Null for any other building, or one off the road. */
export function shopRoad(map, r) {
  if (!(r.type === 'building' && r.top - (r.floor ?? 0) > 2.8)) return null;
  const n = roadPoint(map, (r.minX + r.maxX) / 2, (r.minZ + r.maxZ) / 2, 60);
  return n ? { x: n.x, z: n.z } : null;
}
/**
 * Where the post of a sign can stand near (x, z): off any road (on the shoulder of one it would stand in,
 * on the side of it (tx, tz) is on) and clear of anything solid, a tree included. [x, z], or null where
 * there is no such place within a few metres.
 */
export function postSpot(map, x, z, tx = x, tz = z) {
  const onRoad = (px, pz, gap) => { const n = roadPoint(map, px, pz, 30); return n && n.d < (n.r.width || 8) / 2 + gap ? n : null; };
  const solid = (px, pz) => map.grid.near(px, pz, 6).some((b) => b.h > 1 && px > b.minX - 0.8 && px < b.maxX + 0.8 && pz > b.minZ - 0.8 && pz < b.maxZ + 0.8);
  let ax = 1, az = 0;
  for (let i = 0; i < 3; i++) {   // (off one road may be onto the next, at a junction)
    const n = onRoad(x, z, 1.5);
    if (!n) break;
    const rx = n.r.x2 - n.r.x1, rz = n.r.z2 - n.r.z1, rl = Math.hypot(rx, rz) || 1;
    ax = rx / rl; az = rz / rl;
    let dx = x - n.x, dz = z - n.z, l = Math.hypot(dx, dz);
    if (l < 0.3) { const s = (tx - n.x) * -az + (tz - n.z) * ax >= 0 ? 1 : -1; dx = -az * s; dz = ax * s; l = 1; }
    const out = (n.r.width || 8) / 2 + 2.5;
    x = n.x + dx / l * out; z = n.z + dz / l * out;
  }
  for (const k of [0, 2, -2, 4, -4, 6, -6]) { const px = x + ax * k, pz = z + az * k; if (!onRoad(px, pz, 1.2) && !solid(px, pz)) return [px, pz]; }
  return null;
}
/**
 * Where the post of a name that hangs on no wall stands (after hangNames): at the corner of its building's
 * lot, out past the end of its front wall (the next name's post a few metres on); with no building, by the
 * road, a third of the way to it from where the business is on the map. [x, z], or null with no room.
 */
export function postOf(map, p) {
  if (p.wall) { const { x, z, nx, nz, half } = p.wall, k = half + 2.5 + 3.6 * (p.post || 0); return postSpot(map, x + nx * 5 - nz * k, z + nz * 5 + nx * k, x, z); }
  const road = roadPoint(map, p.x, p.z, 150);
  return road ? postSpot(map, p.x + (road.x - p.x) * 0.3, p.z + (road.z - p.z) * 0.3, p.x, p.z) : postSpot(map, p.x, p.z);
}
/**
 * Hang every name. `places`: the businesses on the map ([{ x, z, name }]); each is given
 *   bld    the solid piece of a building it is in (null: none within reach; its name stands on a post)
 *   rec    that building's record, where it is one of the county's real buildings (and no trader's shop)
 *   board  { x, z, y, w, h, nx, nz }: its board (the middle of its foot, its size, the way it faces);
 *          null where the building's road side has no room for it (a post out front instead: `post`
 *          counts those of one building); false for a name the building already carries
 *   wall   { x, z, nx, nz, half, first }: the building's front, the wall that faces the road most
 *          squarely (its middle, the way it faces, half its length), and whether this is the first of the
 *          building's names (what is out front of it, its lot and the cars on it, is laid out once)
 * Returns what the chunk builder needs: Map(record → [[wall, from, to, y0, y1], …]), each board as the
 * stretch of wall it covers (`wall`: which of wallRuns(frameOf(record).rects)).
 */
export function hangNames(map, places) {
  const recs = new Map(), names = new Map(), hung = new Map();
  for (const r of map.buildings) if (r.rects && r.real) recs.set(r.bldg, r);
  for (const p of places) {
    const at = pieceAt(map, p.x, p.z);
    p.bld = at ? at.box : null;
    p.rec = (at && at.box.real && !at.box.shop && recs.get(at.box.bldg)) || null;
    if (!p.rec) continue;
    p.reach = at.d;
    if (!names.has(p.rec)) names.set(p.rec, []);
    if (names.get(p.rec).some((q) => signName(q.name) === signName(p.name))) p.board = false; else names.get(p.rec).push(p);
  }
  const byName = (p, q) => (p.name < q.name ? -1 : p.name > q.name ? 1 : 0);
  for (const [r, list] of names) {
    list.sort(byName);
    const f = frameOf(r), runs = wallRuns(f.rects), front = shopRoad(map, r), mx = (r.minX + r.maxX) / 2, mz = (r.minZ + r.maxZ) / 2;
    const bands = nameBands(front ? { ...r, front } : r, f, runs, front || roadPoint(map, mx, mz, 150));
    const facing = (run) => [run.nx * f.ca - run.nz * f.sa, run.nx * f.sa + run.nz * f.ca];
    if (bands.length) {
      const run = bands[0].run, m = (run.a + run.b) / 2, [x, z] = f.W(run.nz ? m : run.at, run.nz ? run.at : m), [nx, nz] = facing(run);
      list.forEach((p, i) => { p.wall = { x, z, nx, nz, half: run.len / 2, first: i === 0 }; });
    }
    // The names on one band, in the order they stand along it, and their boards (null: it has no room for them all).
    const local = (p) => f.L(p.x, p.z), onBand = new Map(), posts = [];
    const lay = (band, ps) => {
      const q = band.run, items = ps.map((p) => ({ p, name: signName(p.name), u: list.length > 1 ? Math.max(q.a, Math.min(q.b, local(p)[q.nz ? 0 : 1])) : band.u })).sort((a, b) => a.u - b.u || byName(a.p, b.p));
      const res = boardsAlong(band, items);
      return res && { ps: items.map((it) => it.p), res };
    };
    if (!bands.length) posts.push(...list);
    else if (r.type === 'civic') onBand.set(bands[0], { ps: list, res: { y: bands[0].y, h: bands[0].h, at: signBoards(bands[0], list.map((p) => signName(p.name))) } });   // (a public building's: together over its door)
    else if (list.length === 1) {
      // A lone name: on the first of those walls that takes it at (nearly) its full size; over a shop's glass whatever its size.
      let best = null;
      for (const b of bands) {
        const got = lay(b, list);
        if (!got) continue;
        if (!best || got.res.k > best[1].res.k) best = [b, got];
        if (b.glass || got.res.k >= 8) { best = [b, got]; break; }
      }
      if (best) onBand.set(best[0], best[1]); else posts.push(list[0]);
    } else {
      // Several: each on the wall nearest its own place on the map, of those that face the road about as
      // squarely as the best of them does. Where one has more names than room, the ones whose place is
      // furthest from the building go to whichever of the building's other walls will take them, or on a post.
      const main = bands.filter((b, i) => i === 0 || (bands[0].score > 0 && b.score >= bands[0].score * 0.6));
      const off = (b, p) => { const [lx, lz] = local(p), q = b.run, u = q.nz ? lx : lz; return Math.hypot(Math.max(q.a - u, 0, u - q.b), (q.nz ? lz : lx) - q.at); };
      const groups = new Map(main.map((b) => [b, []])), left = [];
      for (const p of list) groups.get(main.reduce((a, b) => (off(b, p) < off(a, p) - 1e-9 ? b : a))).push(p);
      for (const [b, all] of groups) {
        let ps = all, got = null;
        while (ps.length && !(got = lay(b, ps))) { const far = ps.reduce((a, c) => (c.reach > a.reach ? c : a)); left.push(far); ps = ps.filter((p) => p !== far); }
        if (got) onBand.set(b, got);
      }
      for (const p of left.sort(byName)) {
        const b = bands.find((q) => lay(q, [...(onBand.get(q)?.ps || []), p]));
        if (b) onBand.set(b, lay(b, [...(onBand.get(b)?.ps || []), p])); else posts.push(p);
      }
    }
    const marks = [];
    for (const [band, { ps, res }] of onBand) {
      const run = band.run, c = band.out + BOARD / 2, [nx, nz] = facing(run), i0 = runs.indexOf(run);
      ps.forEach((p, i) => {
        const { u, w } = res.at[i], [x, z] = f.W(run.nz ? u : run.at + run.nx * c, run.nz ? run.at + run.nz * c : u);
        p.board = { x, z, y: res.y, w, h: res.h, nx, nz };
        marks.push([i0, +(u - w / 2).toFixed(3), +(u + w / 2).toFixed(3), +res.y.toFixed(3), +(res.y + res.h).toFixed(3)]);
      });
    }
    posts.forEach((p, i) => { p.board = null; p.post = i; });
    if (marks.length) hung.set(r, marks);
  }
  return hung;
}
