// The locals' camps (shared/data/locals.json; placed by shared/world.js, run by the server): what stands
// round each fire. One solid box in the map per piece (type 'encamp': `furn` its kind, `ck` the kind of
// camp it belongs to, `fr` the way it faces (toward the fire), `fl` across by `fd` deep, `gy` the ground,
// `fs` its own random number), drawn here with its real parts. Pure geometry, so it runs on the page and
// on the background worker alike (client/chunkgeo.js).
import { hash, pushBox, pushQuad, pushBeam } from './geo.js';
import { pushTube, pushYard } from './exterior.js';

const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
// The same things a yard has (client/exterior.js draws them).
const SHARED = new Set(['woodpile', 'barrel', 'drums', 'pallets', 'junk', 'bench']);
const BARK = [[0.3, 0.23, 0.16], [0.26, 0.2, 0.15], [0.34, 0.27, 0.19]], CUT = [0.72, 0.6, 0.42];
const PLANK = [[0.5, 0.39, 0.26], [0.44, 0.34, 0.22], [0.56, 0.45, 0.31]];
// Canvas and tarp, by whose camp it is: a pair each (a camp's shelters are not all one colour).
const CANVAS = { timber: [[0.62, 0.56, 0.43], [0.38, 0.4, 0.28]], deer: [[0.33, 0.37, 0.25], [0.42, 0.37, 0.26]], still: [[0.3, 0.27, 0.22], [0.34, 0.36, 0.3]], bees: [[0.78, 0.75, 0.66], [0.6, 0.55, 0.42]],
  trappers: [[0.36, 0.38, 0.27], [0.4, 0.33, 0.24]], scrap: [[0.38, 0.47, 0.56], [0.5, 0.5, 0.48]], hog: [[0.58, 0.5, 0.36], [0.36, 0.38, 0.27]] };
const TIN = [[0.56, 0.55, 0.52], [0.52, 0.36, 0.26], [0.44, 0.46, 0.47]];
const STONE = [[0.5, 0.48, 0.44], [0.42, 0.41, 0.38], [0.56, 0.53, 0.47]], ASH = [0.2, 0.19, 0.18], CHAR = [0.09, 0.08, 0.07], IRON = [0.12, 0.12, 0.13];
// Lit things (the chunk's `lamps`: dull by day, glowing after dark): coals, and a lantern's glass.
const EMBER = [1.0, 0.42, 0.1], LANTERN = [1.0, 0.8, 0.42], FLAME = [1.3, 0.82, 0.3], FLAME_TIP = [1.15, 0.4, 0.1];   // (over 1: a flame shows by day too)
const COPPER = [0.68, 0.42, 0.22], BRICK = [0.5, 0.28, 0.22], GALV = [0.62, 0.64, 0.66], RUST = [0.42, 0.26, 0.17], ROPE = [0.6, 0.52, 0.36], CLOTH = [0.8, 0.77, 0.68], CONC = [0.6, 0.59, 0.56];
const HIVE = [[0.9, 0.89, 0.84], [0.86, 0.82, 0.62], [0.72, 0.8, 0.84], [0.76, 0.84, 0.74]], HIDE = [[0.4, 0.37, 0.24], [0.33, 0.33, 0.22], [0.47, 0.4, 0.27]];
const COOLER = [[0.82, 0.83, 0.82], [0.22, 0.36, 0.58], [0.6, 0.2, 0.17], [0.24, 0.42, 0.32]], BLANKET = [[0.5, 0.2, 0.18], [0.24, 0.3, 0.42], [0.36, 0.38, 0.26], [0.5, 0.44, 0.34]];
// What stands in jars on a camp's table and in its crates: honey, clear liquor, and what the hunters put up.
const JAR = { bees: [0.85, 0.6, 0.16], still: [0.78, 0.82, 0.8], deer: [0.45, 0.25, 0.16], hog: [0.5, 0.26, 0.18] };
const RING = [[1, 0], [0.7071, 0.7071], [0, 1], [-0.7071, 0.7071], [-1, 0], [-0.7071, -0.7071], [0, -1], [0.7071, -0.7071]];

/** One piece of a camp into the chunk's buffers `B` (mostly `yard`; coals and lantern glass into `lamps`). */
export function pushCamp(B, b) {
  if (SHARED.has(b.furn)) return pushYard(B, b);
  const buf = B.yard, fx = b.fr?.[0] ?? 0, fz = b.fr?.[1] ?? 1, ca = fz, sa = -fx, ang = b.ang ?? 0;
  const cx = b.cx ?? (b.minX + b.maxX) / 2, cz = b.cz ?? (b.minZ + b.maxZ) / 2, y = b.gy ?? b.y0 ?? 0;
  const L = b.fl || 1, D = b.fd || 1, s = b.fs || 1, kind = b.ck;
  const pk = (list, k = 0) => list[(s >> k) % list.length];
  // A part `w` across by `d` deep, its middle `u` across and `v` toward the fire from the middle of the piece.
  const P = (u, v, y0, h, w, d, c, noBottom = true, into = buf) => pushBox(into, { ang, ca, sa, cx: cx + ca * u - sa * v, cz: cz + sa * u + ca * v, hw: w / 2, hd: d / 2, y0: y + y0, h }, c, 0, noBottom);
  const at = (u, v, yy) => [cx + ca * u - sa * v, y + yy, cz + sa * u + ca * v];
  const way = (u, v, yy) => [ca * u - sa * v, yy, sa * u + ca * v];
  // A sheet of cloth or hide: seen from both sides, and a finger thick (so its own shadow falls right).
  const T = 0.03;
  const quad = (p, out, c, inside = mul(c, 0.6)) => {
    const l = Math.hypot(out[0], out[1], out[2]) || 1, o = [out[0] / l * T, out[1] / l * T, out[2] / l * T];
    const ax = p[1][0] - p[0][0], ay = p[1][1] - p[0][1], az = p[1][2] - p[0][2], bx = p[3][0] - p[0][0], by = p[3][1] - p[0][1], bz = p[3][2] - p[0][2];
    const k = (ay * bz - az * by) * o[0] + (az * bx - ax * bz) * o[1] + (ax * by - ay * bx) * o[2];
    const f = k >= 0 ? p : [p[0], p[3], p[2], p[1]];
    pushQuad(buf, f, c);
    pushQuad(buf, [f[0], f[3], f[2], f[1]].map((q) => [q[0] - o[0], q[1] - o[1], q[2] - o[2]]), inside);
  };
  const tri = (a, e, g, out, c, inside) => quad([a, e, g, g], out, c, inside);
  // Anything standing on the ground goes a hand down into it, so none of it floats on a slope.
  const DOWN = -0.14;
  switch (b.furn) {
    case 'fire': {   // a ring of stones, the ash and the coals in it, a few burnt ends; and what cooks over it
      for (let i = 0; i < 8; i++) {
        const k = hash(s + i * 13), r = 0.5 + (k % 5) * 0.012;
        pushTube(buf, at(RING[i][0] * r, RING[i][1] * r, DOWN), at(RING[i][0] * r, RING[i][1] * r, 0.16 + (k % 3) * 0.05), 0.13 + (k % 4) * 0.012, 6, STONE[k % 3], mul(STONE[k % 3], 1.08));
      }
      pushTube(buf, at(0, 0, DOWN), at(0, 0, 0.05), 0.42, 8, ASH, ASH);
      P(0, 0, 0.05, 0.05, 0.4, 0.4, EMBER, true, B.lamps);
      pushTube(buf, at(-0.36, -0.12, 0.08), at(0.3, 0.1, 0.2), 0.06, 6, CHAR, CHAR);
      pushTube(buf, at(0.1, -0.36, 0.08), at(-0.08, 0.32, 0.22), 0.055, 6, CHAR, CHAR);
      pushTube(buf, at(0.34, 0.2, 0.08), at(-0.2, -0.05, 0.26), 0.05, 6, mul(BARK[1], 0.6), CHAR);
      P(-0.12, 0.05, 0.2, 0.04, 0.1, 0.08, EMBER, true, B.lamps);
      // A low flame: three tongues, each two crossed blades (seen from every side), yellow at the root.
      for (const [u, v, w, h, lean] of [[0.02, 0, 0.17, 0.52, 0.05], [-0.16, 0.1, 0.11, 0.34, -0.04], [0.14, -0.1, 0.1, 0.3, 0.03]]) {
        for (const [du, dv] of [[1, 0], [0, 1]]) {
          const p0 = at(u - du * w, v - dv * w, 0.1), p1 = at(u + du * w, v + dv * w, 0.1), tip = at(u + lean, v, 0.1 + h + (s % 5) * 0.02);
          pushQuad(B.lamps, [p0, p1, tip, tip], null, null, [FLAME, FLAME, FLAME_TIP, FLAME_TIP]);
          pushQuad(B.lamps, [p1, p0, tip, tip], null, null, [FLAME, FLAME, FLAME_TIP, FLAME_TIP]);
        }
      }
      if (s % 3 === 0) {   // a pot hung from three poles
        for (const [u, v] of [[0.78, 0.1], [-0.45, 0.66], [-0.4, -0.7]]) pushBeam(buf, at(u, v, DOWN), at(0, 0, 1.5), 0.04, 0.04, BARK[2]);
        pushBeam(buf, at(0, 0, 1.46), at(0, 0, 0.82), 0.015, 0.015, IRON, false);
        pushTube(buf, at(0, 0, 0.56), at(0, 0, 0.82), 0.15, 8, IRON, [0.05, 0.05, 0.05]);
      } else if (s % 3 === 1) {   // a grate on two stones, and the coffee pot on it
        P(0, 0, 0.3, 0.025, 0.7, 0.5, IRON, false);
        pushTube(buf, at(0.14, 0.05, 0.325), at(0.14, 0.05, 0.56), 0.085, 8, [0.2, 0.24, 0.34], [0.1, 0.1, 0.12]);
      }
      break;
    }
    case 'seat': {   // a log to sit on
      pushTube(buf, at(-L / 2, 0, 0.17), at(L / 2, 0, 0.17), 0.2, 8, pk(BARK), CUT);
      break;
    }
    case 'logs': {   // cut logs decked between stakes
      for (const k of [-1, 1]) for (const v of [-D / 2 + 0.05, D / 2 - 0.05]) P(k * (L / 2 - 0.55), v, DOWN, 0.8 - DOWN, 0.08, 0.08, PLANK[1]);
      const rows = [[-0.4, 0, 0.4], [-0.2, 0.2], ...(s & 1 ? [[0]] : [])];
      rows.forEach((row, i) => row.forEach((v, j) => {
        const k = hash(s + i * 7 + j * 3), len = L - 0.3 - (k % 4) * 0.12, off = (((k >> 3) % 5) - 2) * 0.04;
        pushTube(buf, at(-len / 2 + off, v, 0.19 + i * 0.34), at(len / 2 + off, v, 0.19 + i * 0.34), 0.2 - (k % 3) * 0.012, 8, BARK[k % 3], CUT);
      }));
      break;
    }
    case 'sawbuck': {   // a sawbuck with a log in it, and the rounds cut off so far
      const c = PLANK[s % 3];
      for (const u of [-0.45, 0.45]) {
        pushBeam(buf, at(u, -0.36, DOWN), at(u, 0.3, 0.95), 0.07, 0.07, c);
        pushBeam(buf, at(u, 0.36, DOWN), at(u, -0.3, 0.95), 0.07, 0.07, c);
      }
      pushBeam(buf, at(-0.5, 0, 0.47), at(0.5, 0, 0.47), 0.06, 0.06, mul(c, 0.88));
      pushTube(buf, at(-0.72, 0, 0.72), at(0.7, 0, 0.72), 0.12, 8, BARK[1], CUT);
      pushTube(buf, at(-0.68, 0.26, DOWN), at(-0.68, 0.26, 0.26), 0.12, 8, BARK[1], CUT);
      pushTube(buf, at(-0.66, -0.2, DOWN), at(-0.66, -0.2, 0.22), 0.11, 8, BARK[0], CUT);
      break;
    }
    case 'tent': {   // a ridge tent: low walls, the roof up to its pole, its mouth open to the fire, a bed in it
      const pair = CANVAS[kind] || CANVAS.timber, c = s & 1 ? pair[1] : pair[0], W = L - 0.1, Dp = D - 0.1, H = 1.7, wh = 0.6;
      P(0, 0, 0, 0.03, W - 0.1, Dp - 0.1, mul(c, 0.45));
      for (const k of [-1, 1]) {
        P(k * W / 2, 0, DOWN, wh - DOWN, T, Dp, c);
        pushBeam(buf, at(k * W / 2, 0, wh), at(0, 0, H), Dp + 0.16, T, c);
      }
      P(0, -Dp / 2, DOWN, wh - DOWN, W, T, c);
      tri(at(-W / 2, -Dp / 2, wh), at(W / 2, -Dp / 2, wh), at(0, -Dp / 2, H), way(0, -1, 0), c);
      const door = 0.5, yd = wh + (H - wh) * (1 - door / (W / 2));   // (how high the roof is over the edge of the doorway)
      for (const k of [-1, 1]) quad([at(k * W / 2, Dp / 2, DOWN), at(k * door, Dp / 2, DOWN), at(k * door, Dp / 2, yd), at(k * W / 2, Dp / 2, wh)], way(0, 1, 0), c);
      tri(at(-door, Dp / 2, yd), at(door, Dp / 2, yd), at(0, Dp / 2, H), way(0, 1, 0), c);
      for (const v of [-Dp / 2 - 0.04, Dp / 2 + 0.04]) pushTube(buf, at(0, v, DOWN), at(0, v, H + 0.08), 0.03, 6, PLANK[0]);
      for (const k of [-1, 1]) for (const j of [-1, 1]) pushBeam(buf, at(k * W / 2, j * (Dp / 2 - 0.1), wh), at(k * (W / 2 + 0.6), j * (Dp / 2 + 0.15), DOWN), 0.016, 0.016, ROPE, false);
      P(-0.66, -0.3, 0.03, 0.12, 0.7, 1.9, pk(BLANKET, 2), false);
      P(-0.66, -1.08, 0.15, 0.08, 0.42, 0.26, CLOTH, false);
      if (s & 2) P(0.66, -0.3, 0.03, 0.12, 0.7, 1.9, pk(BLANKET, 4), false);
      else P(0.72, -1.05, 0.03, 0.4, 0.5, 0.42, PLANK[1], false);
      break;
    }
    case 'leanto': {   // four posts and a roof that falls to the back: a cot and a box under it, a lantern on the front rail
      const tin = (s & 1) === 0, c = tin ? pk(TIN, 1) : (CANVAS[kind] || CANVAS.timber)[1], wood = PLANK[s % 3], W = L - 0.1, Dp = D - 0.1, hf = 2.1, hb = 1.25;
      for (const k of [-1, 1]) { P(k * (W / 2 - 0.06), Dp / 2 - 0.06, DOWN, hf - DOWN, 0.09, 0.09, wood); P(k * (W / 2 - 0.06), -Dp / 2 + 0.06, DOWN, hb - DOWN, 0.09, 0.09, wood); }
      pushBeam(buf, at(-W / 2, Dp / 2 - 0.06, hf), at(W / 2, Dp / 2 - 0.06, hf), 0.08, 0.08, wood);
      pushBeam(buf, at(-W / 2, -Dp / 2 + 0.06, hb), at(W / 2, -Dp / 2 + 0.06, hb), 0.08, 0.08, wood);
      pushBeam(buf, at(0, Dp / 2 + 0.25, hf + 0.14), at(0, -Dp / 2 - 0.2, hb - 0.03), W + 0.3, 0.035, c);
      P(0, -Dp / 2 + 0.02, DOWN, hb - 0.04 - DOWN, W - 0.1, T, mul(wood, 0.9));
      if (s & 2) P(-W / 2 + 0.02, -0.35, DOWN, hb - 0.1 - DOWN, T, Dp - 0.8, mul(wood, 0.86));
      for (const k of [-1, 1]) for (const j of [-1, 1]) P(0.5 + k * 0.9, -0.5 + j * 0.32, DOWN, 0.3 - DOWN, 0.05, 0.05, wood);
      P(0.5, -0.5, 0.3, 0.05, 1.9, 0.75, mul(wood, 0.92), false);
      P(0.5, -0.5, 0.35, 0.07, 1.8, 0.7, pk(BLANKET, 3), false);
      P(-1.1, -0.7, DOWN, 0.5 - DOWN, 0.6, 0.5, PLANK[1]);
      P(0.9, Dp / 2 - 0.06, hf - 0.33, 0.04, 0.12, 0.12, IRON, false);
      P(0.9, Dp / 2 - 0.06, hf - 0.29, 0.15, 0.09, 0.09, LANTERN, true, B.lamps);
      P(0.9, Dp / 2 - 0.06, hf - 0.14, 0.1, 0.12, 0.12, IRON);
      break;
    }
    case 'still': {   // a copper pot on its firebox, the cap, the arm over to the thump keg, the worm barrel and the jug under its spout
      P(-0.55, 0, DOWN, 0.55 - DOWN, 0.95, 0.95, BRICK);
      P(-0.55, 0.475, 0.08, 0.3, 0.36, 0.02, CHAR);
      P(-0.55, 0.482, 0.1, 0.1, 0.3, 0.02, EMBER, true, B.lamps);
      pushTube(buf, at(-0.55, 0, 0.55), at(-0.55, 0, 1.2), 0.4, 8, COPPER, mul(COPPER, 0.8));
      pushTube(buf, at(-0.55, 0, 1.2), at(-0.55, 0, 1.5), 0.24, 8, mul(COPPER, 0.92), mul(COPPER, 0.8));
      pushTube(buf, at(-0.55, 0, 1.5), at(-0.55, 0, 1.78), 0.09, 6, COPPER);
      pushTube(buf, at(-0.55, 0, 1.74), at(0.28, 0, 0.78), 0.035, 6, COPPER);
      pushTube(buf, at(0.28, 0, DOWN), at(0.28, 0, 0.7), 0.22, 8, PLANK[1], mul(PLANK[1], 0.8));
      pushTube(buf, at(0.28, 0, 0.66), at(0.8, 0, 0.98), 0.03, 6, COPPER);
      pushTube(buf, at(0.82, 0, DOWN), at(0.82, 0, 0.95), 0.3, 8, PLANK[0], [0.2, 0.26, 0.28]);
      for (const yy of [0.2, 0.7]) pushTube(buf, at(0.82, 0, yy), at(0.82, 0, yy + 0.04), 0.31, 8, IRON);
      pushTube(buf, at(0.82, 0.3, 0.3), at(0.82, 0.52, 0.26), 0.02, 6, COPPER);
      pushTube(buf, at(0.82, 0.52, DOWN), at(0.82, 0.52, 0.24), 0.09, 6, [0.5, 0.42, 0.32], [0.3, 0.25, 0.2]);
      break;
    }
    case 'hives': {   // three hives on a stand: painted boxes stacked two or three high, a tin lid on each
      for (const v of [-0.17, 0.17]) P(0, v, 0.2, 0.07, L - 0.1, 0.07, PLANK[1], false);
      for (const k of [-1, 1]) P(k * (L / 2 - 0.25), 0, DOWN, 0.2 - DOWN, 0.2, 0.42, CONC);
      for (let i = 0; i < 3; i++) {
        const k = hash(s + i * 17), n = 2 + (k % 2), u = (i - 1) * 0.62, c = HIVE[k % HIVE.length];
        for (let j = 0; j < n; j++) P(u, 0, 0.27 + j * 0.25, 0.24, 0.5, 0.44, mul(c, 1 - j * 0.03), j > 0);
        P(u, 0.02, 0.27 + n * 0.25, 0.04, 0.56, 0.5, GALV);
        P(u, 0.225, 0.275, 0.025, 0.3, 0.02, CHAR);
        P(u, 0.26, 0.255, 0.02, 0.5, 0.08, mul(c, 0.9), false);
      }
      break;
    }
    case 'rack': {   // a pole frame with a hide laced into it to dry
      const wood = BARK[s % 3], c = pk(HIDE, 2), x0 = -0.62, x1 = 0.62, y0 = 0.5, y1 = 1.62;
      for (const k of [-1, 1]) pushTube(buf, at(k * (L / 2 - 0.08), 0, DOWN), at(k * (L / 2 - 0.08), 0, 1.9), 0.045, 6, wood);
      for (const yy of [0.32, 1.8]) pushTube(buf, at(-L / 2 + 0.02, 0, yy), at(L / 2 - 0.02, 0, yy), 0.035, 6, wood);
      quad([at(x0, 0, y0), at(x1, 0, y0 + 0.06), at(x1 - 0.1, 0, y1), at(x0 + 0.12, 0, y1 - 0.05)], way(0, 1, 0), c, mul(c, 0.8));
      quad([at(-0.16, 0.012, y0 + 0.1), at(0.2, 0.012, y0 + 0.14), at(0.14, 0.012, y1 - 0.12), at(-0.1, 0.012, y1 - 0.15)], way(0, 1, 0), mul(c, 1.35), mul(c, 1.35));
      for (const [u, yy, tu, ty] of [[x0, y0, -L / 2 + 0.1, 0.32], [x1, y0 + 0.06, L / 2 - 0.1, 0.32], [x1 - 0.1, y1, L / 2 - 0.1, 1.8], [x0 + 0.12, y1 - 0.05, -L / 2 + 0.1, 1.8]]) pushBeam(buf, at(u, 0, yy), at(tu, 0, ty), 0.015, 0.015, ROPE, false);
      break;
    }
    case 'meatpole': {   // two posts and a pole across: a hoist rope and its gambrel, a game bag hung to cool
      const wood = BARK[s % 3];
      for (const k of [-1, 1]) {
        pushTube(buf, at(k * (L / 2 - 0.1), 0, DOWN), at(k * (L / 2 - 0.1), 0, 2.6), 0.06, 6, wood);
        pushBeam(buf, at(k * (L / 2 - 0.1), 0, 1.9), at(k * (L / 2 - 0.65), 0, 2.45), 0.05, 0.05, wood);
      }
      pushTube(buf, at(-L / 2, 0, 2.47), at(L / 2, 0, 2.47), 0.05, 6, wood, CUT);
      pushBeam(buf, at(-0.35, 0, 2.45), at(-0.35, 0, 1.75), 0.015, 0.015, ROPE, false);
      pushBeam(buf, at(-0.6, 0, 1.74), at(-0.1, 0, 1.74), 0.03, 0.03, IRON);
      pushTube(buf, at(-0.35, 0, 0.75), at(-0.35, 0, 1.7), 0.2, 8, CLOTH, mul(CLOTH, 0.9));
      pushBeam(buf, at(0.55, 0, 2.45), at(0.55, 0, 1.2), 0.015, 0.015, ROPE, false);
      P(0.55, 0, 1.1, 0.1, 0.05, 0.05, IRON, false);
      break;
    }
    case 'cooler': {   // an ice chest
      const c = pk(COOLER);
      P(0, 0, DOWN, 0.36 - DOWN, L - 0.06, D - 0.06, c);
      P(0, 0, 0.36, 0.1, L, D, [0.86, 0.86, 0.84], false);
      for (const k of [-1, 1]) P(k * L / 2, 0, 0.22, 0.05, 0.05, 0.22, [0.2, 0.2, 0.2], false);
      P(0, D / 2 - 0.02, 0.3, 0.07, 0.1, 0.03, [0.2, 0.2, 0.2], false);
      break;
    }
    case 'table': {   // planks on two trestles: a lantern, the pot, and what the camp puts up in jars (or a tin of tools)
      const wood = PLANK[s % 3], jar = JAR[kind];
      P(0, 0, 0.72, 0.05, L, D, wood, false);
      for (const k of [-1, 1]) {
        pushBeam(buf, at(k * (L / 2 - 0.25), -D / 2 + 0.08, DOWN), at(k * (L / 2 - 0.25), D / 2 - 0.08, 0.72), 0.06, 0.06, mul(wood, 0.85));
        pushBeam(buf, at(k * (L / 2 - 0.25), D / 2 - 0.08, DOWN), at(k * (L / 2 - 0.25), -D / 2 + 0.08, 0.72), 0.06, 0.06, mul(wood, 0.85));
      }
      P(-L / 2 + 0.25, -0.1, 0.77, 0.05, 0.14, 0.14, IRON, false);
      P(-L / 2 + 0.25, -0.1, 0.82, 0.14, 0.1, 0.1, LANTERN, true, B.lamps);
      P(-L / 2 + 0.25, -0.1, 0.96, 0.04, 0.13, 0.13, IRON);
      pushTube(buf, at(0.1, 0.12, 0.77), at(0.1, 0.12, 0.93), 0.12, 8, [0.16, 0.2, 0.3], [0.1, 0.1, 0.1]);
      if (jar) for (let i = 0; i < 4; i++) P(0.42 + (i % 2) * 0.14, -0.14 + (i >> 1) * 0.15, 0.77, 0.15, 0.085, 0.085, jar);
      else P(0.5, -0.05, 0.77, 0.16, 0.34, 0.24, [0.3, 0.33, 0.24]);
      break;
    }
    case 'crates': {   // slatted crates, two and one on top: jars showing in the open one where the camp fills jars
      const wood = PLANK[s % 3], jar = JAR[kind];
      const one = (u, v, y0, w, d, h, c) => {
        P(u, v, y0, h, w, d, c, y0 < 0.01);
        for (const k of [-1, 1]) for (const j of [-1, 1]) P(u + k * (w / 2 - 0.02), v + j * (d / 2 - 0.02), y0, h + 0.01, 0.05, 0.05, mul(c, 0.78), y0 < 0.01);
      };
      one(-0.33, 0, DOWN, 0.6, 0.45, 0.44 - DOWN, wood);
      one(0.33, 0.02, DOWN, 0.6, 0.45, 0.4 - DOWN, mul(wood, 0.92));
      one(-0.12, -0.02, 0.44, 0.58, 0.42, 0.4, mul(wood, 1.06));
      if (jar) for (let i = 0; i < 6; i++) P(0.17 + (i % 3) * 0.16, -0.08 + (i >= 3 ? 0.16 : 0), 0.4, 0.13, 0.08, 0.08, jar);
      break;
    }
    case 'smoker': {   // a barrel smoker on its legs: the firebox on one end, the stack on the other, a shelf along the front
      const c = mul(mix(IRON, RUST, ((s >> 2) % 3) * 0.18), 1.2);
      for (const k of [-1, 1]) for (const j of [-1, 1]) P(-0.15 + k * 0.42, j * 0.22, DOWN, 0.64 - DOWN, 0.05, 0.05, IRON);
      pushTube(buf, at(-0.7, 0, 0.9), at(0.4, 0, 0.9), 0.3, 8, c, mul(c, 0.8));
      pushTube(buf, at(0.4, 0, 0.72), at(0.78, 0, 0.72), 0.2, 8, mul(c, 0.9), mul(c, 0.7));
      pushTube(buf, at(-0.5, 0, 1.15), at(-0.5, 0, 1.7), 0.06, 6, c, CHAR);
      P(-0.15, 0.36, 0.72, 0.03, 0.9, 0.2, PLANK[1], false);
      P(-0.15, 0.31, 1.0, 0.03, 0.4, 0.03, [0.5, 0.4, 0.3], false);
      P(0.59, 0.195, 0.66, 0.1, 0.16, 0.02, EMBER, false, B.lamps);
      break;
    }
    case 'pen': {   // a board hog pen: its drop gate held up at the front, mud and a trough in it, a sheet of tin over the back corner
      const wood = PLANK[s % 3], W = L - 0.1, Dp = D - 0.1;
      for (const k of [-1, 1]) for (const j of [-1, 1]) P(k * W / 2, j * Dp / 2, DOWN, 1.3 - DOWN, 0.11, 0.11, mul(wood, 0.8));
      for (let i = 0; i < 4; i++) {
        const yy = 0.08 + i * 0.29, c = mul(wood, 0.88 + (hash(s + i) % 4) * 0.05);
        for (const j of [-1, 1]) P(0, j * Dp / 2, yy, 0.22, W, 0.035, c, false);
        for (const k of [-1, 1]) P(k * W / 2, 0, yy, 0.22, 0.035, Dp, c, false);
      }
      P(0, 0, 0, 0.03, W - 0.1, Dp - 0.1, [0.22, 0.17, 0.12]);
      P(-W / 2 + 0.55, -Dp / 2 + 0.3, 0.03, 0.22, 0.8, 0.3, GALV);
      for (const k of [-1, 1]) P(k * 0.45, Dp / 2 + 0.05, DOWN, 1.75 - DOWN, 0.07, 0.07, mul(wood, 0.75));
      P(0, Dp / 2 + 0.05, 1.7, 0.07, 1.0, 0.07, mul(wood, 0.75), false);
      P(0, Dp / 2 + 0.05, 0.75, 0.9, 0.82, 0.03, mul(wood, 1.05), false);
      pushBeam(buf, at(W / 2 - 0.75, -Dp / 2 - 0.05, 1.33), at(W / 2 - 0.75, -Dp / 2 + 1.0, 1.43), 1.5, 0.03, pk(TIN, 3));
      break;
    }
    default:
      P(0, 0, DOWN, (b.h || 1) - 0.25 - DOWN, L, D, PLANK[0]);
  }
}
