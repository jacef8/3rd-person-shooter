// Ways round things for the people the server moves (locals, rogues, guards, dogs): a Recast/Detour
// navigation mesh, built a tile at a time around wherever somebody needs a route and dropped again
// when nobody has asked about that ground for a while. The county is far too big to build whole.
//
// A tile's ground is the terrain (deep water left out), plus every solid box standing on it: walls with
// their doorways, furniture, crates, trees, fences, player-built pieces, closed stash-house doors. Stairs
// are slopes. The mesh is shrunk by a body's width, so a route through a doorway fits a person.
//
// Nothing here moves anybody: `route()` answers with corners to walk to, and the caller still walks
// with the game's own collision. When there's no mesh yet (a tile waiting its turn to be built) or no
// way through, the answer is null and the caller does what it always did.
import { init as recastInit, NavMesh, NavMeshParams, NavMeshQuery, Detour, statusFailed, createRcConfig, RecastChunkyTriMesh, VerticesArray, TrianglesArray } from '@recast-navigation/core';
import { generateTileNavMeshData } from '@recast-navigation/generators';
import { DEEP_WATER, MAX_STEP_SLOPE } from '../shared/terrain.js';

export const NAV = {
  cs: 0.2, ch: 0.1,                 // voxel: 20 cm across, 10 cm high
  tile: 128,                        // voxels a side: 25.6 m tiles
  height: 1.7, climb: 0.4, radius: 0.4,
  groundStep: 1,                    // terrain sampled every metre
  maxTiles: 600,                    // kept at once (the least recently used go first)
  staleMs: 120_000,                 // rebuilt after this long, so new walls, opened doors and wrecks show
  buildsPerTick: 3, budgetMs: 6,    // a tick builds one tile, and more only while it's quick: a crowd arriving somewhere new can't stall the world
  maxSpan: 6,                       // tiles across a route may cover (~150 m)
};
const TW = NAV.tile * NAV.cs;
const vox = (m, s) => Math.max(1, Math.round(m / s));

let ready = false, failed = false, navMesh = null, query = null, rcConfig = null, origin = null;
const tiles = new Map();            // "tx,tz" -> { ref, at (built), used }
const queue = [];                   // tiles asked for and not built yet
const queued = new Set();
let solidsIn = null, terrain = null;
export const navStats = { built: 0, failedTiles: 0, routes: 0, misses: 0, buildMs: 0 };

/** Start the mesh. `solids(x, z, r)` gives the boxes near a spot (the same the game collides with). */
export async function initNav(t, solidsNear, worldHalf = 20_000) {
  terrain = t; solidsIn = solidsNear;
  try {
    await recastInit();
    origin = { x: -worldHalf, y: -200, z: -worldHalf };
    navMesh = new NavMesh();
    // 22 bits name a tile and a polygon in it: 10 for tiles, 12 for polygons (salt keeps its 10).
    const params = NavMeshParams.create({ orig: origin, tileWidth: TW, tileHeight: TW, maxTiles: 1024, maxPolys: 4096 });
    if (!navMesh.initTiled(params)) throw new Error('nav mesh init');
    query = new NavMeshQuery(navMesh, { maxNodes: 4096 });
    const c = createRcConfig({
      cs: NAV.cs, ch: NAV.ch, tileSize: NAV.tile,
      walkableSlopeAngle: Math.atan(MAX_STEP_SLOPE) * 180 / Math.PI,
      walkableHeight: Math.ceil(NAV.height / NAV.ch), walkableClimb: Math.floor(NAV.climb / NAV.ch), walkableRadius: Math.ceil(NAV.radius / NAV.cs),
      maxEdgeLen: vox(12, NAV.cs), maxSimplificationError: 1.3, minRegionArea: 8 * 8, mergeRegionArea: 20 * 20,
      maxVertsPerPoly: 6, detailSampleDist: NAV.cs * 6, detailSampleMaxError: NAV.ch * 1,
    });
    c.borderSize = c.walkableRadius + 3;
    c.width = c.height = NAV.tile + c.borderSize * 2;
    rcConfig = c;
    ready = true;
  } catch (e) {
    failed = true;
    console.warn('[nav] off:', e.message);
  }
  return ready;
}
export const navReady = () => ready;

const tileOf = (x, z) => [Math.floor((x - origin.x) / TW), Math.floor((z - origin.z) / TW)];

/** Push one box (straight or turned, maybe a stair ramp) into the triangle soup. */
function addBox(P, I, b, groundAt) {
  let corners;
  if (b.ang !== undefined) {
    const k = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    corners = k.map(([sx, sz]) => [b.cx + sx * b.hw * b.ca - sz * b.hd * b.sa, b.cz + sx * b.hw * b.sa + sz * b.hd * b.ca]);
  } else corners = [[b.minX, b.minZ], [b.maxX, b.minZ], [b.maxX, b.maxZ], [b.minX, b.maxZ]];
  const y0 = b.y0 !== undefined ? b.y0 : Math.min(...corners.map(([x, z]) => groundAt(x, z))) - 0.2;
  const top = (x, z) => {
    if (!b.ramp) return y0 + b.h;
    const r = b.ramp, c = r.ax === 'x' ? x : r.ax === 'z' ? z : (x - b.cx) * b.ca + (z - b.cz) * b.sa, land = r.land || 0;
    return r.base + r.rise * Math.max(0, Math.min(1, ((c - r.lo) * r.s - land) / (r.len - land)));
  };
  const v = P.length / 3;
  for (const [x, z] of corners) P.push(x, y0, z);
  for (const [x, z] of corners) P.push(x, top(x, z), z);
  // Top (wound to face up), then the four sides.
  I.push(v + 4, v + 6, v + 5, v + 4, v + 7, v + 6);
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; I.push(v + i, v + j, v + 4 + j, v + i, v + 4 + j, v + 4 + i); }
}

function buildTile(tx, tz) {
  const t0 = performance.now();
  const bx0 = origin.x + tx * TW, bz0 = origin.z + tz * TW;
  const pad = (rcConfig.borderSize + 2) * NAV.cs;
  const x0 = bx0 - pad, z0 = bz0 - pad, x1 = bx0 + TW + pad, z1 = bz0 + TW + pad;
  const P = [], I = [];
  // Ground: a grid of the terrain, holes where it's deep water.
  const s = NAV.groundStep, nx = Math.ceil((x1 - x0) / s), nz = Math.ceil((z1 - z0) / s);
  const H = new Float32Array((nx + 1) * (nz + 1));
  let ymin = Infinity, ymax = -Infinity;
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = x0 + i * s, z = z0 + j * s, h = terrain.height(x, z);
    H[j * (nx + 1) + i] = h; P.push(x, h, z);
    if (h < ymin) ymin = h; if (h > ymax) ymax = h;
  }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
    if (Math.min(H[a], H[b], H[c], H[d]) < DEEP_WATER) continue;
    I.push(a, c, b, b, c, d);
  }
  const groundAt = (x, z) => terrain.height(x, z);
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, r = (x1 - x0) / 2 * Math.SQRT2;
  for (const b of solidsIn(cx, cz, r)) {
    if (b.gone || !(b.h > 0)) continue;
    if (b.ang === undefined && (b.maxX < x0 || b.minX > x1 || b.maxZ < z0 || b.minZ > z1)) continue;
    if (b.ang !== undefined && (Math.abs(b.cx - cx) > (x1 - x0) / 2 + b.hw + b.hd || Math.abs(b.cz - cz) > (z1 - z0) / 2 + b.hw + b.hd)) continue;
    addBox(P, I, b, groundAt);
    const y = (b.y0 !== undefined ? b.y0 : ymin) + b.h;
    if (y > ymax) ymax = y;
  }
  const key = `${tx},${tz}`;
  if (!I.length) { tiles.set(key, { ref: 0, at: Date.now(), used: Date.now() }); return; }
  const verts = new VerticesArray(); verts.copy(P);
  const tris = new TrianglesArray(); tris.copy(I);
  const chunky = new RecastChunkyTriMesh();
  try {
    if (!chunky.init(verts, tris, I.length / 3, 256)) throw new Error('chunky');
    const res = generateTileNavMeshData(verts, tris, rcConfig, chunky,
      { x: tx, y: tz, bmin: [bx0, ymin - 1, bz0], bmax: [bx0 + TW, ymax + 3, bz0 + TW] }, { buildBvTree: true });
    const old = tiles.get(key);
    if (old && old.ref) navMesh.removeTile(old.ref);
    let ref = 0;
    if (res.success && res.data) {
      const add = navMesh.addTile(res.data, Detour.DT_TILE_FREE_DATA, 0);
      if (statusFailed(add.status)) { res.data.destroy(); navStats.failedTiles++; } else ref = add.tileRef;
    } else if (!res.success) navStats.failedTiles++;
    tiles.set(key, { ref, at: Date.now(), used: Date.now() });
    navStats.built++;
  } finally {
    chunky.destroy(); verts.destroy(); tris.destroy();
    navStats.buildMs += performance.now() - t0;
  }
}

function dropOldest() {
  while (tiles.size > NAV.maxTiles) {
    let worst = null, wk = null;
    for (const [k, t] of tiles) if (!worst || t.used < worst.used) { worst = t; wk = k; }
    if (worst.ref) navMesh.removeTile(worst.ref);
    tiles.delete(wk);
  }
}

/** Build a few of the tiles that have been asked for (call once a tick). */
export function navTick() {
  if (!ready) return;
  const t0 = performance.now();
  for (let n = 0; n < NAV.buildsPerTick && queue.length && (n === 0 || performance.now() - t0 < NAV.budgetMs); n++) {
    const k = queue.shift(); queued.delete(k);
    const [tx, tz] = k.split(',').map(Number);
    try { buildTile(tx, tz); } catch (e) { navStats.failedTiles++; tiles.set(k, { ref: 0, at: Date.now(), used: Date.now() }); }
  }
  dropOldest();
}

/** Are all the tiles between a and b (plus one round them) built and fresh? Asks for the rest. */
function haveTiles(ax, az, bx, bz, now) {
  const [ta, ua] = tileOf(Math.min(ax, bx), Math.min(az, bz)), [tb, ub] = tileOf(Math.max(ax, bx), Math.max(az, bz));
  let ok = true;
  for (let u = ua - 1; u <= ub + 1; u++) for (let t = ta - 1; t <= tb + 1; t++) {
    const k = `${t},${u}`, tile = tiles.get(k);
    if (tile) { tile.used = now; if (now - tile.at < NAV.staleMs) continue; }
    else ok = false;
    if (!queued.has(k)) { queued.add(k); queue.push(k); }
  }
  return ok;
}

/**
 * Corners to walk from (x, y, z) to (gx, gz): [[x, z], ...] ending at the goal (or as near it as can be
 * reached), or null (no mesh there yet, too far, or nowhere to stand). The first corner is the next one
 * to head for.
 */
export function route(x, y, z, gx, gz, gy = y, now = Date.now()) {
  if (!ready) return null;
  const span = Math.max(Math.abs(gx - x), Math.abs(gz - z)) / TW;
  if (span > NAV.maxSpan) return null;
  if (!haveTiles(x, z, gx, gz, now)) return null;
  navStats.routes++;
  const res = query.computePath({ x, y, z }, { x: gx, y: gy, z: gz }, { halfExtents: { x: 1.5, y: 3, z: 1.5 }, maxPathPolys: 512, maxStraightPathPoints: 64 });
  if (!res.success || !res.path || res.path.length < 2) { navStats.misses++; return null; }
  return res.path.slice(1).map((p) => [p.x, p.z]);
}

/** Forget everything (tests; a world wipe). */
export function navReset() {
  if (!ready) return;
  for (const t of tiles.values()) if (t.ref) navMesh.removeTile(t.ref);
  tiles.clear(); queue.length = 0; queued.clear();
}
/** Mark the ground round a spot as changed (a wall built or knocked down): rebuilt next time it's asked for. */
export function navDirty(x, z, r = 4) {
  if (!ready) return;
  const [ta, ua] = tileOf(x - r, z - r), [tb, ub] = tileOf(x + r, z + r);
  for (let u = ua; u <= ub; u++) for (let t = ta; t <= tb; t++) { const tile = tiles.get(`${t},${u}`); if (tile) tile.at = 0; }
}
