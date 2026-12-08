// Deterministic terrain + biomes, shared by server and client, at real 1:1 scale.
//
// The layout follows the real area around Bristol, Florida (see geography.js): the Apalachicola,
// Chipola and Ochlockonee rivers with their floodplain swamps, Lake Seminole, Lake Talquin, the
// Dead Lakes, the Torreya bluffs and Red Hills, sandhill scrub and the Apalachicola National Forest
// flatwoods. Seeded value noise (only + - * / Math.floor and Math.imul, so every JS engine is
// bit-identical) adds the local detail. Towns get their ground flattened.
//
// Lookups go through a lazily-filled 8 m sample grid with bilinear interpolation, which keeps
// height() cheap enough to call for every footstep, shot and vertex.

export const WATER_LEVEL = 0;
export const DEEP_WATER = -0.9;     // deeper than this is impassable (you'd need a boat)
export const MAX_STEP_SLOPE = 1.1;  // rise/run a character can climb (~48°)
export const PAD_LEVEL = 8.5;       // how far past a building's walls its level pad runs before grading out
export const PAD_MARGIN = 15;       // …and where the grading ends
export const PAD_OWN = 1.6;         // how far past its walls the ground is a building's own, dead level with its floor (the stoop at its door stands on it)
export const PAD_SHARE = 1.5;   // close neighbours are put on one level when none of them has to move further than this from where the land put it
export const BRIDGE_DECK = 2.5;     // the lowest a bridge deck sits over the water
export const DECK_HALF = 4.6;       // half the width of a bridge deck you can stand on
export const BRIDGE_HALF_WIDTH = 16;
// Real ground is drawn taller than life. Liberty County's relief is gentle (Bristol sits on a plateau
// ~40 m over the river, the Torreya bluffs rise ~70 m), and at true scale from a shoulder camera it
// reads as flat. The broad lie of the land above the river is multiplied by this; water stays put.
export const RELIEF = 2.5; // how far either side of a bridge's centreline the walking height is the deck's.
//   Much wider than the deck itself (its railings keep you on it): the ground is sampled every 8 m,
//   and this keeps every sample around the deck at deck height, so you don't sink as you cross.
const DECK_HALF_WIDTH = 4.8;        // the solid deck, for bullets
const SAMPLE = 8;
const TILE = 32;

function hash2(ix, iz, seed) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed), c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z, seed, oct = 4) {
  let s = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) { s += amp * vnoise(x * f, z * f, seed + i * 101); norm += amp; amp *= 0.5; f *= 2.03; }
  return s / norm;
}
import { geography, polyDist, lakeDepth, segDist, crossings } from './geography.js';
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v) => { const t = clamp01(v); return t * t * (3 - 2 * t); };

/**
 * Real ground elevation (tools/import_real_world.py): a gzipped grid of int16 decimetres above the
 * river's water surface. Returns { n, step, ox, oz, data } or null if the bytes aren't one.
 */
export function parseElevation(bytes) {
  if (!bytes || bytes.byteLength < 20) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== 'DZEL') return null;
  const version = dv.getUint16(4, true), n = dv.getUint16(6, true), step = dv.getFloat32(8, true), ox = dv.getFloat32(12, true), oz = dv.getFloat32(16, true);
  const data = new Int16Array(n * n);
  if (version === 1) { for (let k = 0; k < n * n; k++) data[k] = dv.getInt16(20 + k * 2, true); return { n, step, ox, oz, data }; }
  // Version 2: each value is its difference from left + up - up-left; -128 means "the next escape".
  const res = new Int8Array(bytes.buffer, bytes.byteOffset + 20, n * n);
  let e = 20 + n * n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    let r = res[k];
    if (r === -128) { r = dv.getInt16(e, true); e += 2; }
    const guess = j === 0 ? (i === 0 ? 0 : data[k - 1]) : i === 0 ? data[k - n] : data[k - 1] + data[k - n] - data[k - n - 1];
    data[k] = guess + r;
  }
  return { n, step, ox, oz, data };
}

/** What covers the ground (ESA WorldCover classes / 10), from data/real/landcover.bin.gz. */
export const COVER = { none: 0, woods: 1, scrub: 2, grass: 3, crops: 4, town: 5, bare: 6, water: 8, marsh: 9 };
/** Real land cover (tools/import_real_world.py): { n, step, ox, oz, data } or null. */
export function parseLandcover(bytes) {
  if (!bytes || bytes.byteLength < 20) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== 'DZLC') return null;
  const n = dv.getUint16(6, true), step = dv.getFloat32(8, true), ox = dv.getFloat32(12, true), oz = dv.getFloat32(16, true);
  return { n, step, ox, oz, data: new Uint8Array(bytes.buffer.slice(bytes.byteOffset + 20, bytes.byteOffset + 20 + n * n)) };
}

/** Does a turned rectangle (its centre, half sizes, and the cosine and sine of its turn) reach into a triangle? */
function rectReachesTri(cx, cz, hx, hz, ca, sa, tri) {
  const axes = [[ca, sa], [-sa, ca]];
  for (let k = 0; k < 3; k++) { const [ax, az] = tri[k], [bx, bz] = tri[(k + 1) % 3]; axes.push([az - bz, bx - ax]); }
  for (const [nx, nz] of axes) {
    const c = cx * nx + cz * nz, r = Math.abs(ca * nx + sa * nz) * hx + Math.abs(-sa * nx + ca * nz) * hz;
    let lo = Infinity, hi = -Infinity;
    for (const [px, pz] of tri) { const p = px * nx + pz * nz; if (p < lo) lo = p; if (p > hi) hi = p; }
    if (lo > c + r || hi < c - r) return false;
  }
  return true;
}
/** The angle a pad's building is built at: one within half a degree of square to the map is built square to it (world.js realShell). */
const padTurn = (f) => (Math.abs(f.ang || 0) < 0.008 ? 0 : f.ang);
/**
 * The ground samples a building stands on: the corners of every triangle of the drawn ground (two to
 * each 8 m cell, cut from its +x corner to its +z corner: see height()) that the pad's outline reaches,
 * `margin` metres out from the walls. With every one of them at the pad's level, the ground under the
 * building and out to the margin is dead level. A set of keys i * 100003 + j, for the sample that
 * stands at (i * SAMPLE - half, j * SAMPLE - half).
 */
export function padSamples(f, half, margin = PAD_OWN) {
  const out = new Set(), ca = Math.cos(padTurn(f)), sa = Math.sin(padTurn(f));
  for (const [x0, z0, x1, z1] of f.rects || [[-f.w / 2, -f.d / 2, f.w / 2, f.d / 2]]) {
    const lx = (x0 + x1) / 2, lz = (z0 + z1) / 2, hx = (x1 - x0) / 2 + margin, hz = (z1 - z0) / 2 + margin;
    const cx = f.x + lx * ca - lz * sa + half, cz = f.z + lx * sa + lz * ca + half;   // (from the grid's own corner)
    const ex = Math.abs(ca) * hx + Math.abs(sa) * hz, ez = Math.abs(sa) * hx + Math.abs(ca) * hz;
    // (a corner of a triangle inside the rectangle: it reaches it, and most do. The rest are measured.)
    const has = (px, pz) => { const dx = px - cx, dz = pz - cz; return Math.abs(dx * ca + dz * sa) <= hx && Math.abs(dz * ca - dx * sa) <= hz; };
    for (let i = Math.floor((cx - ex) / SAMPLE); i <= Math.floor((cx + ex) / SAMPLE); i++) for (let j = Math.floor((cz - ez) / SAMPLE); j <= Math.floor((cz + ez) / SAMPLE); j++) {
      const x = i * SAMPLE, z = j * SAMPLE, X = x + SAMPLE, Z = z + SAMPLE, mid = has(X, z) || has(x, Z);   // (the two corners both triangles share)
      if (mid || has(x, z) || rectReachesTri(cx, cz, hx, hz, ca, sa, [[x, z], [X, z], [x, Z]])) { out.add(i * 100003 + j); out.add((i + 1) * 100003 + j); out.add(i * 100003 + j + 1); }
      if (mid || has(X, Z) || rectReachesTri(cx, cz, hx, hz, ca, sa, [[X, Z], [x, Z], [X, z]])) { out.add((i + 1) * 100003 + j + 1); out.add(i * 100003 + j + 1); out.add((i + 1) * 100003 + j); }
    }
  }
  return out;
}
/**
 * A pad's samples, under its walls (`margin` 0) or out to its own margin, kept on the pad: they are asked
 * for over and over while the map is made, and a pad's place and outline never change. (world.js lets
 * them go, `ps0` and `ps1`, once the buildings stand.)
 */
function samplesOf(f, half, margin) {
  const k = margin === 0 ? 'ps0' : margin === PAD_OWN ? 'ps1' : null;
  return k ? f[k] || (f[k] = [...padSamples(f, half, margin)]) : padSamples(f, half, margin);
}
/**
 * Buildings close enough to stand on the same ground sample are put on one level. The ground is drawn as
 * flat triangles between samples 8 m apart, and a sample has one height: left at their own levels, the
 * lower of two close neighbours had the ground rise through its floor along the wall facing the other,
 * and the higher one had it fall away under its own (a shed a few steps from its house, on a slope).
 * Pads that want the same sample are joined, the closest in level first, and a group takes the mean of
 * its own levels by floor area (the shed comes to the house), for as long as nobody in it has to move
 * more than `cap` from where the land put it: a house on a bluff and the one below it by the river keep
 * their own levels (joined, they stood on a mound and in a pit), and the higher of them stands on a
 * foundation over the lower ground (padClaims, and `floors` in createTerrain). `must`: pads joined to
 * every neighbour they share a sample with, however far apart (world.js: a building that would be left
 * with no level ground at any wall for its door). Each pad that moves keeps the level the land gave it
 * as `elev0`. Returns how many pads were tied to another.
 */
export function levelPads(pads, half, margin = PAD_OWN, cap = PAD_SHARE, must = null) {
  const who = new Map(), pairs = new Map(), N = pads.length;
  pads.forEach((f, i) => { for (const k of samplesOf(f, half, margin)) { const l = who.get(k); if (l) l.push(i); else who.set(k, [i]); } });
  for (const l of who.values()) for (let a = 0; a < l.length; a++) for (let b = a + 1; b < l.length; b++) pairs.set(l[a] * N + l[b], [l[a], l[b]]);
  const up = pads.map((_, i) => i), top = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  const g = pads.map((f) => { const area = f.rects ? f.rects.reduce((t, [x0, z0, x1, z1]) => t + (x1 - x0) * (z1 - z0), 0) : f.w * f.d; return { sum: f.elev * area, area, lo: f.elev, hi: f.elev, n: 1 }; });
  const apart = ([a, b]) => Math.abs(pads[a].elev - pads[b].elev);
  const order = [...pairs.values()].sort((p, q) => apart(p) - apart(q) || p[0] - q[0] || p[1] - q[1]);
  const join = (a, b, limit) => {
    const A = top(a), B = top(b);
    if (A === B) return;
    const x = g[A], y = g[B], level = (x.sum + y.sum) / (x.area + y.area), lo = Math.min(x.lo, y.lo), hi = Math.max(x.hi, y.hi);
    if (hi - level > limit || level - lo > limit) return;
    up[A] = B;
    g[B] = { sum: x.sum + y.sum, area: x.area + y.area, lo, hi, n: x.n + y.n };
  };
  for (const [a, b] of order) join(a, b, cap);
  if (must && must.size) for (const [a, b] of order) if (must.has(pads[a]) || must.has(pads[b])) join(a, b, Infinity);
  let tied = 0;
  pads.forEach((f, i) => {
    const G = g[top(i)];
    if (G.n < 2) return;
    f.elev0 = f.elev; f.elev = Math.round(G.sum / G.area * 100) / 100;
    tied++;
  });
  return tied;
}
/**
 * Who has each ground sample that building pads want: a Map of sample (padSamples) to level. A sample
 * under a building's walls is that building's; where the walls of two at different levels both stand
 * over it, the lower has it, so the ground never stands above a floor (the higher building's floor is
 * then a floor over lower ground: `floors` in createTerrain). One only within `margin` of walls, and
 * under nobody's, goes to the lowest of those that want it.
 */
export function padClaims(pads, half, margin = PAD_OWN) {
  const at = new Map(), take = (k, v) => { const c = at.get(k); if (c === undefined || v < c) at.set(k, v); };
  for (const f of pads) for (const k of samplesOf(f, half, 0)) take(k, f.elev);
  const under = new Set(at.keys());
  for (const f of pads) for (const k of samplesOf(f, half, margin)) if (!under.has(k)) take(k, f.elev);
  return at;
}
/** How far below a pad's level the lowest ground under its walls lies, with the samples as `at` gives them (padClaims): 0 for nearly every building. */
export function padDrop(f, at, half) {
  let low = f.elev;
  for (const k of samplesOf(f, half, 0)) { const v = at.get(k); if (v < low) low = v; }
  return f.elev - low;
}
/** Is every ground sample under this piece of a pad's own frame (and out to its edges) at the pad's level, as `at` gives them? Where a door's step can stand. */
export function padLevelAt(f, at, half, x0, z0, x1, z1) {
  for (const k of padSamples({ x: f.x, z: f.z, ang: f.ang, rects: [[x0, z0, x1, z1]] }, half, 0)) if (!(Math.abs(at.get(k) - f.elev) <= 0.005)) return false;
  return true;
}

/** `elevation` (optional, from parseElevation) replaces the generated hills with the real ground;
 *  `landcover` (optional, from parseLandcover) says where the real woods, fields and town are. */
export function createTerrain(seed, size, elevation = null, landcover = null) {
  const half = size / 2;
  const s0 = (seed * 7919) | 0;
  const geo = geography(size);
  let flats = [];
  const FCELL = 64, flatCells = new Map();   // flats bucketed by the 64 m cells they reach
  // The samples under a building that stands on its pad are that building's own, dead level with its
  // floor (padSamples). The nearest-pad rule in flattened() gives a sample to whichever building is
  // closer to it, which is not always the one whose floor that sample holds up.
  // (Kept packed, the samples in order and the level of each: as a Map, the 130,000 of them in the county
  // cost every phone 8 MB.)
  let ownKeys = new Float64Array(0), ownVals = new Float32Array(0);
  /** The level of sample `k` (i * 100003 + j) if a building has it, else NaN. */
  const ownedAt = (k) => {
    let lo = 0, hi = ownKeys.length - 1;
    while (lo <= hi) { const m = (lo + hi) >> 1, v = ownKeys[m]; if (v === k) return ownVals[m]; if (v < k) lo = m + 1; else hi = m - 1; }
    return NaN;
  };
  // Nearest river segment, exactly, without measuring the whole river every time. For a 250 m
  // cell, the only segments that can be nearest to a point inside it are those within (the nearest
  // to its centre + one cell diagonal) of its centre. Lists are built the first time a cell is
  // asked about; cells further than anything in the game cares about (RIVER_FAR) hold nothing.
  const RCELL = 250, RDIAG = RCELL * Math.SQRT2, RIVER_FAR = 4200;
  const riverCells = geo.rivers.map(() => new Map());
  function riverSegs(ri, x, z) {
    const cx = Math.floor(x / RCELL), cz = Math.floor(z / RCELL), key = cx * 100003 + cz;
    let segs = riverCells[ri].get(key);
    if (!segs) {
      const p = geo.rivers[ri].pts, mx = (cx + 0.5) * RCELL, mz = (cz + 0.5) * RCELL;
      const ds = new Float64Array(p.length - 1);
      let dmin = Infinity;
      for (let i = 0; i < ds.length; i++) { ds[i] = segDist(mx, mz, p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]).d; if (ds[i] < dmin) dmin = ds[i]; }
      segs = [];
      if (dmin - RDIAG / 2 <= RIVER_FAR) for (let i = 0; i < ds.length; i++) if (ds[i] <= dmin + RDIAG) segs.push(i);
      riverCells[ri].set(key, segs);
    }
    return segs;
  }
  /** Distance to a river's centreline (Infinity beyond RIVER_FAR) and the segment it's on. */
  function riverNear(ri, x, z) {
    const p = geo.rivers[ri].pts;
    let d = Infinity, seg = -1;
    for (const i of riverSegs(ri, x, z)) { const q = segDist(x, z, p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]).d; if (q < d) { d = q; seg = i; } }
    return { d, seg };
  }

  // Bridges: where a highway crosses a river, the road is carried over on a deck instead of the
  // channel being cut through it. `path` follows the road from bank to bank, however it angles across.
  const bridges = [];
  for (const r of geo.roads) for (const rv of geo.rivers) for (const c of crossings(r.pts, rv.pts)) {
    if (Math.abs(c.x) >= half || Math.abs(c.z) >= half) continue;
    const clear = rv.width / 2 + 45;   // past the channel and the slope of its banks
    let at = 0, best = Infinity;
    for (let i = 0; i < r.pts.length - 1; i++) { const d = segDist(c.x, c.z, r.pts[i][0], r.pts[i][1], r.pts[i + 1][0], r.pts[i + 1][1]).d; if (d < best) { best = d; at = i; } }
    const walk = (dir) => {
      const out = [];
      let from = [c.x, c.z], walked = 0;
      for (let k = dir > 0 ? at + 1 : at; k >= 0 && k < r.pts.length && walked < 2500; k += dir) {
        const to = r.pts[k], len = Math.hypot(to[0] - from[0], to[1] - from[1]);
        for (let t = 5; t < len; t += 5) {
          const x = from[0] + (to[0] - from[0]) * t / len, z = from[1] + (to[1] - from[1]) * t / len;
          if (polyDist(x, z, rv.pts) > clear) { out.push([x, z]); return out; }
        }
        out.push(to); walked += len; from = to;
      }
      return out;
    };
    const path = [...walk(-1).reverse(), [c.x, c.z], ...walk(1)];
    bridges.push({ ...c, road: r.name, river: rv.name, path, len: Math.max(...path.map(([x, z]) => Math.hypot(x - c.x, z - c.z))) + 10 });
  }
  /** The bridge whose deck is over (x, z), within `pad` metres of its centreline. */
  function bridgeAt(x, z, pad = BRIDGE_HALF_WIDTH) {
    for (const br of bridges) {
      if (Math.abs(x - br.x) > br.len + pad || Math.abs(z - br.z) > br.len + pad) continue;
      if (polyDist(x, z, br.path) < pad) return br;
    }
    return null;
  }

  const regionW = (list, x, z) => {
    let w = 0;
    for (const [cx, cz, r, k] of list) {
      const dx = x - cx, dz = z - cz;
      if (Math.abs(dx) > r || Math.abs(dz) > r) continue;
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d < r) w = Math.max(w, k * smooth((r - d) / (r * 0.45)));
    }
    return w;
  };
  /** Which side of the Apalachicola a point is on (+1 east bank, -1 west bank) and how far. */
  function eastOfApalachicola(x, z) {
    const { d, seg } = riverNear(0, x, z);
    if (seg < 0) return { d: Infinity, side: 0 };
    const p = geo.rivers[0].pts;
    const cross = (p[seg + 1][0] - p[seg][0]) * (z - p[seg][1]) - (p[seg + 1][1] - p[seg][1]) * (x - p[seg][0]);
    return { d, side: cross < 0 ? 1 : -1 };
  }
  function waterInfo(x, z) {
    let swamp = 0, river = Infinity, riverW = 0, lake = -Infinity;
    for (let ri = 0; ri < geo.rivers.length; ri++) {
      const rv = geo.rivers[ri];
      const d = riverNear(ri, x, z).d;
      if (d < river) { river = d; riverW = rv.width; }
      if (d < rv.swamp) swamp = Math.max(swamp, smooth((rv.swamp - d) / (rv.swamp * 0.6)));
    }
    for (const lk of geo.lakes) lake = Math.max(lake, lakeDepth(x, z, lk));
    if (lake > -400) swamp = Math.max(swamp, smooth((lake + 400) / 300) * 0.7);
    return { swamp, river, riverW, lake };
  }
  /** In the open channel of a river (boats float here, bridge or not). */
  function channel(x, z) {
    for (let ri = 0; ri < geo.rivers.length; ri++) if (riverNear(ri, x, z).d < geo.rivers[ri].width / 2 - 4) return true;
    return false;
  }

  /** Biome weights at a point (sum to 1). Keys: plains (farmland), forest (pine flatwoods),
   *  desert (sandhill scrub), mountain (Red Hills / Torreya bluffs), sea (river swamp). */
  function biomeW(x, z, w = waterInfo(x, z)) {
    // A little warp so region edges meander.
    const wx = x + (fbm(x / 3000, z / 3000, s0 + 7, 2) - 0.5) * 2400, wz = z + (fbm(x / 3000, z / 3000, s0 + 13, 2) - 0.5) * 2400;
    let hills = regionW(geo.regions.hills, wx, wz);
    // The bluffs are on the east bank only; the west bank opposite is low floodplain.
    let east = 1;
    if (hills > 0.05 && w.swamp > 0) { const e = eastOfApalachicola(x, z); if (e.d < 4000 && e.side < 0) { east = 0; hills *= smooth((e.d - 1800) / 1800); } }
    // Where the hills meet the river (the Torreya bluffs) there's no floodplain swamp.
    const sea = w.swamp * (1 - 0.9 * hills * east);
    const mountain = hills * (1 - sea);
    const desert = regionW(geo.regions.sandhills, wx, wz) * (1 - sea) * (1 - mountain);
    const forest = regionW(geo.regions.forest, wx, wz) * (1 - sea) * (1 - mountain * 0.6) * (1 - desert);
    const plains = Math.max(0, 1 - sea - mountain - desert - forest);
    const t = sea + mountain + desert + forest + plains || 1;
    return { sea: sea / t, mountain: mountain / t, desert: desert / t, forest: forest / t, plains: plains / t };
  }
  const biome = (x, z) => biomeW(x, z);

  /** Real ground, bilinear between the elevation samples (10 m apart from the lidar). */
  const dem = elevation;
  // The ground as the game draws it, worked out once from the real elevation:
  // 1. Only the broad lie of the land (the elevation blurred over a few hundred metres) is made
  //    taller (RELIEF), so hills and valleys stand out without every small bump turning into a spike.
  // 2. Then no ground may be steeper than MAX_SLOPE between grid points, so the banks of ponds and the
  //    walls of ravines stay steep but climbable: nobody gets trapped at the bottom of one.
  // Plain + - * / and Math.min/max only, so the server and every browser get the same numbers.
  const MAX_SLOPE = 0.53;   // steepest real ground kept: about 28 degrees (rise per metre)
  let ground = null;
  if (dem) {
    const N = dem.n;
    // The broad shape on a coarse grid (about 30 m), blurred over about 180 m each way, twice.
    const f = Math.max(1, Math.round(30 / dem.step)), M = Math.ceil(N / f), R = 6;
    const a = new Float32Array(M * M), b = new Float32Array(M * M);
    for (let J = 0; J < M; J++) for (let I = 0; I < M; I++) a[J * M + I] = Math.max(0, dem.data[Math.min(N - 1, J * f) * N + Math.min(N - 1, I * f)] / 10);
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 0; j < M; j++) { let sum = 0; const row = j * M; for (let i = -R; i <= R; i++) sum += a[row + Math.min(M - 1, Math.max(0, i))];
        for (let i = 0; i < M; i++) { b[row + i] = sum / (2 * R + 1); sum += a[row + Math.min(M - 1, i + R + 1)] - a[row + Math.max(0, i - R)]; } }
      for (let i = 0; i < M; i++) { let sum = 0; for (let j = -R; j <= R; j++) sum += b[Math.min(M - 1, Math.max(0, j)) * M + i];
        for (let j = 0; j < M; j++) { a[j * M + i] = sum / (2 * R + 1); sum += b[Math.min(M - 1, j + R + 1) * M + i] - b[Math.max(0, j - R) * M + i]; } }
    }
    const broadAt = (i, j) => {   // bilinear on the coarse grid, at fine cell (i, j)
      const fx = Math.min(M - 1.001, i / f), fz = Math.min(M - 1.001, j / f), I = Math.floor(fx), J = Math.floor(fz), u = fx - I, v = fz - J;
      const p = a[J * M + I], q = a[J * M + I + 1], r = a[(J + 1) * M + I], t = a[(J + 1) * M + I + 1];
      return p + (q - p) * u + (r - p) * v + (p - q - r + t) * u * v;
    };
    const g = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i, e = dem.data[k] / 10; g[k] = e > 0 ? e + (RELIEF - 1) * Math.min(e, broadAt(i, j)) : e; }
    // Ponds up on the land: the survey has no height for their water (it reads 0 or below), and taken
    // as sea level, the slope limit below would drag the ground for 200 m round into a crater 100 m
    // deep. Up there (the land about it well above the river), fill each from the lowest ground
    // round it, a metre down: a shallow pond hollow, the land level as it really is.
    const hole = new Uint8Array(N * N);
    let front = [];
    // (and a point that reads far below the land round it, under half its level: a bad reading off
    // the water, not a real pit)
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const b = broadAt(i, j); if (b > 4 && dem.data[j * N + i] / 10 < b * 0.5) hole[j * N + i] = 1; }
    // From the shore inward, ring by ring: the shore ring a metre under the lowest bank beside it,
    // the rest of the pond at the level of the ring outside it (a flat-bottomed hollow).
    const nb = (k, fn) => { const i = k % N, j = (k - i) / N; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { if (!di && !dj) continue; const ii = i + di, jj = j + dj; if (ii >= 0 && jj >= 0 && ii < N && jj < N) fn(jj * N + ii); } };
    for (let k = 0; k < N * N; k++) if (hole[k]) { let lo = Infinity; nb(k, (q) => { if (!hole[q] && dem.data[q] > 0 && g[q] < lo) lo = g[q]; }); if (lo !== Infinity) { g[k] = lo - 1; front.push(k); } }
    for (const k of front) hole[k] = 0;
    while (front.length) {
      const next = [];
      for (const k of front) nb(k, (q) => { if (hole[q]) { hole[q] = 0; g[q] = g[k]; next.push(q); } });
      front = next;
    }
    const RISE = MAX_SLOPE * dem.step, D = RISE * 1.4142;
    for (let rep = 0; rep < 2; rep++) {
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
        const k = j * N + i; let v = g[k];
        if (i > 0) v = Math.min(v, g[k - 1] + RISE);
        if (j > 0) { v = Math.min(v, g[k - N] + RISE); if (i > 0) v = Math.min(v, g[k - N - 1] + D); if (i < N - 1) v = Math.min(v, g[k - N + 1] + D); }
        g[k] = v;
      }
      for (let j = N - 1; j >= 0; j--) for (let i = N - 1; i >= 0; i--) {
        const k = j * N + i; let v = g[k];
        if (i < N - 1) v = Math.min(v, g[k + 1] + RISE);
        if (j < N - 1) { v = Math.min(v, g[k + N] + RISE); if (i < N - 1) v = Math.min(v, g[k + N + 1] + D); if (i > 0) v = Math.min(v, g[k + N - 1] + D); }
        g[k] = v;
      }
    }
    ground = g;
  }
  function groundAt(x, z) {
    const fx = Math.max(0, Math.min(dem.n - 1.001, (x - dem.ox) / dem.step)), fz = Math.max(0, Math.min(dem.n - 1.001, (z - dem.oz) / dem.step));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, n = dem.n, d = ground;
    const a = d[j * n + i], b = d[j * n + i + 1], c = d[(j + 1) * n + i], e = d[(j + 1) * n + i + 1];
    return a + (b - a) * u + (c - a) * v + (a - b - c + e) * u * v;
  }

  /** Unflattened, unsampled height (used during world generation). */
  function raw(x, z, noBridge = false) {
    const w = waterInfo(x, z);
    if (dem) return carveWater(x, z, w, groundAt(x, z) + 1.2 * (fbm(x / 40, z / 40, s0 + 21, 2) - 0.5), noBridge);
    const b = biomeW(x, z, w);
    const plainsH = 9 + 10 * fbm(x / 500, z / 500, s0 + 1);
    const forestH = 6 + 6 * fbm(x / 400, z / 400, s0 + 2);
    const dunes = Math.abs(fbm(x / 90, z / 260, s0 + 3, 2) - 0.5) * 2;
    const desertH = 10 + 9 * fbm(x / 350, z / 350, s0 + 4) + 6 * dunes;
    const hillsH = 16 + 42 * fbm(x / 420, z / 420, s0 + 5, 5);
    const pond = fbm(x / 90, z / 90, s0 + 9, 2);
    const swampH = 1.6 + 2 * fbm(x / 160, z / 160, s0 + 8, 2) - (pond > 0.66 ? 3.5 : 0);
    let h = b.plains * plainsH + b.forest * forestH + b.desert * desertH + b.mountain * hillsH + b.sea * swampH;
    // Torreya bluffs: the east bank of the Apalachicola rises steeply where the hills meet it.
    if (b.mountain > 0.2) {
      const e = eastOfApalachicola(x, z);
      // Real Torreya bluffs stand ~45 m over the river within a few hundred metres of the bank.
      if (e.side > 0 && e.d < 1500) h += 32 * b.mountain * smooth((e.d - 90) / 320);
    }
    return carveWater(x, z, w, h, noBridge);
  }
  /** River channels (unless a bridge deck is here) and lakes cut into the ground. */
  function carveWater(x, z, w, h) {
    const hw = w.riverW / 2;
    // Banks: low within 40 m of the water, then a slope up to the land that's no steeper than a
    // bank you can walk up (the taller the land beside the water, the further out the slope runs).
    const bank = (d, floor) => {
      if (d < 40) return floor + (Math.min(h, 3) - floor) * smooth(d / 40);
      if (h <= 3) return h;
      const band = (h - 3) * 2.2;
      return d < 40 + band ? 3 + (h - 3) * smooth((d - 40) / band) : h;
    };
    if (w.river < hw) h = -4 - fbm(x / 60, z / 60, s0 + 11, 1);
    else if (w.river < hw + 40 + Math.max(0, h - 3) * 2.2) h = bank(w.river - hw, -4);
    if (w.lake > 0) h = Math.min(h, -3 - Math.min(w.lake, 200) * 0.03);
    else if (w.lake > -40 - Math.max(0, h - 3) * 2.2) h = Math.min(h, bank(-w.lake, -3));
    return h;
  }
  /** How far (x, z) is outside a turned pad's outline (its wings, if it has them): 0 inside. */
  function padDist(f, x, z) {
    const ca = (f.ca ??= Math.cos(f.ang)), sa = (f.sa ??= Math.sin(f.ang)), ox = x - f.x, oz = z - f.z;
    const lx = ox * ca + oz * sa, lz = -ox * sa + oz * ca;
    let best = Infinity;
    for (const [x0, z0, x1, z1] of f.rects || [[-f.w / 2, -f.d / 2, f.w / 2, f.d / 2]]) best = Math.min(best, Math.max(x0 - lx, 0, lx - x1, z0 - lz, 0, lz - z1));
    return best;
  }
  function flattened(x, z, noBridge = false, was = false) {
    let h = raw(x, z, noBridge);
    const near = flatCells.get(Math.floor(x / FCELL) * 100003 + Math.floor(z / FCELL));
    if (!near) return h;
    let pad = null, padD = Infinity;
    for (const f of near) {
      const dx = Math.max(f.minX - x, 0, x - f.maxX), dz = Math.max(f.minZ - z, 0, z - f.maxZ);
      // A turned building's pad is measured from its real (turned) outline, not the square box
      // round it: that box can reach over the floor of the building next door.
      const d = f.pad && f.ang ? padDist(f, x, z) : Math.max(dx, dz);
      if (d >= f.margin) continue;
      // Building pads: the nearest one wins, except that a pad a building actually stands on wins
      // over its whole level zone against one that was left empty (rejected for overlapping): the
      // ground there is sampled every 8 m, and a neighbour's level at the next sample tilted the floor.
      if (f.pad) {
        const rank = f.built && d < PAD_LEVEL ? d - 1e4 : d, cur = pad ? (pad.built && padD < PAD_LEVEL ? padD - 1e4 : padD) : Infinity;
        if (rank < cur) { padD = d; pad = f; }
        continue;
      }
      h += (f.elev - h) * (1 - smooth(d / f.margin));
    }
    // A building's pad is dead level under it and a little way out (PAD_LEVEL: far enough that the
    // sampled ground inside is exactly flat), then grades back into the lie of the land.
    // (`was`: at the level the land gave it, before it was put on one level with its neighbours: heightWas)
    if (pad) h += ((was ? pad.elev0 ?? pad.elev : pad.elev) - h) * (1 - smooth((padD - PAD_LEVEL) / (pad.margin - PAD_LEVEL)));
    return h;
  }

  // Lazily sampled 8 m grid: the ground's own shape (the corners of the triangles it's drawn with).
  const n = Math.ceil(size / SAMPLE) + 2;
  const tiles = new Map();
  function sampleAt(i, j) {
    const ti = Math.floor(i / TILE), tj = Math.floor(j / TILE);
    const key = ti * 4096 + tj;
    let tile = tiles.get(key);
    if (!tile) {
      tile = new Float32Array(TILE * TILE);
      // (A row of the tile is a run of sample keys one after the next: found once, then walked.)
      for (let a = 0; a < TILE; a++) {
        const k0 = (ti * TILE + a) * 100003 + tj * TILE;
        let p = 0, hi = ownKeys.length;
        while (p < hi) { const m = (p + hi) >> 1; if (ownKeys[m] < k0) p = m + 1; else hi = m; }
        for (let b = 0; b < TILE; b++) {
          tile[a * TILE + b] = ownKeys[p] === k0 + b ? ownVals[p++] : flattened((ti * TILE + a) * SAMPLE - half, (tj * TILE + b) * SAMPLE - half);
        }
      }
      tiles.set(key, tile);
    }
    return tile[(i - ti * TILE) * TILE + (j - tj * TILE)];
  }
  // A building whose walls stand over a sample a lower neighbour has (padClaims) has its floor above the
  // drawn ground on that side: there the floor is its own level, the way a house on a slope stands on
  // its foundation. `floors`: those pads, by the 8 m cell they reach. (A few dozen in the whole county.)
  const floors = new Map();
  const FLW = Math.ceil(size / FCELL) + 2, floorNear = new Uint8Array(FLW * FLW);   // (which 64 m cells have one: asked first, as every step and every shot asks the ground's height)
  const onFloor = (f, x, z) => {
    const dx = x - f.x, dz = z - f.z, lx = dx * f.fc + dz * f.fs, lz = dz * f.fc - dx * f.fs;
    for (const [x0, z0, x1, z1] of f.rects || [[-f.w / 2, -f.d / 2, f.w / 2, f.d / 2]]) if (lx >= x0 && lx <= x1 && lz >= z0 && lz <= z1) return true;
    return false;
  };
  /** Where you stand: the drawn ground, or the floor of a building that stands over lower ground. */
  function height(x, z) {
    if (floorNear[Math.floor((x + half) / FCELL) * FLW + Math.floor((z + half) / FCELL)]) {
      const fl = floors.get(Math.floor((x + half) / SAMPLE) * 100003 + Math.floor((z + half) / SAMPLE));
      if (fl) for (const f of fl) if (onFloor(f, x, z)) return f.elev;
    }
    return mesh(x, z);
  }
  // The same two triangles (mesh, below) from samples worked out on the spot, `at(i, j)`: as they are now,
  // and as they were before buildings were given the samples under them (heightWas). (A sample is kept
  // as a 32-bit float: these are rounded the same way, so they give what the kept ones give.)
  const sampleNow = (i, j) => { const own = ownedAt(i * 100003 + j); return own === own ? own : Math.fround(flattened(i * SAMPLE - half, j * SAMPLE - half)); };
  const sampleWas = (i, j) => Math.fround(flattened(i * SAMPLE - half, j * SAMPLE - half, false, true));
  function meshFrom(x, z, at) {
    const fx = (Math.max(-half, Math.min(half, x)) + half) / SAMPLE, fz = (Math.max(-half, Math.min(half, z)) + half) / SAMPLE;
    const i = Math.min(n - 2, Math.floor(fx)), j = Math.min(n - 2, Math.floor(fz)), u = fx - i, v = fz - j;
    const a = at(i, j), b = at(i + 1, j), c = at(i, j + 1), d = at(i + 1, j + 1);
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }
  /** The ground as it's drawn. */
  function mesh(x, z) {
    const fx = (Math.max(-half, Math.min(half, x)) + half) / SAMPLE, fz = (Math.max(-half, Math.min(half, z)) + half) / SAMPLE;
    const i = Math.min(n - 2, Math.floor(fx)), j = Math.min(n - 2, Math.floor(fz));
    const u = fx - i, v = fz - j;
    const a = sampleAt(i, j), b = sampleAt(i + 1, j), c = sampleAt(i, j + 1), d = sampleAt(i + 1, j + 1);
    // The two flat triangles the ground is drawn with (client/worldview.js buildTerrain: each 8 m cell
    // is cut corner to corner, from its +x corner to its +z corner), not a smooth blend of the four
    // corners: on a bank the blend is a twisted sheet that lies as much as a metre off the drawn
    // triangles, and what stands on the ground has to stand on the ground you see.
    return u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }

  /** What stops a bullet: the ground (bridge decks are boxes of their own). */
  function solid(x, z) { return height(x, z); }

  // ---- bridge decks: a level above the ground. world.js builds them from the real road lines that
  // cross a river; you step onto one where it meets the ground at its ends, and walk (or boat) under it.
  let decks = [];
  /** The deck over (x, z), within `pad` metres of its centreline: { deck, y }, or null. Where two decks
   *  overlap (the spans meet at their ends), the one at your level when you say where you're coming from. */
  function deckAt(x, z, pad = DECK_HALF, fromY) {
    let pick = null;
    for (const d of decks) {
      if (x < d.minX - pad || x > d.maxX + pad || z < d.minZ - pad || z > d.maxZ + pad) continue;
      const p = d.pts;
      let best = null, bd = pad;
      for (let i = 0; i < p.length - 1; i++) {
        const ax = p[i][0], az = p[i][1], vx = p[i + 1][0] - ax, vz = p[i + 1][1] - az, L2 = vx * vx + vz * vz || 1;
        let t = ((x - ax) * vx + (z - az) * vz) / L2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const dd = Math.hypot(ax + vx * t - x, az + vz * t - z);
        if (dd < bd) { bd = dd; best = { deck: d, y: p[i][2] + (p[i + 1][2] - p[i][2]) * t }; }
      }
      if (!best) continue;
      if (fromY === undefined) { if (!pick || bd < pick.d) pick = { ...best, d: bd }; continue; }
      const reach = fromY > best.y - 1.6;
      if (!pick || (reach && (!pick.reach || Math.abs(best.y - fromY) < Math.abs(pick.y - fromY))) || (!reach && !pick.reach && best.y < pick.y)) pick = { ...best, d: bd, reach };
    }
    return pick;
  }
  /** Where you stand at (x, z), coming from height fromY: on a deck if you're up at its level, else the ground. */
  function standY(x, z, fromY) {
    const g = height(x, z);
    if (fromY === undefined || !decks.length) return g;
    const d = deckAt(x, z, DECK_HALF, fromY);
    return d && d.y > g - 0.3 && fromY > d.y - 1.6 ? Math.max(d.y, g) : g;
  }

  /** The real land cover at a point (COVER.*), or 0 where there's none. */
  const lc = landcover;
  function cover(x, z) {
    if (!lc) return 0;
    const i = Math.round((x - lc.ox) / lc.step), j = Math.round((z - lc.oz) / lc.step);
    return i < 0 || j < 0 || i >= lc.n || j >= lc.n ? 0 : lc.data[j * lc.n + i];
  }

  return {
    seed, size, half, geo, bridges, cover, hasCover: !!lc, coverStep: lc ? lc.step : 0,
    biome, raw, height, exact: flattened, channel, bridgeAt, deckAt, standY,
    /** The ground as it's drawn (decks are drawn on their own; a floor over lower ground is its building's: `floors`). */
    drawn: mesh,
    /** The ground as it lay before close neighbours were put on one level and each building was given
     *  the samples under it. What players had standing on the old ground is moved with it, once
     *  (server/index.js); nothing else asks. */
    heightWas(x, z) { return meshFrom(x, z, sampleWas); },
    /** The ground as it's drawn at (x, z), worked out on the spot and not kept (`drawn` works out, and
     *  keeps, the whole 256 m tile of samples round the place it's asked about: a second or two of a
     *  phone's time when the map, as it's made, asks about the ground beside every building in the county). */
    drawnOnce(x, z) { return meshFrom(x, z, sampleNow); },
    /** Bridge decks: [{ pts: [[x, z, y]...] }] (world.js). */
    setDecks(list) {
      decks = list;
      for (const d of list) Object.assign(d, { minX: Math.min(...d.pts.map((q) => q[0])), maxX: Math.max(...d.pts.map((q) => q[0])), minZ: Math.min(...d.pts.map((q) => q[1])), maxZ: Math.max(...d.pts.map((q) => q[1])) });
    },
    /** Is (x, z) under a deck that's well above the ground (no road drawn, no trees)? */
    underDeck(x, z, pad = DECK_HALF) { const d = decks.length && deckAt(x, z, pad); return !!d && d.y > height(x, z) + 1.2; },
    /** Is (x, z) beside a raised deck of the same road (the road's other lines drawn down in the swamp
     *  next to a bridge, which isn't there for real)? */
    besideDeck(x, z, road, pad = 30) { const d = decks.length && road && deckAt(x, z, pad); return !!d && d.deck.road === road && d.y > height(x, z) + 1.2; },
    /** Flatten ground: towns [{minX,minZ,maxX,maxZ,elev,margin}] and building pads (the same with
     *  pad: 1). Call before any height() use. */
    setFlats(list) {
      flats = list;
      flatCells.clear();
      for (const f of list) {
        for (let cx = Math.floor((f.minX - f.margin) / FCELL); cx <= Math.floor((f.maxX + f.margin) / FCELL); cx++) {
          for (let cz = Math.floor((f.minZ - f.margin) / FCELL); cz <= Math.floor((f.maxZ + f.margin) / FCELL); cz++) {
            const k = cx * 100003 + cz;
            if (!flatCells.has(k)) flatCells.set(k, []);
            flatCells.get(k).push(f);
          }
        }
      }
      // Each building has the ground samples under it and a step out from its walls (padClaims).
      const built = list.filter((f) => f.pad && f.built);
      const owned = padClaims(built, half);
      ownKeys = Float64Array.from(owned.keys()).sort(); ownVals = Float32Array.from(ownKeys, (k) => owned.get(k));
      floors.clear(); floorNear.fill(0);
      for (const f of built) {
        if (padDrop(f, owned, half) <= 0.02) continue;
        f.fc = Math.cos(padTurn(f)); f.fs = Math.sin(padTurn(f));   // (as it's built; `ca`, `sa` are padDist's, by its angle in the data)
        // (every cell its outline reaches: the pieces of a real outline can stand out past the pad's own box)
        const cells = new Set();
        for (const [x0, z0, x1, z1] of f.rects || [[-f.w / 2, -f.d / 2, f.w / 2, f.d / 2]]) {
          const xs = [], zs = [];
          for (const [lx, lz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) { xs.push(f.x + lx * f.fc - lz * f.fs); zs.push(f.z + lx * f.fs + lz * f.fc); }
          for (let i = Math.floor((Math.min(...xs) + half) / SAMPLE); i <= Math.floor((Math.max(...xs) + half) / SAMPLE); i++) for (let j = Math.floor((Math.min(...zs) + half) / SAMPLE); j <= Math.floor((Math.max(...zs) + half) / SAMPLE); j++) cells.add(i * 100003 + j);
        }
        for (const k of cells) {
          if (!floors.has(k)) floors.set(k, []);
          floors.get(k).push(f);
          const ci = Math.floor(Math.floor(k / 100003) * SAMPLE / FCELL), cj = Math.floor((k % 100003) * SAMPLE / FCELL);
          if (ci >= 0 && ci < FLW && cj >= 0 && cj < FLW) floorNear[ci * FLW + cj] = 1;
        }
      }
      tiles.clear();
    },
    isDeep(x, z) { return height(x, z) < DEEP_WATER; },
    isWater(x, z) { return height(x, z) < WATER_LEVEL; },
    /**
     * March a ray against the ground. Returns distance to the first point below the terrain,
     * or Infinity.
     */
    ray(ox, oy, oz, dx, dy, dz, maxDist) {
      const step = 2.5;
      let prevT = 0;
      for (let t = step; t <= maxDist + step; t += step) {
        const tt = Math.min(t, maxDist);
        const y = oy + dy * tt;
        if (y < solid(ox + dx * tt, oz + dz * tt)) {
          // Refine between prevT and tt.
          let lo = prevT, hi = tt;
          for (let k = 0; k < 6; k++) { const m = (lo + hi) / 2; if (oy + dy * m < solid(ox + dx * m, oz + dz * m)) hi = m; else lo = m; }
          return hi;
        }
        prevT = tt;
        if (tt >= maxDist) break;
      }
      return Infinity;
    },
  };
}

export function biomeName(b) {
  let best = 'plains', bv = -1;
  for (const k of ['plains', 'forest', 'desert', 'mountain', 'sea']) if (b[k] > bv) { bv = b[k]; best = k; }
  return best;
}
