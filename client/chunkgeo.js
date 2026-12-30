// Building geometry for the near world (walls, roofs, shop fronts, house trim, furniture) as plain
// arrays. No three.js and no page here, so the same code runs in a background worker
// (client/chunkworker.js) as well as on the page (client/worldview.js).
import { hash, pick, newBuf, pushPadded, pushBox, pushBeam, pushQuad, frameOf, wallRuns } from './geo.js';
import { wallPanel, styleOf, condOf, wallFinish, ceilingFinish, floorFinish, pushRooms, pushShackRoofFrame, windowsOf, civicRows, shopFront, WIN, PLY } from './interior.js';
import { pushYard, pushOutside } from './exterior.js';
import { pushCamp } from './camps.js';
import { displayCase, gunWall, pawnFurniture } from './shopfit.js';
export { hash, pick, newBuf, pushBox };

export const CHUNK = 160;
export const TREE_FULL = 70;   // trees in chunks within this many metres get the full build
export const SKY_TOP = 0x5b8fc7, SKY_HORIZON = 0xc6d9e6;
export const COLORS = {
  building: [0.62, 0.6, 0.57], warehouse: [0.5, 0.47, 0.42], farmhouse: [0.72, 0.66, 0.55], barn: [0.55, 0.22, 0.18],
  housewall: [0.54, 0.43, 0.32], ownwall: [0.31, 0.54, 0.35], crate: [1.0, 0.54, 0.16], cover: [0.61, 0.61, 0.58],
  rock: [0.48, 0.48, 0.46], border: [0.17, 0.18, 0.2], car: [0.45, 0.2, 0.2], adobe: [0.78, 0.62, 0.45],
  boulder: [0.44, 0.42, 0.4], cactus: [0.3, 0.5, 0.25], cavewall: [0.38, 0.36, 0.34], caveroof: [0.4, 0.38, 0.35],
  rockwall: [0.62, 0.5, 0.38], logwall: [0.36, 0.25, 0.16], plankwall: [0.55, 0.42, 0.28], jetty: [0.68, 0.66, 0.58],
  roomwall: [0.66, 0.63, 0.58], dam: [0.62, 0.62, 0.6], scrub: [0.35, 0.42, 0.24],
  tower: [0.6, 0.62, 0.64], beacon: [0.9, 0.12, 0.08], tank: [0.86, 0.88, 0.9], fence: [0.56, 0.58, 0.6], equipment: [0.5, 0.55, 0.5],
  pole: [0.38, 0.28, 0.19], solar: [0.12, 0.16, 0.28], counter: [0.42, 0.3, 0.2], rack: [0.3, 0.22, 0.15], marker: [0.95, 0.95, 0.92], hangar: [0.66, 0.68, 0.68], plane: [0.93, 0.93, 0.9], windsock: [1, 0.45, 0.1],
};
// Each real building is painted one colour (picked by its id), so a street isn't all the same.
export const HOME_COLORS = [[0.9, 0.88, 0.82], [0.82, 0.8, 0.72], [0.74, 0.79, 0.82], [0.86, 0.8, 0.62], [0.64, 0.72, 0.64], [0.72, 0.62, 0.52], [0.6, 0.62, 0.65], [0.8, 0.72, 0.68], [0.68, 0.44, 0.36], [0.52, 0.58, 0.64]];
export const BARN_COLORS = [[0.55, 0.22, 0.18], [0.46, 0.4, 0.34], [0.62, 0.62, 0.6], [0.5, 0.2, 0.16], [0.38, 0.44, 0.38]];
export const WAREHOUSE_COLORS = [[0.5, 0.47, 0.42], [0.6, 0.6, 0.58], [0.45, 0.5, 0.54], [0.66, 0.6, 0.48]];
export const BRICK_COLORS = [[0.64, 0.31, 0.24], [0.56, 0.27, 0.21], [0.72, 0.43, 0.32], [0.8, 0.68, 0.54], [0.5, 0.33, 0.27], [0.62, 0.38, 0.3]];
export const STUCCO_COLORS = [[0.86, 0.84, 0.78], [0.9, 0.86, 0.74], [0.82, 0.76, 0.66], [0.78, 0.82, 0.8], [0.88, 0.8, 0.7], [0.92, 0.9, 0.86]];   // Florida stucco: whites, creams, tans, a pale green
export const BLOCK_COLORS = [[0.84, 0.83, 0.8], [0.78, 0.76, 0.7], [0.86, 0.82, 0.7], [0.7, 0.72, 0.72]];   // painted concrete block
export const CIVIC_COLORS = [[0.62, 0.36, 0.28], [0.7, 0.44, 0.33], [0.8, 0.76, 0.68], [0.56, 0.33, 0.27]];
export const ROOF_COLORS = [[0.3, 0.28, 0.27], [0.42, 0.24, 0.18], [0.36, 0.37, 0.39], [0.5, 0.5, 0.48], [0.26, 0.3, 0.34]];
export const METAL_ROOFS = [[0.62, 0.63, 0.64], [0.55, 0.57, 0.58], [0.3, 0.36, 0.44], [0.45, 0.22, 0.18]];   // galvanised, faded blue, barn red
// (as paint colours: worn boards, packed dirt, tile and concrete. Greyer than the furniture's wood, so a
// table doesn't vanish into the floor it stands on.)
export const FLOOR_COLORS = { home: [0.5, 0.42, 0.34], farmhouse: [0.5, 0.42, 0.34], barn: [0.46, 0.4, 0.33], civic: [0.6, 0.55, 0.48] };
// The underside of the box over a room (shared/world.js `lid`): a painted ceiling, bare boards in a
// barn, sheet steel in a warehouse. (Drawn as the box's sides are, it was the outside wall's colour and
// one pixel of its texture: a dark lid on every room.)
export const CEILING = [0.88, 0.89, 0.9];
export const CEILINGS = { barn: [0.62, 0.54, 0.44], warehouse: [0.72, 0.73, 0.74] };
export const FLOOR_DEFAULT = [0.56, 0.56, 0.54];
export const VEHICLE_COLORS = { rv: [0.86, 0.84, 0.78], bus: [0.95, 0.72, 0.12], truck: [0.82, 0.82, 0.84], houseboat: [0.55, 0.65, 0.72] };
// North Florida palette: farm fields, pine flatwoods, white sandhills, red-clay hills, river swamp.
export const GROUND = {
  plains: [0.4, 0.48, 0.26], forest: [0.24, 0.33, 0.17], desert: [0.85, 0.82, 0.68], mountain: [0.46, 0.4, 0.26],
  swamp: [0.2, 0.26, 0.15], sand: [0.78, 0.72, 0.55], mud: [0.29, 0.26, 0.19], road: [0.24, 0.25, 0.26], dirt: [0.56, 0.47, 0.33], town: [0.3, 0.31, 0.33],
};
export const CAR_COLORS = [[0.48, 0.13, 0.13], [0.16, 0.25, 0.42], [0.27, 0.27, 0.27], [0.73, 0.71, 0.6], [0.18, 0.35, 0.23]];
/**
 * A paint colour as two years of weather and nobody leave it (`cd`: shared/bldg.js condOf): a worn place
 * a little faded; a derelict one faded hard toward grey, and dirty. The walls and roofs seen from far off
 * (client/worldview.js buildFar) take the same, so a place doesn't change colour as you come up to it.
 */
const DINGE = [0.44, 0.42, 0.36];
export function weathered(c, cd) {
  if (!cd) return c;
  const g = c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11, fade = cd === 1 ? 0.15 : 0.38, k = cd === 1 ? 0.95 : 0.84, d = cd === 1 ? 0 : 0.2;
  return [0, 1, 2].map((i) => (c[i] + (g - c[i]) * fade) * k * (1 - d) + DINGE[i] * d);
}
/** Boards over a window: plywood gone grey in the weather, each sheet a little different (`k`: a number of its own). */
const boardsOf = (k) => { const v = 0.82 + (k % 5) * 0.045; return [(PLY[0] * 0.5 + 0.26) * v, (PLY[1] * 0.5 + 0.24) * v, (PLY[2] * 0.5 + 0.21) * v]; };

/**
 * A flight of timber steps on a ramp box (shared/world.js pierAndSteps): treads and risers of boards
 * between two stringers, from the ramp's foot up to its top. What you walk on is the ramp itself, a
 * straight line through the steps: it crosses each tread a third of the way back from its nose, so a
 * foot is never more than a boot's sole into a board or a hand's width over one. For drawing only.
 */
export const STEP_RISE = 0.19, STEP_SET = 0.35;
export function pushSteps(planks, plain, b, color) {
  const turned = b.ang !== undefined, r = b.ramp;
  const ca = turned ? b.ca : 1, sa = turned ? b.sa : 0, cx = turned ? b.cx : (b.minX + b.maxX) / 2, cz = turned ? b.cz : (b.minZ + b.maxZ) / 2;
  const hd = turned ? b.hd : (b.maxZ - b.minZ) / 2, ang = turned ? b.ang : 0;
  const lo = r.ax === 'l' ? r.lo : r.lo - cx;   // the foot, in the box's own frame; `a` metres up the flight from it is at lo + a * r.s
  const n = Math.max(2, Math.round(r.rise / STEP_RISE)), run = r.len / n, step = r.rise / n;
  const part = (buf, a0, a1, z0, z1, y0, y1, col, boards) => {   // a level piece: a0..a1 up the flight, z0..z1 across it
    const x0 = lo + a0 * r.s, x1 = lo + a1 * r.s, mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    pushBox(buf, { ang, ca, sa, cx: cx + mx * ca - mz * sa, cz: cz + mx * sa + mz * ca, hw: Math.abs(x1 - x0) / 2, hd: (z1 - z0) / 2, y0, h: y1 - y0 }, col, boards ? 4 : 0, false, boards ? 2.5 : 0);
  };
  const dark = COLORS.pole, shade = color.map((v) => v * 0.82), T = 0.05;   // (T: a board's thickness)
  const topOf = (i) => r.base + step * (i + STEP_SET);
  for (let i = 0; i < n; i++) {
    const top = topOf(i);
    part(planks, i * run - 0.04, (i + 1) * run, -hd + 0.05, hd - 0.05, top - T, top, color, true);                                     // the tread, its nose over the riser
    part(planks, i * run, i * run + 0.03, -hd + 0.07, hd - 0.07, i ? topOf(i - 1) - T : r.base - 0.15, top - T, shade, true);   // the riser under it
  }
  part(planks, r.len - 0.03, r.len, -hd + 0.07, hd - 0.07, topOf(n - 1) - T - step - 0.12, topOf(n - 1) - T, shade, true);   // a board closing the back, under the top tread
  // The stringers: a sloped beam down each side, from the top to the foot.
  for (const side of [-1, 1]) {
    const z0 = side < 0 ? -hd : hd - 0.07, z1 = z0 + 0.07;
    const pt = (a, y, z) => { const x = lo + a * r.s; return [cx + x * ca - z * sa, y, cz + x * sa + z * ca]; };
    const y = (a) => r.base + r.rise * (a / r.len);
    const A = -0.05, B = r.len + 0.02, up = 0.03, dn = 0.3;
    const c = [pt(A, y(A) - dn, z0), pt(B, y(B) - dn, z0), pt(B, y(B) + up, z0), pt(A, y(A) + up, z0), pt(A, y(A) - dn, z1), pt(B, y(B) - dn, z1), pt(B, y(B) + up, z1), pt(A, y(A) + up, z1)];
    const quad = (i0, i1, i2, i3) => {
      const p = [c[i0], c[i1], c[i2], c[i3]], u = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], v = [p[3][0] - p[0][0], p[3][1] - p[0][1], p[3][2] - p[0][2]];
      const nx = u[1] * v[2] - u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1] - u[1] * v[0], l = Math.hypot(nx, ny, nz) || 1, base = plain.pos.length / 3;
      for (const q of p) { plain.pos.push(q[0], q[1], q[2]); plain.nor.push(nx / l, ny / l, nz / l); plain.col.push(dark[0], dark[1], dark[2]); if (plain.uv) plain.uv.push(0.02, 0.02); }
      plain.idx.push(base, base + 1, base + 2, base, base + 2, base + 3, base, base + 2, base + 1, base, base + 3, base + 2);   // (both ways round: a thin beam seen from either side)
    };
    quad(0, 1, 2, 3); quad(4, 5, 6, 7); quad(3, 2, 6, 7); quad(0, 1, 5, 4);
  }
}
/** A steel ladder: two rails and a rung every 30 cm, across the box's wider side. */
export const LADDER_STEEL = [0.42, 0.44, 0.46];
export function pushLadder(buf, b) {
  const turned = b.ang !== undefined;
  const ca = turned ? b.ca : 1, sa = turned ? b.sa : 0;
  const cx = turned ? b.cx : (b.minX + b.maxX) / 2, cz = turned ? b.cz : (b.minZ + b.maxZ) / 2;
  const hw = turned ? b.hw : (b.maxX - b.minX) / 2, hd = turned ? b.hd : (b.maxZ - b.minZ) / 2;
  const wideX = hw >= hd, half = Math.max(hw, hd), y0 = b.y0 || 0, h = b.h;
  const piece = (u, w, yy, hh) => {   // u: along the ladder's width; w: that piece's width
    const lx = wideX ? u : 0, lz = wideX ? 0 : u;
    pushBox(buf, { ang: b.ang || 0, ca, sa, cx: cx + lx * ca - lz * sa, cz: cz + lx * sa + lz * ca, hw: wideX ? w / 2 : 0.03, hd: wideX ? 0.03 : w / 2, y0: yy, h: hh }, LADDER_STEEL, 0);
  };
  piece(-half + 0.03, 0.06, y0, h + 0.9);   // the rails run up past the top, to hold on to
  piece(half - 0.03, 0.06, y0, h + 0.9);
  for (let y = y0 + 0.3; y < y0 + h; y += 0.3) piece(0, half * 2 - 0.06, y, 0.035);
}
/** A pitched roof over a building record: one per piece of a real building, turned to its walls. */
export function pushRoof(buf, r, color, wall, low = false) {
  if (!r.rects) return roofPiece(buf, r.minX, r.minZ, r.maxX, r.maxZ, r.top, color, wall, 1, 0, 0, 0, low);
  const ca = Math.cos(r.ang), sa = Math.sin(r.ang);
  for (const [x0, z0, x1, z1] of r.rects) roofPiece(buf, x0, z0, x1, z1, r.top, color, wall, ca, sa, r.cx, r.cz, low);
}
/**
 * The top of a flat-roofed building (shops, offices, halls): a dark roof membrane, a parapet in a trim
 * colour round the edge (the roof line you see from the street), and, on a big roof, a unit or two of
 * air conditioning. For drawing only (nothing up there to stand on).
 */
export function pushFlatRoof(buf, r, wall, tbuf = null) {
  const turned = !!r.rects, near = !!tbuf;
  const pieces = turned ? r.rects : [[r.minX, r.minZ, r.maxX, r.maxZ]];
  const ca = turned ? Math.cos(r.ang) : 1, sa = turned ? Math.sin(r.ang) : 0, ox = turned ? r.cx : 0, oz = turned ? r.cz : 0;
  const tex = paint({ type: r.type, bldg: r.bldg, look: r.look, real: r.real, id: r.bldg })[1];
  // The parapet is the wall carried up past the roof (its own brick or block, close to), with a ledge
  // where the two meet and a thin metal cap along the top. (A thick dark band all round read as a lid.)
  const ledge = r.type === 'civic' ? weathered(STONE, r.real ? condOf(r) : 0).map((v) => v * 0.94)
    : tex === 'brick' ? weathered(CAST_STONE, r.real ? condOf(r) : 0) : wall.map((v) => Math.min(1, v * (tex === 'stucco' ? 1.12 : 0.74)));
  const cap = r.type === 'civic' ? ledge : COPING;
  const tar = [0.27, 0.27, 0.28], unit = [0.66, 0.67, 0.68], top = r.top, seed = hash(r.look ?? r.bldg ?? `${r.minX},${r.minZ}`);
  const at = (x0, z0, x1, z1, y0, h, c, to = buf, tile = 0) => {
    const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    pushBox(to, { ang: r.ang || 0, ca, sa, cx: ox + mx * ca - mz * sa, cz: oz + mx * sa + mz * ca, hw: (x1 - x0) / 2, hd: (z1 - z0) / 2, y0, h }, c, tile);
  };
  // A ring round one piece: `o` out past its walls, `t` thick (inwards from there), from `y` up `h`.
  const ring = (x0, z0, x1, z1, o, t, y, h, c, to = buf, tile = 0) => {
    at(x0 - o, z0 - o, x1 + o, z0 - o + t, y, h, c, to, tile);
    at(x0 - o, z1 + o - t, x1 + o, z1 + o, y, h, c, to, tile);
    at(x0 - o, z0 - o + t, x0 - o + t, z1 + o - t, y, h, c, to, tile);
    at(x1 + o - t, z0 - o + t, x1 + o, z1 + o - t, y, h, c, to, tile);
  };
  const PH = 0.62;   // the parapet stands this far over the top of the wall
  pieces.forEach(([x0, z0, x1, z1], i) => {
    at(x0 + 0.1, z0 + 0.1, x1 - 0.1, z1 - 0.1, top - 0.08, 0.12, tar);
    ring(x0, z0, x1, z1, 0.01, 0.24, top - 0.02, PH + 0.02, wall, tbuf || buf, tbuf ? 4 : 0);   // the parapet
    ring(x0, z0, x1, z1, 0.06, 0.36, top + PH, 0.07, cap);                                          // its cap
    ring(x0, z0, x1, z1, 0.11, 0.2, top - 0.3, 0.3, ledge);                                          // the ledge (over the joint)
    if (near) ring(x0, z0, x1, z1, 0.05, 0.14, top - 0.42, 0.12, ledge.map((v) => v * 0.93));       // and a step under it
    const w = x1 - x0, d = z1 - z0;
    if (i === 0 && w * d > 140) {
      for (let k = 0; k < 1 + (seed % 2) + (w * d > 900 ? 1 : 0); k++) {
        const ux = x0 + w * (0.25 + 0.5 * (((seed >>> (k * 3)) % 7) / 7)), uz = z0 + d * (0.25 + 0.5 * (((seed >>> (k * 3 + 9)) % 5) / 5));   // (>>>: a signed shift put half of these off the edge of the roof, in mid air)
        at(ux - 0.9, uz - 0.7, ux + 0.9, uz + 0.7, top, 1.1, unit);
      }
    }
  });
  // Piers at the outside corners, the wall's own stuff stood a little proud of it, up to the ledge.
  if (!near) return;
  const foot = (r.foot ?? r.floor ?? 0) - 0.7, inside = (x, z, k) => pieces.some(([a, b, c, d], j) => j !== k && x > a - 0.05 && x < c + 0.05 && z > b - 0.05 && z < d + 0.05);
  const pc = wall.map((v) => v * 0.9), P = 0.34, O = 0.06;
  pieces.forEach(([x0, z0, x1, z1], k) => {
    for (const [x, z, sx, sz] of [[x0, z0, 1, 1], [x1, z0, -1, 1], [x0, z1, 1, -1], [x1, z1, -1, -1]]) {
      if (inside(x, z, k)) continue;
      const xa = x - sx * O, za = z - sz * O;
      at(Math.min(xa, x + sx * P), Math.min(za, z), Math.max(xa, x + sx * P), Math.max(za, z), foot, top - 0.42 - foot, pc, tbuf, 4);
      at(Math.min(xa, x), Math.min(z, z + sz * P), Math.max(xa, x), Math.max(z, z + sz * P), foot, top - 0.42 - foot, pc, tbuf, 4);
    }
  });
}
const CAST_STONE = [0.8, 0.77, 0.7], COPING = [0.44, 0.44, 0.43];
/** Two slopes along the long side and two gable ends, over one rectangle (in its own frame, turned into place). */
/**
 * A shop front on the wall that faces the road (`toward`: a point on it): a glass front in panes with
 * a door in the middle, a kick plate under it, an awning over it, and a row of windows on each floor
 * above. For drawing only.
 */
export const GLASS = [0.16, 0.22, 0.28], FRAME = [0.14, 0.13, 0.12], KICK = [0.55, 0.54, 0.52], AWNINGS = [[0.55, 0.12, 0.1], [0.12, 0.3, 0.2], [0.14, 0.2, 0.4], [0.3, 0.3, 0.32], [0.5, 0.36, 0.16]];
export function pushStorefront(buf, glass, r, toward, litGlass = glass, tbuf = null) {
  const f = frameOf(r), sf = shopFront(r, f, toward);
  if (!sf) return;
  const { nx, nz, wx, wz, len, ux, uz, front, pw, y0, gh, floor, doors, panes, boards, cond } = sf, seed = hash(r.look ?? r.bldg ?? 1);
  // Somebody still keeps shop here (a named place that is kept up, and the odd other): its lights are on after dark.
  const open = r.real && cond < 2 && (r.name ? cond === 0 || (seed >>> 11) % 2 === 0 : (seed >>> 11) % 10 < (cond ? 2 : 4)), shopGlass = open ? litGlass : glass;
  const at = (to, u, out, yy, h, w, d, c) => {   // a box centred `u` along the wall, `out` from it
    const px = wx + ux * u + nx * out, pz = wz + uz * u + nz * out;
    const hw = Math.abs(ux) * w / 2 + Math.abs(nx) * d / 2, hd = Math.abs(uz) * w / 2 + Math.abs(nz) * d / 2;
    pushBox(to, { ang: f.ang, ca: f.ca, sa: f.sa, cx: f.ox + px * f.ca - pz * f.sa, cz: f.oz + px * f.sa + pz * f.ca, hw, hd, y0: yy, h }, c, 0);
  };
  // The front, between its real doorways: a bulkhead under the glass and the head of the frame over it.
  let spans = [[-front / 2 - 0.1, front / 2 + 0.1]];
  for (const d of doors) spans = spans.flatMap(([a, b]) => (d.u + 0.95 <= a || d.u - 0.95 >= b ? [[a, b]] : [[a, d.u - 0.95], [d.u + 0.95, b]].filter(([p, q]) => q - p > 0.2)));
  for (const [a, b] of spans) {
    at(buf, (a + b) / 2, 0.04, floor, y0 - floor, b - a, 0.06, weathered(KICK, cond));
    at(buf, (a + b) / 2, 0.05, y0 + gh, 0.14, b - a, 0.08, FRAME);
  }
  // Glass in panes about 2 m wide, a mullion each side; where a pane is gone, a sheet of plywood on two
  // battens. (The way in is a real doorway, wherever the building has one: no pane is drawn across it,
  // and none is made to look like a door that isn't there.)
  panes.forEach((u, i) => {
    if (boards[i]) {
      const ply = boardsOf(hash(seed + i * 91));
      at(buf, u, 0.085, y0 + 0.02, gh - 0.04, pw - 0.1, 0.03, ply);
      for (const yy of [y0 + gh * 0.22, y0 + gh * 0.74]) at(buf, u, 0.108, yy, 0.09, pw - 0.06, 0.016, ply.map((v) => v * 0.8));
    } else at(shopGlass, u, 0.05, y0, gh, pw - 0.12, 0.05, PANE);
    for (const k of [-1, 1]) at(buf, u + k * (pw / 2 - 0.035), 0.06, y0, gh, 0.07, 0.07, FRAME);
  });
  for (const d of doors) {
    if (Math.abs(d.u) > front / 2 + 1) continue;
    for (const k of [-1, 1]) at(buf, d.u + k * 0.87, 0.06, floor, d.top - floor + 0.1, 0.12, 0.09, FRAME);
    at(buf, d.u, 0.06, d.top, 0.14, 1.86, 0.09, FRAME);
  }
  // Awning (most shops have one) over the front: the canopy and a hanging front edge, kept under the
  // business sign (interior.js nameBands: from 3.3 m up). Faded where nobody has had it down in two years;
  // gone, or half gone, from a shop that is derelict.
  if (seed % 3 !== 0 && !(cond === 2 && (seed >>> 5) % 2 === 0)) {
    const ay = Math.min(y0 + gh + 0.16, floor + 3.08), col = weathered(AWNINGS[seed % AWNINGS.length], cond), half = cond === 2 && (seed >>> 7) % 2 === 0;
    const w = half ? (front + 0.4) * 0.55 : front + 0.4, c = half ? ((seed >>> 8) % 2 ? 1 : -1) * (front + 0.4 - w) / 2 : 0;
    at(buf, c, 0.55, ay, 0.12, w, 1.1, col);
    at(buf, c, 1.08, ay - 0.28, 0.4, w, 0.04, col);
  }
  // A one-storey shop on most streets carries its front wall up over the roof, a raised panel with a
  // cap on it (the parapet's own cap, PH = 0.62 over the wall: pushFlatRoof), so it stands taller than its sides.
  if (tbuf && !r.roof && r.top - floor < 5.2 && (seed >>> 13) % 3 !== 0) {
    const W = Math.min(len - 1.4, Math.max(5, front * 0.7)), y = r.top + 0.6, h = 0.55 + ((seed >>> 15) % 3) * 0.25, wall = wallColor(r);
    if (W > 3) {
      const box = (to, u, out, yy, hh, w, d, c, tile) => {
        const px = wx + ux * u + nx * out, pz = wz + uz * u + nz * out;
        pushBox(to, { ang: f.ang, ca: f.ca, sa: f.sa, cx: f.ox + px * f.ca - pz * f.sa, cz: f.oz + px * f.sa + pz * f.ca, hw: Math.abs(ux) * w / 2 + Math.abs(nx) * d / 2, hd: Math.abs(uz) * w / 2 + Math.abs(nz) * d / 2, y0: yy, h: hh }, c, tile);
      };
      box(tbuf, 0, -0.11, y, h, W, 0.24, wall, 4);
      box(buf, 0, -0.11, y + h, 0.07, W + 0.1, 0.36, COPING);
    }
  }
  // Upper floors: a window every 3 m (boarded here and there on a derelict building).
  for (let fy = floor + 3.6; fy + 1.6 < r.top - 0.4; fy += 3.4) {
    const m = Math.max(1, Math.floor((len - 2) / 3));
    for (let i = 0; i < m; i++) {
      const k = hash(seed + i * 29 + Math.round(fy) * 7), u = -((m - 1) * 3) / 2 + i * 3;
      if (cond === 2 && k % 5 < 2) at(buf, u, 0.045, fy + 0.3, 1.4, 1.2, 0.03, boardsOf(k)); else at(open && (k >>> 7) % 3 === 0 ? litGlass : glass, u, 0.04, fy + 0.3, 1.4, 1.2, 0.05, PANE);
    }
  }
}
/**
 * A house's outside, so it reads as a house and not a box: a block foundation, white corner boards,
 * windows along every wall (a white frame, the glass, a sill and, on some houses, shutters), a frame
 * and a concrete stoop at each door, a porch roof on two posts over the door that faces the road, and
 * its paint, sills and shutters as the weather has left them. All drawing only (the walls are what's
 * solid). `glass` gets the window panes (a shiny material that shows the sky), `litGlass` those with a
 * lamp on behind them after dark.
 */
export const TRIM = [0.93, 0.92, 0.88], SILL = [0.86, 0.85, 0.8], STOOP = [0.62, 0.61, 0.58], FOUND = [0.46, 0.45, 0.43], PANE = [0.06, 0.08, 0.1];
const DOORSTEP = [0.4, 0.4, 0.41], DOORSTEP_WOOD = [0.36, 0.28, 0.2];   // the step in a doorway: metal or stone, and a house's worn board
const STONE = [0.82, 0.8, 0.74], PLINTH = [0.4, 0.4, 0.39];   // a public building's window surrounds and the course round its foot
export const SHUTTERS = [[0.13, 0.22, 0.16], [0.1, 0.11, 0.12], [0.14, 0.2, 0.34], [0.42, 0.13, 0.1], [0.36, 0.33, 0.28]];
export const DOORS = [[0.42, 0.13, 0.1], [0.1, 0.11, 0.12], [0.14, 0.2, 0.34], [0.93, 0.92, 0.88], [0.4, 0.28, 0.16], [0.13, 0.3, 0.2]];
// ---- furniture (shared/world.js furnish): one solid box each, drawn here with its real parts.
export const WOODS = [[0.42, 0.28, 0.17], [0.55, 0.38, 0.24], [0.3, 0.2, 0.13], [0.62, 0.5, 0.36]];
export const FABRICS = [[0.32, 0.36, 0.42], [0.45, 0.3, 0.24], [0.28, 0.38, 0.3], [0.52, 0.48, 0.42], [0.2, 0.22, 0.28], [0.55, 0.22, 0.2]];
export const BLANKETS = [[0.62, 0.66, 0.72], [0.35, 0.45, 0.62], [0.6, 0.35, 0.35], [0.45, 0.55, 0.42], [0.78, 0.74, 0.62]];
// (Stock on a shelf: cartons, tins, sacks and crates in worn colours. As bright primaries they were toy blocks.)
export const GOODS = [[0.58, 0.37, 0.33], [0.37, 0.44, 0.54], [0.72, 0.64, 0.47], [0.41, 0.49, 0.4], [0.8, 0.79, 0.75], [0.5, 0.42, 0.36], [0.67, 0.53, 0.38]];   // (paler than they look here: a room's dim light deepens a colour)
export const METAL = [0.55, 0.57, 0.6], DARK = [0.12, 0.12, 0.13], WHITE = [0.9, 0.9, 0.88], STEEL_BLUE = [0.18, 0.32, 0.6], RACK_ORANGE = [0.85, 0.42, 0.12];
const HAY = [0.76, 0.64, 0.32], TWINE = [0.46, 0.36, 0.2];
export function pushFurniture(buf, b) {
  const fx = b.fr?.[0] ?? 0, fz = b.fr?.[1] ?? 1, ca = fz, sa = -fx, ang = Math.atan2(-fx, fz);
  const fo = b.fo || 0;   // drawn this far along the way it faces from the middle of its box (a desk: back against the wall, its chair in the box's front part)
  const cx = (b.cx ?? (b.minX + b.maxX) / 2) + fx * fo, cz = (b.cz ?? (b.minZ + b.maxZ) / 2) + fz * fo, y = b.y0 || 0;
  const L = b.fl || 1, D = b.fd || 1, H = b.h, s = b.fs || 1;
  const pick = (list, k = 0) => list[(s >> k) % list.length];
  // A part `w` along by `d` deep, its centre `u` along and `v` out from the middle (back is -D/2).
  const P = (u, v, y0, h, w, d, c) => pushBox(buf, { ang, ca, sa, cx: cx + ca * u - sa * v, cz: cz + sa * u + ca * v, hw: w / 2, hd: d / 2, y0: y + y0, h }, c, 0, true);
  const pad = (u, v, bottom, h, w, d, color, radius, angle = 0) => {
    const frame = { cx: cx + ca * u - sa * v, cz: cz + sa * u + ca * v,
      ca: Math.cos(ang + angle), sa: Math.sin(ang + angle), y0: y + bottom };
    pushPadded(buf, frame, w, h, d, color, radius);
  };
  const wood = pick(WOODS), fab = pick(FABRICS, 2);
  if (b.fit === 'pawn' && pawnFurniture(P, b, L, D, H, s)) return;   // (what stands in Lamar's: shopfit.js)
  switch (b.furn) {
    case 'bed': {   // L across the wall, D out into the room
      // The timber rail, the mattress and the turned-down end of the quilt.
      const quilt = pick(BLANKETS, 3);
      P(0, 0, 0, 0.32, L, D, wood);
      P(0, 0.04, 0.32, 0.18, L - 0.08, D - 0.12, WHITE);
      pad(0, 0.23, 0.48, 0.095, L - 0.035, D - 0.51, quilt, 0.065);
      P(0, 0.58 - D / 2, 0.57, 0.026, L - 0.11, 0.14, WHITE);
      const stripe = quilt.map(v => v * 0.63);
      const stitch = (u, v) => [cx + ca * u - sa * v, y + 0.578, cz + sa * u + ca * v];
      for (const offset of [0.21, 0.26, 0.37]) {
        const v = D / 2 - offset, w = L / 2 - 0.055, d = offset === 0.37 ? 0.035 : 0.009;
        pushQuad(buf, [stitch(-w, v + d), stitch(w, v + d), stitch(w, v - d), stitch(-w, v - d)], stripe);
      }
      for (const k of L > 1.5 ? [-L / 4, L / 4] : [0])
        pad(k, -D / 2 + 0.32, 0.49, 0.155, L > 1.5 ? L / 2 - 0.12 : L * 0.61, 0.39, WHITE, 0.12, k > 0 ? 0.055 : -0.035);
      P(0, -D / 2 + 0.04, 0, 1.05, L, 0.08, wood);
      P(0, -D / 2 + 0.055, 0.98, 0.065, L, 0.11, wood.map(v => v * 1.18));
      break;
    }
    case 'couch':
    case 'chair': {
      const n = L > 1.8 ? 3 : L > 1.2 ? 2 : 1, span = (L - 0.36) / n;
      P(0, 0, 0, 0.11, L - 0.12, D - 0.12, DARK);
      P(0, 0.015, 0.1, 0.25, L, D - 0.04, fab.map(c => c * 0.8));
      P(0, -D / 2 + 0.08, 0.33, H - 0.39, L, 0.16, fab);
      for (const k of [-1, 1]) pad(k * (L / 2 - 0.09), 0.04, 0.32, 0.33, 0.18, D - 0.08, fab, 0.07);
      for (let i = 0; i < n; i++) {
        const u = (i - (n - 1) / 2) * span;
        pad(u, 0.125, 0.345, 0.145, span - 0.009, D - 0.25, fab.map(c => c * 1.1), 0.055);
        pad(u, 0.19 - D / 2, 0.465, H - 0.465, span - 0.012, 0.2, fab, 0.065);
      }
      if (n > 1 && (s & 3) !== 0)
        pad((s & 1 ? -1 : 1) * (L / 2 - 0.39), 0.01, 0.48, 0.31, 0.36, 0.17, pick(BLANKETS, 5), 0.075, s & 1 ? -0.24 : 0.24);
      break;
    }
    case 'table': {
      P(0, 0, H - 0.05, 0.05, L, D, wood);
      for (const a of [-1, 1]) for (const c of [-1, 1]) P(a * (L / 2 - 0.08), c * (D / 2 - 0.08), 0, H - 0.05, 0.07, 0.07, wood);
      for (const a of [-1, 1]) for (const c of L > 1.3 ? [-L / 4, L / 4] : [0]) {   // chairs tucked in
        P(c, a * (D / 2 + 0.22), 0.44, 0.05, 0.42, 0.42, wood);
        P(c, a * (D / 2 + 0.41), 0.44, 0.5, 0.42, 0.05, wood);
        for (const q of [-1, 1]) for (const r of [-1, 1]) P(c + q * 0.18, a * (D / 2 + 0.22) + r * 0.18, 0, 0.44, 0.04, 0.04, wood);
      }
      break;
    }
    case 'tv':
      P(0, 0, 0, H, L, D, DARK.map((c) => c * 2.2));
      P(0, -D / 2 + 0.15, H, 0.7, L * 0.85, 0.05, DARK);                          // the set
      P(0, -D / 2 + 0.15, H + 0.08, 0.56, L * 0.8, 0.055, [0.05, 0.07, 0.1]);
      break;
    case 'kitchen':
      P(0, 0, 0, H - 0.04, L, D, pick(WOODS, 1).map((c) => c * 1.2));
      P(0, 0.02, H - 0.04, 0.04, L + 0.02, D + 0.04, [0.82, 0.8, 0.76]);           // counter top
      P(-L / 4, 0.05, H, 0.02, 0.7, 0.45, METAL);                                 // sink
      P(L / 2 - 0.4, 0.02, H - 0.04, 0.05, 0.62, D, DARK);                         // the stove top
      P(0, -D / 2 + 0.17, 1.45, 0.75, L, 0.34, pick(WOODS, 1).map((c) => c * 1.2));   // wall cupboards
      for (let i = 1; i < Math.round(L / 0.6); i++) P(-L / 2 + i * (L / Math.round(L / 0.6)), -D / 2 + 0.345, 1.48, 0.69, 0.014, 0.012, pick(WOODS, 1).map((c) => c * 0.62));   // the gaps between their doors
      P(0, -D / 2 + 0.17, 1.43, 0.025, L + 0.01, 0.36, pick(WOODS, 1).map((c) => c * 0.8));
      for (let i = 0; i < Math.floor(L / 0.6); i++) P(-L / 2 + 0.3 + i * 0.6, D / 2 + 0.005, 0.12, H - 0.25, 0.54, 0.01, pick(WOODS, 1).map((c) => c * 1.35));
      break;
    case 'fridge':
      P(0, 0, 0, H, L, D, WHITE);
      P(L / 2 - 0.08, D / 2 + 0.02, 0.9, 0.6, 0.03, 0.04, METAL);
      P(0, D / 2 + 0.003, 1.18, 0.015, L - 0.04, 0.01, METAL.map((c) => c * 0.7));
      break;
    case 'dresser':
    case 'cabinet':
      P(0, 0, 0.08, H - 0.08, L, D, b.furn === 'cabinet' ? METAL.map((c) => c * 0.8) : wood);
      for (let i = 0; i < 3; i++) P(0, D / 2 + 0.005, 0.2 + i * (H - 0.25) / 3, 0.02, L - 0.12, 0.012, DARK);
      break;
    case 'books':
    case 'shelf':
    case 'aisle': {
      const frame = b.furn === 'books' ? wood : METAL, rows = b.furn === 'books' ? 5 : 4, both = b.furn === 'aisle';
      for (const k of [-1, 1]) P(k * (L / 2 - 0.03), 0, 0, H, 0.06, D, frame);
      if (!both) P(0, -D / 2 + 0.02, 0, H, L, 0.03, frame);
      else P(0, 0, 0, H, L, 0.03, frame);
      for (let i = 0; i < rows; i++) {
        const yy = 0.08 + i * (H - 0.12) / rows;
        P(0, 0, yy, 0.03, L, D, frame);
        // What's on it: a few blocks of books or goods per row (one box each: whole rows of single
        // items cost too much to draw), a gap here and there.
        for (const face of both ? [-1, 1] : [0]) {
          const n = 3, w = (L - 0.16) / n;
          for (let j = 0; j < n; j++) {
            const pick2 = (s >> ((i * 5 + j * 3 + (face > 0 ? 7 : 0)) % 24)) % 9;
            if (pick2 === 0) continue;
            const hh = Math.min((b.furn === 'books' ? 0.22 : 0.2 + (pick2 % 3) * 0.06), (H - 0.12) / rows - 0.06);
            P(-L / 2 + 0.08 + w * (j + 0.5), face ? face * D / 4 : 0.02, yy + 0.03, hh, w - 0.04, face ? D / 2 - 0.08 : D - 0.1, GOODS[(s + i * 3 + j) % GOODS.length].map((c) => (b.furn === 'books' ? c * 0.75 : c)));
          }
        }
      }
      break;
    }
    case 'counter':
      P(0, 0, 0, H - 0.05, L, D, wood);
      P(0, 0.03, H - 0.05, 0.05, L + 0.06, D + 0.08, [0.75, 0.73, 0.7]);
      P(L / 2 - 0.4, 0, H, 0.22, 0.38, 0.32, DARK);                                // the till
      break;
    case 'cooler':
      P(0, 0, 0, H, L, D, WHITE.map((c) => c * 0.85));
      P(0, D / 2 + 0.01, 0.12, H - 0.35, L - 0.12, 0.02, [0.55, 0.7, 0.78]);       // glass doors
      for (let i = 0; i < 4; i++) P(0, D / 2 - 0.2, 0.25 + i * 0.4, 0.22, L - 0.3, 0.3, GOODS[(s + i) % GOODS.length]);
      P(0, D / 2 + 0.02, H - 0.2, 0.18, L, 0.03, [0.85, 0.2, 0.15]);
      break;
    case 'desk':
      P(0, 0, H - 0.04, 0.04, L, D, wood);
      for (const k of [-1, 1]) P(k * (L / 2 - 0.03), 0, 0, H - 0.04, 0.05, D, wood);
      P(-L / 4, -D / 2 + 0.2, H, 0.36, 0.5, 0.04, DARK);                           // monitor
      P(-L / 4, -D / 2 + 0.25, H, 0.03, 0.18, 0.12, DARK);
      P(0, D / 2 + 0.35, 0, 0.48, 0.48, 0.48, DARK.map((c) => c * 2.5));              // the chair
      P(0, D / 2 + 0.58, 0.48, 0.5, 0.46, 0.06, DARK.map((c) => c * 2.5));
      break;
    case 'bench':
      P(0, 0, H - 0.08, 0.08, L, D, wood);
      for (const k of [-1, 1]) P(k * (L / 2 - 0.1), 0, 0, H - 0.08, 0.08, D - 0.1, wood.map((c) => c * 0.8));
      if (H > 0.7) P(0, -D / 2 + 0.2, H, 0.5, L - 0.1, 0.35, METAL);                // tools on the workbench
      break;
    case 'rack':
      for (const a of [-1, 1]) for (const c of [-1, 1]) P(a * (L / 2 - 0.05), c * (D / 2 - 0.05), 0, H, 0.08, 0.08, STEEL_BLUE);
      for (const yy of [0.15, H * 0.45, H * 0.85]) {
        for (const c of [-1, 1]) P(0, c * (D / 2 - 0.05), yy, 0.1, L, 0.06, RACK_ORANGE);
        for (const k of [-1, 0, 1]) if ((s >> (k + 3 + Math.round(yy * 3))) % 4) P(k * L / 3, 0, yy + 0.1, 0.6 + ((s >> (k + 5)) % 3) * 0.1, L / 3 - 0.15, D - 0.15, k ? [0.62, 0.48, 0.3] : [0.7, 0.56, 0.36]);
      }
      break;
    case 'crates':
    case 'pallets': {
      P(0, 0, 0, 0.14, L, D, [0.58, 0.46, 0.3]);
      if (b.furn === 'pallets') { P(0, 0, 0.14, H - 0.14, L - 0.1, D - 0.1, [0.75, 0.72, 0.65]); break; }
      const top = H - 0.14, two = top > 1.4;
      P(0, 0, 0.14, two ? top / 2 : top, L - 0.06, D - 0.06, [0.62, 0.47, 0.28]);
      P(0, D / 2 - 0.02, 0.14 + (two ? top / 4 : top / 2) - 0.05, 0.1, L - 0.04, 0.02, [0.42, 0.3, 0.17]);
      if (two) P(0.1, -0.05, 0.14 + top / 2, top / 2, L - 0.3, D - 0.3, [0.66, 0.52, 0.32]);
      break;
    }
    case 'hay': {
      // Square bales (about 0.45 m by 0.9 m, 0.35 m high) stacked in courses, every other course turned;
      // each bale a shade of its own, with two rounds of twine, and one or two taken off the top.
      const courses = Math.max(1, Math.round((H - 0.02) / 0.35)), ch = H / courses;
      for (let i = 0; i < courses; i++) {
        const across = i % 2 === 1;   // this course's bales lie along the stack, not across it
        const nu = Math.max(1, Math.round(L / (across ? 0.9 : 0.45))), nv = Math.max(1, Math.round(D / (across ? 0.45 : 0.9))), bw = L / nu, bd = D / nv;
        for (let a = 0; a < nu; a++) for (let c = 0; c < nv; c++) {
          const k = hash(s + i * 131 + a * 17 + c * 7), sh = 0.84 + (k % 7) * 0.04;
          if (i === courses - 1 && courses > 1 && k % 5 === 0) continue;
          const u = -L / 2 + bw * (a + 0.5), v = -D / 2 + bd * (c + 0.5);
          P(u, v, i * ch, ch - 0.015, bw - 0.03, bd - 0.03, [HAY[0] * sh, HAY[1] * sh, HAY[2] * sh]);
          for (const q of [-1, 1]) {
            if (across) P(u + q * bw / 4, v, i * ch, ch - 0.008, 0.025, bd - 0.015, TWINE);
            else P(u, v + q * bd / 4, i * ch, ch - 0.008, bw - 0.015, 0.025, TWINE);
          }
        }
      }
      break;
    }
    default:
      P(0, 0, 0, H, L, D, wood);
  }
}
export function pushHouseDetail(buf, glass, r, roofColor, litGlass = glass, roofBuf = null) {
  const rects = r.rects || [[r.minX, r.minZ, r.maxX, r.maxZ]];
  const turned = !!r.rects, ca = turned ? Math.cos(r.ang) : 1, sa = turned ? Math.sin(r.ang) : 0, ox = turned ? r.cx : 0, oz = turned ? r.cz : 0;
  // (`floor`: where its walls start, below the ground on a real building; `fy`: the ground at its walls, the level of its floor)
  const seed = hash(r.look ?? r.bldg ?? 7), floor = r.floor ?? 0, foot = r.foot ?? floor, fy = r.pad ?? floor, wallTop = r.top - (r.roof ? 0 : 0.3), wallH = wallTop - floor;
  if (wallH < 2.2) return;
  const cd = r.real ? condOf(r) : 0, trim = weathered(TRIM, cd), sill = weathered(SILL, cd), stoop = weathered(STOOP, cd);
  const box = (b, lx, lz, hw, hd, y0, h, c) => pushBox(b, { ang: r.ang || 0, ca, sa, cx: ox + lx * ca - lz * sa, cz: oz + lx * sa + lz * ca, hw, hd, y0, h }, c, 0);
  // Outside wall runs: each piece's sides, minus where another piece carries on past them.
  const runs = wallRuns(rects);
  // A box `w` wide along a run, `d` deep out from it, centred `u` along it and `out` in front.
  const onRun = (b, run, u, out, y0, h, w, d, c) => {
    const lx = run.nz ? u : run.at + run.nx * out, lz = run.nz ? run.at + run.nz * out : u;
    box(b, lx, lz, run.nz ? w / 2 : d / 2, run.nz ? d / 2 : w / 2, y0, h, c);
  };
  const local = (x, z) => { const dx = x - ox, dz = z - oz; return [dx * ca + dz * sa, -dx * sa + dz * ca]; };
  const doors = (r.doors || []).map((d) => local(d.x, d.z)), doorTops = (r.doors || []).map((d) => d.top ?? fy + 2.42);
  const shutters = seed % 3 !== 0 ? weathered(SHUTTERS[(seed >>> 3) % SHUTTERS.length], cd) : null;
  for (const run of runs) {
    // The doors on this run.
    const here = doors.map((q, i) => [q, doorTops[i]]).filter(([[lx, lz]]) => (run.nz ? Math.abs(lz - run.at) < 0.5 && lx > run.a && lx < run.b : Math.abs(lx - run.at) < 0.5 && lz > run.a && lz < run.b));
    const onThis = here.map(([[lx, lz]]) => (run.nz ? lx : lz));
    // Foundation: a course or two of block under the wall, from below the ground to a foot above it, open at each doorway
    // (a house that stands over lower ground on one side: down to under the lowest of it, `r.foot`).
    let spans = [[run.a - 0.06, run.b + 0.06]];
    for (const u of onThis) spans = spans.flatMap(([a, b]) => (u + 0.8 <= a || u - 0.8 >= b ? [[a, b]] : [[a, u - 0.8], [u + 0.8, b]].filter(([p, q]) => q - p > 0.1)));
    for (const [a, b] of spans) onRun(buf, run, (a + b) / 2, 0.06, foot - 0.7, fy + 0.26 - (foot - 0.7), b - a, 0.12, FOUND);
    // Corner boards at the ends.
    for (const u of [run.a + 0.06, run.b - 0.06]) onRun(buf, run, u, 0.05, floor + 0.1, wallH - 0.1, 0.16, 0.06, trim);
    // A frieze board under the eaves.
    onRun(buf, run, (run.a + run.b) / 2, 0.05, wallTop - 0.28, 0.22, run.len, 0.05, trim);
    // The frame goes round the real opening (the wall's own doorway: shared/world.js realShell);
    // in front of it a concrete stoop, a boot's sole above the grass.
    here.forEach(([, top], i) => {
      const u = onThis[i];
      for (const s of [-1, 1]) onRun(buf, run, u + s * 0.86, 0.06, floor, top - floor + 0.08, 0.14, 0.08, trim);
      onRun(buf, run, u, 0.06, top, 0.16, 1.86, 0.08, trim);
      onRun(buf, run, u, 0.78, fy - 0.9, 0.93, 2.1, 1.5, stoop);
    });
  }
  // Windows along every wall, clear of the doors and the corners (interior.js windowsOf: the same ones
  // the rooms show from inside). A boarded one is a sheet of plywood on two battens, its frame and sill
  // left round it; a derelict house has lost a shutter here and there.
  const frame = frameOf(r);
  const reveal = trim.map(v => v * 0.46);
  for (const { run, u, y, k, board } of windowsOf(r, frame, runs)) {
    const h = WIN.h;
    onRun(buf, run, u, 0.03, y - 0.1, h + 0.2, WIN.w + 0.24, 0.06, trim);       // frame
    if (board) {
      const ply = boardsOf(k);
      onRun(buf, run, u, 0.075, y - 0.04, h + 0.08, WIN.w + 0.1, 0.03, ply);
      for (const yy of [y + h * 0.2, y + h * 0.72]) onRun(buf, run, u, 0.098, yy, 0.09, WIN.w + 0.2, 0.016, ply.map((v) => v * 0.8));
    } else {
      // (after dark a lamp is on behind some of them, where somebody still lives: half a kept house's windows, a few of a worn one's)
      const on = r.real && cd < 2 && (k >>> 9) % 100 < (cd ? 22 : 50);
      // A recessed sash with a dark reveal. The wall hides the backs of the
      // panes, so spend those faces on the casing and divided lights instead.
      const face = { along: run.nz ? 'x' : 'z', at: run.at, n: run.nx || run.nz };
      const mid = y + h / 2;
      wallPanel(frame, buf, face, u, 0.066, mid, WIN.w + 0.08, h + 0.08, reveal);
      wallPanel(frame, on ? litGlass : glass, face, u, 0.078, mid, WIN.w, h, PANE);
      for (const side of [-1, 1]) {
        wallPanel(frame, buf, face, u + side * (WIN.w / 2 + 0.075), 0.092, mid, 0.09, h + 0.2, trim);
      }
      wallPanel(frame, buf, face, u, 0.094, mid, WIN.w, 0.058, trim);
      if ((seed & 3) !== 0) wallPanel(frame, buf, face, u, 0.093, mid, 0.027, h, trim);
      // Stagger the shade heights along the street, keeping lit rooms visible.
      if (!on && (k & 3) !== 0) {
        const drop = h * (0.12 + 0.09 * ((k >>> 5) % 4));
        wallPanel(frame, buf, face, u, 0.084, y + h - drop / 2, WIN.w, drop, reveal);
        wallPanel(frame, buf, face, u, 0.088, y + h - drop, WIN.w, 0.025, sill);
      }
    }
    onRun(buf, run, u, 0.1, y - 0.16, 0.08, WIN.w + 0.4, 0.16, sill);            // sill
    if (shutters) for (const s of [-1, 1]) {
      if (cd === 2 ? (k >>> (s + 3)) % 3 === 0 : cd === 1 && (k >>> (s + 3)) % 9 === 0) continue;   // (fallen off)
      const center = u + s * (WIN.w / 2 + 0.36);
      onRun(buf, run, center, 0.06, y - 0.05, h + 0.1, 0.42, 0.05, shutters);
      const side = { along: run.nz ? 'x' : 'z', at: run.at, n: run.nx || run.nz };
      for (const row of [0.25, 0.75]) {
        wallPanel(frame, buf, side, center, 0.092, y + h * row, 0.31, h * 0.5 - 0.08, shutters.map(v => v * 0.66));
      }
    }
  }
  // The front door (the first one): a porch roof on two posts.
  const front = (r.doors || [])[0];
  if (front) {
    const [lx, lz] = local(front.x, front.z), run = runs.find((q) => (q.nz ? Math.abs(lz - q.at) < 0.5 : Math.abs(lx - q.at) < 0.5));
    if (run) {
      const u = run.nz ? lx : lz, pw = Math.min(run.len - 0.4, 4.2), py = Math.max(fy + 2.15, (front.top ?? 0) + 0.35), dep = 2.1, pu = pw / 2 - 0.12;
      // A point `out` from the wall and `uu` along it, at height `yy`, in the world.
      const P = (uu, out, yy) => { const lx2 = run.nz ? uu : run.at + run.nx * out, lz2 = run.nz ? run.at + run.nz * out : uu; return [ox + lx2 * ca - lz2 * sa, yy, oz + lx2 * sa + lz2 * ca]; };
      const deck = weathered(DECK, cd), gable = pw >= 3 && (seed >>> 18) % 3 === 0;
      onRun(buf, run, u, dep / 2 + 0.03, fy - 0.9, 0.93, pw, dep, deck);                                   // the deck, at the floor's level
      for (const [k, top] of [[0, fy - 0.17], [1, fy - 0.37]]) onRun(buf, run, u, dep + 0.2 + k * 0.32, fy - 1.1, top - (fy - 1.1), 1.3, 0.32, deck);   // two steps down
      for (const s of [-1, 1]) {
        onRun(buf, run, u + s * pu, dep - 0.09, fy, py - fy, 0.18, 0.18, trim);                              // a post
        for (const yy of [fy + 0.95, fy + 0.14]) {                                                            // rails: along the side, and across the front to the steps
          pushBeam(buf, P(u + s * pu, 0, yy), P(u + s * pu, dep - 0.09, yy), 0.07, 0.07, trim, false);
          pushBeam(buf, P(u + s * pu, dep - 0.09, yy), P(u + s * 0.7, dep - 0.09, yy), 0.07, 0.07, trim, false);
        }
        onRun(buf, run, u + s * 0.7, dep - 0.09, fy, 1.02, 0.095, 0.095, trim); // end post at the steps
        if (gable) {
          // Braced rails and stone pier bases under the heavier roof.
          onRun(buf, run, u + s * pu, dep - 0.09, fy, 0.71, 0.34, 0.34, stoop);
          onRun(buf, run, u + s * pu, dep - 0.09, fy + 0.71, 0.08, 0.39, 0.39, sill);
          for (const [a, b] of [[fy + 0.14, fy + 0.95], [fy + 0.95, fy + 0.14]]) {
            pushBeam(buf, P(u + s * pu, 0, a), P(u + s * pu, dep - 0.09, b), 0.055, 0.07, trim, false);
            pushBeam(buf, P(u + s * pu, dep - 0.09, a), P(u + s * 0.7, dep - 0.09, b), 0.055, 0.07, trim, false);
          }
        } else {
          for (let t = 0.5; t < dep - 0.3; t += 0.5) pushBeam(buf, P(u + s * pu, t, fy + 0.14), P(u + s * pu, t, fy + 0.95), 0.045, 0.045, trim, false);
          for (let t = pu - 0.45; t > 0.85; t -= 0.45) pushBeam(buf, P(u + s * t, dep - 0.09, fy + 0.14), P(u + s * t, dep - 0.09, fy + 0.95), 0.045, 0.045, trim, false);
        }
      }
      // Keep both roof styles in the same shingle batch, facing up on every wall.
      const ext = dep + 0.25, e = pw / 2 + 0.2;
      const slope = (q) => {
        const ny = (q[1][2] - q[0][2]) * (q[3][0] - q[0][0]) - (q[1][0] - q[0][0]) * (q[3][2] - q[0][2]);
        pushQuad(roofBuf || buf, ny >= 0 ? q : [q[0], q[3], q[2], q[1]], roofColor);
      };
      pushBeam(buf, P(u - pu - 0.1, dep - 0.09, py - 0.1), P(u + pu + 0.1, dep - 0.09, py - 0.1), 0.16, 0.2, trim);
      if (gable) {
        const ridge = py + Math.min(0.7, e * 0.35);
        pushBeam(buf, P(u, 0, ridge), P(u, ext, ridge), 0.13, 0.08, roofColor);
        pushBeam(buf, P(u, dep - 0.09, py), P(u, dep - 0.09, ridge), 0.12, 0.12, trim);
        for (const s of [-1, 1]) {
          const edge = u + s * e;
          slope([P(u, 0, ridge), P(edge, 0, py), P(edge, ext, py), P(u, ext, ridge)]);
          pushBeam(buf, P(u, ext, ridge - 0.07), P(edge, ext, py - 0.07), 0.08, 0.2, trim);
          pushBeam(buf, P(edge, 0, py - 0.07), P(edge, ext, py - 0.07), 0.05, 0.2, trim);
        }
      } else {
        const yIn = py + 0.5;
        slope([P(u - e, 0, yIn), P(u + e, 0, yIn), P(u + e, ext, py), P(u - e, ext, py)]);
        pushBeam(buf, P(u - e, ext, py - 0.07), P(u + e, ext, py - 0.07), 0.05, 0.2, trim);
        for (const s of [-1, 1]) pushBeam(buf, P(u + s * e, 0, yIn - 0.07), P(u + s * e, ext, py - 0.07), 0.05, 0.2, trim);
      }
    }
  }
}
/**
 * What makes a pitched roof read as built rather than a sheet: boards along the eaves and up the gable
 * ends, the underside of the overhang closed in, a cap along the ridge, gutters with their downspouts at
 * the corners, and on some houses a brick chimney through the roof. Same pieces as roofPiece works out.
 */
const GUTTER = [0.86, 0.86, 0.84], CHIMNEY_CAP = [0.55, 0.54, 0.52];
export function pushRoofTrim(B, r, roof, wall = null) {
  const rects = r.rects || [[r.minX, r.minZ, r.maxX, r.maxZ]];
  const turned = !!r.rects, ca = turned ? Math.cos(r.ang) : 1, sa = turned ? Math.sin(r.ang) : 0, ox = turned ? r.cx : 0, oz = turned ? r.cz : 0;
  // A metal barn or warehouse (roofPiece's `low` one for a warehouse): its trim is bent sheet, the colour
  // of the roof (white on a red barn), open eaves with no soffit, and gutters only on a warehouse.
  const metal = r.type === 'barn' || r.type === 'warehouse', low = r.type === 'warehouse', red = metal && wall && wall[0] > wall[2] * 1.45;
  const cd = r.real ? condOf(r) : 0, trim = metal ? (red ? weathered(TRIM, cd) : roof.map((v) => v * 0.82)) : weathered(TRIM, cd), gutter = metal ? trim : weathered(GUTTER, cd), cap = roof.map((v) => v * (metal ? 0.86 : 0.72));
  const seed = hash(r.look ?? r.bldg ?? 7), fy = r.pad ?? r.floor ?? 0, y = r.top, o = low ? 0.5 : 0.4, gutters = !metal || low;
  const W = ([x, yy, z]) => [ox + x * ca - z * sa, yy, oz + x * sa + z * ca];
  // Points given as [along the ridge, up, across it] in a piece's own axes; `X`: the ridge runs along x.
  const beam = (X, a, b, w, h, c) => pushBeam(B.plain, W(X ? a : [a[2], a[1], a[0]]), W(X ? b : [b[2], b[1], b[0]]), w, h, c);
  const inOther = (i, x, z) => rects.some(([a, b, c2, d], j) => j !== i && x > a - 0.05 && x < c2 + 0.05 && z > b - 0.05 && z < d + 0.05);
  rects.forEach(([minX, minZ, maxX, maxZ], i) => {
    const X = maxX - minX >= maxZ - minZ;
    // In the piece's own axes: `l` along the ridge, `c` across it.
    const [l0, l1, c0, c1] = X ? [minX, maxX, minZ, maxZ] : [minZ, maxZ, minX, maxX];
    const L0 = l0 - o, L1 = l1 + o, C0 = c0 - o, C1 = c1 + o, cm = (C0 + C1) / 2, span = C1 - C0, rh = low ? Math.min(2.2, span * 0.1) : Math.min(3.2, span * 0.38);
    const fh = metal ? 0.16 : 0.24;   // (sheet-metal trim is narrower than a fascia board)
    for (const [C, c, s] of [[C0, c0, -1], [C1, c1, 1]]) {
      beam(X, [L0, y - 0.04 - fh / 3, C + s * 0.02], [L1, y - 0.04 - fh / 3, C + s * 0.02], 0.05, fh, trim);   // fascia
      if (!metal) beam(X, [L0, y - 0.19, (C + c) / 2], [L1, y - 0.19, (C + c) / 2], o, 0.03, trim);           // soffit
      if (gutters) beam(X, [L0 + 0.05, y - 0.15, C + s * 0.1], [L1 - 0.05, y - 0.15, C + s * 0.1], 0.13, 0.11, gutter); // gutter
      for (const [L, k] of [[L0, 1], [L1, -1]]) beam(X, [L, y - 0.06, C], [L, y + rh - 0.06, cm], 0.07, fh, trim);   // rake boards, up the gable
      // A downspout off each end of the gutter, back to the wall and down it, where it isn't against another piece.
      if (gutters) for (const [l, k] of [[l0 + 0.25, 1], [l1 - 0.25, -1]]) {
        if ((seed >> (i + (s > 0 ? 2 : 0) + (k > 0 ? 1 : 0))) % 2 && rects.length === 1) continue;   // (on two or three corners of a plain house, not all four)
        const lx = X ? l : c, lz = X ? c : l;
        if (inOther(i, lx + (X ? 0 : s * 0.3), lz + (X ? s * 0.3 : 0))) continue;
        const wallC = c + s * 0.07;
        beam(X, [l, y - 0.2, C + s * 0.1], [l, y - 0.55, wallC], 0.08, 0.08, gutter);
        beam(X, [l, y - 0.55, wallC], [l, fy + 0.25, wallC], 0.08, 0.08, gutter);
        beam(X, [l, fy + 0.25, wallC], [l, fy + 0.06, wallC + s * 0.25], 0.08, 0.08, gutter);
      }
    }
    beam(X, [L0, y + rh + 0.02, cm], [L1, y + rh + 0.02, cm], metal ? 0.42 : 0.3, 0.07, cap);   // ridge cap
    // A brick chimney on some houses: up through one slope, near a gable end.
    if (!metal && i === 0 && seed % 5 < 2 && l1 - l0 > 6) {
      const at = (seed >> 4) % 2 ? l0 + 1.3 : l1 - 1.3, cc = cm + (span / 2) * 0.35 * ((seed >> 5) % 2 ? 1 : -1), top = y + rh + 0.75;
      const [cx, cz] = X ? [at, cc] : [cc, at], w = W([cx, 0, cz]);
      const box = { ang: r.ang || 0, ca, sa, cx: w[0], cz: w[2], hw: 0.42, hd: 0.36, y0: y - 0.3, h: top - (y - 0.3) };
      pushBox(B.brick, box, weathered(CHIMNEY_BRICK, cd), 4);
      pushBox(B.plain, { ...box, hw: 0.5, hd: 0.44, y0: top, h: 0.09 }, CHIMNEY_CAP, 0);
    }
  });
}
const CHIMNEY_BRICK = [0.6, 0.32, 0.25], DECK = [0.56, 0.48, 0.39];

/**
 * A public building's walls: a dark course round the foot, a band of stone where the floor above is, and
 * its rows of windows in stone surrounds (interior.js windowsOf: the same ones its rooms show from inside),
 * clear of the doors and of the ladder up to its roof.
 */
export function pushCivicDetail(buf, glass, r, litGlass = glass) {
  const rects = r.rects || [[r.minX, r.minZ, r.maxX, r.maxZ]], f = frameOf(r);
  const turned = !!r.rects, ca = turned ? Math.cos(r.ang) : 1, sa = turned ? Math.sin(r.ang) : 0, ox = turned ? r.cx : 0, oz = turned ? r.cz : 0;
  const seed = hash(r.look ?? r.bldg ?? 7), floor = r.floor ?? 0, fy = r.pad ?? floor, wallTop = r.top - (r.roof ? 0 : 0.3);
  if (wallTop - floor < 2.6) return;
  const cd = r.real ? condOf(r) : 0, stone = weathered(STONE, cd), foot = weathered(PLINTH, cd), rows = civicRows(r);
  const runs = wallRuns(rects);
  const onRun = (b, run, u, out, y0, h, w, d, c) => {
    const lx = run.nz ? u : run.at + run.nx * out, lz = run.nz ? run.at + run.nz * out : u;
    pushBox(b, { ang: r.ang || 0, ca, sa, cx: ox + lx * ca - lz * sa, cz: oz + lx * sa + lz * ca, hw: run.nz ? w / 2 : d / 2, hd: run.nz ? d / 2 : w / 2, y0, h }, c, 0);
  };
  const doors = (r.doors || []).map((d) => f.L(d.x, d.z));
  for (const run of runs) {
    // The course round the foot, open at each doorway.
    let spans = [[run.a - 0.05, run.b + 0.05]];
    const gaps = doors.filter(([lx, lz]) => (run.nz ? Math.abs(lz - run.at) < 0.5 && lx > run.a && lx < run.b : Math.abs(lx - run.at) < 0.5 && lz > run.a && lz < run.b)).map(([lx, lz]) => [(run.nz ? lx : lz) - 0.95, (run.nz ? lx : lz) + 0.95]);
    for (const [g0, g1] of gaps) spans = spans.flatMap(([a, b]) => (g1 <= a || g0 >= b ? [[a, b]] : [[a, g0], [g1, b]].filter(([p, q]) => q - p > 0.1)));
    for (const [a, b] of spans) onRun(buf, run, (a + b) / 2, 0.05, floor - 0.7, fy + 0.42 - (floor - 0.7), b - a, 0.1, foot);
    if (rows.length > 1) onRun(buf, run, (run.a + run.b) / 2, 0.04, rows[1].y - 0.5, 0.2, run.len + 0.08, 0.08, stone);   // a stone band where the floor above is
  }
  // Somebody still keeps the place (a named one that is kept up): a light is on behind a window here and there after dark.
  const kept = r.real && cd < 2 && !!r.name && (cd === 0 || (seed >>> 11) % 2 === 0);
  for (const { run, u, y, h, k, board } of windowsOf(r, f, runs)) {
    onRun(buf, run, u, 0.035, y - 0.14, h + 0.3, WIN.w + 0.32, 0.07, stone);          // the surround
    if (board) {
      const ply = boardsOf(k);
      onRun(buf, run, u, 0.085, y - 0.04, h + 0.08, WIN.w + 0.1, 0.03, ply);
      for (const yy of [y + h * 0.2, y + h * 0.72]) onRun(buf, run, u, 0.108, yy, 0.09, WIN.w + 0.2, 0.016, ply.map((v) => v * 0.8));
    } else {
      onRun(kept && (k >>> 9) % 4 === 0 ? litGlass : glass, run, u, 0.08, y, h, WIN.w, 0.03, PANE);
      onRun(buf, run, u, 0.082, y, h, 0.05, 0.04, FRAME);                             // a mullion up the middle
      for (const t of h > 1.6 ? [0.36, 0.68] : [0.64]) onRun(buf, run, u, 0.082, y + h * t, 0.05, WIN.w, 0.04, FRAME);   // and a bar across (two, in a tall one)
    }
    onRun(buf, run, u, 0.1, y - 0.22, 0.09, WIN.w + 0.5, 0.2, stone);                 // sill
  }
}
export function roofPiece(buf, minX, minZ, maxX, maxZ, top, color, wall, ca, sa, cx, cz, low = false) {
  const o = low ? 0.5 : 0.4, x0 = minX - o, x1 = maxX + o, z0 = minZ - o, z1 = maxZ + o, y = top;
  // (low: the shallow metal roof of a warehouse or big shed)
  const alongX = x1 - x0 >= z1 - z0, span = alongX ? z1 - z0 : x1 - x0, rh = low ? Math.min(2.2, span * 0.1) : Math.min(3.2, span * 0.38);
  const face = (pts, n, c) => {
    const l = Math.hypot(...n), nn = n.map((v) => v / l), base = buf.pos.length / 3;
    for (const [px, py, pz] of pts) { buf.pos.push(cx + px * ca - pz * sa, py, cz + px * sa + pz * ca); buf.nor.push(nn[0] * ca - nn[2] * sa, nn[1], nn[0] * sa + nn[2] * ca); buf.col.push(...c); if (buf.uv) buf.uv.push(0.02, 0.02); }
    if (pts.length === 4) buf.idx.push(base, base + 1, base + 2, base, base + 2, base + 3); else buf.idx.push(base, base + 1, base + 2);
  };
  if (alongX) {
    const zm = (z0 + z1) / 2;
    face([[x1, y, z0], [x0, y, z0], [x0, y + rh, zm], [x1, y + rh, zm]], [0, span / 2, -rh], color);
    face([[x0, y, z1], [x1, y, z1], [x1, y + rh, zm], [x0, y + rh, zm]], [0, span / 2, rh], color);
    face([[x0, y, z0], [x0, y, z1], [x0, y + rh, zm]], [-1, 0, 0], wall);
    face([[x1, y, z1], [x1, y, z0], [x1, y + rh, zm]], [1, 0, 0], wall);
  } else {
    const xm = (x0 + x1) / 2;
    face([[x0, y, z0], [x0, y, z1], [xm, y + rh, z1], [xm, y + rh, z0]], [-rh, span / 2, 0], color);
    face([[x1, y, z1], [x1, y, z0], [xm, y + rh, z0], [xm, y + rh, z1]], [rh, span / 2, 0], color);
    face([[x1, y, z0], [x0, y, z0], [xm, y + rh, z0]], [0, 0, -1], wall);
    face([[x0, y, z1], [x1, y, z1], [xm, y + rh, z1]], [0, 0, 1], wall);
  }
}

/** Colour, and which wall texture, for a box. `ownHouse`: the id of your own house (its walls show apart). */
export function paint(b, ownHouse = null) {
  const id = b.look ?? b.bldg ?? b.id;
  switch (b.type) {
    // Real buildings dress by type: brick storefronts and halls, lap-sided houses, metal barns and warehouses.
    // (and each as the weather has left it: `weathered`, by the state the place is in)
    case 'building': { if (b.real) { const k = hash(id) % 6, cd = condOf(b); return k < 3 ? [weathered(pick(BRICK_COLORS, id), cd), 'brick'] : k < 5 ? [weathered(pick(STUCCO_COLORS, id), cd), 'stucco'] : [weathered(pick(BLOCK_COLORS, id), cd), 'block']; } const c = COLORS.building, v = hash(id) / 4294967296; return [[c[0] + (v - 0.5) * 0.15, c[1] + (v - 0.5) * 0.12, c[2] + (v - 0.5) * 0.1], 'office']; }
    case 'civic': return [b.real ? weathered(pick(CIVIC_COLORS, id), condOf(b)) : pick(CIVIC_COLORS, id), b.real ? (hash(id) % 3 ? 'brick' : 'stucco') : 'office'];
    case 'home': { const cd = b.real ? condOf(b) : 0; return b.real && hash(id) % 4 === 1 ? [weathered(pick(BRICK_COLORS, id), cd), 'brick'] : [weathered(pick(HOME_COLORS, id), cd), 'siding']; }   // a brick ranch house now and then
    case 'barn': return [b.real ? weathered(pick(BARN_COLORS, id), condOf(b)) : COLORS.barn, b.real ? (hash(id) % 5 < 2 ? 'planks' : 'metal') : 'planks'];   // old wooden barns and metal ones
    case 'warehouse': return [b.real ? weathered(pick(WAREHOUSE_COLORS, id), condOf(b)) : COLORS.warehouse, b.real ? 'metal' : null];
    case 'car': return [CAR_COLORS[b.id % CAR_COLORS.length], null];
    case 'vehiclebody': return [VEHICLE_COLORS[b.vtype] || COLORS.cover, null];
    case 'housewall': return [b.houseId === ownHouse ? COLORS.ownwall : COLORS.housewall, null];
    case 'jetty': return [COLORS.jetty, 'planks'];   // a boarded deck
    case 'plankwall': return [COLORS.plankwall, 'planks'];   // a river shack or fish camp: weathered boards
    default: return [COLORS[b.type] || COLORS.cover, null];
  }
}
export const wallColor = (r) => paint({ type: r.type, bldg: r.bldg, look: r.look, real: r.real, id: r.bldg, nm: r.name || r.nm ? 1 : 0 })[0];
/**
 * A building's roof colour: shingles on houses and halls, sheet metal on barns and warehouses, as the
 * weather has left them (a derelict metal roof is rusting; shingles nobody has cleaned are going green).
 */
const RUST_ROOF = [0.44, 0.27, 0.19], MOSS_ROOF = [0.3, 0.32, 0.26];
export function roofColor(r) {
  const metal = r.type === 'barn' || r.type === 'warehouse', c = pick(metal ? METAL_ROOFS : ROOF_COLORS, r.look ?? r.bldg), cd = r.real ? condOf(r) : 0;
  if (!cd) return c;
  if (cd === 1) return c.map((v) => v * 0.94);
  const to = metal ? RUST_ROOF : MOSS_ROOF, k = metal ? 0.4 : 0.28;
  return c.map((v, i) => v * 0.9 * (1 - k) + to[i] * k);
}

/** The buffers of one chunk's buildings, in the order the page pairs them with materials. */
export const CHUNK_BUFS = ['office', 'siding', 'brick', 'stucco', 'block', 'metal', 'planks', 'plain', 'roof', 'shingles', 'panes', 'furn',
  // Rooms (client/interior.js): painted boards (floors, panelling, pine ceilings), ceiling tile, floor tile, concrete,
  // pictures and signs, lamps (lit whatever the hour), and window glass seen from indoors (the day outside).
  'boards', 'ceiltile', 'vct', 'concrete', 'art', 'glow', 'skyglass',
  // (`liner`: the pale ribbed sheet a steel building is lined with)
  'liner',
  // (`litpanes`: window glass with a lamp on behind it after dark)
  'litpanes',
  // Outside (client/exterior.js): what stands in a yard, what hangs on a wall, signs and notices (the
  // same sheet of pictures), lamps (lit by night) and grime (it darkens the wall behind it).
  'yard', 'decor', 'signs', 'lamps', 'grime'];
const UV_BUFS = new Set(['office', 'siding', 'brick', 'stucco', 'block', 'metal', 'planks', 'boards', 'ceiltile', 'vct', 'concrete', 'art', 'liner', 'signs']);
/** The buffers that are only ever seen from in or near a building: the page draws them close by and not further off. */
export const INSIDE_BUFS = new Set(['furn', 'art', 'glow', 'skyglass']);
/** And those seen from a little further: what hangs on the outside of a building. (What stands in its yard is drawn as far as its walls are: it is cover, and somebody may be behind it.) */
export const OUTSIDE_BUFS = new Set(['decor', 'signs', 'lamps', 'grime']);
/** Does a map box get drawn into the chunk's building buffers? (Trees, rocks, tanks, vehicles and the rest are drawn apart.) */
export function isChunkBox(b) {
  if (b.type === 'terminal' || b.type === 'rail' || b.type === 'tree' || b.type === 'pine' || b.type === 'canopy' || b.type === 'tank' || b.type === 'car' || b.type === 'vehiclebody' || b.type === 'scrub') return false;
  return !(b.nature && (b.type === 'rock' || b.type === 'boulder'));
}
/**
 * Every building in one chunk as flat typed arrays.
 * `boxes`: the chunk's own map boxes (see isChunkBox); `bldgs`: its building records, with `front` set on
 * those with a shop front (the nearest point of road); `ownHouse`: your own house's id.
 * Returns { name: { pos, nor, col, uv?, idx } } for each non-empty buffer of CHUNK_BUFS.
 */
/**
 * The colours in this file are picked by eye, as on a screen. What a surface gives back of the light
 * that falls on it is that to the power 2.2 (a mid grey on a screen is a fifth, not a half): drawn
 * without this, every wall and roof was two or three times too bright (pastel houses, pink roofs,
 * nothing dark anywhere). Done once here on the finished colours, in place.
 */
export function albedoOf(col) {
  for (let i = 0; i < col.length; i++) col[i] = Math.pow(col[i], 2.2);
  return col;
}
/**
 * The tin roof of a river shack or fish camp (`h`: its footprint and the top of its walls): rusty or
 * galvanised sheet at a shallow pitch, overhanging the plank walls. For drawing only.
 */
export const TIN_ROOFS = [[0.56, 0.55, 0.52], [0.52, 0.36, 0.26], [0.44, 0.46, 0.47], [0.46, 0.3, 0.22]];
/**
 * A trader's counter and the rack behind the keeper (shared/world.js shops: map boxes of their own, turned
 * to the shop's door, the customer's side at -v): a display case with the till on it, and a wall of long guns.
 */
export function pushShopPiece(buf, b) {
  const turned = b.ang !== undefined, ca = turned ? b.ca : 1, sa = turned ? b.sa : 0, ang = turned ? b.ang : 0;
  const cx = turned ? b.cx : (b.minX + b.maxX) / 2, cz = turned ? b.cz : (b.minZ + b.maxZ) / 2, y = b.y0 || 0;
  const L = turned ? b.hw * 2 : b.maxX - b.minX, D = turned ? b.hd * 2 : b.maxZ - b.minZ, s = hash((b.id | 0) + 977);
  const P = (u, v, y0, h, w, d, c) => pushBox(buf, { ang, ca, sa, cx: cx + ca * u - sa * v, cz: cz + sa * u + ca * v, hw: w / 2, hd: d / 2, y0: y + y0, h }, c, 0, true);
  if (b.type === 'counter') displayCase(P, L, D, b.h, s); else gunWall(P, L, D, b.h, s);
}
export const SHACK_RISE = 1.3, SHACK_EAVE = 0.5;   // (as roofPiece makes it for a 12 m shack: the camera is kept under it, client/worldview.js roofOver)
export function pushHomeRoof(buf, h) {
  roofPiece(buf, h.minX, h.minZ, h.maxX, h.maxZ, h.top, pick(TIN_ROOFS, h.id), COLORS.plankwall, 1, 0, 0, 0, true);
}
const FOOT = 0.84;   // an outside wall darkens to this at its foot (splashed dirt, and the shade down there)
export function buildChunkBuffers({ boxes, bldgs, homes = [], ownHouse = null }) {
  const B = Object.fromEntries(CHUNK_BUFS.map((k) => [k, newBuf(UV_BUFS.has(k))]));
  const styles = new Map(), styleFor = (b) => { const k = b.look ?? b.bldg; if (!styles.has(k)) styles.set(k, styleOf(b)); return styles.get(k); };
  for (const b of boxes) {
    if (b.type === 'ladder') { pushLadder(B.plain, b); continue; }
    if (b.type === 'furn') { pushFurniture(B.furn, b); continue; }
    if (b.type === 'counter' || b.type === 'rack') { pushShopPiece(B.furn, b); continue; }
    if (b.type === 'yard') { pushYard(B, b); continue; }
    if (b.type === 'encamp') { pushCamp(B, b); continue; }
    if (b.ramp && b.type === 'jetty') { pushSteps(B.planks, B.plain, b, COLORS.jetty); continue; }
    const [c, tex] = paint(b, ownHouse);
    // A real building's pieces: the side of a wall that looks into a room is the room's wall, the
    // underside of the box over it the room's ceiling, each finished as that building is (interior.js).
    const st = b.fy !== undefined && (b.inF || b.lid) ? styleFor(b) : null;
    let o = b.shell && !b.lid ? { foot: FOOT } : null;
    if (st && b.inF) { const fin = wallFinish(B, st, b.fy); o = { foot: FOOT, faces: [b.inF & 1 ? fin : null, b.inF & 2 ? fin : null, b.inF & 4 ? fin : null, b.inF & 8 ? fin : null] }; }
    pushBox(tex && B[tex] && UV_BUFS.has(tex) ? B[tex] : B.plain, b, c, tex ? 4 : 0, false, b.type === 'jetty' ? 2.5 : 0, b.lid ? (st ? ceilingFinish(B, st) : [B.plain, CEILINGS[b.type] || CEILING]) : null, o);
  }
  for (const h of homes) { pushHomeRoof(B.roof, h); pushShackRoofFrame(B, h, SHACK_RISE, SHACK_EAVE); }
  for (const r of bldgs) {
    const wall = wallColor(r), roof = roofColor(r);
    if (r.roof) pushRoof(r.type === 'barn' ? B.roof : B.shingles, r, roof, wall);
    if (r.roof && (r.type === 'home' || r.type === 'farmhouse' || r.type === 'barn') || r.type === 'warehouse') pushRoofTrim(B, r, roof, wall);
    if (r.type === 'home') pushHouseDetail(B.plain, B.panes, r, roof.map((v) => v * 0.8), B.litpanes, B.shingles);
    else if (r.type === 'warehouse') pushRoof(B.roof, r, roof, wall, true);
    else if ((r.type === 'building' || r.type === 'civic') && !r.roof) pushFlatRoof(B.plain, r, wall, B[paint({ type: r.type, bldg: r.bldg, look: r.look, real: r.real, id: r.bldg })[1]] || B.plain);   // (a hall under a pitched roof has eaves, not a parapet: the same as it is drawn from far off)
    if (r.type === 'civic') pushCivicDetail(B.plain, B.panes, r, B.litpanes);
    if (r.front) pushStorefront(B.plain, B.panes, r, r.front, B.litpanes, B[paint({ type: r.type, bldg: r.bldg, look: r.look, real: r.real, id: r.bldg })[1]] || B.plain);
    pushOutside(B, r, { color: wall });
    // A floor on the building's level pad (real buildings; the others stand on town paving).
    if (r.pad !== undefined && r.rects) {
      const ca = Math.cos(r.ang), sa = Math.sin(r.ang), top = floorFinish(B, styleOf(r));
      for (const [x0, z0, x1, z1] of r.rects) {
        const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
        pushBox(B.plain, { ang: r.ang, ca, sa, cx: r.cx + mx * ca - mz * sa, cz: r.cz + mx * sa + mz * ca, hw: (x1 - x0) / 2 - 0.2, hd: (z1 - z0) / 2 - 0.2, y0: r.pad - 0.3, h: 0.34 }, FLOOR_COLORS[r.type] || FLOOR_DEFAULT, 0, false, 0, null, { faces: [null, null, null, null, top] });
      }
      // A doorstep in each doorway. The floor stops short of the outside of the wall (it would show through
      // it), and in a doorway that left the ground to be seen between the floor and the step outside: a
      // strip of lawn across the door of a shop.
      for (const d of r.doors || []) {
        const a = d.ang ?? (d.out[0] === 0 ? 0 : Math.PI / 2);
        pushBox(B.plain, { ang: a, ca: Math.cos(a), sa: Math.sin(a), cx: d.x + d.out[0] * 0.03, cz: d.z + d.out[1] * 0.03, hw: 0.8, hd: 0.15, y0: r.pad - 0.3, h: 0.346 }, r.type === 'home' || r.type === 'farmhouse' ? DOORSTEP_WOOD : DOORSTEP, 0);
      }
      pushRooms(B, r);
    } else if (r.pad !== undefined) pushBox(B.plain, { minX: r.minX + 0.2, minZ: r.minZ + 0.2, maxX: r.maxX - 0.2, maxZ: r.maxZ - 0.2, y0: r.pad - 0.3, h: 0.34 }, FLOOR_COLORS[r.type] || FLOOR_DEFAULT, 0);
  }
  const out = {};
  for (const k of CHUNK_BUFS) {
    const b = B[k];
    if (!b.idx.length) continue;
    const n = b.pos.length / 3;
    out[k] = { pos: new Float32Array(b.pos), nor: new Float32Array(b.nor), col: albedoOf(new Float32Array(b.col)), idx: n > 65535 ? new Uint32Array(b.idx) : new Uint16Array(b.idx), ...(b.uv ? { uv: new Float32Array(b.uv) } : {}) };
  }
  return out;
}
/** The typed arrays' memory, to hand over to the page without a copy. */
export function chunkTransfer(out) {
  const list = [];
  for (const b of Object.values(out)) for (const a of Object.values(b)) list.push(a.buffer);
  return list;
}
