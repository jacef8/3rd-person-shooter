// What every part of the game agrees on about one of the county's real buildings, from the building
// itself: where its outside walls run, and the state it is in. The map (shared/world.js) stands things
// in its yard by these; the page (client/interior.js, client/exterior.js) fits out its rooms and dresses
// its walls by them. No imports: the worker that builds the world's geometry loads this too.

const hash = (id) => (Math.imul(id | 0, 2654435761 | 0) >>> 0);

/**
 * The outside walls of a building in pieces, in its own frame: each piece's sides, less where another
 * piece carries on past them (there is no wall there: the two are open to each other). Each run: which
 * way it faces (nx, nz), where (`at`, on the other axis), and from `a` to `b` along it.
 */
export function wallRuns(rects) {
  const runs = [];
  rects.forEach(([x0, z0, x1, z1], i) => {
    for (const sd of [{ nx: 0, nz: -1, at: z0, a: x0, b: x1 }, { nx: 0, nz: 1, at: z1, a: x0, b: x1 }, { nx: -1, nz: 0, at: x0, a: z0, b: z1 }, { nx: 1, nz: 0, at: x1, a: z0, b: z1 }]) {
      let parts = [[sd.a, sd.b]];
      const out = sd.at + (sd.nx || sd.nz) * 0.05;
      rects.forEach(([qx0, qz0, qx1, qz1], j) => {
        if (j === i) return;
        const crosses = sd.nz ? qz0 < out && qz1 > out : qx0 < out && qx1 > out;
        if (!crosses) return;
        const c0 = sd.nz ? qx0 : qz0, c1 = sd.nz ? qx1 : qz1;
        parts = parts.flatMap(([a, b]) => (c1 <= a || c0 >= b ? [[a, b]] : [[a, Math.max(a, c0)], [Math.min(b, c1), b]].filter(([p, q]) => q - p > 0.3)));
      });
      for (const [a, b] of parts) runs.push({ ...sd, a, b, len: b - a });
    }
  });
  return runs;
}

/**
 * The wall of a building that looks out on a point (`lx`, `lz`: in the building's own frame; for a shop,
 * the nearest of the road): of its outside walls (`runs`) of four metres and more with the point out in
 * front of them, the longest that faces it squarely. One of `runs`, or null. A shop's glass front is on
 * this wall (client/interior.js shopFront), and so is its way in (shared/world.js).
 */
export function facingRun(runs, lx, lz) {
  let best = null, top = -Infinity;
  for (const q of runs) {
    if (q.len <= 4) continue;
    const m = (q.a + q.b) / 2, wx = q.nx ? q.at : m, wz = q.nz ? q.at : m;
    const dx = lx - wx, dz = lz - wz, out = dx * q.nx + dz * q.nz, dist = Math.hypot(dx, dz) || 1;
    if (out < 1) continue;
    const score = (out / dist) * Math.min(q.len, 14) - dist * 0.02;
    if (score > top) { top = score; best = q; }
  }
  return best;
}

/**
 * A house's chimney, if it has one (two houses in nine): up the outside of a gable end of its biggest
 * piece, in the middle of that wall (under the ridge), with the fireplace behind it indoors. `rects` and
 * `doors` ([[x, z]], each doorway) in the building's own frame; `runs`: its outside walls (wallRuns).
 * { run, u, w, d, top }: the wall it stands against (one of `runs`), how far along it, how wide and deep
 * it is, and where its top is. Null without one. The map keeps the hearth clear by this (shared/world.js),
 * and the page builds the stack and the fireplace by it (client/exterior.js, client/interior.js).
 */
export function chimneyAt(r, rects, doors, runs) {
  if ((r.type !== 'home' && r.type !== 'farmhouse') || !r.roof || !r.real) return null;
  const id = (r.look ?? r.bldg ?? 1) | 0;
  if (hash(id * 71 + 29) % 9 >= 2) return null;
  let big = null;
  for (const q of rects) if (!big || (q[2] - q[0]) * (q[3] - q[1]) > (big[2] - big[0]) * (big[3] - big[1])) big = q;
  // (the ridge runs along the piece's longer side: client/chunkgeo.js roofPiece)
  const [x0, z0, x1, z1] = big, alongX = x1 - x0 >= z1 - z0, span = alongX ? z1 - z0 : x1 - x0, mid = alongX ? (z0 + z1) / 2 : (x0 + x1) / 2;
  if (span < 4.5) return null;
  const ends = runs.filter((q) => (alongX ? q.nx !== 0 && (Math.abs(q.at - x0) < 0.01 || Math.abs(q.at - x1) < 0.01) : q.nz !== 0 && (Math.abs(q.at - z0) < 0.01 || Math.abs(q.at - z1) < 0.01))
    && q.a <= mid - 1.4 && q.b >= mid + 1.4
    && !doors.some(([lx, lz]) => Math.abs((alongX ? lx : lz) - q.at) < 0.5 && Math.abs((alongX ? lz : lx) - mid) < 2.0));
  if (!ends.length) return null;
  return { run: ends[hash(id * 13 + 5) % ends.length], u: mid, w: 1.24, d: 0.55, top: r.top + Math.min(3.2, (span + 0.8) * 0.38) + 0.7 };
}

/**
 * How far gone a building is, 0 (as new) to 1, from its own number (`look`: its row in the county data,
 * which never changes). A place somebody runs (a named one: `name` on its record, `nm` on its walls) is
 * looked after; so, mostly, is a public building; a barn or a warehouse has seen more weather.
 */
export function wearOf(r) {
  const t = r.type, wear = ((hash(((r.look ?? r.bldg ?? 1) | 0) * 31 + 17)) & 255) / 255;
  return r.name || r.nm ? wear * 0.4 : t === 'civic' ? wear * 0.6 : t === 'barn' || t === 'warehouse' ? 0.25 + wear * 0.75 : wear;
}
/** The state a building is in: 0 kept up, 1 worn, 2 derelict. The same from its record and from any of its walls. */
export const condOf = (r) => { const wear = wearOf(r); return wear < 0.45 ? 0 : wear < 0.8 ? 1 : 2; };
