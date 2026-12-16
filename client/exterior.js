// The outside of the county's real buildings, past their walls and roofs: what their owners, and the two
// years since, have done to them.
//
// Two things are drawn here. What stands in a yard (pushYard) is in the map, solid, the same for the
// server and every player (shared/world.js puts it there): porch chairs and plant pots, the air
// conditioner and the bins, a gas tank, firewood, a shop's ice chest and its dumpster, a barn's trough,
// a warehouse's pallets, the junk dumped at a derelict place. What hangs on the walls (pushOutside) is
// for looking at only: a mat and a light at a kept house's door, flower boxes, a window unit, the meter;
// the mark a search team sprayed by a derelict one's door; posters in a shop's glass; a barn's white trim
// and the door slid open on its rail; a warehouse's roll-up doors; the flag at a public building.
//
// Each building's own number picks what it has, and its state (shared/bldg.js condOf: kept, worn or
// derelict) is the same one its rooms and its paint show, so a place reads the same inside and out.
import { hash, pushBox, pushQuad, pushBeam, frameOf, wallRuns } from './geo.js';
import { styleOf, windowsOf, shopFront, chimneyOf, wallPanel, onWall, shopArt, WIN, ART, ART_AT, artUV } from './interior.js';

const TERRA = [0.62, 0.36, 0.25], LEAF = [[0.22, 0.38, 0.19], [0.28, 0.44, 0.2], [0.2, 0.34, 0.22]], DEAD = [0.46, 0.38, 0.24];
const BLOOM = [[0.8, 0.35, 0.45], [0.88, 0.76, 0.3], [0.9, 0.88, 0.84], [0.72, 0.28, 0.26], [0.6, 0.45, 0.75]];
const DOORMAT = [[0.36, 0.28, 0.2], [0.25, 0.3, 0.26], [0.42, 0.2, 0.18], [0.3, 0.3, 0.33]];
const SEAT = [[0.9, 0.9, 0.87], [0.33, 0.24, 0.16], [0.2, 0.33, 0.25], [0.5, 0.36, 0.22], [0.62, 0.6, 0.55]];
const IRON = [0.13, 0.13, 0.14], LENS = [0.93, 0.9, 0.78], METER = [0.6, 0.61, 0.62], PIPE = [0.5, 0.51, 0.52], GALV = [0.66, 0.68, 0.7];
const CANS = [[0.16, 0.3, 0.2], [0.25, 0.26, 0.28], [0.18, 0.24, 0.36]], AC = [0.78, 0.77, 0.72], GRILLE = [0.4, 0.4, 0.39];
const BRICKS = [[0.56, 0.3, 0.24], [0.5, 0.27, 0.22], [0.62, 0.38, 0.3], [0.45, 0.25, 0.2]];
const BARN_TRIM = [0.9, 0.89, 0.85], RAIL = [0.16, 0.16, 0.17], ROLLUP = [0.74, 0.75, 0.74], RIB = [0.55, 0.56, 0.56], BOLLARD = [0.86, 0.7, 0.14];
const RUST = [0.45, 0.27, 0.18], WOODS = [[0.5, 0.38, 0.24], [0.42, 0.31, 0.2], [0.56, 0.44, 0.3], [0.36, 0.27, 0.18]], PALLET = [0.62, 0.5, 0.34], SPLIT = [0.74, 0.61, 0.42];
const PAPERS = [[0.16, 0.26, 0.5], [0.6, 0.16, 0.14], [0.82, 0.68, 0.16]], BINS = [[0.2, 0.27, 0.22], [0.22, 0.23, 0.25], [0.3, 0.2, 0.14]], DRUMS = [[0.16, 0.26, 0.46], [0.5, 0.14, 0.12], [0.12, 0.12, 0.13], [0.58, 0.49, 0.2]];
const DUMP = [[0.14, 0.3, 0.2], [0.16, 0.22, 0.4], [0.36, 0.2, 0.14]], WHITE = [0.9, 0.9, 0.88], CONC = [0.62, 0.61, 0.58], TYRE = [0.1, 0.1, 0.11];
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
/** A colour as the weather leaves it: a little duller on a worn thing, rust and dirt on a derelict one. */
const worn = (c, cd, rust = RUST) => (cd === 2 ? mix(mul(c, 0.8), rust, 0.3) : cd === 1 ? mul(c, 0.92) : c);

/**
 * A round bar or drum from `a` to `b` ([x, y, z] each), `r` in radius, with `n` sides (an even number):
 * a barrel, a gas tank, a plant pot. `cap`: the colour of its two ends (left off without one).
 */
export function pushTube(buf, a, b, r, n, color, cap = null) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return;
  const d = [dx / len, dy / len, dz / len], hl = Math.hypot(d[0], d[2]);
  const s = hl < 1e-6 ? [1, 0, 0] : [d[2] / hl, 0, -d[0] / hl], u = hl < 1e-6 ? [0, 0, 1] : [-d[0] * d[1] / hl, hl, -d[1] * d[2] / hl];
  const ring = (e) => Array.from({ length: n }, (_, i) => { const t = (i + 0.5) / n * Math.PI * 2, c = Math.cos(t) * r, q = Math.sin(t) * r; return [e[0] + s[0] * c + u[0] * q, e[1] + s[1] * c + u[1] * q, e[2] + s[2] * c + u[2] * q]; });
  const A = ring(a), Bq = ring(b);
  // Each face is laid so that it looks the way `out` points (turned over if it doesn't).
  const face = (p, out, c) => {
    const ax = p[1][0] - p[0][0], ay = p[1][1] - p[0][1], az = p[1][2] - p[0][2], bx = p[3][0] - p[0][0], by = p[3][1] - p[0][1], bz = p[3][2] - p[0][2];
    const k = (ay * bz - az * by) * out[0] + (az * bx - ax * bz) * out[1] + (ax * by - ay * bx) * out[2];
    pushQuad(buf, k >= 0 ? p : [p[0], p[3], p[2], p[1]], c);
  };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    face([A[i], Bq[i], Bq[j], A[j]], [(A[i][0] + A[j][0]) / 2 - a[0], (A[i][1] + A[j][1]) / 2 - a[1], (A[i][2] + A[j][2]) / 2 - a[2]], color);
  }
  if (cap) for (let i = 1; i + 2 < n; i += 2) {   // an end as quads (an octagon is three of them)
    face([A[0], A[i], A[i + 1], A[i + 2]], [-d[0], -d[1], -d[2]], cap);
    face([Bq[0], Bq[i], Bq[i + 1], Bq[i + 2]], d, cap);
  }
}

/**
 * What stands in a building's yard: one solid box in the map each (shared/world.js YARD: `furn` its kind,
 * `fr` the way it faces, out from the wall behind it; `fl` along the wall by `fd` out; `gy` the ground;
 * `cd` the state of the place), drawn here with its real parts. `B`: the chunk's buffers.
 */
export function pushYard(B, b) {
  const buf = B.yard, fx = b.fr?.[0] ?? 0, fz = b.fr?.[1] ?? 1, ca = fz, sa = -fx, ang = Math.atan2(-fx, fz);
  const cx = b.cx ?? (b.minX + b.maxX) / 2, cz = b.cz ?? (b.minZ + b.maxZ) / 2, y = b.gy ?? b.y0 ?? 0;
  const L = b.fl || 1, D = b.fd || 1, s = b.fs || 1, cd = b.cd || 0;
  const pick = (list, k = 0) => list[(s >> k) % list.length];
  // A part `w` along by `d` deep, its middle `u` along and `v` out from the middle of the box (its back, against the wall, is -D/2).
  const P = (u, v, y0, h, w, d, c, noBottom = true) => pushBox(buf, { ang, ca, sa, cx: cx + ca * u - sa * v, cz: cz + sa * u + ca * v, hw: w / 2, hd: d / 2, y0: y + y0, h }, c, 0, noBottom);
  const at = (u, v, yy) => [cx + ca * u - sa * v, y + yy, cz + sa * u + ca * v];
  // Anything standing on the ground goes a hand down into it, so none of it floats on a slope.
  const DOWN = -0.12;
  switch (b.furn) {
    case 'chair': {   // a porch chair, its back to the wall
      const c = worn(pick(SEAT), cd);
      P(0, 0.02, 0.4, 0.05, 0.52, 0.5, c);
      P(0, -0.24, 0.4, 0.5, 0.52, 0.05, c);
      for (const k of [-1, 1]) { P(k * 0.27, 0.02, DOWN, 0.6 - DOWN, 0.045, 0.52, c); P(k * 0.27, 0.02, 0.6, 0.035, 0.07, 0.56, c); }
      break;
    }
    case 'pot': {   // a plant in a pot: a shrub, a fern or flowers; on a worn porch, what's left of one
      const kind = s % 3, leaf = cd ? DEAD : pick(LEAF, 2);
      pushTube(buf, at(0, 0, DOWN), at(0, 0, 0.34), 0.19, 8, worn(TERRA, cd), [0.22, 0.17, 0.12]);
      if (kind === 0) { P(0, 0, 0.3, 0.26, 0.4, 0.4, leaf); P(0, 0, 0.56, 0.2, 0.28, 0.28, mul(leaf, 1.1)); }
      else if (kind === 1) { P(0, 0, 0.3, 0.16, 0.44, 0.44, leaf); P(0, 0, 0.46, 0.1, 0.24, 0.24, mul(leaf, 1.12)); }
      else { P(0, 0, 0.3, 0.2, 0.36, 0.36, leaf); if (!cd) for (const [du, dv] of [[-0.1, 0.06], [0.09, -0.08], [0.02, 0.11]]) P(du, dv, 0.5, 0.07, 0.11, 0.11, pick(BLOOM, 4 + Math.round(du * 30))); }
      break;
    }
    case 'acunit': {   // the outdoor half of the air conditioning, on its slab
      const c = worn(AC, cd);
      P(0, 0, DOWN, 0.08 - DOWN, L, D, CONC);
      P(0, 0, 0.08, 0.8, L - 0.08, D - 0.08, c);
      for (const k of [-1, 1]) P(k * (L / 2 - 0.035), 0, 0.16, 0.62, 0.012, D - 0.2, GRILLE);
      P(0, D / 2 - 0.035, 0.16, 0.62, L - 0.2, 0.012, GRILLE);
      P(0, 0, 0.88, 0.02, L - 0.3, D - 0.3, GRILLE);
      break;
    }
    case 'cans': {   // two bins on wheels; at a derelict place, one on its side
      for (const k of [-1, 1]) {
        const c = worn(pick(CANS, k + 2), cd), u = k * 0.34;
        if (cd === 2 && k > 0) { P(u - 0.02, 0.0, 0, 0.56, 0.6, D - 0.04, c); P(u - 0.02, 0, 0.56, 0.02, 0.5, D - 0.2, mul(c, 0.7)); continue; }
        P(u, 0, DOWN, 0.9 - DOWN, 0.56, 0.56, c);
        P(u, 0.02, 0.9, 0.07, 0.6, 0.6, mul(c, 0.78));
        P(u, D / 2 - 0.02, 0.78, 0.05, 0.4, 0.04, mul(c, 0.6));
      }
      break;
    }
    case 'tank': {   // a gas tank on its two feet
      const c = worn(WHITE, cd), yc = 0.62, r = 0.36;
      pushTube(buf, at(-L / 2 + 0.2, 0, yc), at(L / 2 - 0.2, 0, yc), r, 8, c, c);
      for (const k of [-1, 1]) { pushTube(buf, at(k * (L / 2 - 0.2), 0, yc), at(k * (L / 2 - 0.06), 0, yc), r * 0.72, 8, c, c); P(k * (L / 2 - 0.5), 0, DOWN, 0.3 - DOWN, 0.1, 0.56, CONC); }
      P(0, 0, yc + r - 0.03, 0.14, 0.2, 0.2, mul(c, 0.82));
      break;
    }
    case 'woodpile': {   // split firewood stacked between two posts: what shows is its cut ends, no two the same size, and the dark of the stack between them
      for (const k of [-1, 1]) P(k * (L / 2 - 0.04), 0, DOWN, 1.08 - DOWN, 0.07, 0.07, WOODS[3]);
      const rows = cd === 2 ? 3 : 6, rh = 0.165, span = L - 0.2;
      P(0, 0, DOWN, rows * rh - 0.04 - DOWN, span - 0.06, Math.max(0.1, D - 0.3), mul(WOODS[3], 0.55));
      for (let i = 0; i < rows; i++) {
        // (Each row is cut up differently, so the joints never line up into a grid.)
        let u = -span / 2 + (hash(s + i * 53) % 5) * 0.012;
        for (let j = 0; u < span / 2 - 0.08; j++) {
          const k = hash(s + i * 31 + j * 7), w = Math.min(0.15 + (k % 6) * 0.022, span / 2 - u), h = rh - 0.014 - (k % 3) * 0.012;
          const c = k % 11 === 0 ? mul(WOODS[0], 0.95) : mul(SPLIT, 0.88 + (k % 5) * 0.03);   // (the odd one bark side out)
          P(u + w / 2, ((k % 5) - 2) * 0.014, i * rh + (i ? 0 : DOWN), h - (i ? 0 : DOWN), w - 0.02, D - 0.05 - (k % 4) * 0.04, c);
          u += w;
        }
      }
      break;
    }
    case 'junk': {   // what got dumped: a dead fridge, a mattress against the wall, a stack of tyres, a broken couch
      const k = s % 4;
      if (k === 0) { P(0, 0, DOWN, 0.7 - DOWN, L - 0.1, 0.72, worn(WHITE, 2)); P(-0.25, 0.365, 0.05, 0.6, 0.02, 0.01, GRILLE); P(L / 2 - 0.5, 0, 0.7, 0.3, 0.5, 0.45, mul(WOODS[0], 0.9)); }
      else if (k === 1) { pushBeam(buf, at(0, D / 2 - 0.1, 0), at(0, -D / 2 + 0.12, 1.05), L - 0.2, 0.18, [0.62, 0.6, 0.54]); P(L / 2 - 0.35, 0.1, DOWN, 0.4 - DOWN, 0.5, 0.45, mul(WOODS[1], 0.9)); }
      else if (k === 2) { for (let i = 0; i < 3; i++) pushTube(buf, at(-0.4 + (i === 2 ? 0.06 : 0), 0, i * 0.21 + (i ? 0 : DOWN)), at(-0.4 + (i === 2 ? 0.06 : 0), 0, i * 0.21 + 0.2), 0.34, 8, TYRE, [0.06, 0.06, 0.07]); P(0.45, 0, DOWN, 0.5 - DOWN, 0.6, 0.6, mul(WOODS[2], 0.85)); }
      else { const c = [0.36, 0.33, 0.3]; P(0, 0.05, DOWN, 0.42 - DOWN, L - 0.1, D - 0.15, c); P(0, -D / 2 + 0.16, 0.42, 0.4, L - 0.1, 0.24, c); P(-L / 2 + 0.14, 0.05, 0.42, 0.2, 0.18, D - 0.15, c); P(0.2, 0.1, 0.42, 0.1, 0.7, 0.5, mul(c, 1.15)); }
      break;
    }
    case 'bin': {   // a street bin with its hood
      const c = worn(pick(BINS), cd);
      P(0, 0, DOWN, 0.78 - DOWN, 0.48, 0.48, c);
      P(0, 0, 0.78, 0.05, 0.42, 0.42, IRON);
      P(0, 0, 0.83, 0.12, 0.54, 0.54, mul(c, 0.85));
      break;
    }
    case 'paperbox': {   // a newspaper box on its post
      const c = worn(pick(PAPERS), cd);
      P(0, 0, DOWN, 0.04 - DOWN, 0.4, 0.4, IRON);
      P(0, 0, 0.04, 0.42, 0.1, 0.1, IRON);
      P(0, 0, 0.46, 0.58, 0.46, 0.42, c);
      P(0, 0.212, 0.6, 0.34, 0.36, 0.006, cd === 2 ? [0.12, 0.12, 0.12] : [0.82, 0.8, 0.72]);
      break;
    }
    case 'icebox': {   // an ice chest out front of a shop: two doors, its name across the top
      const c = worn(WHITE, cd);
      P(0, 0, DOWN, 1.7 - DOWN, L, D - 0.04, c);
      P(0, D / 2 - 0.015, 1.36, 0.3, L, 0.01, worn([0.2, 0.36, 0.62], cd));
      for (const k of [-1, 1]) { P(k * L / 4, D / 2 - 0.012, 0.2, 1.1, L / 2 - 0.08, 0.012, mul(c, 0.93)); P(k * 0.07, D / 2, 0.7, 0.3, 0.03, 0.03, GRILLE); }
      sign(B, 'ice', at(0, D / 2 + 0.003, 1.51), [ca, sa], [fx, fz], 0.5, cd === 2 ? 0.7 : 1);
      break;
    }
    case 'bench': {   // a slatted bench on iron ends
      const c = worn(pick(WOODS, 3), cd);
      for (const k of [-1, 1]) { P(k * (L / 2 - 0.06), 0, DOWN, 0.44 - DOWN, 0.05, D - 0.08, IRON); P(k * (L / 2 - 0.06), -D / 2 + 0.07, 0.44, 0.41, 0.05, 0.06, IRON); }
      for (const v of [-0.1, 0.04, 0.18]) P(0, v, 0.44, 0.035, L, 0.11, c);
      for (const yy of [0.56, 0.72]) P(0, -D / 2 + 0.07, yy, 0.11, L, 0.035, c);
      break;
    }
    case 'dumpster': {   // a steel bin with its two lids
      const c = worn(pick(DUMP), cd);
      P(0, 0, DOWN, 1.1 - DOWN, L, D - 0.1, c);
      for (const k of [-1, 1]) { P(k * (L / 4), 0.02, 1.1, 0.05, L / 2 - 0.03, D - 0.04, [0.1, 0.1, 0.11]); P(k * (L / 2 + 0.03), 0, 0.5, 0.2, 0.06, 0.5, mul(c, 0.8)); }
      P(0, D / 2 - 0.045, 0.3, 0.6, L - 0.3, 0.008, mul(c, 0.88));
      break;
    }
    case 'pallets': {   // a stack of pallets, a carton or a drum left on top
      const n = 3 + (s % 3);
      for (let i = 0; i < n; i++) {
        const y0 = i * 0.145, sk = ((hash(s + i) % 5) - 2) * 0.02, c = mul(PALLET, 0.85 + (hash(s + i * 3) % 4) * 0.05);
        for (const v of [-D / 2 + 0.07, 0, D / 2 - 0.07]) P(sk, v, y0 + (i ? 0 : DOWN), 0.1 - (i ? 0 : DOWN), L - 0.04, 0.09, mul(c, 0.85), i > 0);
        P(sk, 0, y0 + 0.1, 0.035, L, D, c, false);
      }
      if (s % 2) P(0.1, -0.05, n * 0.145, 0.9 - n * 0.145 - 0.02, 0.6, 0.5, [0.66, 0.54, 0.38]);
      break;
    }
    case 'planter': {   // a concrete planter and what grows in it
      P(0, 0, DOWN, 0.5 - DOWN, L, D, CONC);
      P(0, 0, 0.5, 0.02, L - 0.16, D - 0.16, [0.24, 0.19, 0.14]);
      if (cd < 2) { const leaf = cd ? mix(pick(LEAF, 2), DEAD, 0.5) : pick(LEAF, 2); P(0, 0, 0.5, 0.3, L - 0.24, D - 0.24, leaf); P(0.05, -0.04, 0.8, 0.15, L - 0.5, D - 0.5, mul(leaf, 1.12)); }
      break;
    }
    case 'barrel':
    case 'drums': {   // steel drums: one, or a pair
      for (const u of b.furn === 'drums' ? [-0.33, 0.33] : [0]) {
        const c = worn(pick(DRUMS, u > 0 ? 3 : 0), Math.max(cd, (s >> 6) % 2));
        pushTube(buf, at(u, 0, DOWN), at(u, 0, 0.9), 0.29, 8, c, mul(c, 0.7));
        for (const yy of [0.28, 0.6]) pushTube(buf, at(u, 0, yy), at(u, 0, yy + 0.03), 0.305, 8, mul(c, 0.8));
      }
      break;
    }
    case 'trough': {   // a galvanised stock tank, water in it yet
      const c = worn(GALV, cd);
      P(0, 0, DOWN, 0.6 - DOWN, L - 0.04, D - 0.04, c);
      P(0, 0, 0.6, 0.02, L, D, mul(c, 0.86));
      P(0, 0, 0.605, 0.02, L - 0.12, D - 0.12, cd === 2 ? [0.2, 0.22, 0.14] : [0.16, 0.26, 0.28]);
      break;
    }
    default:
      P(0, 0, DOWN, b.h, L, D, WOODS[0]);
  }
}

/**
 * A sign from the picture sheet (client/roomtex.js), flat, its middle at `c` ([x, y, z]), running along
 * `along` ([x, z], level) and facing `out` ([x, z]); `scale` times its own size. Into the chunk's `signs`.
 */
function sign(B, name, c, along, out, scale = 1, shade = 1) {
  const i = ART_AT[name];
  if (i === undefined) return;
  const [, w, h] = ART[i], [u0, v0, u1, v1] = artUV(i), hw = w * scale / 2, hh = h * scale / 2;
  // Left to right for whoever faces it: their right hand is (out.z, -out.x).
  const rx = out[1], rz = -out[0], k = along[0] * rx + along[1] * rz >= 0 ? 1 : -1, ax = along[0] * k, az = along[1] * k;
  pushQuad(B.signs, [[c[0] - ax * hw, c[1] - hh, c[2] - az * hw], [c[0] + ax * hw, c[1] - hh, c[2] + az * hw], [c[0] + ax * hw, c[1] + hh, c[2] + az * hw], [c[0] - ax * hw, c[1] + hh, c[2] - az * hw]],
    [shade, shade, shade], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
}

/** A flat panel lying on a roof or the ground, whichever way round its corners are given: laid to face up. */
function quadUp(buf, p, c) {
  const ax = p[1][0] - p[0][0], az = p[1][2] - p[0][2], bx = p[3][0] - p[0][0], bz = p[3][2] - p[0][2];
  pushQuad(buf, az * bx - ax * bz >= 0 ? p : [p[0], p[3], p[2], p[1]], c);
}
// Grime (the chunk's `grime`: it darkens whatever is behind it, by the colour given; white leaves it be).
// As multipliers, before albedoOf: dirt washed down a wall, rust off a fixing, the green of mildew, soot.
const DIRT = [0.76, 0.73, 0.67], RUSTY = [0.84, 0.64, 0.48], MOSS = [0.7, 0.78, 0.62], CLEAN = [1, 1, 1];
const TARPS = [[0.42, 0.52, 0.66], [0.45, 0.53, 0.62], [0.55, 0.57, 0.58], [0.4, 0.5, 0.42]];   // two years in the sun: faded, not electric

/**
 * What hangs on the outside of one of the county's real buildings, by the kind of place it is and the
 * state it is in (see the top of this file). For looking at only: all of it is on a wall or a roof, out
 * of anybody's way. `r`: its record, with `yard` (what stands against its walls, and its ladder, each
 * [x0, z0, x1, z1, top, kind] in its own frame: nothing is hung where one of those is), for a shop
 * `front` (a point on the road it faces), and `boards` (the name boards on its walls, each
 * [wall, from, to, y0, y1]: nothing else is hung there either). `wall`: { color } its paint.
 * Into the chunk's buffers: `decor` and `signs` (seen from close by), `lamps` (lit by night), `grime`,
 * and what shows from a distance (a chimney, a barn's trim and doors, a tarp on a roof) with the walls.
 */
export function pushOutside(B, r, wall = null) {
  if (!r.real || !r.rects || r.pad === undefined) return;
  const f = frameOf(r), runs = wallRuns(f.rects), st = styleOf(r), cd = st.cond, t = r.type, fy = r.pad, s = hash(st.seed ^ 0x2f6b1d);
  const wallTop = r.top - (r.roof ? 0 : 0.3);
  if (wallTop - fy < 2.0) return;
  const D = B.decor, homey = t === 'home' || t === 'farmhouse', shop = t === 'building' || t === 'civic', lit = st.lit;
  const paint = wall?.color || [0.7, 0.7, 0.68];
  let n = 0;
  const rnd = () => ((hash(s + (n++) * 7919) >>> 8) & 0xffff) / 65536;   // 0 up to (never) 1: the building's own numbers
  // A wall as interior.js's helpers take one (onWall, wallPanel): `out` is then out from its outside face.
  const R = (q) => (q.R ||= { along: q.nz ? 'x' : 'z', at: q.at, n: q.nx || q.nz });
  const box = (buf, q, u, out, y0, h, w, d, c, nb = false) => onWall(f, buf, R(q), u, out, y0, h, w, d, c, nb);
  const flat = (buf, q, u, out, yc, w, h, c, uv = null, tilt = 0) => wallPanel(f, buf, R(q), u, out, yc, w, h, c, uv, tilt);
  const pt = (q, u, out, y) => { const [wx, wz] = f.W(q.nz ? u : q.at + q.nx * out, q.nz ? q.at + q.nz * out : u); return [wx, y, wz]; };
  const art = (q, name, u, yc, k = 1, shade = 1, tilt = 0, out = 0.03) => { const i = ART_AT[name]; if (i !== undefined) flat(B.signs, q, u, out, yc, ART[i][1] * k, ART[i][2] * k, [shade, shade, shade], artUV(i), tilt); };
  // A box with the wall's own texture on it (brick): `tile` metres to a repeat.
  const tbox = (buf, q, u, out, y0, h, w, d, c, tile) => { const lx = q.nz ? u : q.at + q.nx * out, lz = q.nz ? q.at + q.nz * out : u; pushBox(buf, { ang: f.ang, ca: f.ca, sa: f.sa, cx: f.ox + lx * f.ca - lz * f.sa, cz: f.oz + lx * f.sa + lz * f.ca, hw: (q.nz ? w : d) / 2, hd: (q.nz ? d : w) / 2, y0, h }, c, tile, true); };
  // Stains: one washed down the wall from (u, y1) to y0, `w` wide; a band along the wall, darkest at `yd`; a patch.
  const gp = (q, u, y) => pt(q, u, 0.022, y);
  const streak = (q, u, y1, y0, w, c) => {
    const ym = y1 - (y1 - y0) * 0.38, m = [(1 + c[0]) / 2, (1 + c[1]) / 2, (1 + c[2]) / 2], h = w / 2;
    pushQuad(B.grime, [gp(q, u - h, ym), gp(q, u, ym), gp(q, u, y1), gp(q, u - h, y1)], CLEAN, null, [CLEAN, m, c, CLEAN]);
    pushQuad(B.grime, [gp(q, u, ym), gp(q, u + h, ym), gp(q, u + h, y1), gp(q, u, y1)], CLEAN, null, [m, CLEAN, CLEAN, c]);
    pushQuad(B.grime, [gp(q, u - h, y0), gp(q, u, y0), gp(q, u, ym), gp(q, u - h, ym)], CLEAN, null, [CLEAN, CLEAN, m, CLEAN]);
    pushQuad(B.grime, [gp(q, u, y0), gp(q, u + h, y0), gp(q, u + h, ym), gp(q, u, ym)], CLEAN, null, [CLEAN, CLEAN, CLEAN, m]);
  };
  const band = (q, a, b, yd, yc, c) => pushQuad(B.grime, [gp(q, a, yd), gp(q, b, yd), gp(q, b, yc), gp(q, a, yc)], CLEAN, null, [c, c, CLEAN, CLEAN]);
  const blotch = (q, u, yc, w, h, c) => {
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pushQuad(B.grime, [gp(q, u, yc), gp(q, u + sx * w / 2, yc), gp(q, u + sx * w / 2, yc + sy * h / 2), gp(q, u, yc + sy * h / 2)], CLEAN, null, [c, CLEAN, CLEAN, CLEAN]);
  };

  // ---- what is on each wall already: doorways, windows, the chimney, a shop's glass, what stands in the yard
  const doorsL = (r.doors || []).map((d) => [...f.L(d.x, d.z), d.top ?? fy + 2.42]);
  const onRun = (q, lx, lz) => (q.nz ? Math.abs(lz - q.at) < 0.5 && lx > q.a && lx < q.b : Math.abs(lx - q.at) < 0.5 && lz > q.a && lz < q.b);
  const doorsOn = (q) => doorsL.filter(([lx, lz]) => onRun(q, lx, lz)).map(([lx, lz, top]) => [q.nz ? lx : lz, top]);
  const wins = homey || t === 'civic' ? windowsOf(r, f, runs) : [], ch = homey ? chimneyOf(r, f, runs) : null;
  const sf = r.front && shop ? shopFront(r, f, r.front) : null, sfC = sf ? (sf.nz ? sf.wx : sf.wz) : 0, sfS = sf ? (sf.nz ? sf.nz : -sf.nx) : 1;
  const sfRun = sf ? runs.find((q) => q.nx === sf.nx && q.nz === sf.nz && Math.abs(q.at - (sf.nz ? sf.wz : sf.wx)) < 0.05 && q.a <= sfC + 0.5 && q.b >= sfC - 0.5) || null : null;
  const occ = new Map(), yards = new Map();
  for (const q of runs) {
    const o = [], y = [];
    for (const [du, top] of doorsOn(q)) o.push([du - 0.98, du + 0.98, -1e9, top + 0.3]);
    for (const w of wins) if (w.run === q) o.push([w.u - 1.14, w.u + 1.14, w.y - 0.3, w.y + w.h + 0.2]);
    if (ch && ch.run === q) o.push([ch.u - ch.w / 2 - 0.15, ch.u + ch.w / 2 + 0.15, -1e9, 1e9]);
    if (q === sfRun) o.push([sfC - sf.front / 2 - 0.3, sfC + sf.front / 2 + 0.3, -1e9, 1e9]);
    for (const [x0, z0, x1, z1, top, kind] of r.yard || []) {
      const gap = q.nz ? (q.nz > 0 ? z0 - q.at : q.at - z1) : (q.nx > 0 ? x0 - q.at : q.at - x1), a = q.nz ? x0 : z0, b = q.nz ? x1 : z1;
      if (gap > -0.6 && gap < 0.5 && b > q.a && a < q.b) { const e = [a - 0.08, b + 0.08, -1e9, kind === 'ladder' ? 1e9 : top + 0.06, kind === 'ladder' ? 0 : 1]; o.push(e); y.push(e); }   // (the last: it stands clear of the wall, a hand's breadth off it)
    }
    occ.set(q, o); yards.set(q, y);
  }
  // (and the boards its names are on, with a hand's breadth round each: client/signs.js, `boards`: [[wall, from, to, y0, y1], …])
  for (const [i, a, b, y0, y1] of r.boards || []) if (runs[i]) occ.get(runs[i]).push([a - 0.12, b + 0.12, y0 - 0.12, y1 + 0.12]);
  const hit = (list, a, b, y0, y1) => list.some(([p, e, lo, hi]) => a < e && b > p && y0 < hi && y1 > lo);
  const clear = (q, a, b, y0, y1) => a >= q.a + 0.22 && b <= q.b - 0.22 && !hit(occ.get(q), a, b, y0, y1);
  const take = (q, a, b, y0, y1) => { occ.get(q).push([a, b, y0, y1]); return true; };
  /** Room for something `w` wide between the heights y0 and y1 on one of these walls: [the wall, where along it], or null. */
  const room = (list, w, y0, y1, tries = 6) => {
    for (let k = 0; k < tries && list.length; k++) {
      const q = list[Math.floor(rnd() * list.length)];
      if (q.len < w + 0.8) continue;
      const u = q.a + 0.35 + w / 2 + rnd() * (q.len - w - 0.7);
      if (clear(q, u - w / 2, u + w / 2, y0, y1)) { take(q, u - w / 2, u + w / 2, y0, y1); return [q, u]; }
    }
    return null;
  };
  const d0 = doorsL[0], q0 = d0 ? runs.find((q) => onRun(q, d0[0], d0[1])) || null : null, u0 = q0 ? (q0.nz ? d0[0] : d0[1]) : 0;
  const sides = runs.filter((q) => q !== q0 && q !== sfRun && q.len > 2.4), anyWall = sides.length ? sides : runs.filter((q) => q !== sfRun && q.len > 2.4);
  const fronts = q0 && q0 !== sfRun ? [q0] : anyWall;

  // A lamp on a wall: a lantern by a house door, a box light over a back door or high on a shed. Lit by night where somebody keeps the place.
  const lantern = (q, u, y) => {
    box(D, q, u, 0.02, y, 0.3, 0.12, 0.04, IRON);
    box(lit ? B.lamps : D, q, u, 0.105, y + 0.05, 0.19, 0.12, 0.12, lit ? LENS : [0.5, 0.5, 0.46]);
    box(D, q, u, 0.105, y + 0.24, 0.035, 0.18, 0.18, IRON);
  };
  const wallPack = (q, u, y) => {
    box(D, q, u, 0.09, y, 0.16, 0.34, 0.18, [0.24, 0.24, 0.25]);
    box(lit ? B.lamps : D, q, u, 0.1, y - 0.03, 0.035, 0.28, 0.14, lit ? LENS : [0.5, 0.5, 0.46]);
  };

  // ---- the chimney (interior.js chimneyOf: the fireplace is behind it): a brick stack with a cap and a flue
  if (ch) {
    const q = ch.run, c = worn(BRICKS[st.seed % BRICKS.length], cd, [0.34, 0.33, 0.3]);
    tbox(B.brick, q, ch.u, ch.d / 2 + 0.01, fy - 0.7, ch.top - fy + 0.7, ch.w, ch.d, c, 4);
    box(B.plain, q, ch.u, ch.d / 2 + 0.01, ch.top, 0.09, ch.w + 0.16, ch.d + 0.16, worn(CONC, cd));
    box(B.plain, q, ch.u, ch.d / 2 + 0.01, ch.top + 0.09, 0.24, 0.36, 0.3, [0.24, 0.19, 0.16]);
    if (cd) streak(q, ch.u + (rnd() - 0.5) * 0.4, ch.top - 0.2, ch.top - 2.2, 0.7, [0.6, 0.6, 0.6]);
  }

  // ---- the electricity: a meter on a side wall, its conduit up to the eaves and down into the ground
  if (rnd() < (t === 'barn' ? 0.4 : 0.9)) {
    const at = room(anyWall, 0.5, fy - 0.3, wallTop);
    if (at) {
      const [q, u] = at, c = worn(METER, cd);
      box(D, q, u, 0.06, fy + 1.3, 0.34, 0.24, 0.12, c);
      pushTube(D, pt(q, u, 0.12, fy + 1.5), pt(q, u, 0.17, fy + 1.5), 0.085, 8, [0.74, 0.77, 0.8], [0.82, 0.85, 0.87]);
      box(D, q, u, 0.035, fy + 1.64, wallTop - 0.2 - (fy + 1.64), 0.05, 0.05, PIPE);
      box(D, q, u, 0.035, fy - 0.2, 1.5, 0.04, 0.04, PIPE);
      if (cd) streak(q, u, fy + 1.3, fy + 0.2, 0.36, cd === 2 ? RUSTY : DIRT);
    }
  }

  if (homey) {
    // ---- a house: what is at its front door
    if (q0) {
      if (cd === 0 ? rnd() < 0.85 : cd === 1 && rnd() < 0.3) box(D, q0, u0, 0.52, fy + 0.03, 0.022, 0.92, 0.52, worn(DOORMAT[s % DOORMAT.length], cd), true);   // a mat on the stoop
      const k0 = rnd() < 0.5 ? -1 : 1;
      for (const k of [k0, -k0]) {   // a lantern beside the door, whichever side has the room
        const u = u0 + k * 1.14;
        if (!clear(q0, u - 0.13, u + 0.13, fy + 1.7, fy + 2.15)) continue;
        take(q0, u - 0.13, u + 0.13, fy + 1.7, fy + 2.15); lantern(q0, u, fy + 1.78);
        break;
      }
    }
    // ---- flowers in boxes under the front windows (a kept house, now and then)
    const boxes = cd === 0 && rnd() < 0.45, boxC = [[0.9, 0.9, 0.87], [0.33, 0.24, 0.16], [0.2, 0.33, 0.25]][s % 3];
    // ---- one window with an air conditioner in it
    let unit = rnd() < [0.2, 0.35, 0.15][cd] ? 1 : 0;
    for (const w of wins) {
      if (w.f !== 0) continue;
      const q = w.run, under = hit(yards.get(q), w.u - 0.62, w.u + 0.62, fy, w.y + 0.3);
      if (boxes && q === q0 && !w.board && !under) {
        box(D, q, w.u, 0.14, w.y - 0.44, 0.2, WIN.w + 0.12, 0.2, boxC);
        box(D, q, w.u, 0.14, w.y - 0.24, 0.1, WIN.w + 0.02, 0.15, LEAF[(w.k >>> 3) % LEAF.length]);
        for (let i = 0; i < 4; i++) box(D, q, w.u - 0.38 + i * 0.25 + ((w.k >>> i) & 1) * 0.04, 0.14 + (i % 2 ? 0.03 : -0.03), w.y - 0.15, 0.075, 0.11, 0.1, BLOOM[(w.k + i * 3) % BLOOM.length]);
      } else if (unit && q !== q0 && !w.board && !under && (w.k >>> 5) % 3 === 0) {
        unit = 0;
        box(D, q, w.u, 0.23, w.y + 0.02, 0.38, 0.62, 0.42, worn(AC, cd));
        box(D, q, w.u, 0.445, w.y + 0.08, 0.26, 0.5, 0.012, GRILLE);
        streak(q, w.u, w.y - 0.16, w.y - 1.0, 0.3, cd ? DIRT : [0.88, 0.87, 0.84]);
      }
      // What the rain washes off the sill, year on year (and the green that grows where it stays wet).
      if (cd && (cd === 2 || w.k % 2 === 0)) {
        const c = cd === 2 ? [0.68, 0.66, 0.6] : [0.82, 0.8, 0.76];
        for (const k of [-1, 1]) if (!hit(yards.get(q), w.u + k * 0.52 - 0.1, w.u + k * 0.52 + 0.1, fy, w.y)) streak(q, w.u + k * 0.52, w.y - 0.16, Math.max(fy + 0.25, w.y - 0.5 - ((w.k >>> (k + 2)) % 5) * 0.12), 0.2, c);
      }
    }
    // ---- a dish on the wall, up under the eaves
    if (cd < 2 && rnd() < 0.3) {
      const at = room(anyWall, 0.8, wallTop - 0.75, wallTop + 0.4);
      if (at) {
        const [q, u] = at, y = wallTop - 0.55, c = worn([0.72, 0.73, 0.74], cd);
        pushBeam(D, pt(q, u, 0, y), pt(q, u, 0.36, y + 0.16), 0.04, 0.04, IRON);
        pushTube(D, pt(q, u, 0.38, y + 0.22), pt(q, u + 0.012, 0.415, y + 0.24), 0.3, 8, c, c);
        pushBeam(D, pt(q, u, 0.4, y + 0.02), pt(q, u + 0.1, 0.72, y + 0.34), 0.02, 0.02, IRON);
        box(D, q, u + 0.1, 0.72, y + 0.3, 0.09, 0.06, 0.06, [0.3, 0.3, 0.31]);
      }
    }
    // ---- an abandoned house: the search team's mark by the door, the order to leave, the owner's last word
    if (cd === 2) {
      const at = room(fronts, 0.85, fy + 0.85, fy + 1.95);
      if (at) art(at[0], 'searched', at[1], fy + 1.4, 0.8, 0.95);
    }
    if (cd && rnd() < (cd === 2 ? 0.6 : 0.2)) { const at = room(fronts, 0.5, fy + 1.15, fy + 1.9); if (at) art(at[0], 'notice', at[1], fy + 1.52, 1, cd === 2 ? 0.8 : 0.95, (rnd() - 0.5) * 0.12); }
    if (cd && rnd() < 0.18) { const at = room(fronts, 0.65, fy + 1.2, fy + 1.9); if (at) art(at[0], 'keepout', at[1], fy + 1.55, 1, 0.92, (rnd() - 0.5) * 0.08); }
    // ---- mildew on a wall nobody has washed
    if (cd === 2) for (const q of runs) if (q.len > 4 && rnd() < 0.6) { const u = q.a + 1 + rnd() * (q.len - 2), w = 1.6 + rnd() * 1.8; if (clear(q, u - 0.2, u + 0.2, fy + 0.4, fy + 0.6)) blotch(q, u, fy + 0.5 + rnd() * 0.5, w, 1.2 + rnd() * 1.4, MOSS); }
    // ---- and on any house that has gone without paint: what the rain splashes up off the ground, and
    // (once nobody is left to clean a gutter) what runs down the wall from the eaves
    if (cd) for (const q of runs) {
      let spans = [[q.a + 0.1, q.b - 0.1]];
      for (const [du] of doorsOn(q)) spans = spans.flatMap(([a, b]) => (du + 0.85 <= a || du - 0.85 >= b ? [[a, b]] : [[a, du - 0.85], [du + 0.85, b]].filter(([p, e]) => e - p > 0.3)));
      for (const [a, b] of spans) band(q, a, b, fy + 0.2, fy + (cd === 2 ? 1.05 : 0.62), cd === 2 ? [0.66, 0.63, 0.56] : [0.86, 0.84, 0.8]);
      if (cd === 2) for (let u = q.a + 0.5 + rnd() * 2; u < q.b - 0.5; u += 1.4 + rnd() * 2.6) {
        const len = 0.5 + rnd() * 1.1, w = 0.2 + rnd() * 0.26;
        if (!hit(occ.get(q), u - w / 2, u + w / 2, wallTop - len, wallTop)) streak(q, u, wallTop - 0.02, wallTop - len, w, [0.7, 0.68, 0.62]);
      }
    }
  } else {
    // ---- anywhere that is not a house: the dirt the rain splashes up a wall, and what it washes down from the roof
    if (cd) for (const q of runs) {
      if (q === sfRun) continue;
      let spans = [[q.a + 0.1, q.b - 0.1]];
      for (const [du] of doorsOn(q)) spans = spans.flatMap(([a, b]) => (du + 0.85 <= a || du - 0.85 >= b ? [[a, b]] : [[a, du - 0.85], [du + 0.85, b]].filter(([p, e]) => e - p > 0.3)));
      if (cd === 2) for (const [a, b] of spans) band(q, a, b, fy - 0.05, fy + 0.7, DIRT);
      const metal = t === 'barn' || t === 'warehouse', c = metal ? (cd === 2 ? RUSTY : [0.9, 0.78, 0.66]) : (cd === 2 ? [0.7, 0.68, 0.62] : [0.84, 0.82, 0.78]);
      for (let u = q.a + 0.6 + rnd() * 2.5; u < q.b - 0.5; u += (cd === 2 ? 1.6 : 3) + rnd() * 3.5) {
        const len = 0.8 + rnd() * (metal ? 2.0 : 1.3), w = 0.22 + rnd() * 0.3;
        if (!hit(occ.get(q), u - w / 2, u + w / 2, wallTop - len, wallTop)) streak(q, u, wallTop - (r.roof ? 0.02 : 0.32), wallTop - len, w, c);
      }
    }
  }

  if (t === 'building') {
    // ---- a shop: what is stuck up in its glass, and the search team's mark on its boards
    if (sf && sfRun) {
      const posters = shopArt(r).glass, got = new Set();   // (what it deals in: interior.js)
      let marked = false, open = cd === 0 && !!r.name;
      sf.panes.forEach((pu, i) => {
        const u = sfC + sfS * pu, k = hash(s + i * 53);
        if (u - sf.pw / 2 < sfRun.a || u + sf.pw / 2 > sfRun.b) return;
        if (sf.boards[i]) { if (cd === 2 && !marked && k % 2 === 0) { marked = true; art(sfRun, 'searched', u, sf.y0 + sf.gh * 0.52, Math.min(0.9, (sf.pw - 0.3)), 0.95, 0, 0.124); } return; }
        if (open) { open = false; art(sfRun, 'open', u, sf.y0 + sf.gh - 0.35, Math.min(1, (sf.pw - 0.5) / 0.6), 1, 0, 0.09); return; }
        if (k % 100 >= [45, 30, 12][cd]) return;
        const name = posters[k % posters.length];
        if (got.has(name)) return;
        got.add(name);
        const [, aw, ah] = ART[ART_AT[name]], sc = Math.min(1, (sf.pw - 0.5) / aw, (sf.gh - 0.4) / ah);
        art(sfRun, name, u + ((k >>> 8) % 5 - 2) * 0.04, sf.y0 + sf.gh * (0.42 + ((k >>> 4) % 4) * 0.08), sc, [1, 0.88, 0.68][cd], cd ? ((k >>> 12) % 7 - 3) * 0.02 : 0, 0.09);
      });
    }
    if (cd === 2 && rnd() < 0.4) { const at = room(anyWall, 1.5, fy + 0.7, fy + 2.0); if (at) art(at[0], 'stillhere', at[1], fy + 1.35, 1, 0.9); }
    if (cd && rnd() < (cd === 2 ? 0.5 : 0.15)) { const at = room(fronts, 0.5, fy + 1.15, fy + 1.9); if (at) art(at[0], 'notice', at[1], fy + 1.52, 1, 0.85, (rnd() - 0.5) * 0.12); }
  }
  if (shop) {
    // ---- a shop or a public building: a light over each back door, rainwater pipes down the back and sides, a vent
    for (const q of runs) if (q !== sfRun) for (const [du, top] of doorsOn(q)) if (wallTop - top > 0.75 && clear(q, du - 0.2, du + 0.2, top + 0.31, top + 0.6)) { take(q, du - 0.2, du + 0.2, top + 0.3, top + 0.6); wallPack(q, du, top + 0.38); }
    if (!r.roof) for (let k = 0; k < 2; k++) {
      const at = room(sides, 0.36, fy - 0.5, wallTop);
      if (!at) continue;
      const [q, u] = at, c = worn([0.62, 0.63, 0.62], cd);
      box(D, q, u, 0.07, wallTop - 0.34, 0.26, 0.26, 0.14, c);
      box(D, q, u, 0.055, fy + 0.22, wallTop - 0.34 - fy - 0.22, 0.09, 0.09, c);
      pushBeam(D, pt(q, u, 0.055, fy + 0.26), pt(q, u, 0.36, fy + 0.06), 0.09, 0.09, c);
      if (cd) streak(q, u + 0.16, wallTop - 0.4, fy + 0.3, 0.34, cd === 2 ? [0.66, 0.66, 0.58] : [0.84, 0.83, 0.78]);
    }
    if (rnd() < 0.5) {
      const at = room(sides, 0.7, fy + 2.0, fy + 2.7);
      if (at && wallTop - fy > 2.9) { const [q, u] = at; box(D, q, u, 0.03, fy + 2.1, 0.46, 0.6, 0.06, worn([0.6, 0.61, 0.6], cd)); for (let i = 0; i < 4; i++) box(D, q, u, 0.066, fy + 2.15 + i * 0.1, 0.03, 0.52, 0.012, [0.2, 0.2, 0.21]); }
    }
  }
  if (t === 'civic' && q0) {
    // ---- a public building: the flag on its staff by the door (what is left of it), and what is posted there
    const k0 = rnd() < 0.5 ? -1 : 1, high = Math.min(wallTop - 1.0, fy + 2.5);
    for (const k of [k0, -k0]) {
      const u = u0 + k * 1.45;
      // (under the board the building's name is on, where that hangs over it: the tip of the staff is a metre above its foot)
      const over = (r.boards || []).filter(([i, a, b]) => runs[i] === q0 && u > a - 0.3 && u < b + 0.3), yb = over.length ? Math.min(high, Math.min(...over.map((m) => m[3])) - 1.05) : high;
      if (yb < fy + 1.9 || !clear(q0, u - 0.15, u + 0.15, yb - 0.2, yb + 0.5)) continue;
      take(q0, u - 0.15, u + 0.15, yb - 0.2, yb + 0.5);
      const a = pt(q0, u, 0.02, yb), b = pt(q0, u, 1.3, yb + 0.95);
      box(D, q0, u, 0.03, yb - 0.12, 0.26, 0.12, 0.06, IRON);
      pushBeam(D, a, b, 0.035, 0.035, [0.78, 0.78, 0.76]);
      if (cd < 2) {   // the flag hangs from the outer half of the staff, square to the wall: seen from either side
        const i = ART_AT.flag, [u0f, v0f, u1f, v1f] = artUV(i), sh = cd ? 0.78 : 1, c = [sh, sh, sh];
        const p0 = pt(q0, u, 0.5, yb + 0.365), p1 = pt(q0, u, 1.26, yb + 0.92), drop = 0.62;
        const q4 = [[p0[0], p0[1] - drop, p0[2]], [p1[0], p1[1] - drop, p1[2]], p1, p0];
        pushQuad(B.signs, q4, c, [[u1f, v0f], [u0f, v0f], [u0f, v1f], [u1f, v1f]]);
        pushQuad(B.signs, [q4[1], q4[0], q4[3], q4[2]], c, [[u0f, v0f], [u1f, v0f], [u1f, v1f], [u0f, v1f]]);
      }
      break;
    }
    for (const [name, p] of [['notice', 0.8], ['roadblock', 0.35], ['notice', 0.3]]) { if (rnd() >= p) continue; const [, aw] = ART[ART_AT[name]], at = room([q0], aw + 0.1, fy + 1.1, fy + 1.95); if (at) art(at[0], name, at[1], fy + 1.52, 1, cd ? 0.86 : 1, cd ? (rnd() - 0.5) * 0.1 : 0); }
  }
  if (t === 'barn') {
    // ---- a barn: white trim on a painted one, each door's leaf slid open on its rail, a hay door up in the gable
    const red = paint[0] > paint[2] * 1.45, trim = red ? worn(BARN_TRIM, cd, [0.42, 0.4, 0.35]) : paint.map((v) => v * 0.62), leafC = paint.map((v) => v * 0.9);
    for (const q of runs) {
      if (red) for (const u of [q.a + 0.1, q.b - 0.1]) box(B.plain, q, u, 0.035, fy - 0.4, wallTop - fy + 0.4, 0.2, 0.07, trim);
      for (const [du, top] of doorsOn(q)) {
        const H = top - fy;
        for (const k of [-1, 1]) box(B.plain, q, du + k * 0.88, 0.04, fy - 0.2, H + 0.3, 0.16, 0.08, trim);
        box(B.plain, q, du, 0.04, top, 0.16, 1.92, 0.08, trim);
        const k = [1, -1].find((kk) => du + kk * 2.75 > q.a + 0.2 && du + kk * 2.75 < q.b - 0.2 && !hit(occ.get(q).filter((e) => !e[4]), du + kk * 0.99, du + kk * 2.7, fy, top));   // (what stands in the yard is clear of the wall: the leaf slides behind it)
        if (!k) continue;
        const c = du + k * 1.83, w = 1.74;
        take(q, c - w / 2, c + w / 2, fy, top + 0.3);
        box(B.plain, q, c, 0.025, fy + 0.05, H - 0.02, w, 0.05, leafC);
        for (const y of [fy + 0.05, top - 0.11]) box(B.plain, q, c, 0.06, y, 0.14, w, 0.02, trim);
        for (const e of [-1, 1]) box(B.plain, q, c + e * (w / 2 - 0.07), 0.06, fy + 0.19, H - 0.3, 0.14, 0.02, trim);
        for (const e of [-1, 1]) pushBeam(B.plain, pt(q, c - e * (w / 2 - 0.14), 0.061, fy + 0.22), pt(q, c + e * (w / 2 - 0.14), 0.061, top - 0.14), 0.02, 0.12, trim, false);
        box(B.plain, q, du + k * 0.92, 0.07, top + 0.06, 0.06, 3.7, 0.05, RAIL);
      }
    }
    if (r.roof && f.rects.length === 1 && rnd() < 0.7) {
      const [x0, z0, x1, z1] = f.rects[0], alongX = x1 - x0 >= z1 - z0, rh = Math.min(3.2, ((alongX ? z1 - z0 : x1 - x0) + 0.8) * 0.38);
      const gable = runs.filter((q) => (alongX ? q.nx !== 0 : q.nz !== 0) && q.len > 4)[s % 2] || null;
      if (gable && rh > 1.7) {
        const m = (gable.a + gable.b) / 2, y = r.top + 0.12;
        box(B.plain, gable, m, 0.41, y, 0.95, 0.86, 0.03, [0.08, 0.07, 0.06]);
        for (const e of [-1, 1]) box(B.plain, gable, m + e * 0.48, 0.42, y - 0.06, 1.1, 0.1, 0.05, trim);
        for (const yy of [y - 0.08, y + 0.95]) box(B.plain, gable, m, 0.42, yy, 0.1, 1.06, 0.05, trim);
      }
    }
    if (cd && rnd() < 0.3) { const at = room(fronts, 0.65, fy + 1.2, fy + 1.9); if (at) art(at[0], 'keepout', at[1], fy + 1.55, 1, 0.9, (rnd() - 0.5) * 0.1); }
  }
  if (t === 'warehouse') {
    // ---- a warehouse: roll-up doors (shut) along its long walls, lights high on the walls, the notices by the way in
    // Two-tone sheeting: a darker band of the same ribbed metal round the foot (round each doorway, not
    // across it; a roll-up door covers it) and bent trim up each corner.
    const dark = paint.map((v) => v * 0.72), wy = fy + 1.05;
    for (const q of runs) {
      let spans = [[q.a, q.b]];
      for (const [du] of doorsOn(q)) spans = spans.flatMap(([a, b]) => (du + 0.95 <= a || du - 0.95 >= b ? [[a, b]] : [[a, du - 0.95], [du + 0.95, b]].filter(([p, e]) => e - p > 0.2)));
      for (const [a, b] of spans) {
        tbox(B.liner, q, (a + b) / 2, 0.02, fy - 0.45, wy - fy + 0.45, b - a, 0.04, dark, 4);   // (the liner: the metal wall's shader keeps a colour's hue and not how dark it is)
        box(B.plain, q, (a + b) / 2, 0.045, wy - 0.03, 0.07, b - a, 0.05, dark.map((v) => v * 0.85));   // the flashing along its top
      }
      for (const u of [q.a + 0.08, q.b - 0.08]) box(B.plain, q, u, 0.05, fy - 0.45, r.top - fy + 0.45, 0.16, 0.06, dark);
    }
    const long = runs.filter((q) => q.len > 7).sort((a, b) => b.len - a.len).slice(0, 3), dh = Math.min(3.3, wallTop - fy - 0.7);
    if (dh > 2.4) for (let k = 0; k < 2; k++) {
      const at = room(long, 4.2, fy - 0.5, fy + dh + 0.5, 4);
      if (!at) continue;
      const [q, u] = at, c = worn(ROLLUP, cd), fr = [0.2, 0.2, 0.22];
      box(B.plain, q, u, 0.03, fy - 0.05, dh + 0.05, 3.4, 0.05, c);
      for (let y = fy + 0.3; y < fy + dh - 0.1; y += 0.3) box(D, q, u, 0.06, y, 0.022, 3.4, 0.01, RIB);
      for (const e of [-1, 1]) box(B.plain, q, u + e * 1.78, 0.05, fy - 0.2, dh + 0.3, 0.16, 0.1, fr);
      box(B.plain, q, u, 0.05, fy + dh, 0.24, 3.72, 0.1, fr);
      box(D, q, u, 0.07, fy + 0.02, 0.1, 3.4, 0.03, [0.74, 0.62, 0.14]);
      if (cd) for (const e of [-0.9, 0.3, 1.1]) streak(q, u + e + (rnd() - 0.5) * 0.4, fy + dh, fy + dh - 1.2 - rnd() * 1.4, 0.3, cd === 2 ? RUSTY : [0.9, 0.8, 0.7]);
    }
    for (let k = 0; k < 2; k++) { const at = room(anyWall, 0.5, wallTop - 1.25, wallTop - 0.6); if (at) wallPack(at[0], at[1], wallTop - 1.0); }
    { const at = room(fronts, 0.7, fy + 1.15, fy + 1.95); if (at) art(at[0], 'caution', at[1], fy + 1.55, 1, cd ? 0.85 : 1); }
    if (cd && rnd() < 0.35) { const at = room(fronts, 0.65, fy + 1.15, fy + 1.95); if (at) art(at[0], 'keepout', at[1], fy + 1.55, 1, 0.9); }
  }

  // ---- on the roof of a one-piece building that has seen weather: a tarp over the worst of a house's,
  // sheets on a metal one that have rusted through or been replaced
  if (cd && f.rects.length === 1 && (r.roof || t === 'warehouse')) {
    const low = !r.roof, o = low ? 0.5 : 0.4, [x0, z0, x1, z1] = f.rects[0], alongX = x1 - x0 >= z1 - z0;
    const span = (alongX ? z1 - z0 : x1 - x0) + 2 * o, len = (alongX ? x1 - x0 : z1 - z0) + 2 * o, rh = low ? Math.min(2.2, span * 0.1) : Math.min(3.2, span * 0.38);
    const mid = alongX ? (z0 + z1) / 2 : (x0 + x1) / 2, a0 = (alongX ? x0 : z0) - o, sl = Math.hypot(span / 2, rh), ny = span / 2 / sl, nv = rh / sl;
    // A point on the roof: `a` along the ridge from its end, `up` the slope (0 the eaves, 1 the ridge) on side k, `off` the sheet.
    const P = (a, up, k, off) => { const v = mid + k * (span / 2) * (1 - up) + k * nv * off, [wx, wz] = alongX ? f.W(a0 + a, v) : f.W(v, a0 + a); return [wx, r.top + rh * up + ny * off, wz]; };
    if (homey) {
      if (len > 6 && rnd() < (cd === 2 ? 0.35 : 0.07)) {
        const k = rnd() < 0.5 ? -1 : 1, w = 2.4 + rnd() * 1.6, a = 0.9 + rnd() * (len - w - 1.8), b = a + w, lo = 0.18 + rnd() * 0.2, c = worn(TARPS[s % TARPS.length], 1), wood = WOODS[1];
        quadUp(B.plain, [P(a, lo, k, 0.08), P(b, lo, k, 0.08), P(b, 0.96, k, 0.08), P(a, 0.96, k, 0.08)], c);
        pushBeam(B.plain, P(a - 0.05, lo + 0.03, k, 0.1), P(b + 0.05, lo + 0.03, k, 0.1), 0.09, 0.035, wood);
        for (const e of [a + 0.06, b - 0.06]) pushBeam(B.plain, P(e, lo, k, 0.1), P(e, 0.95, k, 0.1), 0.09, 0.035, wood);
      }
    } else if ((t === 'barn' || t === 'warehouse') && len > 4) {
      const sheets = Math.min(7, Math.round(len / (cd === 2 ? 4 : 9))), rust = [0.42, 0.25, 0.17], fresh = [0.7, 0.72, 0.74];
      for (let i = 0; i < sheets; i++) {
        const k = rnd() < 0.5 ? -1 : 1, a = 0.3 + rnd() * (len - 1.6), c = cd === 2 || rnd() < 0.5 ? rust.map((v) => v * (0.85 + rnd() * 0.3)) : fresh;
        quadUp(B.roof, [P(a, 0.02 + rnd() * 0.3, k, 0.06), P(a + 0.9, 0.02, k, 0.06), P(a + 0.9, 0.98, k, 0.06), P(a, 0.98, k, 0.06)], c);
      }
    }
  }
}
