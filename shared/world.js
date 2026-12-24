// Shared world definition + geometry helpers. Runs in both Node (server) and the browser (client).
//
// The world is generated deterministically from (seed, size). The server and every client run the
// same generator, so the multi-megabyte map never goes over the network: the server only sends the
// seed and size and the client rebuilds the identical world. Generation therefore only uses
// + - * / and the seeded RNG (no Math.sin etc., which can differ between JS engines).

import { createTerrain, biomeName, levelPads, padClaims, padDrop, padLevelAt, DEEP_WATER, MAX_STEP_SLOPE, BRIDGE_DECK, DECK_HALF, PAD_MARGIN, RELIEF, COVER } from './terrain.js';
import { polyDist, lakeDepth, segDist, project, REAL_SIZE } from './geography.js';
import RIVER from './data/river.json' with { type: 'json' };
import EXTRA from './data/real-extra.json' with { type: 'json' };
import { wallRuns, condOf, chimneyAt, facingRun } from './bldg.js';
import LOCALS from './data/locals.json' with { type: 'json' };
export { WATER_LEVEL } from './terrain.js';

export const DEFAULT_WORLD_SIZE = REAL_SIZE;   // 30 x 30 km of the real Bristol, FL area at 1:1
const NATURE_ID = 1e7;                          // ids of lazily generated trees/rocks start here
export const PLAYER_RADIUS = 0.45;
export const STAND_HEIGHT = 1.8;
export const CROUCH_HEIGHT = 1.2;
export const STAND_EYE = 1.6;
export const CROUCH_EYE = 1.05;
export const PRONE_EYE = 0.45;
export const PRONE_HEIGHT = 0.6;
// Fast-paced: a jog that covers ground, a real sprint, and aiming that still moves.
export const PRONE_SPEED = 1.6;
export const WALK_SPEED = 6.2;
export const SPRINT_SPEED = 9.8;
export const CROUCH_SPEED = 3.6;
export const ADS_SPEED = 4.4;   // walking while aiming down the sights
/** Sprint, then crouch: a slide that starts faster than a sprint and runs out over `ms` (then you're crouched). */
export const SLIDE = { speed: 12.5, ms: 750, cooldownMs: 1100, minSpeed: 7 };
/**
 * Sprinting puts the gun away (on your back, or the pistol in its holster): you're fast but can't shoot.
 * Stop and it takes this long (ms) to bring it back up, by gun: a pistol is quick, a launcher is not.
 */
export const DRAW_MS = { sidearm: 200, smg: 300, carbine: 380, shotgun: 380, dmr: 430, lmg: 520, launcher: 600 };
export const drawMs = (archetype) => DRAW_MS[archetype] ?? 380;
export const INTERACT_RANGE = 2.4;

export function mulberry32(seed) {
  let s = seed >>> 0;
  return function rand() {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ spatial index
/**
 * Uniform grid over the XZ plane. Every query that used to scan all boxes (movement collision,
 * line of sight, shots, camera collision, minimap) goes through this, which is what makes an
 * 30 km world with thousands of buildings and lazily generated forests cheap.
 */
let STAMP = 0;   // shared by every grid, so an object can sit in more than one grid
export class SpatialGrid {
  constructor(half, cell = 32) {
    this.half = half;
    this.cell = cell;
    this.n = Math.ceil((half * 2) / cell) + 2;
    this.cells = new Map();
    this.loader = null;      // optional lazy content: { tile, fn(tx, tz), done: Set }
  }
  ci(v) { return Math.max(0, Math.min(this.n - 1, Math.floor((v + this.half) / this.cell))); }
  /** Fill in lazily generated content (countryside trees and rocks) for a tile the first time it's touched. */
  setLoader(tile, fn) { this.loader = { tile, fn, done: new Set() }; }
  load(minX, minZ, maxX, maxZ) {
    const L = this.loader;
    if (!L) return;
    const t0 = Math.floor((minX + this.half) / L.tile), t1 = Math.floor((maxX + this.half) / L.tile);
    const u0 = Math.floor((minZ + this.half) / L.tile), u1 = Math.floor((maxZ + this.half) / L.tile);
    for (let tx = t0; tx <= t1; tx++) for (let tz = u0; tz <= u1; tz++) {
      const k = tx * 100000 + tz;
      if (L.done.has(k)) continue;
      L.done.add(k);
      L.fn(tx, tz);
    }
  }
  insert(b) {
    for (let ix = this.ci(b.minX); ix <= this.ci(b.maxX); ix++) {
      for (let iz = this.ci(b.minZ); iz <= this.ci(b.maxZ); iz++) {
        const k = ix * 65536 + iz;
        let list = this.cells.get(k);
        if (!list) this.cells.set(k, (list = []));
        list.push(b);
      }
    }
  }
  /** Boxes overlapping the rectangle. `noLoad` skips lazy content that isn't generated yet. */
  rect(minX, minZ, maxX, maxZ, out = [], noLoad = false) {
    if (!noLoad) this.load(minX, minZ, maxX, maxZ);
    const s = ++STAMP;
    for (let ix = this.ci(minX); ix <= this.ci(maxX); ix++) {
      for (let iz = this.ci(minZ); iz <= this.ci(maxZ); iz++) {
        const list = this.cells.get(ix * 65536 + iz);
        if (!list) continue;
        for (const b of list) {
          if (b._s === s) continue;
          b._s = s;
          if (b.maxX >= minX && b.minX <= maxX && b.maxZ >= minZ && b.minZ <= maxZ) out.push(b);
        }
      }
    }
    return out;
  }
  near(x, z, r, out = [], noLoad = false) { return this.rect(x - r, z - r, x + r, z + r, out, noLoad); }
  /** Boxes in the grid cells a ray passes through (2D DDA), up to maxDist. */
  ray(ox, oz, dx, dz, maxDist, out = []) {
    const c = this.cell;
    const len = Math.hypot(dx, dz);
    if (this.loader) { const f = maxDist * len; this.load(Math.min(ox, ox + dx / (len || 1) * f), Math.min(oz, oz + dz / (len || 1) * f), Math.max(ox, ox + dx / (len || 1) * f), Math.max(oz, oz + dz / (len || 1) * f)); }
    const s = ++STAMP;
    let ix = this.ci(ox), iz = this.ci(oz);
    const visit = () => {
      const list = this.cells.get(ix * 65536 + iz);
      if (!list) return;
      for (const b of list) if (b._s !== s) { b._s = s; out.push(b); }
    };
    if (len < 1e-9) { visit(); return out; }
    const ux = dx / len, uz = dz / len;
    const stepX = ux > 0 ? 1 : -1, stepZ = uz > 0 ? 1 : -1;
    const bx = (ix + (ux > 0 ? 1 : 0)) * c - this.half, bz = (iz + (uz > 0 ? 1 : 0)) * c - this.half;
    let tMaxX = Math.abs(ux) < 1e-9 ? Infinity : (bx - ox) / ux;
    let tMaxZ = Math.abs(uz) < 1e-9 ? Infinity : (bz - oz) / uz;
    const tDX = Math.abs(ux) < 1e-9 ? Infinity : c / Math.abs(ux);
    const tDZ = Math.abs(uz) < 1e-9 ? Infinity : c / Math.abs(uz);
    const flat = maxDist * len;   // maxDist is along the 3D direction; this bounds the XZ travel
    for (let guard = 0; guard < 4096; guard++) {
      visit();
      const t = Math.min(tMaxX, tMaxZ);
      if (t > flat) break;
      if (tMaxX < tMaxZ) { ix += stepX; tMaxX += tDX; } else { iz += stepZ; tMaxZ += tDZ; }
      if (ix < 0 || iz < 0 || ix >= this.n || iz >= this.n) break;
    }
    return out;
  }
}

// ------------------------------------------------------------------ generation
const BLOCK = 30, STREET = 12, PITCH = BLOCK + STREET;
const SYL_A = ['Ash', 'Bram', 'Cold', 'Dun', 'East', 'Fen', 'Grey', 'Hol', 'Iron', 'Kings', 'Lark', 'Mill', 'North', 'Oak', 'Pine', 'Red', 'Stone', 'Thorn', 'West', 'Wolf'];
const SYL_B = ['ford', 'field', 'haven', 'ridge', 'wick', 'gate', 'moor', 'brook', 'ton', 'crest', 'hollow', 'port'];
export const HOME_KINDS = {
  house:     { name: 'Town house', wall: 'housewall' },
  room:      { name: 'Apartment room', wall: 'roomwall' },
  cave:      { name: 'Limestone cave', wall: 'cavewall' },
  rockfort:  { name: 'Rock outcrop', wall: 'rockwall' },
  treehut:   { name: 'Hollow cypress', wall: 'logwall' },
  boathouse: { name: 'Fish camp', wall: 'plankwall' },
  shack:     { name: 'River shack', wall: 'plankwall' },
  vehicle:   { name: 'Abandoned vehicle', wall: 'vehiclebody' },
};
export const VEHICLE_TYPES = {
  rv:        { name: 'RV', len: 8, wid: 3, h: 3.2 },
  bus:       { name: 'School bus', len: 11, wid: 3, h: 3.3 },
  truck:     { name: 'Box truck', len: 7, wid: 2.6, h: 3.1 },
  houseboat: { name: 'Houseboat', len: 11, wid: 4.5, h: 3 },
};

/**
 * Open world laid out on the real area around Bristol, Florida at 1:1 scale (see geography.js):
 * the real towns at their real positions, the Apalachicola / Ochlockonee rivers and their swamps,
 * Lake Mystic, the real highways with bridges where they cross the rivers, the Torreya bluffs,
 * sandhill scrub and the national forest flatwoods. Homes you can claim: town houses, apartment
 * rooms, limestone caves, rock outcrops, hollow cypress trees, river fish camps and abandoned
 * vehicles (RVs, buses, box trucks, houseboats).
 *
 * `real` is the real-world data from tools/import_real_world.py (all optional):
 *   structures: [[lat, lon, width, depth, height, class, name?], ...]   real building footprints
 *   roads:      [[name, class, [[lat, lon], ...]], ...]                  real roads, 'track' = dirt
 *   elevation:  the real ground (terrain.parseElevation), with real water cut in
 *   landcover:  what covers the ground (terrain.parseLandcover): real woods, fields, pasture, town
 *   infrastructure: towers, water towers, substations, power lines, the solar farm, railways, places
 * With structures, every real building becomes a walk-in building on a level pad, each town shrinks
 * to a small compound, and the procedural stand-in buildings (town blocks, farms, roadside
 * homesteads) are left out.
 *
 * The countryside's trees, rocks and scrub (hundreds of thousands at real scale) aren't stored:
 * they're generated per 128 m tile, deterministically, the first time anything looks at that tile.
 */
/**
 * Round the corners of a road line ([[x, z], ...]): each bend becomes a curve of up to `radius` metres
 * (smaller where the straights either side are short), drawn as short pieces every ~6° of turn.
 */
export function roundCorners(pts, radius = 60) {
  if (pts.length < 3) return pts.map((p) => [p[0], p[1]]);
  const out = [[pts[0][0], pts[0][1]]];
  for (let i = 1; i < pts.length - 1; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], [cx, cz] = pts[i + 1];
    const l1 = Math.hypot(bx - ax, bz - az), l2 = Math.hypot(cx - bx, cz - bz);
    if (l1 < 0.5 || l2 < 0.5) continue;
    const ux = (bx - ax) / l1, uz = (bz - az) / l1, vx = (cx - bx) / l2, vz = (cz - bz) / l2;
    const turn = Math.acos(Math.max(-1, Math.min(1, ux * vx + uz * vz)));
    if (turn < 0.05 || turn > 2.9) { out.push([bx, bz]); continue; }   // straight on, or doubling back: leave it
    const d = Math.min(l1 * 0.48, l2 * 0.48, radius * Math.tan(turn / 2));
    if (d < 0.8) { out.push([bx, bz]); continue; }
    // A quadratic curve from d before the corner to d after it, the corner as its control point.
    const sx = bx - ux * d, sz = bz - uz * d, ex = bx + vx * d, ez = bz + vz * d, n = Math.max(2, Math.ceil(turn / 0.1));
    for (let k = 0; k <= n; k++) {
      const t = k / n, a = (1 - t) * (1 - t), b = 2 * (1 - t) * t, c = t * t;
      out.push([a * sx + b * bx + c * ex, a * sz + b * bz + c * ez]);
    }
  }
  const last = pts[pts.length - 1];
  out.push([last[0], last[1]]);
  return out;
}

export function generateMap(seed = 1337, size = DEFAULT_WORLD_SIZE, real = {}) {
  const rand = mulberry32(seed);
  const half = size / 2;
  const terrain = createTerrain(seed, size, real.elevation || null, real.landcover || null);
  const geo = terrain.geo;
  const boxes = [], buildings = [], houses = [], lootSpawns = [], terminals = [], contacts = [], towns = [], roads = [], campSites = [], landingZones = [];
  const realStructs = Array.isArray(real.structures) && real.structures.length > 0;
  const grid = new SpatialGrid(half + 4, 32);
  const reserved = new SpatialGrid(half + 4, 64);   // areas kept clear: towns, homes, farms, vehicles
  const roadGrid = new SpatialGrid(half + 4, 64);   // road segments (highways + imported roads)
  const reserve = (r) => { reserved.insert(r); return r; };

  const box = (minX, minZ, maxX, maxZ, h, type = 'building', extra = {}) => {
    const b = { id: boxes.length, minX, minZ, maxX, maxZ, h, y0: 0, type, ...extra };
    boxes.push(b);
    grid.insert(b);
    return b;
  };
  const ground = (minX, minZ, maxX, maxZ, h, type, extra = {}) => {
    const hs = [terrain.exact(minX, minZ), terrain.exact(maxX, minZ), terrain.exact(minX, maxZ), terrain.exact(maxX, maxZ)];
    const lo = Math.min(...hs), hi = Math.max(...hs);
    return box(minX, minZ, maxX, maxZ, h + (hi - lo) + 0.4, type, { y0: lo - 0.4, ...extra });
  };
  /**
   * A building you can walk into: walls with doorways, a ceiling with any upper storeys solid above
   * it, an interior wall with a gap in the bigger ones, and loot spots inside. `base` is the floor
   * height (a town's flattened ground); leave it null to sit the building on the terrain.
   */
  const STOREY = 3.4, WALL = 0.3, DOOR_W = 1.6, DOOR_H = 2.4;
  /**
   * Where along a wall a door's step has level ground to stand on, for a building that stands over lower
   * ground on one side (terrain.js padClaims). `level(x0, z0, x1, z1)`: is the ground under this piece of
   * the building's own frame at its floor's level; the wall runs along x at z = `at` (`alongX`) or along
   * z at x = `at`, from `a` to `b`, with the outside on its `out` (+1 or -1) side.
   */
  const doorSpots = (level, alongX, at, a, b, out) => {
    const far = at + out * 1.55, lo = Math.min(at, far), hi = Math.max(at, far), spots = [];
    for (let c = a + DOOR_W / 2 + 0.7; c <= b - DOOR_W / 2 - 0.7 + 1e-9; c += 0.25) if (alongX ? level(c - 1.1, lo, c + 1.1, hi) : level(lo, c - 1.1, hi, c + 1.1)) spots.push(c);
    return spots;
  };
  /** Has this pad's building a wall with level ground outside for a door, with the samples as `lie` gives them? (One too small to walk into, or with no wall long enough for a door, wants none.) */
  const canDoor = (f, lie) => {
    const rects = f.rects || [[-f.w / 2, -f.d / 2, f.w / 2, f.d / 2]];
    if (Math.max(...rects.map((q) => q[2])) - Math.min(...rects.map((q) => q[0])) < 5 || Math.max(...rects.map((q) => q[3])) - Math.min(...rects.map((q) => q[1])) < 5) return true;
    const runs = wallRuns(rects).filter((r) => r.len >= DOOR_W + 1.4);
    return !runs.length || runs.some((r) => doorSpots((x0, z0, x1, z1) => padLevelAt(f, lie, half, x0, z0, x1, z1), !!r.nz, r.at, r.a, r.b, r.nx + r.nz).length);
  };
  // `inF` on a wall: which of the box's own faces look into a room (1: +x, 2: -x, 4: +z, 8: -z), so the
  // inside of a wall can be finished as a room's wall and not as the outside of the building.
  const IN_FACE = { n: 4, s: 8, w: 1, e: 2 };
  function shell(minX, minZ, maxX, maxZ, h, type, zone, base = null, opts = {}) {
    const w = maxX - minX, d = maxZ - minZ;
    let y0 = base, storey = STOREY, total = h;
    if (base !== null && opts.sink) { y0 = base - opts.sink; storey = STOREY + opts.sink; total = h + opts.sink; }
    if (base === null) {
      const hs = [terrain.exact(minX, minZ), terrain.exact(maxX, minZ), terrain.exact(minX, maxZ), terrain.exact(maxX, maxZ), terrain.exact((minX + maxX) / 2, (minZ + maxZ) / 2)];
      const lo = Math.min(...hs), hi = Math.max(...hs);
      y0 = lo - 0.4; storey = STOREY + (hi - lo) + 0.4; total = h + (hi - lo) + 0.4;
    }
    // Every piece of one building shares `bldg`, so the client can paint it one colour.
    const bldg = buildings.length + boxes.length * 7919;
    if (w < 5 || d < 5) return box(minX, minZ, maxX, maxZ, total, type, { y0, bldg, ...(opts.real ? { real: 1 } : {}) });
    const oneStorey = total < storey + 1;
    const wallH = oneStorey ? total - 0.3 : storey;
    const part = { y0, shell: 1, bldg, ...(opts.real ? { real: 1 } : {}) };
    const floorAt = (x, z) => (base === null ? terrain.exact(x, z) : base);
    // Doorways: small buildings get one, bigger ones a pair on opposite sides so you can run through.
    const sides = ['n', 's', 'w', 'e'];
    const doors = new Set();
    const rec = { minX, minZ, maxX, maxZ, type, floor: y0, ...(opts.sink ? { pad: base } : {}), doors: [], top: y0 + (oneStorey ? wallH + 0.3 : total), ceil: y0 + wallH, roof: opts.roof || null, bldg, ...(opts.real ? { real: 1 } : {}), ...(opts.name ? { name: opts.name } : {}) };
    buildings.push(rec);
    if (Math.max(w, d) < 10) doors.add(sides[Math.floor(rand() * 4)]);
    else if (rand() < 0.5) { doors.add('n'); doors.add('s'); } else { doors.add('w'); doors.add('e'); }
    const wallRun = (side) => {
      const horiz = side === 'n' || side === 's';
      const len = horiz ? w : d, a0 = horiz ? minX : minZ;
      const fixed0 = side === 'n' ? minZ : side === 's' ? maxZ - WALL : side === 'w' ? minX : maxX - WALL;
      const seg = (a, b, y, hh) => {
        if (b - a < 0.05) return;
        if (horiz) box(a, fixed0, b, fixed0 + WALL, hh, type, { ...part, y0: y, inF: IN_FACE[side] });
        else box(fixed0, a, fixed0 + WALL, b, hh, type, { ...part, y0: y, inF: IN_FACE[side] });
      };
      if (!doors.has(side)) return seg(a0, a0 + len, y0, wallH);
      // Keep doorways that face the interior wall's end clear of it.
      const facesPartition = Math.max(w, d) >= 14 && horiz === (w >= d);
      const frac = facesPartition ? (rand() < 0.5 ? 0.18 + rand() * 0.2 : 0.62 + rand() * 0.2) : 0.3 + rand() * 0.4;
      const c = a0 + len * frac, da = c - DOOR_W / 2, db = c + DOOR_W / 2;
      seg(a0, da, y0, wallH);
      seg(db, a0 + len, y0, wallH);
      // Lintel over the doorway.
      const doorFloor = horiz ? floorAt(c, fixed0) : floorAt(fixed0, c);
      // Door centre and the outward direction (for tests and, later, AI pathing).
      const out = side === 'n' ? [0, -1] : side === 's' ? [0, 1] : side === 'w' ? [-1, 0] : [1, 0];
      const top = Math.max(doorFloor + DOOR_H, y0 + 0.1);
      rec.doors.push(horiz ? { x: c, z: fixed0 + WALL / 2, out, top } : { x: fixed0 + WALL / 2, z: c, out, top });
      if (y0 + wallH - top > 0.05) seg(da, db, top, y0 + wallH - top);
    };
    for (const sd of sides) wallRun(sd);
    // Interior wall across the long axis, with a doorway in it.
    const alongX = w >= d;
    let mid = null;
    if (Math.max(w, d) >= 14) {
      mid = alongX ? (minX + maxX) / 2 : (minZ + maxZ) / 2;
      const clear = (m) => rec.doors.every((dr) => (alongX ? Math.abs(dr.out[0]) > 0.5 : Math.abs(dr.out[1]) > 0.5) || Math.abs((alongX ? dr.x : dr.z) - m) > DOOR_W / 2 + WALL + 0.5);
      for (const step of [0, 2.2, -2.2, 3.4, -3.4]) if (clear(mid + step)) { mid += step; break; }
      const a0 = (alongX ? minZ : minX) + WALL, a1 = (alongX ? maxZ : maxX) - WALL;
      const g0 = a0 + 1 + rand() * (a1 - a0 - 2 - DOOR_W), g1 = g0 + DOOR_W;
      for (const [a, b] of [[a0, g0], [g1, a1]]) {
        if (alongX) box(mid - WALL / 2, a, mid + WALL / 2, b, wallH, type, { ...part, inF: 15 });
        else box(a, mid - WALL / 2, b, mid + WALL / 2, wallH, type, { ...part, inF: 15 });
      }
    }
    // Ceiling (one storey) or the solid upper floors.
    // (`lid`: its underside is a room's ceiling, and is drawn as one)
    if (oneStorey) box(minX, minZ, maxX, maxZ, 0.3, type, { ...part, y0: y0 + wallH, lid: 1 });
    else box(minX, minZ, maxX, maxZ, total - storey, type, { ...part, y0: y0 + storey, lid: 1 });
    // Loot inside: one spot per ~120 m² of floor, up to 3, kept off the walls.
    const n = zone ? Math.max(1, Math.min(3, Math.floor((w * d) / 120))) : 0;
    for (let k = 0; k < n; k++) {
      let x = minX + 1.6 + rand() * (w - 3.2), z = minZ + 1.6 + rand() * (d - 3.2);
      if (mid !== null) {
        // Alternate sides of the interior wall and keep clear of it.
        const half = k % 2 ? 1 : -1, span = (alongX ? w : d) / 2 - 3.2;
        const v = mid + half * (1.6 + rand() * Math.max(0, span));
        if (alongX) x = v; else z = v;
      }
      lootSpawns.push({ x, z, zone, indoor: true });
    }
    return null;
  }
  /**
   * A real building at its real angle and shape. `rects` are pieces in its own frame (x along its
   * walls), relative to (cx, cz). Walls run only along the outside of the shape (where two pieces
   * meet it's open inside), with one or two doorways; a ceiling over each piece; loot inside.
   */
  /**
   * Fill a building's rooms: against the walls (backs to them) and, in a big enough room, one piece in
   * the middle. By kind of building: homes get beds, couches, a TV, a kitchen and a table; shops and
   * offices shelves, counters and desks; warehouses racks and crates; barns hay and a workbench. All in
   * the building's own frame; `put(x0, z0, x1, z1, h, extra)` makes each one. Nothing goes within reach
   * of a doorway, a loot spot or the gap in the interior wall.
   */
  const FURN = {
    home: [['bed', 1.6, 2.1, 0.6], ['couch', 2.1, 0.9, 0.85], ['tv', 1.5, 0.45, 0.55], ['kitchen', 2.6, 0.65, 0.92], ['fridge', 0.8, 0.75, 1.8], ['dresser', 1.2, 0.5, 1.05], ['books', 1.0, 0.35, 1.9], ['chair', 0.85, 0.85, 0.9], ['bed', 1.4, 2.0, 0.6]],
    farmhouse: [['bed', 1.6, 2.1, 0.6], ['kitchen', 2.4, 0.65, 0.92], ['couch', 2.0, 0.9, 0.85], ['dresser', 1.2, 0.5, 1.05], ['fridge', 0.8, 0.75, 1.8], ['books', 1.0, 0.35, 1.9]],
    building: [['shelf', 2.4, 0.5, 1.8], ['counter', 2.6, 0.7, 1.0], ['shelf', 2.4, 0.5, 1.8], ['desk', 1.5, 0.75, 0.78], ['cabinet', 0.9, 0.5, 1.3], ['shelf', 2.4, 0.5, 1.8], ['cooler', 1.6, 0.7, 2.0], ['desk', 1.5, 0.75, 0.78]],
    civic: [['desk', 1.6, 0.75, 0.78], ['bench', 2.2, 0.6, 0.5], ['cabinet', 0.9, 0.5, 1.3], ['books', 1.0, 0.35, 1.9], ['bench', 2.2, 0.6, 0.5], ['desk', 1.6, 0.75, 0.78]],
    warehouse: [['rack', 3.0, 1.0, 2.6], ['crates', 1.3, 1.3, 1.2], ['rack', 3.0, 1.0, 2.6], ['crates', 1.3, 1.3, 1.7], ['bench', 2.0, 0.7, 0.9], ['rack', 3.0, 1.0, 2.6]],
    barn: [['hay', 1.3, 1.0, 1.0], ['hay', 1.3, 1.0, 1.9], ['bench', 2.0, 0.7, 0.9], ['crates', 1.2, 1.2, 1.2], ['hay', 1.3, 1.0, 1.0]],
  };
  const MIDDLE = { home: ['table', 1.5, 0.95, 0.76], farmhouse: ['table', 1.6, 1.0, 0.76], building: ['aisle', 3.2, 0.9, 1.6], civic: ['table', 2.4, 1.1, 0.76], warehouse: ['pallets', 1.2, 1.0, 0.5], barn: ['hay', 1.3, 1.0, 1.0] };
  // (`keep`: a stretch of floor nothing is stood on, [x0, z0, x1, z1]: the hearth of a house with a fireplace)
  function furnish(rects, mid, alongX, type, floorY, rand, doorL, lootL, put, gapL, keep = null) {
    const kit = FURN[type] || FURN.building;
    const rooms = [];
    for (const [x0, z0, x1, z1] of rects) {
      if (x1 - x0 < 3 || z1 - z0 < 3) continue;
      if (mid !== null && rects.length === 1) {
        if (alongX) rooms.push([x0, z0, mid, z1], [mid, z0, x1, z1]); else rooms.push([x0, z0, x1, mid], [x0, mid, x1, z1]);
      } else rooms.push([x0, z0, x1, z1]);
    }
    const placed = [], IN = WALL + 0.06, used = new Set(), ONE = new Set(['tv', 'fridge', 'kitchen', 'couch', 'counter']);   // one of these per building
    const clearOf = (ax0, az0, ax1, az1) => {
      const nearPt = (p, r) => Math.max(ax0 - p[0], 0, p[0] - ax1) ** 2 + Math.max(az0 - p[1], 0, p[1] - az1) ** 2 < r * r;
      if (doorL.some((p) => nearPt(p, 3.3))) return false;   // (a Contact stands 2.6 m inside the front door)
      if (lootL.some((p) => nearPt(p, 1.0))) return false;
      if (gapL && nearPt(gapL, 1.7)) return false;
      if (keep && ax0 < keep[2] && ax1 > keep[0] && az0 < keep[3] && az1 > keep[1]) return false;
      if (mid !== null && rects.length === 1 && (alongX ? ax0 < mid + 0.2 && ax1 > mid - 0.2 : az0 < mid + 0.2 && az1 > mid - 0.2)) return false;
      return !placed.some(([bx0, bz0, bx1, bz1]) => ax0 < bx1 + 1.0 && ax1 > bx0 - 1.0 && az0 < bz1 + 1.0 && az1 > bz0 - 1.0);   // a metre to walk between pieces
    };
    for (const [x0, z0, x1, z1] of rooms) {
      const rw = x1 - x0, rd = z1 - z0, area = rw * rd;
      const want = Math.max(1, Math.min(7, Math.round(area / 9)));
      let n = 0, k = Math.floor(rand() * kit.length);
      for (let tries = 0; tries < want * 4 && n < want; tries++, k++) {
        const [kind, L, D0, H] = kit[k % kit.length];
        if (ONE.has(kind) && used.has(kind)) continue;
        // A desk's chair stands out in front of it: the solid box reaches over the chair too (the desk
        // itself is drawn back against the wall: fo, its offset along the way it faces).
        const reach = kind === 'desk' ? 0.62 : 0, D = D0 + reach;
        const side = Math.floor(rand() * 4);   // which wall its back is against: n, s, w, e
        const horiz = side < 2, span = horiz ? rw - 2 * IN - L : rd - 2 * IN - L;
        if (span < 0 || (horiz ? rd : rw) < D + 2 * IN + 1.2) continue;
        const u = (horiz ? x0 : z0) + IN + L / 2 + rand() * span;
        let bx0, bz0, bx1, bz1, fr;
        if (side === 0) { bx0 = u - L / 2; bx1 = u + L / 2; bz0 = z0 + IN; bz1 = bz0 + D; fr = [0, 1]; }
        else if (side === 1) { bx0 = u - L / 2; bx1 = u + L / 2; bz1 = z1 - IN; bz0 = bz1 - D; fr = [0, -1]; }
        else if (side === 2) { bz0 = u - L / 2; bz1 = u + L / 2; bx0 = x0 + IN; bx1 = bx0 + D; fr = [1, 0]; }
        else { bz0 = u - L / 2; bz1 = u + L / 2; bx1 = x1 - IN; bx0 = bx1 - D; fr = [-1, 0]; }
        if (!clearOf(bx0, bz0, bx1, bz1)) continue;
        // Its back against a real wall: where two wings of the building join there's no wall, just the way through.
        const bk = side === 0 ? [[bx0 + 0.1, bz0 - IN - 0.3], [bx1 - 0.1, bz0 - IN - 0.3]] : side === 1 ? [[bx0 + 0.1, bz1 + IN + 0.3], [bx1 - 0.1, bz1 + IN + 0.3]]
          : side === 2 ? [[bx0 - IN - 0.3, bz0 + 0.1], [bx0 - IN - 0.3, bz1 - 0.1]] : [[bx1 + IN + 0.3, bz0 + 0.1], [bx1 + IN + 0.3, bz1 - 0.1]];
        if (bk.some(([qx, qz]) => rects.some(([r0, s0, r1, s1]) => qx > r0 && qx < r1 && qz > s0 && qz < s1))) continue;
        placed.push([bx0, bz0, bx1, bz1]); used.add(kind);
        put(bx0, bz0, bx1, bz1, H, { furn: kind, fr, fl: +L.toFixed(2), fd: D0, ...(reach ? { fo: -reach / 2 } : {}), fs: Math.floor(rand() * 1e6) });
        n++;
      }
      // The middle of a roomy room.
      const m = MIDDLE[type] || MIDDLE.building;
      if (m && Math.min(rw, rd) > m[2] + 3.4 && Math.max(rw, rd) > m[1] + 3.4) {
        const [kind, L, D0, H] = m, wide = rw >= rd;
        const D = kind === 'table' ? D0 + 0.84 : D0;   // (a table's chairs, both sides, are inside its solid box)
        const cxm = (x0 + x1) / 2 + (rand() - 0.5) * 0.6, czm = (z0 + z1) / 2 + (rand() - 0.5) * 0.6;
        const hx = (wide ? L : D) / 2, hz = (wide ? D : L) / 2;
        if (clearOf(cxm - hx, czm - hz, cxm + hx, czm + hz)) {
          placed.push([cxm - hx, czm - hz, cxm + hx, czm + hz]);
          put(cxm - hx, czm - hz, cxm + hx, czm + hz, H, { furn: kind, fr: wide ? [0, 1] : [1, 0], fl: L, fd: D0, fs: Math.floor(rand() * 1e6) });
        }
      }
    }
  }
  function realShell(cx, cz, ang, rects, h, type, zone, base, opts = {}) {
    // Its own random numbers (from where it stands), so a change to one building never reshuffles the rest of the map.
    const rand = mulberry32((Math.round(cx * 10) * 73856093) ^ (Math.round(cz * 10) * 19349663) ^ seed);
    // A building within half a degree of square to the map is built square to it: its walls are then plain
    // boxes (orientedBox), and laying it out turned by that hair would leave the ends of a long wall a
    // foot off the line everything else about the building (its rooms, its glass, its roof) is drawn on.
    // (terrain.js padTurn: the ground under it is given out by its walls as they're built.)
    if (Math.abs(ang) < 0.008) ang = 0;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const W = (lx, lz) => [cx + lx * ca - lz * sa, cz + lx * sa + lz * ca];
    const y0 = base - opts.sink, storey = STOREY + opts.sink, total = h + opts.sink;
    const bldg = buildings.length + boxes.length * 7919;
    // (`deep`: how much further down its outside walls go, on a building that stands over lower ground on one side: to under the lowest of it)
    const deep = opts.deep || 0;
    // `look`: what its paint, brick or siding and roof are picked by. The building's row in the county
    // data, which never changes (bldg moves whenever anything earlier in the map is added or taken away).
    const look = opts.si ?? bldg;
    // (`fy`: the floor inside; `nm`: somebody's named place. Both for whoever draws its rooms: client/interior.js.)
    const part = { shell: 1, bldg, real: 1, look, fy: base, ...(opts.name ? { nm: 1 } : {}) };
    const obox = (x0, z0, x1, z1, hh, yy, extra = {}) => {
      const [wx, wz] = W((x0 + x1) / 2, (z0 + z1) / 2);
      const b = orientedBox(wx, wz, (x1 - x0) / 2, (z1 - z0) / 2, ang, { id: boxes.length, h: hh, y0: yy, type, ...part, ...extra });
      boxes.push(b);
      grid.insert(b);
      return b;
    };
    // The building's footprint in the world (around every piece), for the record.
    let lx0 = Infinity, lz0 = Infinity, lx1 = -Infinity, lz1 = -Infinity;
    for (const [x0, z0, x1, z1] of rects) { lx0 = Math.min(lx0, x0); lz0 = Math.min(lz0, z0); lx1 = Math.max(lx1, x1); lz1 = Math.max(lz1, z1); }
    const corners = rects.flatMap(([x0, z0, x1, z1]) => [W(x0, z0), W(x1, z0), W(x0, z1), W(x1, z1)]);
    const bb = { minX: Math.min(...corners.map((q) => q[0])), maxX: Math.max(...corners.map((q) => q[0])), minZ: Math.min(...corners.map((q) => q[1])), maxZ: Math.max(...corners.map((q) => q[1])) };
    // Too small to walk into: a solid block per piece.
    if (lx1 - lx0 < 5 || lz1 - lz0 < 5) { for (const [x0, z0, x1, z1] of rects) obox(x0, z0, x1, z1, total + deep, y0 - deep); return null; }
    const oneStorey = total < storey + 1;
    const wallH = oneStorey ? total - 0.3 : storey;
    const rec = { ...bb, cx, cz, ang, rects, type, floor: y0, pad: base, doors: [], top: y0 + (oneStorey ? wallH + 0.3 : total), ceil: y0 + wallH, roof: opts.roof || null, bldg, look, real: 1, ...(opts.name ? { name: opts.name } : {}), ...(opts.si != null ? { si: opts.si } : {}), ...(deep ? { foot: +(y0 - deep).toFixed(2) } : {}) };
    buildings.push(rec);
    // Outside walls: each piece's edges, minus where another piece carries on past them.
    const EPS = 0.05, runs = [];
    rects.forEach(([x0, z0, x1, z1], i) => {
      const sides = [
        { side: 'n', along: 'x', at: z0, a: x0, b: x1, out: z0 - EPS, nx: 0, nz: -1 },
        { side: 's', along: 'x', at: z1, a: x0, b: x1, out: z1 + EPS, nx: 0, nz: 1 },
        { side: 'w', along: 'z', at: x0, a: z0, b: z1, out: x0 - EPS, nx: -1, nz: 0 },
        { side: 'e', along: 'z', at: x1, a: z0, b: z1, out: x1 + EPS, nx: 1, nz: 0 },
      ];
      for (const sd of sides) {
        let parts = [[sd.a, sd.b]];
        rects.forEach(([qx0, qz0, qx1, qz1], j) => {
          if (j === i) return;
          const crosses = sd.along === 'x' ? qz0 < sd.out && qz1 > sd.out : qx0 < sd.out && qx1 > sd.out;
          if (!crosses) return;
          const c0 = sd.along === 'x' ? qx0 : qz0, c1 = sd.along === 'x' ? qx1 : qz1;
          parts = parts.flatMap(([a, b]) => (c1 <= a || c0 >= b ? [[a, b]] : [[a, Math.max(a, c0)], [Math.min(b, c1), b]].filter(([p, q]) => q - p > 0.2)));
        });
        for (const [a, b] of parts) runs.push({ ...sd, a, b, len: b - a });
      }
    });
    // Doorways: one in a small building, two in a bigger one (on different sides when it can).
    const area = rects.reduce((t, [x0, z0, x1, z1]) => t + (x1 - x0) * (z1 - z0), 0);
    const OUT = { n: [0, -1], s: [0, 1], w: [-1, 0], e: [1, 0] };
    // A building that stands over lower ground on one side (opts.level: a house on a slope, on its
    // foundation) has its doors where the ground outside is at the floor's level: the places along each
    // wall where a door's step has level ground to stand on.
    const spots = opts.level ? new Map(runs.map((r) => [r, doorSpots(opts.level, r.along === 'x', r.at, r.a, r.b, OUT[r.side][0] + OUT[r.side][1])])) : null;
    const anySpot = spots && [...spots.values()].some((l) => l.length);   // (none at all: its doors go where they would have)
    const fit = runs.filter((r) => r.len >= DOOR_W + 1.4 && (!anySpot || spots.get(r).length)).sort((p, q) => q.len - p.len);
    // A shop (an ordinary building of the town, on a road): the wall of it that looks out on the road is
    // its front, glass from end to end on the page (client/interior.js shopFront, which picks the wall by
    // the same rule and from the same point of road: client/signs.js shopRoad). Its way in is in that
    // wall, and the ladder up to its roof never is.
    let frontRun = null;
    if (type === 'building' && total > 2.8) {
      const mx = (bb.minX + bb.maxX) / 2, mz = (bb.minZ + bb.maxZ) / 2;
      let rd = 60, rp = null;
      for (const sg of roadGrid.near(mx, mz, 60)) { const hit = segDist(mx, mz, sg.x1, sg.z1, sg.x2, sg.z2); if (hit.d < rd) { rd = hit.d; rp = [sg.x1 + (sg.x2 - sg.x1) * hit.t - cx, sg.z1 + (sg.z2 - sg.z1) * hit.t - cz]; } }
      if (rp) frontRun = facingRun(runs, rp[0] * ca + rp[1] * sa, -rp[0] * sa + rp[1] * ca);
    }
    const doorRuns = new Set();
    if (fit.length) {
      const any = fit[Math.floor(rand() * Math.min(2, fit.length))];   // (drawn either way: the numbers after it are the same ones)
      doorRuns.add(frontRun && fit.includes(frontRun) ? frontRun : any);
      if (area >= 100) { const other = fit.find((r) => !doorRuns.has(r) && ![...doorRuns].some((d) => d.side === r.side)); if (other) doorRuns.add(other); }
    }
    const doorAt = [], doorL = [];   // each doorway: [along, centre], and its point, in the building's frame
    for (const r of runs) {
      // A wall piece along this run, `WALL` thick, on the inside of the line.
      const seg = (a, b, yy, hh) => {
        if (b - a < 0.05) return;
        if (yy === y0) { yy -= deep; hh += deep; }
        const inF = { inF: IN_FACE[r.side] };
        if (r.side === 'n') obox(a, r.at, b, r.at + WALL, hh, yy, inF);
        else if (r.side === 's') obox(a, r.at - WALL, b, r.at, hh, yy, inF);
        else if (r.side === 'w') obox(r.at, a, r.at + WALL, b, hh, yy, inF);
        else obox(r.at - WALL, a, r.at, b, hh, yy, inF);
      };
      if (!doorRuns.has(r)) { seg(r.a, r.b, y0, wallH); continue; }
      let c = r.a + r.len * (0.3 + rand() * 0.4);
      if (anySpot) c = spots.get(r).reduce((best, v) => (Math.abs(v - c) < Math.abs(best - c) ? v : best));
      const da = c - DOOR_W / 2, db = c + DOOR_W / 2;
      doorAt.push([r.along, c]);
      doorL.push(r.along === 'x' ? [c, r.at] : [r.at, c]);
      seg(r.a, da, y0, wallH);
      seg(db, r.b, y0, wallH);
      const inward = r.side === 'n' || r.side === 'w' ? WALL / 2 : -WALL / 2;
      const [dx, dz] = r.along === 'x' ? W(c, r.at + inward) : W(r.at + inward, c);
      const [ox, oz] = OUT[r.side];
      // The door's centre, which way is out, and the angle of the wall it sits in.
      const top = base + DOOR_H;   // (the ground at a doorway is the floor's own level: terrain.js padSamples)
      rec.doors.push({ x: dx, z: dz, out: [ox * ca - oz * sa, ox * sa + oz * ca], ang: r.along === 'x' ? ang : ang + Math.PI / 2, top });
      if (y0 + wallH - top > 0.05) seg(da, db, top, y0 + wallH - top);
    }
    // One big room: an interior wall across it, with a gap.
    let mid = null, gapL = null;
    const one = rects.length === 1 ? rects[0] : null;
    const alongX = one ? one[2] - one[0] >= one[3] - one[1] : true;
    if (one && Math.max(one[2] - one[0], one[3] - one[1]) >= 14) {
      const [x0, z0, x1, z1] = one;
      mid = alongX ? (x0 + x1) / 2 : (z0 + z1) / 2;
      // Never into a doorway: step it along until it's clear of every door in the walls it meets.
      const clear = (m) => doorAt.every(([al, c]) => al !== (alongX ? 'x' : 'z') || Math.abs(c - m) > DOOR_W / 2 + WALL + 0.5);
      for (const step of [0, 2.2, -2.2, 3.4, -3.4, 4.6, -4.6]) if (clear(mid + step)) { mid += step; break; }
      const a0 = (alongX ? z0 : x0) + WALL, a1 = (alongX ? z1 : x1) - WALL;
      const g0 = a0 + 1 + rand() * (a1 - a0 - 2 - DOOR_W), g1 = g0 + DOOR_W;
      gapL = alongX ? [mid, (g0 + g1) / 2] : [(g0 + g1) / 2, mid];
      for (const [a, b] of [[a0, g0], [g1, a1]]) {
        if (alongX) obox(mid - WALL / 2, a, mid + WALL / 2, b, wallH, y0, { inF: 15 });   // (a wall inside: every side of it is a room's)
        else obox(a, mid - WALL / 2, b, mid + WALL / 2, wallH, y0, { inF: 15 });
      }
      rec.part = [alongX ? 1 : 0, +mid.toFixed(2), +g0.toFixed(2), +g1.toFixed(2)];   // the wall across the room, for whoever fits the room out: across x or z, where, and the gap in it
    }
    // A ceiling over each piece (or the solid upper floors).
    for (const [x0, z0, x1, z1] of rects) {
      if (oneStorey) obox(x0, z0, x1, z1, 0.3, y0 + wallH, { lid: 1 });
      else obox(x0, z0, x1, z1, total - storey, y0 + storey, { lid: 1 });
    }
    // A flat roof: a ladder up to it, on the longest wall without a door (the back or a side).
    if (opts.ladder) {
      const bare = runs.filter((q) => !doorRuns.has(q) && q.len >= 3).sort((p, q) => q.len - p.len);
      const r = bare.find((q) => q !== frontRun) || bare[0];   // (never up a shop's glass front, while it has another wall to go up)
      if (r) {
        const m = (r.a + r.b) / 2, [ox, oz] = OUT[r.side], D = 0.22;   // out from the wall, just clear of it
        const lx = r.along === 'x' ? m : r.at + ox * (D / 2 + 0.03), lz = r.along === 'x' ? r.at + oz * (D / 2 + 0.03) : m;
        const [wx, wz] = W(lx, lz);
        const top = rec.top;
        const lb = orientedBox(wx, wz, r.along === 'x' ? 0.35 : D / 2, r.along === 'x' ? D / 2 : 0.35, ang,
          { id: boxes.length, h: top - y0 + 0.15 + deep, y0: y0 - deep, type: 'ladder', ladderTop: top, ladderIn: [-(ox * ca - oz * sa), -(ox * sa + oz * ca)], bldg, real: 1 });
        boxes.push(lb); grid.insert(lb);
        rec.ladder = [+lx.toFixed(2), +lz.toFixed(2)];   // (where it stands, in the building's frame: no window is drawn behind it, client/interior.js windowsOf)
      }
    }
    // Loot inside: one spot per ~120 m² of floor, up to 3, in the bigger pieces and off the walls.
    const n = zone ? Math.max(1, Math.min(3, Math.floor(area / 120))) : 0, lootL = [];
    const roomy = rects.filter(([x0, z0, x1, z1]) => x1 - x0 > 3.4 && z1 - z0 > 3.4);
    for (let k = 0; k < n && roomy.length; k++) {
      const [x0, z0, x1, z1] = roomy[k % roomy.length];
      let lx = x0 + 1.6 + rand() * (x1 - x0 - 3.2), lz = z0 + 1.6 + rand() * (z1 - z0 - 3.2);
      if (mid !== null) { const v = mid + (k % 2 ? 1 : -1) * (1.6 + rand() * Math.max(0, ((alongX ? x1 - x0 : z1 - z0) / 2) - 3.2)); if (alongX) lx = Math.max(x0 + 1.6, Math.min(x1 - 1.6, v)); else lz = Math.max(z0 + 1.6, Math.min(z1 - 1.6, v)); }   // (kept inside: the wall may have stepped aside for a door)
      const [wx, wz] = W(lx, lz);
      lootSpawns.push({ x: wx, z: wz, zone, indoor: true });
      lootL.push([lx, lz]);
    }
    // A house with a chimney has its fireplace behind it (bldg.js chimneyAt): the hearth, and room to stand at it, is left clear.
    const ch = chimneyAt(rec, rects, doorL, wallRuns(rects));
    const hearth = ch && (ch.run.nx ? [Math.min(ch.run.at, ch.run.at - ch.run.nx * (WALL + 1.3)), ch.u - 1.25, Math.max(ch.run.at, ch.run.at - ch.run.nx * (WALL + 1.3)), ch.u + 1.25]
      : [ch.u - 1.25, Math.min(ch.run.at, ch.run.at - ch.run.nz * (WALL + 1.3)), ch.u + 1.25, Math.max(ch.run.at, ch.run.at - ch.run.nz * (WALL + 1.3))]);
    // Furniture: solid (cover, and you walk round it), kept off the doorways, the loot, the hearth and the gap in the interior wall.
    if (!opts.noFurniture) furnish(rects, mid, alongX, type, base, rand, doorL, lootL, (x0, z0, x1, z1, hh, extra) => {
      const [wx, wz] = W((x0 + x1) / 2, (z0 + z1) / 2);
      const [fx, fz] = [extra.fr[0] * ca - extra.fr[1] * sa, extra.fr[0] * sa + extra.fr[1] * ca];
      const b = orientedBox(wx, wz, (x1 - x0) / 2, (z1 - z0) / 2, ang, { id: boxes.length, h: hh, y0: base, type: 'furn', bldg, real: 1, ...extra, fr: [+fx.toFixed(3), +fz.toFixed(3)] });
      boxes.push(b); grid.insert(b);
    }, gapL, hearth);
    return null;
  }
  const inBounds = (minX, minZ, maxX, maxZ) => minX > -half + 30 && maxX < half - 30 && minZ > -half + 30 && maxZ < half - 30;
  const inRect = (x, z, pad = 0) => reserved.near(x, z, pad + 1).some((r) => x > r.minX - pad && x < r.maxX + pad && z > r.minZ - pad && z < r.maxZ + pad);
  const freeRect = (minX, minZ, maxX, maxZ, pad = 0) => inBounds(minX, minZ, maxX, maxZ) &&
    !reserved.rect(minX - pad - 1, minZ - pad - 1, maxX + pad + 1, maxZ + pad + 1).some((r) => maxX + pad > r.minX && minX - pad < r.maxX && maxZ + pad > r.minZ && minZ - pad < r.maxZ);
  const solidAt = (minX, minZ, maxX, maxZ) => grid.rect(minX, minZ, maxX, maxZ, [], true).some((b) => b.type !== 'canopy' && b.type !== 'caveroof');
  const span4 = (x, z, r, f = terrain.raw) => { const hs = [f(x - r, z - r), f(x + r, z - r), f(x - r, z + r), f(x + r, z + r), f(x, z)]; return { lo: Math.min(...hs), hi: Math.max(...hs) }; };
  const waterDist = (x, z) => Math.min(...geo.rivers.map((r) => polyDist(x, z, r.pts) - r.width / 2), ...geo.lakes.map((l) => -lakeDepth(x, z, l)));
  const addRoadSeg = (x1, z1, x2, z2, name, width, extra) => {
    const r = { x1, z1, x2, z2, name, width, ...extra, minX: Math.min(x1, x2) - width, maxX: Math.max(x1, x2) + width, minZ: Math.min(z1, z2) - width, maxZ: Math.max(z1, z2) + width };
    roads.push(r);
    roadGrid.insert(r);
  };
  /** Distance to the nearest road edge within `r` metres (Infinity if none). */
  const roadDist = (x, z, r = 20) => {
    let best = Infinity;
    for (const s of roadGrid.near(x, z, r)) best = Math.min(best, segDist(x, z, s.x1, s.z1, s.x2, s.z2).d - s.width / 2);
    return best;
  };

  // ---- towns. Without real buildings the game builds each town itself (blocks of shells, a plaza with
  // the Contact). With real buildings nothing is invented: the town is its real downtown, the Contact
  // works out of a real building near the centre and the terminals stand on real sidewalks (placed
  // once the real buildings are up, below).
  for (const gt of geo.towns) {
    if (realStructs) {
      let x = gt.x, z = gt.z;
      for (let k = 0; k < 60 && (waterDist(x, z) < 40 || terrain.exact(x, z) < 1); k++) { x += 30; z += 12; }   // off the river
      const r = 70;
      towns.push({ id: towns.length, name: gt.name, county: gt.county, x, z, blocks: 0, span: 0, city: gt.blocks >= 13, industrial: false,
        biome: biomeName(terrain.biome(x, z)), elev: terrain.exact(x, z), real: gt.real, paved: false,
        rect: { minX: x - r, minZ: z - r, maxX: x + r, maxZ: z + r } });
      continue;
    }
    const blocks = realStructs ? Math.min(gt.blocks, 3) : gt.blocks;
    const span = blocks * PITCH - STREET;
    const r = span / 2 + STREET;
    let pos = null, bestScore = Infinity;
    for (let ring = 0; ring <= 16 && (!pos || (realStructs && ring <= 6)); ring++) {
      const steps = ring === 0 ? 1 : ring * 8;
      for (let k = 0; k < steps && (!pos || realStructs); k++) {
        const a = (k / steps) * Math.PI * 2;
        const x = gt.x + (ring ? Math.cos(a) * ring * 60 : 0), z = gt.z + (ring ? Math.sin(a) * ring * 60 : 0);
        if (Math.abs(x) > half - r - 40 || Math.abs(z) > half - r - 40) continue;
        if (waterDist(x, z) < r * 1.42 + 25) continue;
        if (!freeRect(x - r, z - r, x + r, z + r, 40)) continue;
        if (!realStructs) { pos = { x, z }; continue; }
        // Fewest real buildings underfoot wins; nearer the centre breaks ties.
        const score = realXZ.reduce((n, q) => n + (Math.abs(q.x - x) < r + 10 && Math.abs(q.z - z) < r + 10 ? 1 : 0), 0) * 100 + ring;
        if (score < bestScore) { bestScore = score; pos = { x, z }; }
      }
    }
    if (!pos) continue;
    const g = span4(pos.x, pos.z, r);
    const t = {
      id: towns.length, name: gt.name, county: gt.county, x: pos.x, z: pos.z, blocks, span,
      city: gt.blocks >= 13, industrial: gt.blocks >= 9 && rand() < 0.5, biome: biomeName(terrain.biome(pos.x, pos.z)),
      elev: Math.max(2.5, (g.lo + g.hi) / 2), real: gt.real,
    };
    t.rect = reserve({ minX: pos.x - r, minZ: pos.z - r, maxX: pos.x + r, maxZ: pos.z + r });
    towns.push(t);
  }
  const townFlats = realStructs ? [] : towns.map((t) => ({ ...t.rect, elev: t.elev, margin: 60 }));
  terrain.setFlats(townFlats);
  // Every real building stands on a level pad cut into (or built up on) the real ground.
  const realPads = [];
  let padLie = null;
  if (realStructs) {
    for (const row of real.structures) {
      if (!row) { realPads.push(null); continue; }   // taken out in the map editor (shared/edits.js)
      const [lat, lon, w0, d0] = row;
      const { x, z } = project(lat, lon, size);
      const w = Math.max(3, Math.min(120, w0 || 10)), d = Math.max(3, Math.min(120, d0 || 10));
      // Turned buildings take the area around them (the pad is levelled a little wider anyway).
      const ang = (row[7] || 0) * Math.PI / 180, ca = Math.abs(Math.cos(ang)), sa = Math.abs(Math.sin(ang));
      const ex = (ca * w + sa * d) / 2, ez = (sa * w + ca * d) / 2;
      const minX = x - ex, minZ = z - ez, maxX = x + ex, maxZ = z + ez;
      const hs = [terrain.exact(minX, minZ), terrain.exact(maxX, minZ), terrain.exact(minX, maxZ), terrain.exact(maxX, maxZ), terrain.exact(x, z)];
      const lo = Math.min(...hs), hi = Math.max(...hs);
      // Not in the water, and not on a slope too steep to cut a pad into (hills are drawn RELIEF x taller).
      realPads.push(minX > -half + 30 && maxX < half - 30 && minZ > -half + 30 && maxZ < half - 30 && lo > 0.3 && hi - lo < 4 * RELIEF + 0.15 * Math.max(w, d)
        ? { minX, minZ, maxX, maxZ, x, z, w, d, ang, rects: row[8] || null, elev: Math.round((hs.reduce((a, b) => a + b) / 5) * 100) / 100, margin: PAD_MARGIN, pad: 1 } : null);
    }
    // Close neighbours stand on one level (terrain.js levelPads): the ground between them can't step.
    const pads = realPads.filter(Boolean), must = new Set();
    for (let round = 0; ; round++) {
      levelPads(pads, half, undefined, undefined, must);
      // How the ground will lie once they're built: a pad whose walls stand over a sample a lower neighbour
      // has (too far apart in level to share one) stands over lower ground on that side by `drop`.
      padLie = padClaims(pads, half);
      for (const f of pads) f.drop = padDrop(f, padLie, half);
      // Its doors go where the ground outside is level (realShell). One with no such place at any wall
      // (a small house hard against a lower neighbour) is put on its neighbours' level after all.
      const stuck = round < 3 ? pads.filter((f) => f.drop > 0.02 && !must.has(f) && !canDoor(f, padLie)) : [];
      if (!stuck.length) break;
      for (const f of stuck) must.add(f);
      for (const f of pads) if (f.elev0 !== undefined) { f.elev = f.elev0; delete f.elev0; }
    }
    terrain.setFlats([...townFlats, ...realPads.filter(Boolean)]);
  }

  /**
   * A boat landing along the line from (x0, z0) on the bank toward the water (ux, uz, a unit vector):
   * a level pier just over the water, on piles, from the water's edge out past where a boat floats,
   * and timber steps from the pier up the bank toward the starting point (RIVER.pier). Every piece
   * is turned to the line, and every height is worked out from the ground you walk on
   * (terrain.height): the pier's shore end and each flight of steps meet the bank flush, so nothing
   * is buried in the bank or left hanging over it, and you walk the whole way down without a jump.
   * `side`: metres to the left of the line (a pier beside a mooring); `atLeast`:
   * how far along the line the pier reaches at the least; `back`: how far behind the starting point
   * the steps may run. Nothing is built where there's no water that way.
   */
  function pierAndSteps(x0, z0, ux, uz, { side = 0, reach = 36, atLeast = 0, back = 1 } = {}) {
    const P = RIVER.pier, ang = Math.atan2(uz, ux);
    const ox = x0 - uz * side, oz = z0 + ux * side;
    // The ground `s` metres along the line and `lat` to its left; down the middle; and the highest and
    // lowest of it under the full width of the pier and the steps (a bank that falls away sideways
    // would bury one edge of a flight fitted to its middle, and leave the other hanging).
    const W = P.wide / 2, ACROSS = [-1, -0.5, 0, 0.5, 1];
    const at = (s, lat) => terrain.height(ox + ux * s - uz * lat, oz + uz * s + ux * lat);
    const g = (s) => at(s, 0);
    const hi = (s) => Math.max(...ACROSS.map((a) => at(s, a * W))), lo = (s) => Math.min(...ACROSS.map((a) => at(s, a * W)));
    let sW = -1, sD = -1;   // the water's edge (where the bank comes down to the pier's level), and where a boat floats
    for (let s = 0; s <= reach; s += 0.1) if (g(s) <= P.top - 0.1) { sW = s; break; }
    if (sW < 0) return null;
    for (let s = sW; s <= sW + reach; s += 0.5) if (g(s) <= RIVER.rules.minDepth - 0.1) { sD = s; break; }
    if (sD < 0) return null;
    const piece = (sa, sb, top, h, type = 'jetty', half = W, lat = 0) => {   // sa..sb metres along the line, `lat` to its left
      const sm = (sa + sb) / 2;
      const b = orientedBox(ox + ux * sm - uz * lat, oz + uz * sm + ux * lat, (sb - sa) / 2, half, ang, { id: boxes.length, h, y0: top - h, type });
      boxes.push(b); grid.insert(b);
      return b;
    };
    /** Going up the bank from `from`: where the ground (by `of`) first reaches `level` (null if not within `run`). */
    const upTo = (of, from, level, run) => { for (let s = from; s >= from - run; s -= 0.05) if (of(s) >= level) return s; return null; };
    const UNDER = 0.4;   // how far the pier runs on into the bank (so there's never a gap to fall through)
    // The pier's shore end: `head`, where the bank's high side comes down to the deck (the steps start
    // from here), and the deck itself runs on to where the low side does, so no corner of it hangs short.
    let sH = sW;
    while (sH < sW + 4 && hi(sH) > P.top - 0.1) sH += 0.1;
    const head = upTo(hi, sH, P.top - 0.02, 3) ?? upTo(g, sW, P.top - 0.02, 3) ?? sW - 0.3;   // (a shelf too flat to reach the deck's level: the deck ends a low step above it, at the water's edge)
    const sE = Math.min(sW + P.maxLen, Math.max(sW + P.minLen, sD + 1.5, atLeast));
    piece((upTo(lo, head, P.top - 0.02, 4) ?? head) - UNDER, sE, P.top, P.thick);
    // Piles in pairs under the pier, where it's over water; the pair at the end stands up as mooring posts.
    const wet = Math.max(head + 0.6, sW + 0.4), pairs = Math.max(2, Math.round((sE - wet) / 2.8) + 1);
    for (let k = 0; k < pairs; k++) {
      const s = wet + (sE - 0.14 - wet) * (k / (pairs - 1)), bed = g(s), last = k === pairs - 1;
      for (const lat of [-1, 1]) piece(s - 0.11, s + 0.11, P.top + (last ? 0.75 : 0.1), P.top + (last ? 0.75 : 0.1) - Math.min(bed, P.top - 0.4) + 0.6, 'pole', 0.11, lat * (W - 0.02));
    }
    // The steps: straight flights from the pier up the bank, each a ramp you walk (rampTop) with its
    // boards drawn as steps (client/chunkgeo.js pushSteps). They stand `clear` proud of the bank all
    // the way (the ground can't be dug out from under a flight, so one laid on the bank has its treads
    // half buried): the first comes down onto the pier, as far out as it takes to clear the bank where
    // the two meet; each runs to the farthest point up the bank it can reach in a straight line over
    // the ground between; and at the top you step down off the last tread. Where the bank eases off
    // there are none. (No flight is steeper than maxSlope, well inside what a character climbs.)
    // Worked out every 10 cm up the bank from the pier's head: point i is at sOf(i).
    const TOL = 0.04, TILT = 0.1, STEP_OFF = 0.3, sOf = (i) => head - i * 0.1, far = Math.floor((head + back) / 0.1 + 1e-9);
    /** The flights over a bank whose height (as far as they're concerned) is `fit(s)`: [{ q, foot, low, base, top }], from the pier up. */
    const flightsOver = (fit) => {
      const prof = [], over = (i) => (prof[i] ??= fit(sOf(i))) + P.clear, out = [];
      let li = 0, base = P.top;
      for (let k = 0; k < 6 && li + 12 <= far; k++) {
        const low = sOf(li);
        let best = null;
        for (let qi = li + 12; qi <= far; qi++) {
          const q = sOf(qi), top = over(qi), up = top - base;
          if ((top - (k ? base : P.top + P.clear)) / (low - q) < P.minSlope) continue;   // (the bank itself has to rise that steeply)
          let foot = Math.max(low, q + up / P.maxSlope), clears = true;
          for (let ti = qi - 2; clears; ti -= 2) {
            const i = Math.max(ti, li), drop = top - (over(i) - TOL);   // how far below its top the flight may be by here, at the most
            if (drop <= 0.01) clears = false;   // (a hump as high as the top: no straight flight goes over it)
            else foot = Math.max(foot, q + up * (sOf(i) - q) / drop);
            if (i === li) break;
          }
          if (clears && (foot <= low + 1e-6 || (k === 0 && foot <= sE - 2.5))) best = { qi, foot: Math.max(foot, low) };
        }
        if (best === null) break;
        out.push({ q: sOf(best.qi), foot: best.foot, low, base, top: over(best.qi) });
        li = best.qi; base = over(best.qi);
      }
      return out;
    };
    // A bank that also falls away sideways: fitted to its high side, the flights stand clear of it
    // right across, but the top tread can be too tall a step from the middle of the bank. Then a
    // level landing runs on from the top until the bank comes up to it. Where it never does (the bank
    // tops out, or there's no room), the flights are held to the bank's middle instead, give or take
    // a hand's width, and its high side lies against their edge.
    let flights = flightsOver(hi), landing = null;
    if (flights.length) {
      const { q, top } = flights[flights.length - 1];
      if (g(q) < top - STEP_OFF) {
        for (let L = 0.8; L <= 3.001 && q - L >= -back - 1e-9; L += 0.1) if (g(q - L) >= top - STEP_OFF) { landing = { from: q - L, to: q, top }; break; }   // (0.8 m at the least: a top has to be 0.6 m wide to stand on)
        if (!landing) flights = flightsOver((t) => Math.min(hi(t), g(t) + TILT));
      }
    }
    const post = (t, y, lat, least) => { const gap = y - at(t, lat); if (gap > least) piece(t - 0.08, t + 0.08, y - 0.2, gap + 0.4, 'pole', 0.08, lat); };   // a post under a flight or the landing, where it's well clear of the bank
    for (const { q, foot, low, base, top } of flights) {
      const len = foot - q, fl = piece(q, foot, base, 0.3);   // (a thin box at the foot's level: what stops a bullet; where you stand is the ramp)
      fl.ramp = fl.ang !== undefined ? { ax: 'l', s: -1, lo: fl.hw, len, land: 0, base, rise: top - base } : { ax: 'x', s: -1, lo: fl.maxX, len, land: 0, base, rise: top - base };
      fl.butt = 1;   // (one flight ends where the next begins: see platformTop)
      for (let t = q + 1.4; t < Math.min(low, foot - 1); t += 2.2) for (const lat of [-1, 1]) post(t, base + (top - base) * (foot - t) / len, lat * (W - 0.1), 0.5);
    }
    if (landing) {
      piece(landing.from, landing.to, landing.top, P.thick).butt = 1;
      for (const t of landing.to - landing.from > 1.6 ? [landing.from + 0.2, landing.to - 0.2] : [(landing.from + landing.to) / 2]) for (const lat of [-1, 1]) post(t, landing.top - P.thick + 0.2, lat * (W - 0.1), 0.25);
    }
    reserve({ minX: Math.min(ox, ox + ux * sE) - 3, minZ: Math.min(oz, oz + uz * sE) - 3, maxX: Math.max(ox, ox + ux * sE) + 3, maxZ: Math.max(oz, oz + uz * sE) + 3 });
    return { x: ox + ux * sE, z: oz + uz * sE, from: head, to: sE };
  }

  function addHome(kind, cx, cz, townId = null, extra = {}) {
    const hs = 6, w = 0.4, gap = 1.8;
    const id = houses.length;
    const wallType = HOME_KINDS[kind].wall;
    const g = span4(cx, cz, hs + 1, terrain.exact);
    const y0 = townId !== null ? towns[townId].elev : g.lo - 0.5;
    const h = (townId !== null ? (kind === 'room' ? 3.6 : 3.2) : g.hi - y0 + (kind === 'cave' ? 4.5 : 3.4)) + (kind === 'rockfort' ? 1 : 0);
    const wall = (a, b, c, d, hh = h) => box(a, b, c, d, hh, wallType, { houseId: id, y0 });
    const thick = kind === 'cave' || kind === 'rockfort' ? 1.2 : kind === 'treehut' ? 0.8 : w;
    wall(cx - hs, cz - hs, cx + hs, cz - hs + thick);
    wall(cx - hs, cz - hs, cx - hs + thick, cz + hs);
    wall(cx + hs - thick, cz - hs, cx + hs, cz + hs);
    wall(cx - hs, cz + hs - thick, cx - gap / 2, cz + hs);
    wall(cx + gap / 2, cz + hs - thick, cx + hs, cz + hs);
    const floor = terrain.exact(cx, cz - 3.1);
    box(cx - 0.7, cz - 3.5, cx + 0.7, cz - 2.7, 0.9 + (floor - y0), 'crate', { houseId: id, y0 });
    if (kind === 'cave') {
      box(cx - hs - 3, cz - hs - 4, cx + hs + 3, cz + hs - 1, 3, 'caveroof', { houseId: id, y0: y0 + h - 0.2 });
      box(cx - hs - 4, cz - hs - 5, cx - hs, cz + hs - 2, h + 2, 'boulder', { y0 });
      box(cx + hs, cz - hs - 5, cx + hs + 4, cz + hs - 2, h + 2, 'boulder', { y0 });
      box(cx - hs, cz - hs - 5, cx + hs, cz - hs, h + 3, 'boulder', { y0 });
      for (const [ox, oz, ww, hh] of [[-4, -3, 5, 3], [3, -5, 6, 4], [0, 1, 4, 2.2], [-hs - 3, 2, 3, h], [hs + 3, -1, 3.5, h + 1]]) {
        const top = ox < -hs || ox > hs ? y0 : y0 + h + 1.4;
        box(cx + ox - ww / 2, cz + oz - ww / 2, cx + ox + ww / 2, cz + oz + ww / 2, hh, 'boulder', { y0: top });
      }
    } else if (kind === 'room') {
      // A ground-floor unit inside a larger building: roof slab and storeys above.
      box(cx - hs - 1, cz - hs - 1, cx + hs + 1, cz + hs + 1, 6 + rand() * 10, 'building', { y0: y0 + h, houseId: id });
    } else if (kind === 'rockfort') {
      for (const [ox, oz, rr] of [[-hs - 2, -2, 3], [hs + 2, 1, 2.6], [-3, -hs - 2.4, 2.8], [3, hs + 2.5, 1.6], [-hs - 1, hs + 1.5, 1.8]]) {
        const bx = cx + ox, bz = cz + oz;
        ground(bx - rr, bz - rr * 0.8, bx + rr, bz + rr * 0.8, h + 0.5 - (rr < 2 ? 2 : 0), 'boulder');
      }
    } else if (kind === 'treehut') {
      box(cx - 13, cz - 13, cx + 13, cz + 13, 12, 'canopy', { houseId: id, y0: y0 + h + 6 });
      for (const [ox, oz] of [[-hs - 1.5, -hs - 1.5], [hs + 1.5, -hs - 1.5], [-hs - 1.5, hs + 1.5], [hs + 1.5, hs + 1.5]]) box(cx + ox - 1.2, cz + oz - 1.2, cx + ox + 1.2, cz + oz + 1.2, h + 7, 'logwall', { y0 });
    } else if (kind === 'boathouse') {
      const dirs = [[0, 1], [0, -1], [1, 0], [-1, 0]];
      const [ox, oz] = dirs.find(([a, b]) => terrain.exact(cx + a * 24, cz + b * 24) < -1) || dirs[0];
      pierAndSteps(cx + ox * (hs + 0.6), cz + oz * (hs + 0.6), ox, oz, { back: 0 });   // its own mooring, from the wall on the water's side
    }
    const door = { minX: cx - gap / 2, minZ: cz + hs - thick, maxX: cx + gap / 2, maxZ: cz + hs, h: 2.6, y0: terrain.exact(cx, cz + hs) - 0.3 };
    houses.push({ id, kind, townId, x: cx, z: cz, crate: { x: cx, z: cz - 3.1 }, door, biome: biomeName(terrain.biome(cx, cz)), ...extra });
    reserve({ minX: cx - hs - 5, minZ: cz - hs - 5, maxX: cx + hs + 5, maxZ: cz + hs + 16, home: 1 });
    lootSpawns.push({ x: cx + 9, z: cz + 9, zone: kind === 'house' || kind === 'room' ? 'town' : kind === 'boathouse' || kind === 'shack' ? 'lake' : biomeName(terrain.biome(cx, cz)) });
    return id;
  }

  /** An abandoned vehicle you can claim: a solid body with a lockable door at the back. */
  function addVehicle(vtype, cx, cz, alongX) {
    const v = VEHICLE_TYPES[vtype];
    const hl = v.len / 2, hw = v.wid / 2;
    const id = houses.length;
    const floating = vtype === 'houseboat';
    const y0 = floating ? -0.4 : Math.min(terrain.exact(cx - hl, cz - hl), terrain.exact(cx + hl, cz + hl), terrain.exact(cx, cz)) - 0.3;
    const body = alongX ? [cx - hl, cz - hw, cx + hl, cz + hw] : [cx - hw, cz - hl, cx + hw, cz + hl];
    box(...body, v.h + 0.3, 'vehiclebody', { houseId: id, y0, vtype });
    // The door (the lock) where that kind of vehicle has one, and the spot you stand to reach the stash
    // inside. The front is the low end of the long axis; the passenger (right) side is -z when the
    // vehicle lies along x, +x when it lies along z. RV: the entry door on the right, ahead of the
    // middle. School bus: the folding door at the front on the right. Box truck: the roll-up door across
    // the back. Houseboat: the cabin door on the back deck.
    let door, crate;
    if (vtype === 'rv' || vtype === 'bus') {
      const dw = vtype === 'bus' ? 1.0 : 0.8, at = vtype === 'bus' ? -(hl - 1.3) : -0.15 * v.len;
      if (alongX) { const ax = cx + at; door = { minX: ax - dw / 2, maxX: ax + dw / 2, minZ: cz - hw - 0.35, maxZ: cz - hw, h: 2.3, y0 }; crate = { x: ax, z: cz - hw - 1.4 }; }
      else { const az = cz + at; door = { minX: cx + hw, maxX: cx + hw + 0.35, minZ: az - dw / 2, maxZ: az + dw / 2, h: 2.3, y0 }; crate = { x: cx + hw + 1.4, z: az }; }
    } else {
      const half = vtype === 'truck' ? hw - 0.15 : 0.8;
      door = alongX ? { minX: cx + hl, minZ: cz - half, maxX: cx + hl + 0.35, maxZ: cz + half, h: vtype === 'truck' ? v.h : 2.3, y0 }
        : { minX: cx - half, minZ: cz + hl, maxX: cx + half, maxZ: cz + hl + 0.35, h: vtype === 'truck' ? v.h : 2.3, y0 };
      crate = alongX ? { x: cx + hl + 1.4, z: cz } : { x: cx, z: cz + hl + 1.4 };
    }
    houses.push({ id, kind: 'vehicle', vtype, townId: null, x: cx, z: cz, crate, door, biome: biomeName(terrain.biome(cx, cz)), alongX });
    reserve({ minX: body[0] - 3, minZ: body[1] - 3, maxX: body[2] + 3, maxZ: body[3] + 3, home: 1 });
    return id;
  }

  function buildTown(t) {
    const n = t.blocks, y0 = t.elev;
    const tb = (a, b, c, d, h, type = 'building', extra = {}) => box(a, b, c, d, h, type, { y0, ...extra });
    const x0t = t.x - t.span / 2, z0t = t.z - t.span / 2;
    const centre = Math.floor(n / 2);
    const cells = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (!(i === centre && j === centre)) cells.push([i, j]);
    for (let k = cells.length - 1; k > 0; k--) { const r = Math.floor(rand() * (k + 1)); [cells[k], cells[r]] = [cells[r], cells[k]]; }
    const houseCount = t.city ? 5 : n >= 5 ? 3 : 2;
    const roomCount = t.city ? 2 : 1;
    const parkCount = Math.max(1, Math.floor(n * n * 0.1));
    const kinds = new Map();
    cells.forEach(([i, j], idx) => kinds.set(`${i},${j}`,
      idx < houseCount ? 'house' : idx < houseCount + roomCount ? 'room' : idx < houseCount + roomCount + parkCount ? 'park' : !realStructs && t.industrial && rand() < 0.4 ? 'industrial' : 'buildings'));
    kinds.set(`${centre},${centre}`, 'plaza');
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const x0 = x0t + i * PITCH, z0 = z0t + j * PITCH, x1 = x0 + BLOCK, z1 = z0 + BLOCK;
        const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
        const kind = kinds.get(`${i},${j}`);
        if (kind === 'house' || kind === 'room') {
          addHome(kind, cx, cz, t.id);
          tb(x0 + 2, z1 - 4, x0 + 5, z1 - 3.4, 1.1, 'cover');
        } else if (kind === 'plaza') {
          contacts.push({ id: contacts.length, townId: t.id, name: `${t.name} Contact`, x: cx, z: cz });
          reserve({ minX: x0, minZ: z0, maxX: x1, maxZ: z1, home: 1 });
          t.contactId = contacts.length - 1;
          tb(x0 + 2, z0 + 2, x0 + 9, z0 + 2.6, 1.1, 'cover');
          tb(x1 - 9, z1 - 2.6, x1 - 2, z1 - 2, 1.1, 'cover');
          tb(x0 + 2, z1 - 9, x0 + 2.6, z1 - 2, 1.1, 'cover');
          tb(x1 - 2.6, z0 + 2, x1 - 2, z0 + 9, 1.1, 'cover');
        } else if (kind === 'park') {
          const count = 5 + Math.floor(rand() * 5);
          for (let k = 0; k < count; k++) {
            const w = 1.5 + rand() * 3.5, d = 0.6 + rand() * 1.4;
            const px = x0 + 3 + rand() * (BLOCK - 6 - w), pz = z0 + 3 + rand() * (BLOCK - 6 - d);
            if (rand() < 0.5) tb(px, pz, px + d, pz + w, 1.1 + rand() * 0.4, 'cover');
            else tb(px, pz, px + w, pz + d, 1.1 + rand() * 0.4, 'cover');
          }
          for (let k = 0; k < 2; k++) lootSpawns.push({ x: x0 + 2 + rand() * (BLOCK - 4), z: z0 + 2 + rand() * (BLOCK - 4), zone: 'town' });
        } else if (kind === 'industrial') {
          if (rand() < 0.5) { shell(x0 + 1, z0 + 1, x1 - 1, cz - 1.5, 7 + rand() * 3, 'warehouse', 'industrial', y0); shell(x0 + 1, cz + 4, x1 - 1, z1 - 1, 7 + rand() * 3, 'warehouse', 'industrial', y0); lootSpawns.push({ x: cx, z: cz + 1.2, zone: 'industrial' }); }
          else { shell(x0 + 1, z0 + 1, cx - 1.5, z1 - 1, 7 + rand() * 3, 'warehouse', 'industrial', y0); shell(cx + 4, z0 + 1, x1 - 1, z1 - 1, 7 + rand() * 3, 'warehouse', 'industrial', y0); lootSpawns.push({ x: cx + 1.2, z: cz, zone: 'industrial' }); }
        } else {
          if ((i + j) % 3 === 0) {
            const tx = x0 + 6;
            // On the sidewalk, clear of the building's doorways.
            tb(tx - 0.4, z1 + 0.6, tx + 0.4, z1 + 0.95, 1.5, 'terminal', { terminalId: terminals.length });
            terminals.push({ id: terminals.length, x: tx, z: z1 + 0.95, townId: t.id });
          }
          const split = rand();
          if (realStructs) {
            // The real town is all around; a spare lot in the compound is a yard of barricades.
            for (let k = 0; k < 5; k++) {
              const w = 1.5 + rand() * 3.5, d = 0.6 + rand() * 1.4;
              const px = x0 + 3 + rand() * (BLOCK - 6 - w), pz = z0 + 3 + rand() * (BLOCK - 6 - d);
              if (rand() < 0.5) tb(px, pz, px + d, pz + w, 1.1 + rand() * 0.4, 'cover'); else tb(px, pz, px + w, pz + d, 1.1 + rand() * 0.4, 'cover');
            }
            lootSpawns.push({ x: cx, z: cz, zone: 'town' });
            continue;
          }
          if (!t.city && split < 0.6) {
            // Small-town residential block: a few single-storey houses in yards.
            const lots = [[x0 + 1.5, z0 + 1.5], [cx + 1.5, z0 + 1.5], [x0 + 1.5, cz + 1.5], [cx + 1.5, cz + 1.5]];
            for (const [lx, lz] of lots) {
              if (rand() < 0.3) continue;
              const w = 8 + rand() * 4, d = 7 + rand() * 4;
              shell(lx + 1, lz + 1, lx + 1 + Math.min(w, BLOCK / 2 - 4), lz + 1 + Math.min(d, BLOCK / 2 - 4), 3.6 + rand() * 1.6, 'building', 'town', y0);
            }
            if (rand() < 0.6) tb(cx - 0.3, cz - 0.3, cx + 0.3, cz + 0.3, 10 + rand() * 12, 'tree');
            lootSpawns.push({ x: cx, z: cz, zone: 'town' });
            continue;
          }
          const tall = () => (t.city ? 9 : 5) + rand() * (t.city ? 16 : 7);
          const sh = (a, b, c, d) => shell(a, b, c, d, tall(), 'building', 'town', y0);
          if (split < 0.33) sh(x0 + 1, z0 + 1, x1 - 1, z1 - 1);
          else if (split < 0.66) { sh(x0 + 1, z0 + 1, cx - 2, z1 - 1); sh(cx + 2, z0 + 1, x1 - 1, z1 - 1); lootSpawns.push({ x: cx, z: cz, zone: 'town' }); }
          else { sh(x0 + 1, z0 + 1, x1 - 1, cz - 2); sh(x0 + 1, cz + 2, cx - 2, z1 - 1); sh(cx + 2, cz + 2, x1 - 1, z1 - 1); lootSpawns.push({ x: cx - 4, z: cz, zone: 'town' }); }
        }
      }
    }
    for (let s = 0; s < n - 1; s++) {
      const mid = x0t + s * PITCH + BLOCK + STREET / 2;
      const midZ = z0t + s * PITCH + BLOCK + STREET / 2;
      for (let k = 0; k < 2 && !realStructs; k++) {
        const along = rand() * (t.span - 6);
        const car = rand() < 0.6;
        const len = car ? 4.4 : 2.8, wid = car ? 1.9 : 0.6, h = car ? 1.4 : 1.1;
        const off = (rand() - 0.5) * 5;
        if (rand() < 0.5) tb(mid + off - wid / 2, z0t + along, mid + off + wid / 2, z0t + along + len, h, car ? 'car' : 'cover');
        else tb(x0t + along, midZ + off - wid / 2, x0t + along + len, midZ + off + wid / 2, h, car ? 'car' : 'cover');
      }
      lootSpawns.push({ x: mid, z: z0t + rand() * t.span, zone: 'town' });
    }
  }
  if (!realStructs) for (const t of towns) buildTown(t);

  // ---- landmarks: state parks (ranger stations + loot), the dam
  const landmarks = [];
  for (const lm of geo.landmarks) {
    landmarks.push({ ...lm });
    if (lm.kind === 'park') {
      let { x, z } = lm;
      for (let k = 0; k < 40 && (waterDist(x, z) < 30 || inRect(x, z, 20) || terrain.exact(x, z) < 1); k++) { x += 25; z += 10; }
      if (!freeRect(x - 15, z - 15, x + 15, z + 15, 5)) continue;
      reserve({ minX: x - 15, minZ: z - 15, maxX: x + 15, maxZ: z + 15 });
      shell(x - 6, z - 5, x + 6, z + 5, 4, 'farmhouse', 'park');
      lootSpawns.push({ x: x + 9, z, zone: 'park' }, { x: x - 9, z: z + 7, zone: 'park' }, { x, z: z + 9, zone: 'park' });
    } else if (lm.kind === 'dam') {
      box(lm.x - 95, lm.z - 14, lm.x + 95, lm.z + 6, 18, 'dam', { y0: -8 });
    }
  }

  // ---- roads: the traced highways, plus every imported OpenStreetMap road. The data is straight runs
  // between points; every bend is rounded into a curve (straights stay straight).
  const highways = geo.roads;
  for (const hw of highways) { const q = roundCorners(hw.pts, 220); for (let i = 0; i < q.length - 1; i++) addRoadSeg(q[i][0], q[i][1], q[i + 1][0], q[i + 1][1], hw.name, 12, { hw: 1 }); }
  const ROAD_W = { motorway: 14, trunk: 12, primary: 11, secondary: 9, tertiary: 8, unclassified: 6, residential: 6, service: 4, track: 4 };
  const realHighways = [];
  for (const [name, cls, pts] of real.roads || []) {
    const w = ROAD_W[cls] || 5;
    const p = pts.map(([lat, lon]) => project(lat, lon, size));
    if ((cls === 'primary' || cls === 'trunk') && p.length > 3) realHighways.push({ name: name || '', pts: p.map((q) => [q.x, q.z]) });
    const q = roundCorners(p.map((v) => [v.x, v.z]), cls === 'primary' || cls === 'trunk' || cls === 'motorway' ? 180 : cls === 'secondary' || cls === 'tertiary' ? 90 : 45);
    for (let i = 0; i < q.length - 1; i++) {
      if (Math.max(Math.abs(q[i][0]), Math.abs(q[i][1]), Math.abs(q[i + 1][0]), Math.abs(q[i + 1][1])) > half + 200) continue;
      addRoadSeg(q[i][0], q[i][1], q[i + 1][0], q[i + 1][1], name || '', w, cls === 'track' ? { cls, dirt: 1 } : { cls });
    }
  }
  // Extra crossings of the Apalachicola, made up for the game (the real river has only the Trammell
  // Bridge here), so the far bank is in reach: a road from a real road on one bank to one on the other,
  // and a bridge over the river and its swamp (built below like any other). Real-world map only.
  if (realHighways.length && size === 30000) {
    for (const xb of [
      { name: 'Parrish Lake Bridge Road', ends: [[-8990, -7225], [-6084, -7261]] },
      { name: 'Estiffanulga Bridge Road', ends: [[-13762, 10591], [-8449, 13567]] },
    ]) {
      const [[x1, z1], [x2, z2]] = xb.ends, n = Math.ceil(Math.hypot(x2 - x1, z2 - z1) / 200), pts = [];
      for (let i = 0; i <= n; i++) pts.push([x1 + (x2 - x1) * i / n, z1 + (z2 - z1) * i / n]);
      for (let i = 0; i < n; i++) addRoadSeg(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], xb.name, 9, { cls: 'secondary', madeUp: 1 });
      realHighways.push({ name: xb.name, pts });
    }
  }

  // ---- bridges: each highway line that crosses a river carries its own deck from bank to bank, a level
  // above the ground. With the real roads the SR 20 crossing is the Trammell Bridge: two spans (the 1938
  // steel truss westbound, the 1998 concrete high-rise eastbound) across the Apalachicola and its swamp.
  const decks = [];
  {
    const lines = realHighways.length ? realHighways : [];
    // No real roads (test maps): the hand-traced highway, a mile and a half either side of each crossing.
    if (!lines.length) for (const br of terrain.bridges) {
      const hw = highways.find((h) => h.name === br.road);
      if (hw) lines.push({ name: br.road, pts: hw.pts.map((q) => [q[0], q[1]]), around: br });
    }
    for (const line of lines) {
      // Resample every 10 m (only near the crossing for the long hand-traced lines).
      const pts = [];
      for (let i = 0; i < line.pts.length - 1; i++) {
        const [x1, z1] = line.pts[i], [x2, z2] = line.pts[i + 1], len = Math.hypot(x2 - x1, z2 - z1);
        for (let t = 0; t < len; t += 10) pts.push([x1 + (x2 - x1) * t / len, z1 + (z2 - z1) * t / len]);
      }
      pts.push(line.pts.at(-1));
      const sample = (line.around ? pts.filter(([x, z]) => Math.hypot(x - line.around.x, z - line.around.z) < 1500) : pts).filter(([x, z]) => Math.abs(x) < half - 30 && Math.abs(z) < half - 30);
      if (sample.length < 6) continue;
      const g = sample.map(([x, z]) => terrain.exact(x, z));
      const wet = g.map((h, i) => (h < DEEP_WATER ? i : -1)).filter((i) => i >= 0);
      if (!wet.length || wet.length > sample.length * 0.6) continue;
      // The channel: the middle of the longest run of open water along the line.
      let run = [wet[0], wet[0]], best = run;
      for (const i of wet.slice(1)) { if (i === run[1] + 1) run = [run[0], i]; else run = [i, i]; if (run[1] - run[0] > best[1] - best[0]) best = run; }
      const iC = Math.round((best[0] + best[1]) / 2), [cx, cz] = sample[iC];
      const river = terrain.geo.rivers.reduce((a, rv) => { const d = Math.min(...rv.pts.map(([x, z]) => Math.hypot(x - cx, z - cz))); return d < a.d ? { d, name: rv.name } : a; }, { d: Infinity, name: '' });
      // Abutments: where the high ground at each end drops off to the floodplain (the deck starts 40 m back).
      let a = 0, b = sample.length - 1;
      if (!line.around) {
        // (Up on a bluff the line can keep climbing for a mile: the bank is where it's 12 m above the
        // river, or within 4 m of the line's end, whichever comes first, not 3.5 m stilts up the hill.)
        const bankA = Math.min(g[0] - 4, 12), bankB = Math.min(g.at(-1) - 4, 12);
        while (a < iC - 1 && g[a + 1] > bankA) a++;
        while (b > iC + 1 && g[b - 1] > bankB) b--;
        a = Math.max(0, a - 4); b = Math.min(sample.length - 1, b + 4);
      }
      const big = river.name === 'Apalachicola River';
      const westbound = sample[0][0] > sample.at(-1)[0];
      const style = big && line.name === 'SR 20' ? (westbound ? 'truss' : 'concrete') : 'concrete';
      const crest = big ? (style === 'truss' ? 12 : 17) : 4;   // clearance over the river (m): ~40 ft and ~55 ft
      // Deck height: up over the channel, a trestle 3.5 m over the swamp, down to the ground at each end.
      const y = [];
      for (let i = a; i <= b; i++) {
        const sC = (i - iC) * 10, k = Math.min(1, Math.min(i - a, b - i) * 10 / 100);
        const want = Math.max(g[i] + 3.5, crest * Math.max(0, 1 - (sC / 550) ** 2), BRIDGE_DECK);
        y.push(g[i] + (want - g[i]) * (k * k * (3 - 2 * k)));
      }
      for (let pass = 0; pass < 4; pass++) {   // no grade steeper than 4.5%
        for (let i = 1; i < y.length; i++) y[i] = Math.max(y[i], y[i - 1] - 0.45);
        for (let i = y.length - 2; i >= 0; i--) y[i] = Math.max(y[i], y[i + 1] - 0.45);
      }
      y[0] = Math.max(g[a], y[1] - 0.45); y[y.length - 1] = Math.max(g[b], y[y.length - 2] - 0.45);
      const deckPts = y.map((h, k) => [sample[a + k][0], sample[a + k][1], +h.toFixed(2)]);
      decks.push({
        name: big && line.name === 'SR 20' ? 'Trammell Bridge' : / Bridge Road$/.test(line.name) ? line.name.replace(/ Road$/, '') : `${line.name} bridge`, span: style === 'truss' ? '1938 span (westbound)' : big ? '1998 span (eastbound)' : '',
        road: line.name, river: river.name, style, crest, x: cx, z: cz, sC: iC - a, pts: deckPts, path: deckPts.map((q) => [q[0], q[1]]),
        len: Math.max(...deckPts.map((q) => Math.hypot(q[0] - cx, q[1] - cz))) + 10,
      });
    }
  }
  terrain.setDecks(decks);
  // Rails along both edges (solid: cover, and they keep you on the deck), and a slab under the deck that
  // stops shots from below. Turned boxes following each 10 m piece; the client draws the bridge itself.
  // Ladders: every 150 m or so, on alternate sides, wherever the deck stands well clear of the ground
  // or the water, a ladder up the outside with a gap in the rail at the top (d.ladders: [i, side], for
  // the client's parapet). Fall off, or swim to one, and climb back up.
  for (const d of decks) {
    d.ladders = [];
    let flip = 1;
    for (let i = 7; i < d.pts.length - 8; i += 15) {
      const [x1, z1, y1] = d.pts[i], [x2, z2, y2] = d.pts[i + 1], len = Math.hypot(x2 - x1, z2 - z1) || 1;
      const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2, my = (y1 + y2) / 2, g = terrain.exact(mx, mz);
      if (my - Math.max(g, 0) < 2.5) continue;
      const side = (flip = -flip), ux = (x2 - x1) / len, uz = (z2 - z1) / len;
      const nx = -uz * side, nz = ux * side, off = DECK_HALF + 0.42;   // just outside the rail
      const lx = mx + nx * off, lz = mz + nz * off;
      const foot = g < 0 ? Math.max(g, -3) : g;   // over water: down into it, so you can climb out
      const ex = Math.abs(ux) * 0.35 + Math.abs(uz) * 0.11, ez = Math.abs(uz) * 0.35 + Math.abs(ux) * 0.11;
      box(lx - ex, lz - ez, lx + ex, lz + ez, my - foot + 0.15, 'ladder', { y0: foot, ladderTop: my, ladderIn: [-nx, -nz], ang: Math.atan2(uz, ux), cx: lx, cz: lz, ca: ux, sa: uz, hw: 0.35, hd: 0.11 });
      d.ladders.push([i, side]);
    }
  }
  const GAP = 0.75;   // half the opening in the rail at a ladder
  for (const d of decks) for (let i = 0; i < d.pts.length - 1; i++) {
    const [x1, z1, y1] = d.pts[i], [x2, z2, y2] = d.pts[i + 1], len = Math.hypot(x2 - x1, z2 - z1) || 1;
    const ux = (x2 - x1) / len, uz = (z2 - z1) / len, lo = Math.min(y1, y2);
    const turned = (cx, cz, hw, hd, y0, h, type) => {
      const ex = Math.abs(ux) * hw + Math.abs(uz) * hd, ez = Math.abs(uz) * hw + Math.abs(ux) * hd;
      box(cx - ex, cz - ez, cx + ex, cz + ez, h, type, { y0, ang: Math.atan2(uz, ux), cx, cz, ca: ux, sa: uz, hw, hd });
    };
    const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
    // Rails a metre above the deck all the way along, as drawn (in short pieces up a slope, so they
    // don't stand higher at the low end): you can shoot over them, and climb over them.
    const rise = Math.abs(y2 - y1), nR = Math.max(1, Math.ceil(rise / 0.1));
    for (const side of [-1, 1]) {
      const gapAt = d.ladders.some(([li, ls]) => li === i && ls === side);
      const spans = gapAt ? [[0, 0.5 - GAP / len], [0.5 + GAP / len, 1]] : [[0, 1]];
      for (const [s0, s1] of spans) for (let k = 0; k < nR; k++) {
        const t0 = Math.max(s0, k / nR), t1 = Math.min(s1, (k + 1) / nR);
        if (t1 - t0 < 0.01) continue;
        const ya = y1 + (y2 - y1) * t0, yb = y1 + (y2 - y1) * t1;
        const cx = x1 + (x2 - x1) * (t0 + t1) / 2, cz = z1 + (z2 - z1) * (t0 + t1) / 2;
        const rlo = Math.min(ya, yb), rhi = Math.max(ya, yb);
        turned(cx - uz * side * (DECK_HALF + 0.15), cz + ux * side * (DECK_HALF + 0.15), (t1 - t0) * len / 2 + (gapAt ? 0 : 0.05), 0.15, rlo - 0.3, rhi - rlo + 1.3, 'rail');   // (0.3 m thick, from the deck's edge out)
      }
    }
    if (lo - Math.min(terrain.exact(x1, z1), terrain.exact(x2, z2)) > 2.5) turned(mx, mz, len / 2 + 0.05, DECK_HALF + 0.3, lo - 1.2, 0.8, 'deckslab');
  }

  const inTown = (x, z, pad = 4) => towns.some((t) => x > t.rect.minX - pad && x < t.rect.maxX + pad && z > t.rect.minZ - pad && z < t.rect.maxZ + pad);
  // ---- real structures (FEMA/ORNL USA Structures), one map object per building
  const realBuildings = [];
  if (realStructs) {
    let n = 0;
    for (let si = 0; si < real.structures.length; si++) {
      const pad = realPads[si];
      if (!pad) continue;
      const [, , , , h0, occ, name] = real.structures[si];
      const { minX, minZ, maxX, maxZ, x, z, w, d } = pad;
      const area0 = pad.rects ? pad.rects.reduce((a, [x0, z0, x1, z1]) => a + (x1 - x0) * (z1 - z0), 0) : w * d;
      if (solidAt(minX - 0.5, minZ - 0.5, maxX + 0.5, maxZ + 0.5) || reserved.rect(minX, minZ, maxX, maxZ).some((r) => r.home && maxX > r.minX && minX < r.maxX && maxZ > r.minZ && minZ < r.maxZ)) continue;
      const o = String(occ || '').toLowerCase(), area = area0;
      const slim = Math.min(w, d) < 6.5 && Math.max(w, d) > 2.6 * Math.min(w, d);   // a mobile home
      const nearTown = towns.some((t) => Math.abs(t.x - x) < 900 && Math.abs(t.z - z) < 900);
      const type = o.startsWith('agri') ? (area > 300 ? 'barn' : 'farmhouse') : o.startsWith('indus') ? 'warehouse' : o.startsWith('resid') ? 'home'
        : o.startsWith('comm') ? 'building' : o.startsWith('civic') ? 'civic'
          : area < 300 || (slim && area < 220) ? 'home' : area < 900 ? (nearTown ? 'building' : 'barn') : nearTown ? 'building' : 'warehouse';
      // Height: measured where the data has it. A house is one storey unless it's clearly taller.
      const h = type === 'home' ? (h0 > 7 ? 6.4 : 3.3) : type === 'farmhouse' ? 3.6
        : type === 'barn' ? Math.max(4.6, Math.min(8, h0 > 2 ? h0 * 0.8 : 5.5)) : type === 'warehouse' ? Math.max(5, Math.min(14, h0 > 2 ? h0 : 7))
          : Math.max(3.6, Math.min(30, h0 > 2 ? h0 : type === 'civic' ? 5.5 : area > 1500 ? 6 : 4.2));
      // A walk-in shell of the real footprint and height (doorways, an interior wall in big ones,
      // a ceiling), with a pitched roof on houses, barns and small halls. Every other one has loot.
      const zone = type === 'barn' || type === 'farmhouse' ? 'farm' : nearTown ? 'town' : type === 'warehouse' ? 'industrial' : 'road';
      const pitched = type === 'home' || type === 'farmhouse' || type === 'barn' || (type === 'civic' && area < 1200);
      // Pieces in the building's own frame (one rectangle, or the L / T / wings of the real outline).
      const rects = pad.rects || [[-w / 2, -d / 2, w / 2, d / 2]];
      realShell(x, z, pad.ang, rects, h, type, n++ % 2 === 0 ? zone : null, pad.elev, { roof: pitched ? 'gable' : null, name: name || undefined, sink: 0.6, deep: Math.max(0, +(pad.drop - 0.2).toFixed(2)), level: pad.drop > 0.02 ? (x0, z0, x1, z1) => padLevelAt(pad, padLie, half, x0, z0, x1, z1) : null, si, ladder: !pitched && (type === 'building' || type === 'civic') && area0 >= 60 });
      pad.built = 1;
      realBuildings.push(1);
    }
    // The ground under each building is now its own, dead level with its floor, and ground under
    // overlapping pads goes to the one with a building on it (terrain.js padSamples, flattened): set
    // the flats again so heights already worked out are worked out afresh.
    terrain.setFlats([...townFlats, ...realPads.filter(Boolean)]);
    padLie = null;   // (only the building of them asked)
    for (const f of realPads) if (f) f.ps0 = f.ps1 = null;   // (terrain.js samplesOf: no longer asked for)
  }

  /** A real building's front door: the doorway facing the nearest road. */
  function frontDoor(b) {
    return b.doors.reduce((a, d) => (!a || roadDist(d.x + d.out[0] * 6, d.z + d.out[1] * 6, 60) < roadDist(a.x + a.out[0] * 6, a.z + a.out[1] * 6, 60) ? d : a), null);
  }
  /** Real towns: each Contact works out of an ordinary commercial building near the centre (just
   *  inside the front door; the building can't be claimed), never a courthouse, school, church or
   *  emergency station; the area-scan terminals stand on the sidewalk outside the next few along. */
  function placeTownPosts() {
    for (const t of towns) {
      const cands = buildings.filter((b) => b.real && b.doors?.length && b.type === 'building' && !b.name && !b.shop && Math.hypot(b.cx - t.x, b.cz - t.z) < 900)
        .map((b) => ({ b, score: Math.hypot(b.cx - t.x, b.cz - t.z) }))
        .sort((a, c) => a.score - c.score).map((e) => e.b);
      const post = cands[0];
      let cx = t.x, cz = t.z;
      if (post) {
        const d = frontDoor(post);
        cx = d.x - d.out[0] * 2.6; cz = d.z - d.out[1] * 2.6;
        post.shop = 'contact';
        if (!post.name) post.name = `${t.name} trading post`;
      }
      contacts.push({ id: contacts.length, townId: t.id, name: `${t.name} Contact`, x: cx, z: cz, building: post ? buildings.indexOf(post) : null });
      t.contactId = contacts.length - 1;
      t.x = cx; t.z = cz;   // the town's heart is where its Contact is
      // Terminals: on the sidewalk outside the next three buildings, to one side of the door.
      let made = 0;
      for (const b of cands.slice(1)) {
        if (made >= 3) break;
        const d = frontDoor(b);
        for (const side of [2.4, -2.4]) {
          const tx = d.x + d.out[0] * 1.8 - d.out[1] * side, tz = d.z + d.out[1] * 1.8 + d.out[0] * side;
          if (solidAt(tx - 0.6, tz - 0.6, tx + 0.6, tz + 0.6) || terrain.exact(tx, tz) < 0.5) continue;
          box(tx - 0.4, tz - 0.4, tx + 0.4, tz + 0.4, 1.5, 'terminal', { terminalId: terminals.length, y0: terrain.exact(tx, tz) - 0.1 });
          terminals.push({ id: terminals.length, x: tx + d.out[0] * 0.6, z: tz + d.out[1] * 0.6, townId: t.id });
          made++;
          break;
        }
      }
    }
  }

  if (realStructs) placeTownPosts();

  // ---- wrecks and abandoned vehicles along the highways
  const VT = ['rv', 'bus', 'truck'];
  let vehicleN = 0;
  for (const hw of highways) {
    for (let i = 0; i < hw.pts.length - 1; i++) {
      const [x1, z1] = hw.pts[i], [x2, z2] = hw.pts[i + 1];
      const len = Math.hypot(x2 - x1, z2 - z1);
      for (let d = 60; d < len - 60; d += 140 + rand() * 260) {
        const f = d / len;
        const x = x1 + (x2 - x1) * f, z = z1 + (z2 - z1) * f;
        const roll = rand(), side = rand() < 0.5 ? 1 : -1;
        if (Math.abs(x) > half - 60 || Math.abs(z) > half - 60) continue;
        if (inTown(x, z, 10) || terrain.exact(x, z) < 0.8 || waterDist(x, z) < 20) continue;
        // Pull off to the side of the road.
        const nx = -(z2 - z1) / len, nz = (x2 - x1) / len;
        if (roll < 0.12 && vehicleN < 80) {
          const vx = x + nx * side * 11, vz = z + nz * side * 11;
          if (freeRect(vx - 7, vz - 7, vx + 7, vz + 7, 4) && !solidAt(vx - 7, vz - 7, vx + 7, vz + 7) && span4(vx, vz, 6, terrain.exact).hi - span4(vx, vz, 6, terrain.exact).lo < 2.5) { addVehicle(VT[vehicleN % 3], vx, vz, Math.abs(x2 - x1) > Math.abs(z2 - z1)); vehicleN++; }
        } else if (roll < 0.5) {
          const ox = x + nx * side * 4, oz = z + nz * side * 4;
          if (solidAt(ox - 3, oz - 3, ox + 3, oz + 3)) continue;
          if (rand() < 0.5) ground(ox - 0.95, oz - 2.2, ox + 0.95, oz + 2.2, 1.4, 'car');
          else ground(ox - 2.2, oz - 0.95, ox + 2.2, oz + 0.95, 1.4, 'car');
          lootSpawns.push({ x: ox + nx * side * 3, z: oz + nz * side * 3, zone: 'road' });
        }
      }
    }
  }
  // Houseboats moored along the rivers.
  for (const rv of geo.rivers) {
    for (let i = 0; i < rv.pts.length - 1; i++) {
      const [x1, z1] = rv.pts[i], [x2, z2] = rv.pts[i + 1];
      const len = Math.hypot(x2 - x1, z2 - z1);
      for (let q = 0; q < 2; q++) {
        if (rand() > 0.6) continue;
        const f = 0.15 + rand() * 0.7;
        const nx = -(z2 - z1) / len, nz = (x2 - x1) / len, side = rand() < 0.5 ? 1 : -1;
        const cx = x1 + (x2 - x1) * f + nx * side * (rv.width / 2 - 3), cz = z1 + (z2 - z1) * f + nz * side * (rv.width / 2 - 3);
        if (inTown(cx, cz, 30) || !freeRect(cx - 8, cz - 8, cx + 8, cz + 8, 4)) continue;
        const alongX = Math.abs(x2 - x1) > Math.abs(z2 - z1);
        if (terrain.exact(cx, cz) > -0.5) continue;
        addVehicle('houseboat', cx, cz, alongX);
        const h = houses[houses.length - 1];
        // The stash access point is on the bank side.
        const bx = cx - nx * side * (VEHICLE_TYPES.houseboat.wid / 2 + 2.5), bz = cz - nz * side * (VEHICLE_TYPES.houseboat.wid / 2 + 2.5);
        h.crate = { x: bx, z: bz };
        h.door = { minX: bx - 0.8, minZ: bz - 0.8, maxX: bx + 0.8, maxZ: bz + 0.8, h: 0.2, y0: -0.2, gangway: true };
      }
    }
  }

  // ---- countryside, by biome: farms, natural homes, camps (trees and rocks are lazy, see below)
  const CELL = 1500;
  const cellsPerSide = Math.max(1, Math.round(size / CELL));
  const cellSize = size / cellsPerSide;
  const dry = (x, z, min = 0.8) => terrain.exact(x, z) > min;
  for (let i = 0; i < cellsPerSide; i++) {
    for (let j = 0; j < cellsPerSide; j++) {
      const cx0 = -half + i * cellSize, cz0 = -half + j * cellSize;
      const pick = (margin) => [cx0 + margin + rand() * (cellSize - 2 * margin), cz0 + margin + rand() * (cellSize - 2 * margin)];
      const cb = terrain.biome(cx0 + cellSize / 2, cz0 + cellSize / 2);
      const farms = realStructs ? 0 : Math.round((cb.plains + cb.mountain * 0.3) * 4);
      for (let k = 0; k < farms; k++) {
        const [fx, fz] = pick(60);
        const g = span4(fx, fz, 20, terrain.exact);
        if (g.lo < 1.5 || g.hi - g.lo > 4 || !freeRect(fx - 20, fz - 16, fx + 20, fz + 16, 20)) continue;
        reserve({ minX: fx - 20, minZ: fz - 16, maxX: fx + 20, maxZ: fz + 16 });
        shell(fx - 18, fz - 12, fx - 8, fz - 4, 6, 'farmhouse', 'farm');
        shell(fx + 2, fz - 14, fx + 16, fz - 2, 8, 'barn', 'farm');
        ground(fx - 18, fz + 10, fx + 2, fz + 10.5, 1.1, 'cover');
        ground(fx + 8, fz + 4, fx + 8.5, fz + 14, 1.1, 'cover');
        lootSpawns.push({ x: fx - 4, z: fz - 8, zone: 'farm' }, { x: fx + 9, z: fz + 1, zone: 'farm' });
      }
      // Loot caches out in the woods and swamps.
      for (let k = 0; k < 2; k++) {
        const [x, z] = pick(40);
        const b0 = terrain.biome(x, z);
        if (dry(x, z, 0.6) && !inTown(x, z, 20)) lootSpawns.push({ x, z, zone: b0.sea > 0.4 ? 'lake' : b0.forest > 0.4 ? 'forest' : biomeName(b0) });
      }
      const tryHome = (kind, ok, attempts = 30) => {
        for (let k = 0; k < attempts; k++) {
          const [x, z] = pick(100);
          if (!ok(x, z) || !freeRect(x - 12, z - 12, x + 12, z + 22, 30) || inTown(x, z, 80) || solidAt(x - 12, z - 12, x + 12, z + 22) || roadDist(x, z, 30) < 25) continue;
          addHome(kind, x, z);
          return true;
        }
        return false;
      };
      const flatDry = (x, z, maxDiff = 3) => { const g = span4(x, z, 7, terrain.exact); return g.lo > 1 && g.hi - g.lo < maxDiff; };
      if (cb.mountain > 0.3 && rand() < 0.7) tryHome('cave', (x, z) => terrain.biome(x, z).mountain > 0.52 && flatDry(x, z, 9));
      if ((cb.mountain > 0.2 || cb.desert > 0.3) && rand() < 0.6) tryHome('rockfort', (x, z) => { const b = terrain.biome(x, z); return (b.mountain > 0.35 || b.desert > 0.45) && flatDry(x, z); });
      if ((cb.forest > 0.35 || cb.sea > 0.2) && rand() < 0.5) tryHome('treehut', (x, z) => { const b = terrain.biome(x, z); return (b.forest > 0.45 || b.sea > 0.35) && flatDry(x, z); });
      if (waterDist(cx0 + cellSize / 2, cz0 + cellSize / 2) < cellSize) tryHome('boathouse', (x, z) => {
        const h = terrain.exact(x, z);
        if (h < 0.8 || h > 8 || !flatDry(x, z, 4)) return false;
        return [[0, 24], [0, -24], [24, 0], [-24, 0]].some(([ox, oz]) => terrain.exact(x + ox, z + oz) < -1);
      }, 120);
      const [sx, sz] = pick(150);
      if (!inTown(sx, sz, 80) && dry(sx, sz, 1.5)) campSites.push({ x: sx, z: sz });
    }
  }
  // ---- the river trade (phase 2): a landing for each river town and each swamp camp.
  // Uses its own random stream so the rest of the map doesn't shift.
  const docks = [], camps = [];
  const river = geo.rivers.find((r) => r.pts.some(([x, z]) => Math.abs(x) < half && Math.abs(z) < half));
  if (river) {
    const rr = mulberry32((seed ^ 0x51ab0a7) >>> 0);
    /** Nearest point on the river's centreline, with the unit normal pointing toward (tx,tz). */
    const onRiver = (tx, tz) => {
      let best = null;
      for (let i = 0; i < river.pts.length - 1; i++) {
        const [ax, az] = river.pts[i], [bx, bz] = river.pts[i + 1];
        const s = segDist(tx, tz, ax, az, bx, bz);
        if (!best || s.d < best.d) {
          const l = Math.hypot(bx - ax, bz - az) || 1, ux = (bx - ax) / l, uz = (bz - az) / l;
          const cx = ax + (bx - ax) * s.t, cz = az + (bz - az) * s.t;
          let nx = -uz, nz = ux;
          if ((tx - cx) * nx + (tz - cz) * nz < 0) { nx = -nx; nz = -nz; }
          best = { d: s.d, x: cx, z: cz, nx, nz, ux, uz };
        }
      }
      return best;
    };
    /** Walk out from the channel to the bank on the normal's side. */
    const bankFrom = (c) => {
      let k = 0;
      while (k < 400 && terrain.exact(c.x + c.nx * k, c.z + c.nz * k) < 1.0) k += 2;
      if (k >= 400) return null;
      // Mooring: back toward the channel until it's deep enough to float.
      let w = k;
      while (w > 0 && Math.max(terrain.exact(c.x + c.nx * w, c.z + c.nz * w), terrain.height(c.x + c.nx * w, c.z + c.nz * w)) > RIVER.rules.minDepth - 0.5) w -= 0.5;
      return { bx: c.x + c.nx * k, bz: c.z + c.nz * k, wx: c.x + c.nx * w, wz: c.z + c.nz * w };
    };
    const addDock = (name, c, extra) => {
      const b = bankFrom(c);
      if (!b || Math.abs(b.bx) > half - 60 || Math.abs(b.bz) > half - 60) return null;
      const px = b.bx + c.nx * 5, pz = b.bz + c.nz * 5;   // the landing post, on dry ground
      // Steps down the bank from beside the post, and a pier a boat at the mooring lies along.
      const len = Math.hypot(b.wx - px, b.wz - pz);
      pierAndSteps(px, pz, (b.wx - px) / len, (b.wz - pz) / len, { side: RIVER.pier.beside, atLeast: len + 1.5 });
      reserve({ minX: Math.min(px, b.wx) - 6, minZ: Math.min(pz, b.wz) - 6, maxX: Math.max(px, b.wx) + 6, maxZ: Math.max(pz, b.wz) + 6 });
      const d = { id: docks.length, name, x: px, z: pz, wx: b.wx, wz: b.wz, nx: c.nx, nz: c.nz, ...extra };
      docks.push(d);
      return d;
    };
    // A town's landing is at its real public boat ramp where there is one near enough.
    const ramps = (real.infrastructure?.places || []).filter((q) => q[2] === 'landing').map(([lat, lon, , name]) => ({ ...project(lat, lon, size), name }))
      .concat(real.infrastructure ? EXTRA.landings.map((l) => ({ ...project(l.lat, l.lon, size), name: l.real, own: l.name })) : []);
    const usedRamps = new Set();
    for (const t of towns) {
      const ramp = ramps.filter((q) => Math.hypot(q.x - t.x, q.z - t.z) < RIVER.docks.maxFromTown).sort((a, b) => Math.hypot(a.x - t.x, a.z - t.z) - Math.hypot(b.x - t.x, b.z - t.z))[0];
      const c = onRiver(ramp ? ramp.x : t.x, ramp ? ramp.z : t.z);
      if (ramp) usedRamps.add(ramp);
      if (ramp || c.d < RIVER.docks.maxFromTown) addDock(`${t.name} Landing`, c, { townId: t.id, ...(ramp ? { real: ramp.name } : {}) });
    }
    // Swamp camps: out in the floodplain, away from towns and roads.
    const C = RIVER.camps;
    const cands = [];
    for (let i = 0; i < river.pts.length - 1; i++) {
      const [ax, az] = river.pts[i], [bx, bz] = river.pts[i + 1];
      const l = Math.hypot(bx - ax, bz - az);
      for (let s = 0; s < l; s += 250) cands.push([ax + (bx - ax) * s / l, az + (bz - az) * s / l]);
    }
    for (let i = cands.length - 1; i > 0; i--) { const j = Math.floor(rr() * (i + 1)); [cands[i], cands[j]] = [cands[j], cands[i]]; }
    const roadAway = (x, z, r) => roads.every((s) => segDist(x, z, s.x1, s.z1, s.x2, s.z2).d - s.width / 2 > r);
    for (const [x, z] of cands) {
      if (camps.length >= C.count) break;
      if (Math.abs(x) > half - 1500 || Math.abs(z) > half - 1500) continue;
      if (towns.some((t) => Math.hypot(t.x - x, t.z - z) < C.minFromTown)) continue;
      if (docks.some((d) => Math.hypot(d.x - x, d.z - z) < C.minApart * 0.7) || camps.some((c) => Math.hypot(c.x - x, c.z - z) < C.minApart)) continue;
      const side = rr() < 0.5 ? 1 : -1;
      const c0 = onRiver(x, z);
      const c = { ...c0, nx: c0.nx * side, nz: c0.nz * side };
      const b = bankFrom(c);
      if (!b) continue;
      const cx = b.bx + c.nx * 30, cz = b.bz + c.nz * 30;
      if (terrain.biome(cx, cz).sea < 0.5 || !roadAway(cx, cz, C.minFromRoad)) continue;
      // Room for the shacks along the bank.
      const spots = [-24, 0, 24].map((o) => [cx + c.ux * o + c.nx * 12, cz + c.uz * o + c.nz * 12]);
      if (!spots.every(([sx, sz]) => freeRect(sx - 12, sz - 12, sx + 12, sz + 22, 2) && !solidAt(sx - 12, sz - 12, sx + 12, sz + 22) && terrain.exact(sx, sz) > 1 && span4(sx, sz, 7, terrain.exact).hi - span4(sx, sz, 7, terrain.exact).lo < 3)) continue;
      const id = camps.length, name = `${C.names[id % C.names.length]} camp`;
      const dock = addDock(`${C.names[id % C.names.length]} Landing`, c, { campId: id });
      if (!dock) continue;
      const shackIds = spots.slice(0, C.shacks).map(([sx, sz]) => addHome('shack', sx, sz, null, { campId: id }));
      camps.push({ id, name, x: cx, z: cz, dockId: dock.id, shacks: shackIds, radius: C.areaRadius ?? 45, safe: { x: dock.x, z: dock.z, r: C.safeRadius } });   // (no fighting at the landing only: see river.json)
      reserve({ minX: cx - 8, minZ: cz - 8, maxX: cx + 8, maxZ: cz + 8 });
    }
    // Real public ramps that aren't a town's landing get one of their own (added last, so the
    // other landings keep their numbers).
    for (const r of ramps) if (r.own && !usedRamps.has(r)) addDock(r.own, onRiver(r.x, r.z), { real: r.name });
  }
  // Landing zones, named after the nearest town.
  const lzGrid = Math.max(2, Math.round(size / 6000));
  for (let i = 0; i < lzGrid; i++) {
    for (let j = 0; j < lzGrid; j++) {
      for (let tries = 0; tries < 60; tries++) {
        const x = -half + (i + 0.2 + rand() * 0.6) * (size / lzGrid), z = -half + (j + 0.2 + rand() * 0.6) * (size / lzGrid);
        const g = span4(x, z, 6, terrain.exact);
        if (inTown(x, z, 40) || g.lo < 1.5 || g.hi - g.lo > 4) continue;
        const near = towns.reduce((a, t) => (!a || Math.hypot(t.x - x, t.z - z) < Math.hypot(a.x - x, a.z - z) ? t : a), null);
        landingZones.push({ id: landingZones.length, name: `LZ ${String.fromCharCode(65 + landingZones.length)} (${near ? near.name : 'wilds'})`, x, z });
        reserve({ minX: x - 12, minZ: z - 12, maxX: x + 12, maxZ: z + 12 });
        break;
      }
    }
  }
  box(-half - 2, -half - 2, half + 2, -half, 300, 'border', { y0: -50 });
  box(-half - 2, half, half + 2, half + 2, 300, 'border', { y0: -50 });
  box(-half - 2, -half, -half, half, 300, 'border', { y0: -50 });
  box(half, -half, half + 2, half, 300, 'border', { y0: -50 });

  // ---- real infrastructure (tools/import_real_world.py): cell and radio towers, water towers, tanks,
  // substations, power lines on their real steel towers and wooden poles, the solar farm and the
  // railways. Built last, and never on top of anything already standing.
  const infra = real.infrastructure || null;
  const powerLines = [], rails = [];
  const railGrid = new SpatialGrid(half + 4, 64);
  const lookouts = [];   // fire lookout towers placed (for their names on the map)
  if (infra) {
    const P = (ll) => project(ll[0], ll[1], size);
    const onMap = (x, z, m = 30) => Math.abs(x) < half - m && Math.abs(z) < half - m;
    const lowest = (x, z, r) => Math.min(terrain.exact(x - r, z - r), terrain.exact(x + r, z - r), terrain.exact(x - r, z + r), terrain.exact(x + r, z + r), terrain.exact(x, z));
    const open = (x, z, r) => onMap(x, z) && !solidAt(x - r, z - r, x + r, z + r) && lowest(x, z, r) > 0.4;
    const obox = (cx, cz, hw, hd, ang, h, y0, type) => { const b = orientedBox(cx, cz, hw, hd, ang, { id: boxes.length, h, y0, type }); boxes.push(b); grid.insert(b); return b; };
    /** A steel lattice tower: tapering sections, a platform, a red light on top. */
    const lattice = (x, z, base, height, light = true) => {
      const y = lowest(x, z, base / 2) - 0.3, n = 6, sh = height / n;
      for (let k = 0; k < n; k++) { const w = base * (1 - k / (n + 1.5)) / 2; box(x - w, z - w, x + w, z + w, sh + 0.05, 'tower', { y0: y + k * sh }); }
      if (light) box(x - 0.35, z - 0.35, x + 0.35, z + 0.35, 0.7, 'beacon', { y0: y + height });
      return y;
    };
    for (const [lat, lon, kind] of infra.towers || []) {
      const { x, z } = P([lat, lon]);
      if (!open(x, z, 7)) continue;
      const height = kind === 'radio' ? 95 : 55, y = lattice(x, z, kind === 'radio' ? 4.5 : 3.2, height);
      box(x - 2.4, z - 2.4, x + 2.4, z + 2.4, 0.5, 'tower', { y0: y + height - 4 });   // the antenna platform
      box(x + 2.45, z - 0.35, x + 2.7, z + 0.35, height - 3.35, 'ladder', { y0: y, ladderTop: y + height - 3.5, ladderIn: [-1, 0] });   // and the ladder up to it
      // The fenced yard and the equipment shed at its foot.
      for (const [a, b, c, d] of [[-7, -7, 7, -6.9], [-7, 6.9, 7, 7], [-7, -7, -6.9, 7], [6.9, -7, 7, 2]]) box(x + a, z + b, x + c, z + d, 2.4, 'fence', { y0: lowest(x, z, 7) - 0.2 });
      box(x + 3, z + 3, x + 6, z + 6, 2.8, 'equipment', { y0: lowest(x + 4.5, z + 4.5, 1.5) - 0.2 });
    }
    for (const ll of infra.waterTowers || []) {
      const { x, z } = P(ll);
      if (!open(x, z, 6)) continue;
      const y = lowest(x, z, 4) - 0.3;
      for (const [a, b] of [[-3.2, -3.2], [3.2, -3.2], [-3.2, 3.2], [3.2, 3.2]]) box(x + a - 0.3, z + b - 0.3, x + a + 0.3, z + b + 0.3, 31, 'tower', { y0: y });
      box(x - 0.4, z - 0.4, x + 0.4, z + 0.4, 31, 'tower', { y0: y });
      box(x - 5, z - 5, x + 5, z + 5, 8, 'tank', { y0: y + 30 });
      box(x + 5.05, z - 0.35, x + 5.3, z + 0.35, 38.15, 'ladder', { y0: y, ladderTop: y + 38, ladderIn: [-1, 0] });   // up the side to the top of the tank
    }
    // Fire lookout towers (shared/data/real-extra.json): a 100 ft steel tower on four legs, a cab platform
    // with a railing and a roof over it, and a ladder up the east side. On the nearest open ground.
    for (const ft of EXTRA.fireTowers || []) {
      let { x, z } = P([ft.lat, ft.lon]), ok = open(x, z, 5);
      for (let k = 1; k <= 40 && !ok; k++) { const a = k * 2.4, d = 12 * Math.ceil(k / 6); if (open(x + Math.cos(a) * d, z + Math.sin(a) * d, 5)) { x += Math.cos(a) * d; z += Math.sin(a) * d; ok = true; } }
      if (!ok) continue;
      const H = ft.heightM || 30, y = lowest(x, z, 3) - 0.3, top = y + H;
      for (const [a, b] of [[-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5]]) box(x + a - 0.15, z + b - 0.15, x + a + 0.15, z + b + 0.15, H, 'tower', { y0: y });
      for (let k = 1; k < 5; k++) box(x - 1.55, z - 1.55, x + 1.55, z + 1.55, 0.12, 'tower', { y0: y + k * H / 5 - 0.06, brace: 1 });   // bracing rings (thin, not floors)
      box(x - 1.75, z - 1.75, x + 1.75, z + 1.75, 0.3, 'tower', { y0: top });   // the cab floor
      // The railing round it, open on the east where the ladder comes up.
      for (const [a, b, c, d] of [[-1.75, -1.75, 1.75, -1.65], [-1.75, 1.65, 1.75, 1.75], [-1.75, -1.65, -1.65, 1.65], [1.65, -1.75, 1.75, -0.45], [1.65, 0.45, 1.75, 1.75]]) box(x + a, z + b, x + c, z + d, 1.1, 'fence', { y0: top + 0.3 });
      box(x - 1.9, z - 1.9, x + 1.9, z + 1.9, 0.2, 'canopy', { y0: top + 2.6 });   // the cab roof
      box(x + 1.8, z - 0.35, x + 2.05, z + 0.35, H + 0.45, 'ladder', { y0: y, ladderTop: top + 0.3, ladderIn: [-1, 0] });
      lookouts.push({ name: ft.name, x, z });
    }
    for (const [lat, lon, dm] of infra.tanks || []) {
      const { x, z } = P([lat, lon]), r = dm / 2;
      if (open(x, z, r + 1)) box(x - r, z - r, x + r, z + r, 9, 'tank', { y0: lowest(x, z, r) - 0.3 });
    }
    for (const [lat, lon, w, d, angDeg] of infra.substations || []) {
      const { x, z } = P([lat, lon]), ang = angDeg * Math.PI / 180, ca = Math.cos(ang), sa = Math.sin(ang);
      const ex = (Math.abs(ca) * w + Math.abs(sa) * d) / 2, ez = (Math.abs(sa) * w + Math.abs(ca) * d) / 2;
      if (!onMap(x, z, 40) || solidAt(x - ex, z - ez, x + ex, z + ez) || lowest(x, z, Math.max(ex, ez)) < 0.4) continue;
      const y = lowest(x, z, Math.max(ex, ez)) - 0.2, W = (lx, lz) => [x + lx * ca - lz * sa, z + lx * sa + lz * ca];
      for (const [lx, lz, hw, hd] of [[0, -d / 2, w / 2, 0.08], [0, d / 2, w / 2, 0.08], [-w / 2, 0, 0.08, d / 2], [w / 2, -d / 4, 0.08, d / 4]]) { const [cx, cz] = W(lx, lz); obox(cx, cz, hw, hd, ang, 2.6, y, 'fence'); }
      let n = 0;
      for (let lx = -w / 2 + 6; lx < w / 2 - 4 && n < 24; lx += 9) for (let lz = -d / 2 + 6; lz < d / 2 - 4 && n < 24; lz += 8, n++) {
        const [cx, cz] = W(lx, lz);
        obox(cx, cz, 1.6, 1.2, ang, 3.2, y, 'equipment');
        obox(cx, cz, 0.15, 0.15, ang, 7, y, 'tower');   // a bus-bar post above it
      }
    }
    // Power lines: a support at every real tower and pole (and in between where the data skips some),
    // with the line's direction for its cross-arm. Wires are drawn by the client between them.
    for (const run of infra.powerLines || []) {
      const pts = run.map((q) => ({ ...P(q), kind: q[2] }));
      const line = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[i + 1];
        line.push(a);
        if (!b) break;
        const len = Math.hypot(b.x - a.x, b.z - a.z), gap = a.kind === 'pylon' && b.kind === 'pylon' ? 240 : 70, extra = Math.floor(len / gap);
        for (let k = 1; k <= extra && len > gap * 1.4; k++) line.push({ x: a.x + (b.x - a.x) * k / (extra + 1), z: a.z + (b.z - a.z) * k / (extra + 1), kind: a.kind === 'pylon' || b.kind === 'pylon' ? 'pylon' : 'pole' });
      }
      const sup = [];
      for (let i = 0; i < line.length; i++) {
        const q = line[i], prev = line[Math.max(0, i - 1)], next = line[Math.min(line.length - 1, i + 1)];
        const ang = Math.atan2(next.z - prev.z, next.x - prev.x) + Math.PI / 2;   // the cross-arm runs across the line
        const pylon = q.kind === 'pylon', top = pylon ? 26 : 10.5;
        let y = terrain.exact(q.x, q.z);
        if (onMap(q.x, q.z, 5) && y > 0.4 && !solidAt(q.x - 1.5, q.z - 1.5, q.x + 1.5, q.z + 1.5)) {
          if (pylon) y = lattice(q.x, q.z, 2.4, top, false);
          else { y -= 0.4; box(q.x - 0.17, q.z - 0.17, q.x + 0.17, q.z + 0.17, top + 0.4, 'pole', { y0: y }); }
          obox(q.x, q.z, pylon ? 6 : 1.3, 0.2, ang, 0.35, y + top - 1, pylon ? 'tower' : 'pole');
        }
        sup.push({ x: q.x, z: q.z, y: y + top - 0.8, ang, pylon });
      }
      if (sup.length > 1) powerLines.push(sup);
    }
    // The solar farm: rows of panel tables running east-west, 7 m apart.
    for (const ring of infra.solar || []) {
      const poly = ring.map((q) => { const p = P(q); return [p.x, p.z]; });
      const xs = poly.map((p) => p[0]), zs = poly.map((p) => p[1]);
      const inPoly = (x, z) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
      for (let z = Math.min(...zs) + 6; z < Math.max(...zs) - 6; z += 7) for (let x = Math.min(...xs) + 4; x < Math.max(...xs) - 30; x += 32) {
        if (!inPoly(x, z) || !inPoly(x + 28, z) || !onMap(x + 14, z, 20)) continue;
        const g0 = terrain.exact(x, z), g1 = terrain.exact(x + 28, z);
        if (Math.min(g0, g1) < 0.4 || Math.abs(g1 - g0) > 2.5 || solidAt(x, z - 2, x + 28, z + 2)) continue;
        box(x, z - 1.9, x + 28, z + 1.9, 0.3, 'solar', { y0: Math.max(g0, g1) + 1.1 });
        box(x + 13.8, z - 0.15, x + 14.2, z + 0.15, Math.max(g0, g1) + 1.1 - Math.min(g0, g1) + 0.3, 'tower', { y0: Math.min(g0, g1) - 0.3 });   // the post it stands on
      }
    }
    // Railways: drawn by the client; kept clear of trees.
    for (const r of infra.rail || []) {
      const pts = r.pts.map((q) => { const p = P(q); return [p.x, p.z]; });
      rails.push({ name: r.name || null, narrow: !!r.narrow, pts });
      for (let i = 0; i < pts.length - 1; i++) {
        const [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
        railGrid.insert({ minX: Math.min(x1, x2) - 4, minZ: Math.min(z1, z2) - 4, maxX: Math.max(x1, x2) + 4, maxZ: Math.max(z1, z2) + 4, x1, z1, x2, z2 });
      }
    }
  }
  // Airstrips (hand-placed, shared/data/real-extra.json): a mown grass runway with edge markers,
  // an open-fronted hangar with a light plane in it, and a windsock.
  const airstrips = [];
  if (infra) for (const a of EXTRA.airstrips) {
    const S = project(a.south[0], a.south[1], size), N = project(a.north[0], a.north[1], size);
    const len = Math.hypot(N.x - S.x, N.z - S.z), ux = (N.x - S.x) / len, uz = (N.z - S.z) / len, ex = -uz, ez = ux;   // (ex, ez): across the strip
    const ang = Math.atan2(uz, ux), w = a.width;
    airstrips.push({ name: a.name, x1: S.x, z1: S.z, x2: N.x, z2: N.z, width: w });
    for (let d = 0; d <= len; d += 50) for (const side of [-1, 1]) {   // white edge markers
      const x = S.x + ux * d + ex * side * (w / 2 + 1), z = S.z + uz * d + ez * side * (w / 2 + 1);
      box(x - 0.35, z - 0.35, x + 0.35, z + 0.35, 0.7, 'marker', { y0: terrain.exact(x, z) - 0.3 });
    }
    // The hangar: beside the north end, its open side facing the runway.
    const hx = N.x - ux * 70 + ex * (w / 2 + 26), hz = N.z - uz * 70 + ez * (w / 2 + 26), hw = 12, hd = 10, H = 6.5;
    const hy = Math.min(terrain.exact(hx - hw, hz - hw), terrain.exact(hx + hw, hz + hw), terrain.exact(hx - hw, hz + hw), terrain.exact(hx + hw, hz - hw)) - 0.4;
    const L = (lx, lz) => [hx + ux * lx + ex * lz, hz + uz * lx + ez * lz];   // lx along the strip, lz away from it
    const wall = (lx, lz, a2, b2, hh, yy, type) => { const [cx, cz] = L(lx, lz); const b = orientedBox(cx, cz, a2, b2, ang, { id: boxes.length, h: hh, y0: yy, type }); boxes.push(b); grid.insert(b); };
    if (!solidAt(hx - 16, hz - 16, hx + 16, hz + 16)) {
    wall(0, hd, hw, 0.2, H + 0.4, hy, 'hangar');            // back wall
    wall(-hw, 0, 0.2, hd, H + 0.4, hy, 'hangar');            // ends
    wall(hw, 0, 0.2, hd, H + 0.4, hy, 'hangar');
    wall(0, 0, hw + 0.3, hd + 0.3, 0.3, hy + H + 0.4, 'hangar');   // roof
    // A high-wing light plane parked inside, nose out.
    const py = hy + 0.4;
    wall(0, 1, 0.65, 3.8, 1.4, py + 0.5, 'plane');           // fuselage
    wall(0, 0.2, 5.4, 0.8, 0.15, py + 1.95, 'plane');        // wing
    wall(0, 4.4, 1.6, 0.4, 0.12, py + 1.2, 'plane');         // tailplane
    wall(0, 4.5, 0.08, 0.5, 1.3, py + 1.3, 'plane');         // fin
    }
    reserve({ minX: hx - 18, minZ: hz - 18, maxX: hx + 18, maxZ: hz + 18 });
    // The windsock, by the south end.
    const wx = S.x + ux * 30 - ex * (w / 2 + 12), wz = S.z + uz * 30 - ez * (w / 2 + 12), wy = terrain.exact(wx, wz) - 0.3;
    box(wx - 0.08, wz - 0.08, wx + 0.08, wz + 0.08, 6.5, 'pole', { y0: wy });
    box(wx - 0.3, wz - 1.6, wx + 0.3, wz, 0.6, 'windsock', { y0: wy + 5.6 });
  }
  // Shops in real buildings (hand-placed, shared/data/real-extra.json): the building takes the shop's
  // name; the keeper stands inside the front door and a sign hangs over it.
  const shops = [];
  if (infra) for (const sh of EXTRA.shops || []) {
    const { x, z } = project(sh.lat, sh.lon, size);
    const b = buildings.filter((q) => q.real && q.doors?.length && q.shop !== 'contact').sort((a, c) => Math.hypot(a.cx - x, a.cz - z) - Math.hypot(c.cx - x, c.cz - z))[0];
    if (!b || Math.hypot(b.cx - x, b.cz - z) > 40) continue;
    b.name = sh.name; b.shop = sh.kind;
    const door = frontDoor(b);
    // The counter between the door and the keeper, and a gun rack behind him. (They stand on the room's
    // floor: a real building's is its pad, a step above the foot of its walls.)
    const ox = door.out[0], oz = door.out[1], ang = Math.atan2(oz, ox) + Math.PI / 2, fy = b.pad ?? b.floor + 0.3;
    const at = (d, side = 0) => [door.x - ox * d - oz * side, door.z - oz * d + ox * side];
    { const [cx, cz] = at(2.2); const c = orientedBox(cx, cz, 1.6, 0.35, ang, { id: boxes.length, h: 1.0, y0: fy, type: 'counter' }); boxes.push(c); grid.insert(c); }
    { const [cx, cz] = at(5.2); const r = orientedBox(cx, cz, 1.8, 0.15, ang, { id: boxes.length, h: 2.0, y0: fy, type: 'rack' }); boxes.push(r); grid.insert(r); }
    shops.push({ id: shops.length, kind: sh.kind, name: sh.name, building: buildings.indexOf(b), x: b.cx, z: b.cz,
      keeper: { x: door.x - door.out[0] * 3.2, z: door.z - door.out[1] * 3.2, yaw: Math.atan2(door.out[0], door.out[1]) },
      door: { x: door.x, z: door.z, out: door.out, y: b.floor } });
  }
  const nearStrip = (x, z) => airstrips.some((a) => segDist(x, z, a.x1, a.z1, a.x2, a.z2).d < a.width / 2 + 10);
  const nearRail = (x, z, r) => railGrid.near(x, z, r).some((s) => segDist(x, z, s.x1, s.z1, s.x2, s.z2).d < r) || nearStrip(x, z);

  const free = (p, r = 1.0) => { const gh = terrain.exact(p.x, p.z); return gh > 0.3 && !grid.near(p.x, p.z, r + 1, [], true).some((b) => circleOverlapsBox(p.x, p.z, r, b) && b.type !== 'caveroof' && b.type !== 'canopy' && !(b.y0 > gh + 2)); };
  for (const p of [...landingZones, ...campSites]) for (let k = 0; k < 10 && !free(p, 3); k++) { p.x += 7; p.z += 3; }
  const spawns = lootSpawns.filter((p) => free(p));
  // Loot spots and camps are kept clear of the lazy trees too.
  for (const p of [...spawns, ...campSites]) reserve({ minX: p.x - 1.5, minZ: p.z - 1.5, maxX: p.x + 1.5, maxZ: p.z + 1.5 });

  // Front porch railings and posts, matching client/chunkgeo.js pushHouseDetail: two corner posts, a
  // rail down each side, and a rail across the front that stops short of the steps. Type 'rail' so the
  // chunk builder leaves them to that drawing (as it does a bridge's rails). The opening in the middle
  // of the front (u ± 0.7) and the doorway stay clear. Placed before yards so chairs and pots keep off them.
  for (const r of buildings) {
    if (r.type !== 'home' || !r.doors?.length || !r.rects) continue;
    const floor = r.floor ?? 0, fy = r.pad ?? floor, wallTop = r.top - (r.roof ? 0 : 0.3), wallH = wallTop - floor;
    if (wallH < 2.2) continue;
    const ang = r.ang || 0, ca = Math.cos(ang), sa = Math.sin(ang), ox = r.cx, oz = r.cz;
    const L = (x, z) => { const dx = x - ox, dz = z - oz; return [dx * ca + dz * sa, -dx * sa + dz * ca]; };
    const W = (lx, lz) => [ox + lx * ca - lz * sa, oz + lx * sa + lz * ca];
    const runs = wallRuns(r.rects);
    const front = r.doors[0];
    const [lx, lz] = L(front.x, front.z);
    const run = runs.find((q) => (q.nz ? Math.abs(lz - q.at) < 0.5 : Math.abs(lx - q.at) < 0.5));
    if (!run) continue;
    const u = run.nz ? lx : lz, pw = Math.min(run.len - 0.4, 4.2), py = Math.max(fy + 2.15, (front.top ?? 0) + 0.35), dep = 2.1, pu = pw / 2 - 0.12;
    const thick = 0.08, railH = 1.08;
    const put = (lcx, lcz, hw, hd, y0, h) => {
      const [wx, wz] = W(lcx, lcz);
      const b = orientedBox(wx, wz, hw, hd, ang, { id: boxes.length, h, y0, type: 'rail', bldg: r.bldg, porch: 1 });
      boxes.push(b); grid.insert(b);
    };
    const at = (uu, out) => (run.nz ? [uu, run.at + run.nz * out] : [run.at + run.nx * out, uu]);
    for (const s of [-1, 1]) {
      const [px, pz] = at(u + s * pu, dep - 0.09);
      put(px, pz, 0.09, 0.09, fy, py - fy);   // corner post
      const o0 = 0.1, o1 = dep - 0.09, oc = (o0 + o1) / 2, oh = (o1 - o0) / 2;
      const [sx, sz] = at(u + s * pu, oc);
      if (run.nz) put(sx, sz, thick, oh, fy, railH); else put(sx, sz, oh, thick, fy, railH);   // side rail
      if (pu > 0.72) {
        const inner = 0.7, ac = u + s * (pu + inner) / 2, ah = (pu - inner) / 2;
        const [fx, fz] = at(ac, dep - 0.09);
        if (run.nz) put(fx, fz, ah, thick, fy, railH); else put(fx, fz, thick, ah, fy, railH);   // front rail, clear of the steps
      }
    }
  }

  /**
   * Yards: what stands outside the county's real buildings, by the kind of place each is and the state
   * it is in (shared/bldg.js condOf: the same wear its rooms and its paint show). Chairs and plant pots
   * by a kept house's front door; its air conditioner, its bins, a gas tank or a stack of firewood round
   * the sides; a bin, a paper box, an ice chest or a bench out front of a shop and a dumpster behind it;
   * a trough and barrels at a barn; pallets and drums at a warehouse; dumped junk at a derelict place.
   * All of it solid (cover to fight from, and nothing a player walks through), each piece against a wall,
   * clear of every doorway and ladder, on level dry ground, off the roads and off the loot.
   * Drawn by client/exterior.js pushYard. Sizes: along the wall, out from it, high.
   */
  const YARD = { chair: [0.62, 0.62, 0.92], pot: [0.46, 0.46, 0.8], acunit: [0.9, 0.85, 0.95], cans: [1.3, 0.62, 1.0], tank: [1.7, 0.8, 1.05], woodpile: [1.9, 0.55, 1.05], junk: [1.7, 0.85, 0.85],
    bin: [0.56, 0.56, 0.95], paperbox: [0.5, 0.46, 1.05], icebox: [1.6, 0.8, 1.7], bench: [1.6, 0.55, 0.85], dumpster: [1.9, 1.15, 1.35], pallets: [1.2, 1.0, 0.9], planter: [1.0, 1.0, 0.95],
    barrel: [0.64, 0.64, 0.92], trough: [1.9, 0.66, 0.62], drums: [1.32, 0.66, 0.92] };
  // What each kind of place may have, and how likely kept up, worn, derelict: by its front door, and round its other walls.
  const YARD_FOR = {
    home: { door: [['chair', 0.8, 0.45, 0], ['pot', 0.7, 0.3, 0], ['chair', 0.4, 0.1, 0], ['pot', 0.4, 0, 0], ['junk', 0, 0.08, 0.5]],
      wall: [['acunit', 0.7, 0.6, 0.35], ['cans', 0.8, 0.7, 0.3], ['tank', 0.3, 0.3, 0.2], ['woodpile', 0.15, 0.2, 0.12], ['junk', 0, 0.12, 0.45]] },
    building: { door: [['bin', 0.85, 0.7, 0.3], ['paperbox', 0.5, 0.3, 0.15], ['icebox', 0.35, 0.2, 0.08], ['bench', 0.45, 0.25, 0]],
      wall: [['dumpster', 0.6, 0.6, 0.45], ['acunit', 0.5, 0.4, 0.2], ['pallets', 0.4, 0.5, 0.35], ['junk', 0, 0.15, 0.5]] },
    civic: { door: [['bench', 0.8, 0.6, 0.2], ['planter', 0.7, 0.4, 0.1], ['bin', 0.7, 0.5, 0.2], ['planter', 0.5, 0.2, 0]],
      wall: [['dumpster', 0.5, 0.5, 0.4], ['acunit', 0.7, 0.6, 0.3]] },
    barn: { door: [['barrel', 0.6, 0.6, 0.4], ['barrel', 0.3, 0.3, 0.2]],
      wall: [['trough', 0.6, 0.5, 0.35], ['woodpile', 0.45, 0.4, 0.3], ['pallets', 0.35, 0.35, 0.3], ['junk', 0.05, 0.15, 0.4]] },
    warehouse: { door: [['drums', 0.5, 0.5, 0.4]],
      wall: [['pallets', 0.8, 0.7, 0.5], ['dumpster', 0.6, 0.6, 0.5], ['pallets', 0.6, 0.5, 0.3], ['drums', 0.5, 0.5, 0.4], ['junk', 0, 0.1, 0.4]] },
  };
  if (real.yards !== false && buildings.some((r) => r.real)) {
    const lootAt = new Map(), cellOf = (cx, cz) => (cx + 8192) * 16384 + cz + 8192;
    for (const p of spawns) { const k = cellOf(Math.floor(p.x / 4), Math.floor(p.z / 4)); if (!lootAt.has(k)) lootAt.set(k, []); lootAt.get(k).push(p); }
    const nearLoot = (x, z, rr) => {
      const cx = Math.floor(x / 4), cz = Math.floor(z / 4);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const l = lootAt.get(cellOf(cx + i, cz + j)); if (l && l.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < rr * rr)) return true; }
      return false;
    };
    for (const r of buildings) {
      const kit = r.real && r.rects && r.doors?.length ? YARD_FOR[r.type] : null;
      if (!kit) continue;
      // (its own random numbers, from its own number: a change to one building never reshuffles another's yard)
      const cond = condOf(r), rnd = mulberry32((Math.imul((r.look ?? r.bldg) | 0, 668265263) ^ seed ^ 0x9e3779b9) >>> 0);
      const ca = Math.cos(r.ang), sa = Math.sin(r.ang);
      const W = (lx, lz) => [r.cx + lx * ca - lz * sa, r.cz + lx * sa + lz * ca];
      const L = (x, z) => { const dx = x - r.cx, dz = z - r.cz; return [dx * ca + dz * sa, -dx * sa + dz * ca]; };
      const runs = wallRuns(r.rects), doorsL = r.doors.map((d) => L(d.x, d.z));
      // The way out of each doorway, in the building's frame: nothing stands in it.
      const ways = r.doors.map((d, i) => { const ox = d.out[0] * ca + d.out[1] * sa, oz = -d.out[0] * sa + d.out[1] * ca; return [doorsL[i][0], doorsL[i][1], ox, oz]; });
      const placed = [];
      /** Stand one against the wall `q`, its middle `u` along it: false if it can't go there. */
      const stand = (kind, q, u) => {
        const [Lk, Dk, Hk] = YARD[kind], o0 = 0.06, o1 = o0 + Dk;
        if (u - Lk / 2 < q.a + 0.15 || u + Lk / 2 > q.b - 0.15) return false;
        const x0 = q.nz ? u - Lk / 2 : q.at + (q.nx > 0 ? o0 : -o1), x1 = q.nz ? u + Lk / 2 : q.at + (q.nx > 0 ? o1 : -o0);
        const z0 = q.nz ? q.at + (q.nz > 0 ? o0 : -o1) : u - Lk / 2, z1 = q.nz ? q.at + (q.nz > 0 ? o1 : -o0) : u + Lk / 2;
        if (r.rects.some(([a, b, c, d]) => x0 < c && x1 > a && z0 < d && z1 > b)) return false;                                  // into another wing of the building
        if (placed.some(([a, b, c, d]) => x0 < c + 0.25 && x1 > a - 0.25 && z0 < d + 0.25 && z1 > b - 0.25)) return false;       // on what's already out here
        const side = Lk <= 0.7 ? 1.25 : 2.1;   // (small things may stand close beside a door; big ones keep back from it)
        for (const [dx, dz, ox, oz] of ways) {
          const ax = Math.abs(oz) * side + Math.abs(ox) * 2.25, az = Math.abs(ox) * side + Math.abs(oz) * 2.25, mx = dx + ox * 1.75, mz = dz + oz * 1.75;   // from 0.5 m inside to 4 m out
          if (x0 < mx + ax && x1 > mx - ax && z0 < mz + az && z1 > mz - az) return false;
        }
        const [wx, wz] = W((x0 + x1) / 2, (z0 + z1) / 2), cs = [W(x0, z0), W(x1, z0), W(x0, z1), W(x1, z1)];
        // (the ground as it's drawn, not the smooth lie of the land: by a house that stands over lower ground on this side, that's well below its floor)
        const gc = terrain.drawnOnce(wx, wz), hs = cs.map(([x, z]) => terrain.drawnOnce(x, z)), lo = Math.min(gc, ...hs), hi = Math.max(gc, ...hs);
        if (hi - lo > 0.3 || Math.abs(gc - r.pad) > 0.5 || lo < 0.5) return false;                                               // level ground at the building's own level, and dry
        if (roadDist(wx, wz, 16) < 1.5 + Math.max(Lk, Dk) / 2 || nearRail(wx, wz, 4) || nearLoot(wx, wz, 1.4)) return false;
        const bx0 = Math.min(...cs.map((c) => c[0])), bx1 = Math.max(...cs.map((c) => c[0])), bz0 = Math.min(...cs.map((c) => c[1])), bz1 = Math.max(...cs.map((c) => c[1]));
        if (!inBounds(bx0, bz0, bx1, bz1)) return false;
        for (const b of grid.rect(bx0 - 1.1, bz0 - 1.1, bx1 + 1.1, bz1 + 1.1, [], true)) {
          if ((b.shell || b.type === 'furn') && b.bldg === r.bldg) continue;   // its own walls (it stands against one) and what's indoors
          if (b.type === 'canopy' || b.type === 'caveroof') continue;
          const m = b.type === 'ladder' ? 1.1 : 0.3;                            // (room to get on a ladder)
          if (bx0 < b.maxX + m && bx1 > b.minX - m && bz0 < b.maxZ + m && bz1 > b.minZ - m) return false;
        }
        const b = orientedBox(wx, wz, q.nz ? Lk / 2 : Dk / 2, q.nz ? Dk / 2 : Lk / 2, r.ang, { id: boxes.length, h: Hk + gc - lo + 0.25, y0: lo - 0.25, type: 'yard', furn: kind, bldg: r.bldg,
          fr: [+(q.nx * ca - q.nz * sa).toFixed(4), +(q.nx * sa + q.nz * ca).toFixed(4)], fl: Lk, fd: Dk, gy: +gc.toFixed(2), fs: Math.floor(rnd() * 1e6), cd: cond });
        boxes.push(b); grid.insert(b); placed.push([x0, z0, x1, z1]);
        return true;
      };
      // By the front door (its first doorway): a side each, then further along the wall.
      const q0 = runs.find((q) => (q.nz ? Math.abs(doorsL[0][1] - q.at) < 0.5 && doorsL[0][0] > q.a && doorsL[0][0] < q.b : Math.abs(doorsL[0][0] - q.at) < 0.5 && doorsL[0][1] > q.a && doorsL[0][1] < q.b));
      let n = rnd() < 0.5 ? 0 : 1;
      for (const [kind, ...chance] of kit.door) {
        if (rnd() >= chance[cond] || !q0) continue;
        const Lk = YARD[kind][0], du = q0.nz ? doorsL[0][0] : doorsL[0][1], first = (Lk <= 0.7 ? 1.3 : 2.15) + Lk / 2;
        for (let t = 0; t < 6; t++) if (stand(kind, q0, du + ((n + t) % 2 ? -1 : 1) * (first + Math.floor(t / 2) * 0.8))) break;
        n++;
      }
      // Round the other walls. A shop keeps its road side clear (its glass front is there: client/interior.js shopFront).
      let road = null;
      if (r.type === 'building' || r.type === 'civic') {
        let nd = 60;
        for (const sg of roadGrid.near(r.cx, r.cz, 60)) { const h = segDist(r.cx, r.cz, sg.x1, sg.z1, sg.x2, sg.z2); if (h.d < nd) { nd = h.d; road = L(sg.x1 + (sg.x2 - sg.x1) * h.t, sg.z1 + (sg.z2 - sg.z1) * h.t); } }
      }
      const walls = runs.filter((q) => { if (q.len < 2.2) return false; if (!road) return true; const m = (q.a + q.b) / 2, wx = q.nx ? q.at : m, wz = q.nz ? q.at : m, dx = road[0] - wx, dz = road[1] - wz; return (dx * q.nx + dz * q.nz) / (Math.hypot(dx, dz) || 1) < 0.5; });
      for (const [kind, ...chance] of kit.wall) {
        if (rnd() >= chance[cond] || !walls.length) continue;
        const Lk = YARD[kind][0];
        for (let t = 0; t < 5; t++) { const q = walls[Math.floor(rnd() * walls.length)], u = q.a + 0.3 + Lk / 2 + rnd() * Math.max(0, q.len - Lk - 0.6); if (q.len >= Lk + 0.6 && stand(kind, q, u)) break; }
      }
    }
  }

  /**
   * The locals' camps (shared/data/locals.json): a fire, a tent or two, and the gear of whatever trade the
   * place lives off, on level dry ground out in the country: off the roads, away from every town, building,
   * landing and river camp, and well apart from each other. Which kind stands where follows the land:
   * loggers in the pine flatwoods, hunters up in the hills, stills and bee yards along the river swamp,
   * trappers in it, scrappers on open ground by a road, hog hunters in the scrub. The kind with the least
   * ground to choose from picks first. Its own random numbers, so nothing else on the map moves.
   * Every piece is a solid box (type 'encamp', drawn by client/camps.js); `locals` says where each camp is,
   * where its stores lie, where its people stand and the round its walkers make (the server runs them).
   * Sizes: across (as seen from the fire), deep, high.
   */
  const CAMP = { fire: [1.3, 1.3, 0.4], seat: [1.7, 0.42, 0.42], tent: [2.7, 3.2, 1.7], leanto: [3.6, 2.4, 2.1], woodpile: [1.9, 0.55, 1.05], logs: [3.4, 1.3, 0.9], sawbuck: [1.5, 0.8, 1.0],
    barrel: [0.64, 0.64, 0.92], drums: [1.32, 0.66, 0.92], pallets: [1.2, 1.0, 0.9], junk: [1.7, 0.85, 0.85], bench: [1.6, 0.55, 0.85], still: [2.3, 1.4, 1.9], hives: [1.9, 0.6, 1.1],
    rack: [2.2, 0.5, 1.9], meatpole: [2.6, 0.5, 2.6], cooler: [1.0, 0.5, 0.5], table: [1.8, 0.8, 0.8], crates: [1.3, 0.9, 0.9], smoker: [1.6, 0.8, 1.7], pen: [3.0, 2.4, 1.2] };
  const locals = [];
  if (real.locals !== false && LOCALS.on && LOCALS.count > 0) {
    const lr = mulberry32((seed ^ 0x10ca15) >>> 0);
    // Sixteen ways to face, a sixteenth of a turn apart (written out, so every machine gets the same camp).
    const DIRS = [[1, 0], [0.9239, 0.3827], [0.7071, 0.7071], [0.3827, 0.9239], [0, 1], [-0.3827, 0.9239], [-0.7071, 0.7071], [-0.9239, 0.3827],
      [-1, 0], [-0.9239, -0.3827], [-0.7071, -0.7071], [-0.3827, -0.9239], [0, -1], [0.3827, -0.9239], [0.7071, -0.7071], [0.9239, -0.3827]];
    const KINDS = Object.entries(LOCALS.kinds), r1 = (v) => Math.round(v * 10) / 10;
    const maxRoad = Math.max(LOCALS.maxFromRoad, ...KINDS.map(([, K]) => K.where.maxFromRoad ?? 0));
    const atLeast = (b, req) => Object.entries(req).every(([k, v]) => b[k] >= v);
    const fits = (K, c, b, rd, y) => {
      const w = K.where;
      if (w.maxY != null && y > w.maxY) return false;   // (a swamp trade stays down in the swamp, not up on the bluff over it)
      if (terrain.hasCover && w.cover && !w.cover.some((n) => COVER[n] === c)) return false;
      if (w.biome && !atLeast(b, w.biome) && !(w.orBiome && atLeast(b, w.orBiome))) return false;
      if (w.maxBiome && Object.entries(w.maxBiome).some(([k, v]) => b[k] > v)) return false;
      return rd >= (w.minFromRoad ?? LOCALS.minFromRoad) && rd <= (w.maxFromRoad ?? LOCALS.maxFromRoad);
    };
    // Everywhere a camp could stand, and which kinds would.
    // Which bank of the river a place is on. Most of the towns stand on one bank: that is the county's own.
    const bank = (x, z) => {
      if (!river) return 1;
      let best = Infinity, side = 1;
      for (let i = 0; i < river.pts.length - 1; i++) {
        const [ax, az] = river.pts[i], [bx, bz] = river.pts[i + 1], d = segDist(x, z, ax, az, bx, bz).d;
        if (d < best) { best = d; side = (bx - ax) * (z - az) - (bz - az) * (x - ax) >= 0 ? 1 : -1; }
      }
      return side;
    };
    const ownBank = towns.reduce((n, t) => n + bank(t.x, t.z), 0) >= 0 ? 1 : -1;
    const pool = [], mb = LOCALS.minFromBuilding;
    for (let i = 0; i < (LOCALS.tries ?? 3200); i++) {
      const x = (lr() * 2 - 1) * (half - 700), z = (lr() * 2 - 1) * (half - 700), y = terrain.exact(x, z);
      if (y < 1.2 || inTown(x, z, LOCALS.minFromTown)) continue;
      const c = terrain.cover(x, z);
      if (c === COVER.water || c === COVER.town) continue;
      const lvl = span4(x, z, 14, terrain.exact);
      if (lvl.lo < 0.9 || lvl.hi - lvl.lo > 1.4) continue;
      const b = terrain.biome(x, z);
      if (!KINDS.some(([, K]) => fits(K, c, b, K.where.minFromRoad ?? LOCALS.minFromRoad, y))) continue;   // (the land first: finding the road is the slow part)
      const rd = roadDist(x, z, maxRoad), kinds = KINDS.filter(([, K]) => fits(K, c, b, rd, y)).map(([k]) => k);
      if (!kinds.length) continue;
      if (solidAt(x - mb, z - mb, x + mb, z + mb) || nearRail(x, z, 60) || terrain.underDeck(x, z, 80) || !freeRect(x - 22, z - 22, x + 22, z + 22, 4)) continue;
      if (camps.some((q) => Math.hypot(q.x - x, q.z - z) < LOCALS.minFromRiverCamp) || [...docks, ...landingZones].some((q) => Math.hypot(q.x - x, q.z - z) < LOCALS.minFromLanding)) continue;
      if ((LOCALS.keepOut || []).some(([kx, kz, kr]) => Math.hypot(kx - x, kz - z) < kr)) continue;
      pool.push({ x, z, kinds, b, far: bank(x, z) !== ownBank });
    }
    /** Lay one camp out round its fire at (x, z): the record for `locals`, or null if the ground won't take it. */
    const layCamp = (key, K, x, z) => {
      let hx = lr() * 2 - 1, hz = lr() * 2 - 1; const hl = Math.sqrt(hx * hx + hz * hz);
      if (hl < 0.05) { hx = 1; hz = 0; } else { hx /= hl; hz /= hl; }
      const dir = (i) => { const [dx, dz] = DIRS[((i % 16) + 16) % 16]; return [dx * hx - dz * hz, dx * hz + dz * hx]; };
      const at = (i, r, t = 0) => { const [dx, dz] = dir(i); return [x + dx * r - dz * t, z + dz * r + dx * t]; };   // `t`: sideways, to the left as seen from the fire
      const made = [], id = locals.length, fs = () => Math.floor(lr() * 1e6);
      /** One piece, its middle at (px, pz), its front toward (fx, fz): false on a slope, in the wet or on another piece. */
      const put = (kind, px, pz, fx, fz, need = true) => {
        const [L, D, Hk] = CAMP[kind], ca = fz, sa = -fx, hw = L / 2, hd = D / 2;
        const cs = [[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd]].map(([u, v]) => [px + ca * u - sa * v, pz + sa * u + ca * v]);
        const gc = terrain.exact(px, pz), hs = cs.map(([cx, cz]) => terrain.exact(cx, cz)), lo = Math.min(gc, ...hs), hi = Math.max(gc, ...hs);
        if (lo < 0.7 || hi - lo > (L > 2.5 ? 0.8 : 0.5)) return false;
        const rr = Math.hypot(hw, hd);
        if (made.some((m) => Math.hypot(m.cx - px, m.cz - pz) < m.rr + rr + 0.25)) return false;
        const ex = Math.abs(ca) * hw + Math.abs(sa) * hd, ez = Math.abs(sa) * hw + Math.abs(ca) * hd;
        made.push({ minX: px - ex, minZ: pz - ez, maxX: px + ex, maxZ: pz + ez, cx: px, cz: pz, hw, hd, ang: Math.atan2(sa, ca), ca, sa, rr, h: +(Hk + gc - lo + 0.25).toFixed(2), y0: +(lo - 0.25).toFixed(2), type: 'encamp', furn: kind, camp: id,
          fr: [+fx.toFixed(4), +fz.toFixed(4)], fl: L, fd: D, gy: +gc.toFixed(2), fs: fs(), ck: key, need });
        return true;
      };
      const facing = (i) => { const [dx, dz] = dir(i); return [-dx, -dz]; };   // toward the fire
      if (!put('fire', x, z, hx, hz)) return null;
      for (const i of [2, 14]) { const [px, pz] = at(i, 2.6); put('seat', px, pz, ...facing(i), false); }
      // Shelters across the back, their mouths to the fire; the stores lie at their mouths.
      const shelters = K.props.filter((k) => k === 'tent' || k === 'leanto'), work = K.props.filter((k) => k !== 'tent' && k !== 'leanto');
      const backs = shelters.length >= 3 ? [8, 5, 11] : shelters.length === 2 ? [6, 10] : [8], stores = [];
      shelters.slice(0, 3).forEach((k, n) => {
        const i = backs[n], r = 7.6 + (n ? 0.3 : 0) + lr() * 0.5, [px, pz] = at(i, r);
        if (put(k, px, pz, ...facing(i))) stores.push(at(i, r - CAMP[k][1] / 2 - 1.0, (n % 2 ? -1 : 1) * 0.5));
      });
      if (!stores.length) return null;
      for (const [i, r] of [[12, 5.2], [4, 5.2], [0, 5.0]]) stores.push(at(i, r));
      // What the camp works with, out round the edge: things of a kind stand together in a row.
      const groups = []; for (const k of work) { const g = groups.find((q) => q[0] === k); if (g) g.push(k); else groups.push([k]); }
      const slots = [[14, 10.5], [2, 10.5], [0, 12.8], [12, 11.5], [4, 11.5], [10, 12.6], [6, 12.6], [15, 14.5], [1, 14.5]];
      for (let i = groups.length - 1; i > 0; i--) { const j = Math.floor(lr() * (i + 1)); [groups[i], groups[j]] = [groups[j], groups[i]]; }
      const works = [];
      groups.forEach((g, n) => {
        const [i, r0] = slots[n % slots.length], k = g[0], [L, D] = CAMP[k], r = r0 + lr() * 0.8, gap = L + (L > 2.5 ? 0.25 : 0.35);
        let any = false;
        g.forEach((_, j) => { const [px, pz] = at(i, r, (j - (g.length - 1) / 2) * gap); if (put(k, px, pz, ...facing(i), false)) any = true; });
        if (any && works.length < 2 && k !== 'barrel' && k !== 'drums' && k !== 'cooler') works.push(at(i, r - D / 2 - 0.9));
      });
      if (made.filter((m) => m.need).length < Math.min(2, 1 + shelters.length)) return null;
      // Where its people stand by the fire, and the round its walkers make of their ground.
      const spot = ([px, pz]) => [r1(px), r1(pz)];
      const posts = [[1, 3.6], [15, 3.6], [7, 4.0], [9, 4.0], [3, 4.6], [13, 4.6]].map(([i, r]) => at(i, r)).filter(([px, pz]) => !made.some((m) => Math.hypot(m.cx - px, m.cz - pz) < m.rr + 0.6));
      const loop = [];
      for (let i = 0; i < 16; i += 2) {
        let r = K.territory * (0.55 + lr() * 0.25), p = at(i, r);
        for (let t = 0; t < 4 && (terrain.exact(p[0], p[1]) < 0.6 || solidAt(p[0] - 1, p[1] - 1, p[0] + 1, p[1] + 1)); t++) { r *= 0.7; p = at(i, r); }
        if (terrain.exact(p[0], p[1]) >= 0.6) loop.push(spot(p));
      }
      if (loop.length < 4) return null;
      for (const m of made) { const { rr, need, ...b } = m; b.id = boxes.length; boxes.push(b); grid.insert(b); }
      // A clearing: the lazy trees keep off it.
      for (const [ax, az] of [[15, 22], [22, 15], [19, 19]]) reserve({ minX: x - ax, minZ: z - az, maxX: x + ax, maxZ: z + az });
      let road = null, rd = Infinity;
      for (const sg of roadGrid.near(x, z, maxRoad)) { if (!sg.name) continue; const d = segDist(x, z, sg.x1, sg.z1, sg.x2, sg.z2).d; if (d < rd) { rd = d; road = sg.name; } }
      return { id, kind: key, name: K.name, ...(road ? { off: road } : {}), x: r1(x), z: r1(z), y: +terrain.exact(x, z).toFixed(2), r: K.territory, head: [+hx.toFixed(4), +hz.toFixed(4)],
        stores: stores.map(spot), posts: posts.map(spot), work: works.map(spot), loop };
    };
    // The kind with the fewest places to choose from goes first, each to its share of the camps.
    const total = KINDS.reduce((n, [, K]) => n + K.weight, 0);
    const order = KINDS.map(([key, K]) => {
      // (a kind with a second choice of country takes its first choice while there is any: hunters up in the hills before the farmland)
      const all = pool.filter((q) => q.kinds.includes(key)), first = K.where.orBiome ? all.filter((q) => atLeast(q.b, K.where.biome)) : all;
      return { key, K, sites: [...first, ...all.filter((q) => !first.includes(q))], want: Math.max(1, Math.round(LOCALS.count * K.weight / total)) };
    }).map((o) => ({ ...o, room: o.sites.filter((q) => !q.far || LOCALS.farBankShare == null).length })).sort((a, b) => a.room - b.room);
    for (const { key, K, sites, want } of order) {
      let n = 0;
      const take = (fits, upTo) => {
        for (const q of sites) {
          if (n >= upTo || locals.length >= LOCALS.count) break;
          if (!fits(q) || q.used || locals.some((c) => Math.hypot(c.x - q.x, c.z - q.z) < LOCALS.minApart)) continue;
          const c = layCamp(key, K, q.x, q.z);
          if (c) { locals.push(c); q.used = true; n++; }
        }
      };
      // Most of each kind stand on the county's own bank of the river, a share of them across it
      // (farBankShare), and any still owed wherever there is room.
      if (LOCALS.farBankShare != null) {
        const across = Math.floor(want * LOCALS.farBankShare);
        take((q) => !q.far, want - across);
        take((q) => q.far, n + across);
      }
      take(() => true, want);
    }
  }

  // ---- lazy countryside: trees (longleaf pine flatwoods, hardwood hills, cypress swamps), rocks,
  // scrub, and (without real data) roadside homesteads standing in for the real rural houses.
  const NATURE_TILE = 128;
  const H = terrain.height;
  /** Everything that grows or lies in one 128 m tile of countryside. Deterministic, so it's worked
   *  out when first needed rather than stored. `Hf` is the height function to stand things on. */
  /** Trees cut down to a stump (box ids), kept by whoever runs the world: no collision, no cover. */
  const felled = new Set();
  function natureTile(tx, tz, Hf = H) {
    const out = [];
    const x0 = -half + tx * NATURE_TILE, z0 = -half + tz * NATURE_TILE;
    if (tx < 0 || tz < 0 || x0 >= half || z0 >= half) return out;
    const r = mulberry32((Math.imul(tx + 7, 73856093) ^ Math.imul(tz + 13, 19349663) ^ Math.imul(seed, 83492791)) >>> 0);
    const b = terrain.biome(x0 + NATURE_TILE / 2, z0 + NATURE_TILE / 2);
    let id = NATURE_ID + (tx * 512 + tz) * 512;
    const blocked = (minX, minZ, maxX, maxZ) =>
      reserved.rect(minX, minZ, maxX, maxZ).some((q) => maxX > q.minX && minX < q.maxX && maxZ > q.minZ && minZ < q.maxZ) ||
      grid.rect(minX, minZ, maxX, maxZ, [], true).some((q) => !q.nature);
    const add = (minX, minZ, maxX, maxZ, h, type) => {
      const y0 = Math.min(Hf(minX, minZ), Hf(maxX, maxZ), Hf(minX, maxZ), Hf(maxX, minZ)) - 0.3;
      const box = { id: id++, minX, minZ, maxX, maxZ, h: h + 0.3, y0, type, nature: 1 };
      if (felled.has(box.id)) box.gone = 1;   // cut down (and not grown back yet)
      out.push(box);
    };
    const spot = (m) => [x0 + m + r() * (NATURE_TILE - 2 * m), z0 + m + r() * (NATURE_TILE - 2 * m)];
    const pineTile = b.forest + b.desert > b.mountain + b.sea;
    if (terrain.hasCover) {
      // Real land cover: woods are thick (about one tree every 9 m), pasture and fields are open
      // with the odd shade tree, town has yard trees, marsh has scattered cypress, cut-over and
      // scrub ground has brush and young pines.
      const cand = Math.round(200 * (0.85 + r() * 0.3));
      const KEEP = { [COVER.woods]: 1, [COVER.scrub]: 0.12, [COVER.grass]: 0.012, [COVER.crops]: 0.002, [COVER.town]: 0.05, [COVER.marsh]: 0.12 };
      for (let k = 0; k < cand; k++) {
        const [x, z] = spot(1), c = terrain.cover(x, z), keep = KEEP[c] || 0, roll = r(), kind = r(), tall = r();
        if (roll >= keep) continue;
        if (Hf(x, z) < 0.4 || roadDist(x, z, 14) < 3 || nearRail(x, z, 4) || terrain.underDeck(x, z, DECK_HALF + 6) || blocked(x - 0.4, z - 0.4, x + 0.4, z + 0.4)) continue;
        const pine = c === COVER.marsh ? false : c === COVER.scrub ? true : pineTile ? kind < 0.85 : kind < 0.3;
        // Heights vary a lot, leaning tall: longleaf pines to 34 m, oaks and gums to 28 m, so the crowns are
        // up out of the way and you can see a long way under them in the woods.
        add(x - 0.3, z - 0.3, x + 0.3, z + 0.3, c === COVER.scrub ? 5 + tall * 6 : pine ? 16 + tall ** 0.8 * 18 : 11 + tall ** 0.9 * 17, pine ? 'pine' : 'tree');
      }
      const brush = Math.round(14 * r()) + 6;
      for (let k = 0; k < brush; k++) {
        const [x, z] = spot(2), c = terrain.cover(x, z), roll = r(), tall = r();
        if (!(c === COVER.scrub ? roll < 0.9 : c === COVER.woods ? roll < 0.35 : c === COVER.marsh ? roll < 0.5 : false)) continue;
        if (Hf(x, z) < 0.6 || roadDist(x, z, 14) < 3 || blocked(x - 1, z - 1, x + 1, z + 1)) continue;
        // No brush in the woods: open under the trees, so you can see (and move) through them. (Its number
        // is still used up, so everything after it in the tile keeps its id: cut trees stay cut.)
        if (c === COVER.woods) { id++; continue; }
        add(x - 0.9, z - 0.9, x + 0.9, z + 0.9, 1.1 + tall * 0.7, 'scrub');
      }
      if (r() < 0.3) {   // a fallen log or a stump-pile now and then; Florida has no boulders
        const [x, z] = spot(4), w = 1.2 + r() * 1.5, d = 1 + r() * 1.2;
        if (terrain.cover(x, z) !== COVER.crops && Hf(x, z) > 0.6 && roadDist(x, z, 14) > 3 && !blocked(x - 0.5, z - 0.5, x + w + 0.5, z + d + 0.5)) add(x, z, x + w, z + d, 0.7 + r() * 0.5, 'rock');
      }
      return out;
    }
    // Trees grow in clumps; open ground between them.
    const nTrees = Math.round((b.forest * 60 + b.sea * 40 + b.mountain * 34 + b.plains * 5 + b.desert * 9) * (0.5 + r()));
    const clumps = [spot(10), spot(10), spot(10)];
    for (let k = 0; k < nTrees; k++) {
      let x, z;
      if (r() < 0.7) { const c = clumps[k % 3]; x = c[0] + (r() * 2 - 1) * 34; z = c[1] + (r() * 2 - 1) * 34; } else [x, z] = spot(1);
      if (x < x0 + 0.5 || x > x0 + NATURE_TILE - 0.5 || z < z0 + 0.5 || z > z0 + NATURE_TILE - 0.5) continue;
      if (Hf(x, z) < 0.4 || roadDist(x, z, 14) < 3 || blocked(x - 0.4, z - 0.4, x + 0.4, z + 0.4)) continue;
      const pine = pineTile ? r() < 0.85 : r() < 0.2;
      add(x - 0.3, z - 0.3, x + 0.3, z + 0.3, pine ? 15 + r() ** 0.8 * 16 : 10 + r() ** 0.9 * 15, pine ? 'pine' : 'tree');
    }
    const nRocks = Math.round(1 + b.mountain * 9 + b.desert * 2 + r() * 2);
    for (let k = 0; k < nRocks; k++) {
      const [x, z] = spot(4);
      const w = 1.2 + r() * (b.mountain * 3 + 1.2), d = 1 + r() * (b.mountain * 2 + 1.2);
      if (Hf(x, z) < 0.6 || roadDist(x, z, 14) < 3 || blocked(x - 0.5, z - 0.5, x + w + 0.5, z + d + 0.5)) continue;
      add(x, z, x + w, z + d, 0.8 + r() * (0.8 + b.mountain * 2), b.mountain > 0.4 ? 'boulder' : 'rock');
    }
    const nScrub = Math.round(b.desert * 16 * r());
    for (let k = 0; k < nScrub; k++) {
      const [x, z] = spot(2);
      if (Hf(x, z) < 0.6 || roadDist(x, z, 14) < 3 || blocked(x - 1, z - 1, x + 1, z + 1)) continue;
      add(x - 0.9, z - 0.9, x + 0.9, z + 0.9, 1.1 + r() * 0.6, 'scrub');
    }
    if (!realStructs && r() < 0.18 + b.plains * 0.2) {
      // A homestead set back from a nearby road.
      const [x, z] = spot(16);
      const rd = roadDist(x, z, 70);
      const w = 9 + r() * 5, d = 8 + r() * 5;
      if (rd > 12 && rd < 70 && Hf(x, z) > 1.2 && !blocked(x - w / 2 - 3, z - d / 2 - 3, x + w / 2 + 3, z + d / 2 + 3)) add(x - w / 2, z - d / 2, x + w / 2, z + d / 2, 4.5 + r() * 2, 'farmhouse');
    }
    return out;
  }
  // Bristol's Veterans Memorial Park is open lawn (its pavilion, flag and railroad loop: client/places.js);
  // the land cover has it as woods, so keep the trees off it.
  if (realStructs) { const vp = project(30.4214, -84.9789, size); reserve({ minX: vp.x - 120, minZ: vp.z - 48, maxX: vp.x + 62, maxZ: vp.z + 50 }); }
  // And Hosford's ball fields (the Hosford Recreational Center): open fields.
  if (realStructs) { const hp = project(30.3840, -84.7949, size); reserve({ minX: hp.x - 110, minZ: hp.z - 100, maxX: hp.x + 110, maxZ: hp.z + 90 }); }
  grid.setLoader(NATURE_TILE, (tx, tz) => { for (const b of natureTile(tx, tz)) grid.insert(b); });

  // Labels for the map screen (only what's on this map).
  const onMap = (l) => Math.abs(l.x) < half - 200 && Math.abs(l.z) < half - 200;
  const riverLabel = (rv) => {
    const inside = rv.pts.filter(([x, z]) => Math.abs(x) < half - 500 && Math.abs(z) < half - 500);
    const p = inside[Math.floor(inside.length / 2)];
    return p ? { text: rv.name, x: p[0] + 400, z: p[1], kind: 'water' } : null;
  };
  // Small named communities (real-extra.json): a name on the map and somewhere to come back to.
  const communities = (EXTRA.communities || []).map((c) => ({ name: c.name, county: c.county, ...project(c.lat, c.lon, size) })).filter(onMap);
  const labels = [
    ...towns.map((t) => ({ text: t.name, x: t.x, z: t.rect.minZ - 6, kind: 'town' })),
    ...communities.map((c) => ({ text: c.name, x: c.x, z: c.z - 30, kind: 'town' })),
    ...geo.rivers.map(riverLabel).filter(Boolean),
    ...geo.lakes.map((l) => ({ text: l.name, x: (l.caps[0][0][0] + l.caps[0][1][0]) / 2, z: (l.caps[0][0][1] + l.caps[0][1][1]) / 2, kind: 'water' })).filter(onMap),
    ...landmarks.map((l) => ({ text: l.name, x: l.x, z: l.z, kind: 'landmark' })),
    ...lookouts.map((t) => ({ text: t.name, x: t.x, z: t.z, kind: 'landmark' })),
    ...[...new Map(decks.filter((d) => /^(Trammell|Parrish Lake|Estiffanulga) Bridge$/.test(d.name)).map((d) => [d.name, d])).values()].map((d) => ({ text: d.name, x: d.x, z: d.z + 120, kind: 'place', place: 'bridge' })),
    ...(infra?.places || []).filter(([lat, lon, kind]) => kind !== 'landing').map(([lat, lon, kind, text]) => ({ ...project(lat, lon, size), text, kind: 'place', place: kind })).filter(onMap),
    ...airstrips.map((a) => ({ text: a.name, x: (a.x1 + a.x2) / 2, z: (a.z1 + a.z2) / 2, kind: 'place', place: 'airstrip' })),
    ...shops.map((sh) => ({ text: sh.name, x: sh.x, z: sh.z, kind: 'place', place: sh.kind })),
    // Bristol's Veterans Memorial Park (behind the civic center, with its railroad: client/places.js).
    ...(realStructs ? [{ text: 'Veterans Memorial Park', ...project(30.4214, -84.9789, size), kind: 'place', place: 'park' },
      // Hosford Elementary & Junior High (16864 NE SR 65): its big building has no name in the source data.
      { text: 'Hosford School', ...project(30.38895, -84.79764, size), kind: 'place', place: 'school' }].filter(onMap) : []),
  ];
  // A place given its name after its walls went up (a town's trading post, a hand-placed shop) is kept up
  // like any other named place, so its walls say so too: a room is finished from either its building's
  // record or its walls, and both must agree (client/interior.js styleOf).
  { const named = new Set(buildings.filter((r) => r.real && r.name).map((r) => r.bldg)); for (const b of boxes) if (b.shell && b.real && !b.nm && named.has(b.bldg)) b.nm = 1; }
  return {
    seed, size, half, boxes, buildings, grid, terrain, houses, towns, roads, roadGrid, highways, bridges: decks, landmarks, labels, contacts, terminals,
    lootSpawns: spawns, landingZones, campSites, origin: geo.origin, centre: geo.centre,
    docks, camps, locals, river: river ? river.pts : null, powerLines, rails, airstrips, shops, communities,
    /** The trees in one 128 m countryside tile, for drawing far-off woods without loading them into the world. */
    natureTile: (tx, tz) => natureTile(tx, tz, terrain.exact).filter((b) => b.type === 'tree' || b.type === 'pine'), natureTileSize: NATURE_TILE,
    felled,
    real: { structures: realBuildings.length, roads: (real.roads || []).length },
    roadsNear: (x, z, r) => roadGrid.near(x, z, r),
  };
}

/** Cheap fingerprint so clients can verify they generated the same world as the server. */
export function mapChecksum(map) {
  let h = 2166136261 >>> 0;
  for (const b of map.boxes) {
    h = Math.imul(h ^ Math.round(b.minX * 100), 16777619) >>> 0;
    h = Math.imul(h ^ Math.round(b.maxZ * 100), 16777619) >>> 0;
    h = Math.imul(h ^ Math.round(b.y0 * 100), 16777619) >>> 0;
  }
  return `${map.boxes.length}:${h.toString(16)}`;
}

// ---------------------------------------------------------------- turned boxes
// Most boxes run north-south and east-west (minX..maxX, minZ..maxZ). A real building that stands at
// an angle is made of turned boxes: they also carry a centre (cx, cz), half sizes along their own
// walls (hw, hd) and the angle (ang, with its cosine and sine). minX..maxZ is then the area around
// it, which keeps the spatial grid and quick checks working; the exact tests below use the walls.
/** A box turned by `ang` radians: its own x axis points along (cos ang, sin ang). */
export function orientedBox(cx, cz, hw, hd, ang, extra = {}) {
  if (Math.abs(ang) < 0.008) return { ...extra, minX: cx - hw, minZ: cz - hd, maxX: cx + hw, maxZ: cz + hd };
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const ex = Math.abs(ca) * hw + Math.abs(sa) * hd, ez = Math.abs(sa) * hw + Math.abs(ca) * hd;
  return { ...extra, minX: cx - ex, minZ: cz - ez, maxX: cx + ex, maxZ: cz + ez, cx, cz, hw, hd, ang, ca, sa };
}
/** A world point in a turned box's own frame. */
function toBox(b, x, z) { const dx = x - b.cx, dz = z - b.cz; return [dx * b.ca + dz * b.sa, -dx * b.sa + dz * b.ca]; }
/** Is (x, z) inside a building's walls (`margin` metres in from them)? Works for turned and L-shaped ones. */
export function insideBuilding(b, x, z, margin = 0.3) {
  if (!b.rects) return x > b.minX + margin && x < b.maxX - margin && z > b.minZ + margin && z < b.maxZ - margin;
  const dx = x - b.cx, dz = z - b.cz, ca = Math.cos(b.ang), sa = Math.sin(b.ang);
  const lx = dx * ca + dz * sa, lz = -dx * sa + dz * ca;
  return b.rects.some(([x0, z0, x1, z1]) => lx > x0 + margin && lx < x1 - margin && lz > z0 + margin && lz < z1 - margin);
}
/** Where a ray meets a box (turned or not): distance, or Infinity. */
export function rayHitBox(b, ox, oy, oz, dx, dy, dz) {
  if (b.gone) return Infinity;
  const y0 = b.y0 || 0;
  if (b.ang === undefined) return rayBox(ox, oy, oz, dx, dy, dz, b.minX, y0, b.minZ, b.maxX, y0 + b.h, b.maxZ);
  const [lx, lz] = toBox(b, ox, oz);
  return rayBox(lx, oy, lz, dx * b.ca + dz * b.sa, dy, -dx * b.sa + dz * b.ca, -b.hw, y0, -b.hd, b.hw, y0 + b.h, b.hd);
}

export function circleOverlapsBox(x, z, r, b) {
  if (b.ang !== undefined) {
    const [lx, lz] = toBox(b, x, z);
    const qx = lx - Math.max(-b.hw, Math.min(lx, b.hw)), qz = lz - Math.max(-b.hd, Math.min(lz, b.hd));
    return qx * qx + qz * qz < r * r;
  }
  const cx = Math.max(b.minX, Math.min(x, b.maxX));
  const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
  const dx = x - cx, dz = z - cz;
  return dx * dx + dz * dz < r * r;
}

/**
 * Do two boxes overlap on the ground? Either may be turned: measured by their own walls, not by the area
 * round them. `slack`: how far into each other they must be to count (0: touching is not overlapping;
 * below 0: that much clear air between them is wanted too).
 */
export function boxOverlapsBox(a, b, slack = 0) {
  const own = (q) => (q.ang !== undefined ? [q.cx, q.cz, q.hw, q.hd, q.ca, q.sa] : [(q.minX + q.maxX) / 2, (q.minZ + q.maxZ) / 2, (q.maxX - q.minX) / 2, (q.maxZ - q.minZ) / 2, 1, 0]);
  const A = own(a), B = own(b), dx = B[0] - A[0], dz = B[1] - A[1];
  // Apart, if they are apart along the walls of either one.
  for (const [ux, uz] of [[A[4], A[5]], [-A[5], A[4]], [B[4], B[5]], [-B[5], B[4]]]) {
    const ra = A[2] * Math.abs(ux * A[4] + uz * A[5]) + A[3] * Math.abs(uz * A[4] - ux * A[5]);
    const rb = B[2] * Math.abs(ux * B[4] + uz * B[5]) + B[3] * Math.abs(uz * B[4] - ux * B[5]);
    if (Math.abs(dx * ux + dz * uz) >= ra + rb - slack) return false;
  }
  return true;
}

/** Does a box block a character standing at height y? (Overhead roofs/canopies and flat jetties don't.) */
/** The surface height of a ramp box (stairs) at (x, z): level for `land` metres at the low end (you
 *  can step on from the side there, even with the stairs against a wall), then up by its rise. */
export function rampTop(b, x, z) {
  // (`ax`: which way it climbs: along x, along z, or 'l', along a turned box's own length)
  const r = b.ramp, c = r.ax === 'x' ? x : r.ax === 'z' ? z : (x - b.cx) * b.ca + (z - b.cz) * b.sa, land = r.land || 0;
  return r.base + r.rise * Math.max(0, Math.min(1, ((c - r.lo) * r.s - land) / (r.len - land)));
}
/** A ramp's surface at the point of it nearest (x, z). */
const rampNear = (b, x, z) => (b.ang !== undefined ? rampTop(b, x, z) : rampTop(b, Math.max(b.minX, Math.min(x, b.maxX)), Math.max(b.minZ, Math.min(z, b.maxZ))));
export function blocksAt(b, y, x, z) {
  if (b.gone) return false;
  if (y === undefined) return true;
  const y0 = b.y0 || 0;
  // A ramp (stairs) only where its surface is too far above your feet to step onto: its high side
  // is a wall to someone beside it, its low end a step.
  if (b.ramp && x !== undefined) return y0 < y + 1.2 && rampNear(b, x, z) > y + 0.35;
  // Only what's at body height pushes you aside. Something overhead (a ceiling above a bed you
  // jumped on, a shelf at head height) doesn't: being shoved out from under a ceiling that covers
  // the whole building used to carry people out through its wall.
  return y0 < y + 1.2 && y0 + b.h > y + 0.35;
}

/** Push a circle out of every solid box. Returns the corrected position. */
export function resolveCircle(x, z, r, solids, y) {
  for (let iter = 0; iter < 3; iter++) {
    let moved = false;
    for (const b of solids) {
      if (b.gone || (y !== undefined && !blocksAt(b, y, x, z))) continue;
      if (b.ang !== undefined) {
        // A turned box: push out in its own frame, then turn the answer back.
        const [lx, lz] = toBox(b, x, z);
        const px = Math.max(-b.hw, Math.min(lx, b.hw)), pz = Math.max(-b.hd, Math.min(lz, b.hd));
        const qx = lx - px, qz = lz - pz, q2 = qx * qx + qz * qz;
        if (q2 >= r * r) continue;
        let nx, nz;
        if (q2 > 1e-9) { const q = Math.sqrt(q2); nx = px + (qx / q) * r; nz = pz + (qz / q) * r; }
        else {
          const pen = [lx + b.hw + r, b.hw - lx + r, lz + b.hd + r, b.hd - lz + r];
          const m = pen.indexOf(Math.min(...pen));
          nx = m === 0 ? -b.hw - r : m === 1 ? b.hw + r : lx;
          nz = m === 2 ? -b.hd - r : m === 3 ? b.hd + r : lz;
        }
        x = b.cx + nx * b.ca - nz * b.sa; z = b.cz + nx * b.sa + nz * b.ca;
        moved = true;
        continue;
      }
      const cx = Math.max(b.minX, Math.min(x, b.maxX));
      const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
      const dx = x - cx, dz = z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-9) {
        const d = Math.sqrt(d2);
        x = cx + (dx / d) * r;
        z = cz + (dz / d) * r;
      } else {
        const pen = [x - b.minX + r, b.maxX - x + r, z - b.minZ + r, b.maxZ - z + r];
        const m = pen.indexOf(Math.min(...pen));
        if (m === 0) x = b.minX - r; else if (m === 1) x = b.maxX + r;
        else if (m === 2) z = b.minZ - r; else z = b.maxZ + r;
      }
      moved = true;
    }
    if (!moved) break;
  }
  return { x, z };
}

/**
 * Move from (x,z) by (dx,dz) in small substeps so fast movement can't tunnel through thin walls.
 * With `terrain`, too-steep slopes and deep water also stop you.
 */
/** A jump: straight up at JUMP_V m/s against JUMP_G: about 0.6 s in the air, 0.75 m up at the top. */
export const JUMP_V = 5.2, JUMP_G = 18;
// ---- swimming: past wading depth you swim, head and shoulders out of the water (the surface is at
// y = 0), slower than walking. Hold crouch to dive (down to the bottom), jump to come up; under the
// water your breath lasts BREATH_S, then you start to drown. No shooting in the water.
export const SWIM_Y = -1.35;                       // your feet, swimming at the surface
export const SWIM = { speed: 2.4, sprint: 3.4, down: 1.6, up: 2.8, float: 0.7, breathS: 30, refill: 4, drownDps: 12 };
/** Swimming here: the bottom (or a deck you'd stand on) is deeper than SWIM_Y. */
export const swimmingAt = (terrain, x, z, y) => (terrain.standY ? terrain.standY(x, z, y) : terrain.height(x, z)) < SWIM_Y;
/** How far down you can dive here (to just above the bottom). */
export const maxDive = (terrain, x, z) => Math.max(0, SWIM_Y - terrain.height(x, z) - 0.5);

export function moveWithCollision(x, z, dx, dz, r, solids, terrain, fromY, lift = 0, swim = false) {
  const dist = Math.hypot(dx, dz);
  const steps = Math.max(1, Math.ceil(dist / 0.15));
  // Where you stand: the ground, a bridge deck, or the top of something you've climbed onto (a crate,
  // a car, a loading dock, a low wall: see platformTop). Swimming (`swim` allowed), the water's surface.
  const stand = (px, pz, from, reach) => {
    const h = Math.max(terrain.standY ? terrain.standY(px, pz, from) : terrain.height(px, pz), solids ? platformTop(solids, px, pz, from + reach) : -Infinity);
    return swim && h < SWIM_Y ? SWIM_Y : h;
  };
  let y = terrain ? (fromY !== undefined ? stand(x, z, fromY, 0.05) : terrain.height(x, z)) : undefined;
  for (let i = 0; i < steps; i++) {
    const p = resolveCircle(x + dx / steps, z + dz / steps, r, solids, y === undefined ? y : y + lift);   // up in a jump, low things pass under you
    if (terrain) {
      const ny = stand(p.x, p.z, y, lift + STEP_UP);   // a step up, or (in a jump) onto whatever you've cleared
      const run = Math.hypot(p.x - x, p.z - z);
      // Too steep to climb stops you, but a step up onto something standing on the ground (a bridge deck
      // where two meet, a crate, a low wall, the side of a staircase) doesn't: a curb's height on foot,
      // as high as you've jumped in a jump. Only onto a deck or a top, never up a hillside.
      const th = terrain.height(p.x, p.z);
      const curb = ny - y <= 0.5 + lift && (ny > th + 0.3 || (ny > th + 0.02 && ny - y <= 0.35 && solids && platformTop(solids, p.x, p.z, ny + 0.01) >= ny - 0.01));
      const outOfWater = swim && y <= SWIM_Y + 0.01 && ny - y <= 0.7;   // swimming up to a bank: you haul yourself out
      if ((!swim && ny < DEEP_WATER) || (run > 1e-6 && !curb && !outOfWater && (ny - y) / run > MAX_STEP_SLOPE)) break;
      y = ny;
    }
    x = p.x; z = p.z;
  }
  return { x, z, y };
}

// ---- climbing: standing on things, and climbing onto and over them
/** What you can't stand on or climb: trees, overhead roofs, doors, poles, and anything players built
 *  (their pieces carry no type: base walls, gates and barricades stay in the way of raiders). A
 *  bridge's rails you can climb over (and drop off the side). */
const NO_CLIMB = new Set(['wreck', 'tree', 'pine', 'canopy', 'caveroof', 'terminal', 'border', 'door', 'windsock', 'pole', 'scrub', 'cactus', 'bush', 'ladder']);
const climbable = (b) => !!b.type && !b.gone && !NO_CLIMB.has(b.type) && !b.houseId && !(b.type === 'furn' && b.h > 1.0);   // (indoors only low furniture: a bed, a table, a counter)
const insideTop = (b, x, z, m) => {
  if (b.ang !== undefined) { const [lx, lz] = toBox(b, x, z); return Math.abs(lx) <= b.hw - m && Math.abs(lz) <= b.hd - m; }
  return x >= b.minX + m && x <= b.maxX - m && z >= b.minZ + m && z <= b.maxZ - m;
};
/** A top wide enough to stand on (a fence or a wall's top isn't: you go over it). */
const wideTop = (b) => (b.ang !== undefined ? Math.min(b.hw, b.hd) * 2 : Math.min(b.maxX - b.minX, b.maxZ - b.minZ)) >= 0.6;
/** How far up you step without a jump: a curb, a stair, the edge of a deck. */
export const STEP_UP = 0.45;
/**
 * Where you stand when you're put somewhere rather than walking there (stepping off a boat, at a
 * spawn point, after a teleport): the ground, or the top of a deck or a slab lying on it that you'd
 * have stepped up onto. (Taking the bare ground left people shin-deep in a landing's boards.)
 */
export function standAt(solids, terrain, x, z) {
  const g = terrain.height(x, z);
  return Math.max(g, platformTop(solids, x, z, g + STEP_UP));
}
/** The highest top you could stand on at (x, z), no higher than `maxTop` (-Infinity if none). */
export function platformTop(solids, x, z, maxTop) {
  let best = -Infinity;
  for (const b of solids) {
    if (!climbable(b) || !wideTop(b)) continue;
    if (!insideTop(b, x, z, b.structId || b.butt ? -0.06 : 0.05)) continue;   // (built pieces right to the edge: floors, stairs and roofs butt up against each other; so do a landing's flights of steps)
    const top = b.ramp ? rampTop(b, x, z) : (b.y0 || 0) + b.h;
    if (top > maxTop || top <= best) continue;
    best = top;
  }
  return best;
}
/** How to climb: jump at something up to CLIMB.max above your feet and you go up onto it (or over it). */
export const CLIMB = { max: 2.1, min: 0.45, reach: 0.9 };
/**
 * Something you could climb right ahead of you (direction dx, dz, unit): how far its top is above your
 * feet `y`, or 0 if there's nothing to climb (nothing there, too high, or not climbable).
 */
export function climbAhead(solids, x, z, dx, dz, y) {
  let best = 0;
  for (const d of [0.35, 0.6, CLIMB.reach]) {
    const px = x + dx * d, pz = z + dz * d;
    for (const b of solids) {
      if (b.gone || !blocksAt(b, y, px, pz) || !circleOverlapsBox(px, pz, 0.25, b)) continue;
      const h = (b.ramp ? rampNear(b, px, pz) : (b.y0 || 0) + b.h) - y;
      if (!climbable(b) || h > CLIMB.max) return best;   // a wall too high, or one you can't climb: no
      if (h > CLIMB.min && h > best) best = h;
    }
    if (best) {
      // Only onto a top with standing room above it: climbing a fridge or a shelf indoors would put
      // your head in the ceiling (and the push back out of it could carry you through the wall).
      const top = y + best;
      for (const b of solids) if (!b.gone && (b.y0 || 0) > top + 0.05 && (b.y0 || 0) < top + 2.2 && circleOverlapsBox(px, pz, 0.3, b)) return 0;
      return best;
    }
  }
  return best;
}
/** Ladders: up roofs, water towers and radio towers. You go up at `speed` m/s and step off the top. */
export const LADDER = { speed: 3.4, reach: 0.75 };
/** A ladder you're at the foot of (or partway up): { box, top } where top is how high it goes, or null. */
export function ladderAt(solids, x, z, y) {
  for (const b of solids) {
    if (b.type !== 'ladder' || b.gone || y > b.ladderTop - 0.8 || y < (b.y0 || 0) - 1) continue;
    if (circleOverlapsBox(x, z, LADDER.reach, b)) return b;
  }
  return null;
}
/** How fast you go up for a climb `h` metres high (a jump just high enough to clear it). */
export const climbVy = (h, g) => Math.sqrt(2 * g * Math.max(0.3, h - 0.15));

/** Ray vs 3D axis-aligned box. Returns hit distance t or Infinity. */
export function rayBox(ox, oy, oz, dx, dy, dz, minX, minY, minZ, maxX, maxY, maxZ) {
  let tmin = 0, tmax = Infinity;
  const o = [ox, oy, oz], d = [dx, dy, dz], mn = [minX, minY, minZ], mx = [maxX, maxY, maxZ];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < mn[a] || o[a] > mx[a]) return Infinity;
    } else {
      let t1 = (mn[a] - o[a]) / d[a];
      let t2 = (mx[a] - o[a]) / d[a];
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return Infinity;
    }
  }
  return tmin;
}

export function rayAgainstBoxes(ox, oy, oz, dx, dy, dz, list, maxDist = Infinity) {
  let best = maxDist, hit = null;
  for (const b of list) {
    const t = rayHitBox(b, ox, oy, oz, dx, dy, dz);
    if (t < best) { best = t; hit = b; }
  }
  return { t: best, box: hit };
}

/** Character hit volume as a box. */
export function characterBounds(x, z, crouch, y = 0, prone = false) {
  const r = prone ? 0.7 : 0.4;   // lying down: lower and longer
  return { minX: x - r, minZ: z - r, maxX: x + r, maxZ: z + r, minY: y, maxY: y + (prone ? PRONE_HEIGHT : crouch ? CROUCH_HEIGHT : STAND_HEIGHT) };
}

/**
 * A thrown grenade's flight: an arc toward (tx, tz), landing there after about `flightMs` if nothing is
 * in the way. It bounces off walls (and anything solid), off the ground and roofs, then rolls to a
 * stop, all within `maxMs` (the fuse). `solids`: the boxes about; `ground(x, z)`: the height there.
 * Returns where it ends up and its path, [x, y, z, ms] points for drawing.
 */
export function throwPath(from, tx, tz, flightMs, maxMs, solids, ground) {
  const G = 14, T = Math.max(0.25, flightMs / 1000), R = 0.12, dt = 1 / 60;
  let x = from[0], y = from[1], z = from[2];
  const ty = ground(tx, tz) + R;
  let vx = (tx - x) / T, vz = (tz - z) / T, vy = (ty - y + 0.5 * G * T * T) / T;
  const pts = [[x, y, z, 0]];
  let t = 0, rest = false, lastPt = 0;
  const live = solids.filter((b) => !b.gone && b.type !== 'ladder');
  while (t < maxMs / 1000 && !rest) {
    t += dt;
    if (!rest) vy -= G * dt;
    let nx = x + vx * dt, ny = y + vy * dt, nz = z + vz * dt;
    // Into something solid on the way: bounce off the face it hit.
    const sx = nx - x, sy = ny - y, sz = nz - z, sl = Math.hypot(sx, sy, sz);
    if (sl > 1e-6) {
      const hit = rayAgainstBoxes(x, y, z, sx / sl, sy / sl, sz / sl, live, sl + R);
      if (hit.box) {
        const b = hit.box, hx = x + sx / sl * Math.max(0, hit.t - R), hy = y + sy / sl * Math.max(0, hit.t - R), hz = z + sz / sl * Math.max(0, hit.t - R);
        const top = (b.y0 || 0) + b.h;
        if (vy > 0 && hy <= (b.y0 || 0) + 0.25) {   // up into a ceiling from below: back down, still going forward
          vy = -vy * 0.4; nx = hx; nz = hz; ny = (b.y0 || 0) - R - 0.01;
        } else if (vy < 0 && hy >= top - 0.25) {   // landed on top of it (a roof, a car, a crate)
          ny = top + R; nx = hx; nz = hz;
          vy = Math.abs(vy) > 2 ? -vy * 0.3 : 0; vx *= 0.55; vz *= 0.55;
        } else {
          // Which side: in the box's own frame, the nearest face.
          let lx = hx, lz = hz, hw, hd;
          if (b.ang !== undefined) { const dx0 = hx - b.cx, dz0 = hz - b.cz; lx = dx0 * b.ca + dz0 * b.sa; lz = -dx0 * b.sa + dz0 * b.ca; hw = b.hw; hd = b.hd; }
          else { lx = hx - (b.minX + b.maxX) / 2; lz = hz - (b.minZ + b.maxZ) / 2; hw = (b.maxX - b.minX) / 2; hd = (b.maxZ - b.minZ) / 2; }
          let ln = Math.abs(hw - Math.abs(lx)) < Math.abs(hd - Math.abs(lz)) ? [Math.sign(lx) || 1, 0] : [0, Math.sign(lz) || 1];
          let wx = ln[0], wz = ln[1];
          if (b.ang !== undefined) { const ax = ln[0] * b.ca - ln[1] * b.sa, az = ln[0] * b.sa + ln[1] * b.ca; wx = ax; wz = az; }
          const dot = vx * wx + vz * wz;
          if (dot < 0) { vx -= 1.55 * dot * wx; vz -= 1.55 * dot * wz; }   // reflected, losing some speed
          vx *= 0.6; vz *= 0.6; vy *= 0.8;
          nx = hx + wx * 0.02; nz = hz + wz * 0.02; ny = hy;
        }
        pts.push([nx, ny, nz, Math.round(t * 1000)]); lastPt = t;
      }
    }
    // The ground: bounce, then roll.
    const gy = ground(nx, nz) + R;
    if (ny <= gy) {
      ny = gy;
      if (vy < -2.5) { vy = -vy * 0.3; vx *= 0.35; vz *= 0.35; pts.push([nx, ny, nz, Math.round(t * 1000)]); lastPt = t; }
      else { vy = 0; const f = Math.max(0, 1 - 7 * dt); vx *= f; vz *= f; }
    }
    x = nx; y = ny; z = nz;
    if (vy === 0 && Math.hypot(vx, vz) < 0.15) rest = true;
    if (t - lastPt > 0.05) { pts.push([x, y, z, Math.round(t * 1000)]); lastPt = t; }
  }
  pts.push([x, y, z, Math.round(t * 1000)]);
  return { x, y, z, path: pts.map((p) => [+p[0].toFixed(2), +p[1].toFixed(2), +p[2].toFixed(2), p[3]]) };
}
