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
