// Walking every landing's and fish camp's pier and steps (shared/world.js pierAndSteps), for the
// landing tests on the test map and on the real county.
import { moveWithCollision, platformTop, standAt, rampTop, PLAYER_RADIUS } from '../../shared/world.js';
import RIVER from '../../shared/data/river.json' with { type: 'json' };

const P = RIVER.pier;
/** A box's own frame: its middle, the way its length runs, half its length and half its width. */
export const frame = (b) => (b.ang !== undefined ? { cx: b.cx, cz: b.cz, ca: b.ca, sa: b.sa, hw: b.hw, hd: b.hd }
  : { cx: (b.minX + b.maxX) / 2, cz: (b.minZ + b.maxZ) / 2, ca: 1, sa: 0, hw: (b.maxX - b.minX) / 2, hd: (b.maxZ - b.minZ) / 2 });

/**
 * Every pier on the map (a pier's length runs out toward the water) with the flights of steps that
 * come down onto it and the level landing at their top, if it has one (`landing`, else null).
 */
export function piersOf(map) {
  const jet = map.boxes.filter((b) => b.type === 'jetty'), flights = jet.filter((b) => b.ramp);
  const isPier = (b) => !b.ramp && Math.abs((b.y0 || 0) + b.h - P.top) < 1e-9, tops = jet.filter((b) => !b.ramp && !isPier(b));
  return jet.filter(isPier).map((pier) => {
    const F = frame(pier);
    const sOf = (x, z) => (x - F.cx) * F.ca + (z - F.cz) * F.sa, latOf = (x, z) => -(x - F.cx) * F.sa + (z - F.cz) * F.ca;
    const own = (b) => { const f = frame(b); return Math.abs(latOf(f.cx, f.cz)) < 0.05 && Math.hypot(f.cx - F.cx, f.cz - F.cz) < 60; };
    const dock = map.docks.find((q) => Math.hypot(q.x - F.cx, q.z - F.cz) < 30);
    return { pier, F, sOf, latOf, flights: flights.filter(own), landing: tops.find(own) || null, name: dock ? dock.name : `fish camp pier at ${Math.round(F.cx)}, ${Math.round(F.cz)}` };
  });
}

/**
 * Walk one pier: from the ground above the top of its steps down them and out to its end, then back
 * up. Returns what a walker would notice: where they stuck (null if nowhere), the biggest drop and
 * rise in one 8 cm move, how far they ever stood inside a board (`sunk`), whether they reached the
 * deck, and how far the top of the steps (or the landing they end on) stands above the ground they
 * step off onto (`topStep`).
 */
export function walkPier(map, { pier, F, sOf, latOf, flights, landing }) {
  const T = map.terrain, near = (x, z, r) => map.grid.near(x, z, r, [], true), ux = F.ca, uz = F.sa;
  const up = landing ? [...flights, landing] : flights;
  const sTop = up.length ? Math.min(...up.map((b) => sOf(frame(b).cx, frame(b).cz) - frame(b).hw)) : -F.hw;
  let x = F.cx + ux * (sTop - 0.4), z = F.cz + uz * (sTop - 0.4), y = standAt(near(x, z, 3), T, x, z);
  let drop = 0, sunk = 0, stuck = null, onDeck = false;
  for (let i = 0; i < 1500; i++) {
    const p = moveWithCollision(x, z, ux * 0.08, uz * 0.08, PLAYER_RADIUS, near(x, z, 4), T, y, 0, true);
    const s = sOf(p.x, p.z);
    if (Math.hypot(p.x - x, p.z - z) < 0.02) { stuck = `going down, ${s.toFixed(1)} m along`; break; }
    if (Math.abs(latOf(p.x, p.z)) > 0.3) { stuck = `pushed aside going down, ${s.toFixed(1)} m along`; break; }
    drop = Math.max(drop, y - p.y);
    const over = platformTop(near(p.x, p.z, 3), p.x, p.z, p.y + 0.45);
    if (over > p.y + 0.01) sunk = Math.max(sunk, over - p.y);
    x = p.x; z = p.z; y = p.y;
    if (Math.abs(y - P.top) < 1e-6 && s > -F.hw + 0.5) onDeck = true;
    if (s > F.hw - 0.3) break;
  }
  let rise = 0, topStep = 0;
  x = F.cx + ux * (F.hw - 0.4); z = F.cz + uz * (F.hw - 0.4); y = P.top;
  for (let i = 0; i < 1500 && !stuck; i++) {
    const p = moveWithCollision(x, z, -ux * 0.08, -uz * 0.08, PLAYER_RADIUS, near(x, z, 4), T, y, 0, true);
    const s = sOf(p.x, p.z);
    if (Math.hypot(p.x - x, p.z - z) < 0.02) { stuck = `going up, ${s.toFixed(1)} m along`; break; }
    if (Math.abs(latOf(p.x, p.z)) > 0.3) { stuck = `pushed aside going up, ${s.toFixed(1)} m along`; break; }
    rise = Math.max(rise, p.y - y);
    x = p.x; z = p.z; y = p.y;
    if (s < sTop + 0.15) { topStep = y - T.height(x, z); break; }
  }
  return { stuck, drop, sunk, rise, onDeck, topStep };
}

/** How little a flight's walking line clears the ground under its middle (metres), bank side of the pier's head. */
export function flightClearance(map, flight, pierFrame) {
  const T = map.terrain, f = frame(flight);
  let least = Infinity;
  for (let a = -f.hw + 0.05; a <= f.hw - 0.05; a += 0.1) {
    const x = f.cx + f.ca * a, z = f.cz + f.sa * a, g = T.height(x, z);
    if (g < P.top - 0.02) continue;   // (over the pier's own deck, where the bank has gone under it)
    least = Math.min(least, rampTop(flight, x, z) - g);
  }
  return least;
}
