// The few shapes every drawn thing in the near world is made of (boxes, flat panels, beams), written
// straight into flat arrays. No three.js and no page: client/chunkgeo.js and what it draws with
// (client/interior.js, client/exterior.js) run on a background worker as well as on the page.

export const hash = (id) => (Math.imul(id | 0, 2654435761 | 0) >>> 0);
export const pick = (list, id) => list[hash(id) % list.length];
export const newBuf = (uv) => ({ pos: [], nor: [], col: [], idx: [], ...(uv ? { uv: [] } : {}) });

/**
 * Append a box to flat geometry arrays. A turned box is built in its own frame and turned into place.
 * `tile`: metres of wall to one repeat of its texture (0: plain). `topTile`: the same for its top (a
 * deck's boards, laid by where it is, so decks side by side line up; on a turned deck, a pier or a
 * flight of steps, laid across it); tops are plain otherwise.
 * `under`: [buffer, colour, tile] for its underside, where that is a room's ceiling (`tile`: metres to
 * one repeat, or [across, along], laid from the box's own corner).
 * `o.faces`: its faces in the order +x, -x, +z, -z, top, bottom; for any of them { buf, color, tile }
 * to draw that face another way (the side of a wall that looks into a room). With `band: { y, color }`
 * a side face is two colours, the lower up to the height y (a wainscot, a painted dado).
 * `o.foot`: the sides darken to this share of their colour at the foot (the dirt a wall gathers).
 */
export function pushBox(buf, b, color, tile, noBottom = false, topTile = 0, under = null, o = null) {
  const turned = b.ang !== undefined;
  const { minX, minZ, maxX, maxZ } = turned ? { minX: -b.hw, minZ: -b.hd, maxX: b.hw, maxZ: b.hd } : b;
  const ca = turned ? b.ca : 1, sa = turned ? b.sa : 0, ox = turned ? b.cx : 0, oz = turned ? b.cz : 0;
  const y0 = b.y0 || 0, h = y0 + b.h;
  const lay = turned ? ((ox * 0.37 + oz * 0.61) % 1 + 1) % 1 : 0;   // (a turned deck's boards start somewhere of their own, so a flight of steps isn't one board repeated)
  const faces = [
    // normal, 4 corners (counter-clockwise from outside), uv size
    [[1, 0, 0], [[maxX, y0, maxZ], [maxX, y0, minZ], [maxX, h, minZ], [maxX, h, maxZ]], maxZ - minZ],
    [[-1, 0, 0], [[minX, y0, minZ], [minX, y0, maxZ], [minX, h, maxZ], [minX, h, minZ]], maxZ - minZ],
    [[0, 0, 1], [[minX, y0, maxZ], [maxX, y0, maxZ], [maxX, h, maxZ], [minX, h, maxZ]], maxX - minX],
    [[0, 0, -1], [[maxX, y0, minZ], [minX, y0, minZ], [minX, h, minZ], [maxX, h, minZ]], maxX - minX],
    [[0, 1, 0], [[minX, h, maxZ], [maxX, h, maxZ], [maxX, h, minZ], [minX, h, minZ]], 0],
    [[0, -1, 0], [[minX, y0, minZ], [maxX, y0, minZ], [maxX, y0, maxZ], [minX, y0, maxZ]], 0],
  ];
  const foot = o?.foot ?? 1;
  for (let fi = 0; fi < 6; fi++) {
    const [n, corners, width] = faces[fi];
    if (noBottom && n[1] === -1) continue;   // (standing on the floor: its underside is never seen)
    const top = n[1] === 1, bottom = n[1] === -1, side = !top && !bottom;
    const ov = o?.faces?.[fi] || (bottom && under ? { buf: under[0], color: under[1], tile: under[2] } : null);
    const out = ov ? ov.buf : buf, paintIn = ov ? ov.color : color, tl = ov ? ov.tile || 0 : tile;
    // One quad of the face, from height ya to yb (the whole face unless it is in two bands).
    const quad = (to, c, ya, yb, t, low) => {
      const base = to.pos.length / 3;
      corners.forEach(([x, y, z], i) => {
        const yy = side ? (y > y0 ? yb : ya) : y;
        to.pos.push(ox + x * ca - z * sa, yy, oz + x * sa + z * ca);
        to.nor.push(n[0] * ca - n[2] * sa, n[1], n[0] * sa + n[2] * ca);
        const shade = top ? 0.93 : side && low && y <= y0 ? foot : 1;
        to.col.push(c[0] * shade, c[1] * shade, c[2] * shade);
        if (to.uv) {
          if (top && topTile && !ov) to.uv.push(turned ? x / topTile + lay : (ox + x * ca - z * sa) / topTile, turned ? z / topTile : (oz + x * sa + z * ca) / topTile);
          else if (!side && t) { const tu = t[0] || t, tv = t[1] || t; to.uv.push((x - minX) / tu, (z - minZ) / tv); }   // a floor or a ceiling, laid from its corner
          else if (!t || !side || width < 1.2) to.uv.push(0.02, 0.02);   // a plain wall pixel of the texture
          else to.uv.push(((i === 1 || i === 2) ? width : 0) / t, (yy - y0) / t);
        }
      });
      to.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    const band = side && ov?.band && ov.band.y > y0 + 0.02 ? ov.band : null;
    if (!band) quad(out, paintIn, y0, h, tl, true);
    else if (band.y >= h - 0.02) quad(band.buf || out, band.color, y0, h, band.buf ? band.tile || 0 : tl, true);
    else { quad(band.buf || out, band.color, y0, band.y, band.buf ? band.tile || 0 : tl, true); quad(out, paintIn, band.y, h, tl, false); }
  }
}
/**
 * A flat four-cornered panel: `p` its corners, counter-clockwise seen from the side it faces. `uv`: a
 * texture corner for each (plain without). `colors`: a colour per corner in place of the one colour.
 */
export function pushQuad(buf, p, color, uv = null, colors = null) {
  const ax = p[1][0] - p[0][0], ay = p[1][1] - p[0][1], az = p[1][2] - p[0][2], bx = p[3][0] - p[0][0], by = p[3][1] - p[0][1], bz = p[3][2] - p[0][2];
  let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
  const l = Math.hypot(nx, ny, nz) || 1;
  nx /= l; ny /= l; nz /= l;
  const base = buf.pos.length / 3;
  for (let i = 0; i < 4; i++) {
    buf.pos.push(p[i][0], p[i][1], p[i][2]);
    buf.nor.push(nx, ny, nz);
    const c = colors ? colors[i] : color;
    buf.col.push(c[0], c[1], c[2]);
    if (buf.uv) { if (uv) buf.uv.push(uv[i][0], uv[i][1]); else buf.uv.push(0.02, 0.02); }
  }
  buf.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}
/**
 * A beam from point `a` to point `b` ([x, y, z] each), `w` wide and `h` deep, whichever way it runs
 * (level, sloping or upright): a rafter, a brace, a pipe. `caps`: its two ends as well.
 */
export function pushBeam(buf, a, b, w, h, color, caps = true) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) return;
  const d = [dx / len, dy / len, dz / len], hl = Math.hypot(d[0], d[2]);
  const s = hl < 1e-6 ? [1, 0, 0] : [d[2] / hl, 0, -d[0] / hl];                           // level, square to the beam
  const u = hl < 1e-6 ? [0, 0, 1] : [-d[0] * d[1] / hl, hl, -d[1] * d[2] / hl];           // square to both (up, on a level beam)
  const at = (e, i, j) => [e[0] + s[0] * i * w / 2 + u[0] * j * h / 2, e[1] + s[1] * i * w / 2 + u[1] * j * h / 2, e[2] + s[2] * i * w / 2 + u[2] * j * h / 2];
  // Each face is laid so that it looks outward (turned over if it doesn't).
  const face = (p, n) => {
    const ax = p[1][0] - p[0][0], ay = p[1][1] - p[0][1], az = p[1][2] - p[0][2], bx = p[3][0] - p[0][0], by = p[3][1] - p[0][1], bz = p[3][2] - p[0][2];
    const out = (ay * bz - az * by) * n[0] + (az * bx - ax * bz) * n[1] + (ax * by - ay * bx) * n[2];
    pushQuad(buf, out >= 0 ? p : [p[0], p[3], p[2], p[1]], color);
  };
  face([at(a, 1, -1), at(b, 1, -1), at(b, 1, 1), at(a, 1, 1)], s);
  face([at(a, -1, -1), at(b, -1, -1), at(b, -1, 1), at(a, -1, 1)], [-s[0], -s[1], -s[2]]);
  face([at(a, -1, 1), at(b, -1, 1), at(b, 1, 1), at(a, 1, 1)], u);
  face([at(a, -1, -1), at(b, -1, -1), at(b, 1, -1), at(a, 1, -1)], [-u[0], -u[1], -u[2]]);
  if (caps) {
    face([at(a, -1, -1), at(a, 1, -1), at(a, 1, 1), at(a, -1, 1)], [-d[0], -d[1], -d[2]]);
    face([at(b, -1, -1), at(b, 1, -1), at(b, 1, 1), at(b, -1, 1)], d);
  }
}
/**
 * A building record as a frame to draw in: its pieces (`rects`, in its own frame), `W` (its own frame to
 * the world), `L` (the world to its own frame) and `box`, a box given in its own frame.
 */
export function frameOf(r) {
  const turned = !!r.rects, ca = turned ? Math.cos(r.ang) : 1, sa = turned ? Math.sin(r.ang) : 0, ox = turned ? r.cx : 0, oz = turned ? r.cz : 0;
  const rects = r.rects || [[r.minX, r.minZ, r.maxX, r.maxZ]];
  const W = (lx, lz) => [ox + lx * ca - lz * sa, oz + lx * sa + lz * ca];
  const L = (x, z) => { const dx = x - ox, dz = z - oz; return [dx * ca + dz * sa, -dx * sa + dz * ca]; };
  const box = (buf, lx, lz, hw, hd, y0, h, c, noBottom = false) => pushBox(buf, { ang: r.ang || 0, ca, sa, cx: ox + lx * ca - lz * sa, cz: oz + lx * sa + lz * ca, hw, hd, y0, h }, c, 0, noBottom);
  return { ca, sa, ox, oz, rects, W, L, box, ang: r.ang || 0 };
}
/**
 * The nearest point of road to (x, z), nearer than `reach` metres: { x, z, d, r } (`d`: how far off it
 * is; `r`: the piece of road it is on). Null without one. `map`: anything with the map's roadsNear.
 */
export function roadPoint(map, x, z, reach) {
  let best = null, bd = reach;
  for (const r of map.roadsNear(x, z, reach)) {
    const dx = r.x2 - r.x1, dz = r.z2 - r.z1, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - r.x1) * dx + (z - r.z1) * dz) / l2));
    const px = r.x1 + dx * t, pz = r.z1 + dz * t, d = Math.hypot(px - x, pz - z);
    if (d < bd) { bd = d; best = { x: px, z: pz, d, r }; }
  }
  return best;
}
// (The outside walls of a building: shared with the map, which stands things against them.)
export { wallRuns } from '../shared/bldg.js';

/**
 * Sewn cushion or bag with rounded corners, a tucked seam at each edge and
 * softer normals across the side. Rings share their vertices. The caller
 * supplies a local-to-world frame, Y stays vertical. Plain colour buffers only.
 */
export function pushPadded(buf, frame, w, h, d, color, radius, closed = false) {
  const { cx, cz, ca, sa, y0 } = frame;
  const x = w / 2, z = d / 2, r = Math.min(radius, x * 0.75, z * 0.75);
  const lip = Math.min(r * 0.55, h * 0.33);
  const base = buf.pos.length / 3;
  const ring = (y, inset, ny, shade) => {
    const a = x - inset, b = z - inset, k = r - inset * 0.65;
    for (const [px, pz, nx, nz] of [
      [a, b-k, 1, 0.25], [a, k-b, 1, -0.25], [a-k, -b, 0.25, -1], [k-a, -b, -0.25, -1],
      [-a, k-b, -1, -0.25], [-a, b-k, -1, 0.25], [k-a, b, -0.25, 1], [a-k, b, 0.25, 1],
    ]) {
      const len = Math.hypot(nx, ny, nz);
      buf.pos.push(cx + px * ca - pz * sa, y0 + y, cz + px * sa + pz * ca);
      buf.nor.push((nx * ca - nz * sa) / len, ny / len, (nx * sa + nz * ca) / len);
      buf.col.push(color[0] * shade, color[1] * shade, color[2] * shade);
    }
  };
  // Upholstery rests on a base. Omit the hidden lower bevel and underside.
  if (closed) ring(0, lip, -1.7, 0.58);
  ring(closed ? lip : 0, 0, -0.22, closed ? 0.88 : 0.7);
  ring(h - lip, 0, 0.22, 1);
  ring(h, lip, 5, 1.04);
  const sides = closed ? 3 : 2, top = base + sides * 8;
  for (let j = 0; j < sides; j++) {
    const start = base + j * 8;
    for (let i = 0; i < 8; i++) {
      const a = start + i, b = start + (i + 1) % 8;
      buf.idx.push(a, b, b + 8, a, b + 8, a + 8);
    }
  }
  for (let i = 1; i < 7; i++) {
    buf.idx.push(top, top + i, top + i + 1);
    if (closed) buf.idx.push(base, base + i + 1, base + i);
  }
}
