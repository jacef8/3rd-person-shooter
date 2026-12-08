// What a room's surfaces are drawn with that isn't a photograph: a tile ceiling, floor tile, a concrete
// slab, and one sheet of the pictures and signs that hang on walls (client/interior.js ART says which,
// and where on the sheet each is). All painted here on the page, once, when the world is made.
import * as THREE from 'three';
import { ART, ART_COLS, ART_ROWS, artUV } from '/interior.js';

const rng = (seed) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
const tiled = (c, aniso) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso; return t; };

/** A hung ceiling: two panels by two (each 2 ft by 4 ft: the sheet is 1.22 m by 2.44 m), fissured mineral tile in a white grid. */
export function ceilingTileTexture(aniso) {
  const [c, g] = canvas(256, 512), r = rng(11);
  g.fillStyle = '#f7f7f4'; g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 3200; i++) { const l = 1 + r() * 3, flat = r() < 0.5; g.fillStyle = `rgba(96,94,88,${0.05 + r() * 0.1})`; g.fillRect(r() * 256, r() * 512, flat ? l : 1, flat ? 1 : l); }
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${r() * 0.045})`; g.fillRect(i * 128, j * 256, 128, 256); }   // no two panels quite alike
  g.fillStyle = '#ecebe7';
  for (let i = 0; i <= 2; i++) g.fillRect(i * 128 - 3, 0, 6, 512);
  for (let j = 0; j <= 2; j++) g.fillRect(0, j * 256 - 3, 256, 6);
  g.fillStyle = 'rgba(0,0,0,0.2)';   // the shadow each bar of the grid throws on its tile
  for (let i = 0; i <= 2; i++) { g.fillRect(i * 128 - 4, 0, 1, 512); g.fillRect(i * 128 + 3, 0, 1, 512); }
  for (let j = 0; j <= 2; j++) { g.fillRect(0, j * 256 - 4, 256, 1); g.fillRect(0, j * 256 + 3, 256, 1); }
  return tiled(c, aniso);
}
/** Vinyl floor tile, four by four (a foot each: the sheet is 1.22 m), the streaks turned a quarter from tile to tile. */
export function floorTileTexture(aniso) {
  const [c, g] = canvas(256, 256), r = rng(23);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const v = 234 + Math.floor(r() * 12);
    g.fillStyle = `rgb(${v},${v},${v - 3})`; g.fillRect(i * 64, j * 64, 64, 64);
    for (let k = 0; k < 80; k++) {
      const flat = (i + j) % 2 === 0, l = 3 + r() * 10;
      g.fillStyle = `rgba(${r() < 0.6 ? '90,86,78' : '255,255,255'},${0.05 + r() * 0.11})`; g.fillRect(i * 64 + r() * 60, j * 64 + r() * 60, flat ? l : 1, flat ? 1 : l);
    }
  }
  g.fillStyle = 'rgba(40,38,34,0.38)';
  for (let i = 0; i < 4; i++) { g.fillRect(i * 64, 0, 1, 256); g.fillRect(0, i * 64, 256, 1); }
  return tiled(c, aniso);
}
/** A poured slab, 4 m of it: mottled, gritty, a stain and a crack or two, and the saw cuts along two edges. */
export function concreteTexture(aniso) {
  const S = 512, [c, g] = canvas(S, S), r = rng(37);
  g.fillStyle = '#ebeae6'; g.fillRect(0, 0, S, S);
  // Drawn again a sheet over wherever it runs off an edge, so the slab carries on without a seam.
  const wrap = (x, y, rad, fn) => { for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) if (x + dx > -rad && x + dx < S + rad && y + dy > -rad && y + dy < S + rad) fn(x + dx, y + dy); };
  const blot = (x, y, rad, rgb, a) => wrap(x, y, rad, (px, py) => { const q = g.createRadialGradient(px, py, 0, px, py, rad); q.addColorStop(0, `rgba(${rgb},${a})`); q.addColorStop(1, `rgba(${rgb},0)`); g.fillStyle = q; g.fillRect(px - rad, py - rad, rad * 2, rad * 2); });
  for (let i = 0; i < 220; i++) blot(r() * S, r() * S, 12 + r() * 64, r() < 0.5 ? '70,70,68' : '255,255,250', 0.02 + r() * 0.035);
  for (let i = 0; i < 2; i++) blot(r() * S, r() * S, 22 + r() * 30, '40,34,26', 0.1 + r() * 0.08);   // oil
  for (let i = 0; i < 11000; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '40,40,40' : '255,255,255'},${0.04 + r() * 0.09})`; g.fillRect(r() * S, r() * S, 1, 1); }
  g.strokeStyle = 'rgba(48,48,46,0.5)'; g.lineWidth = 1;
  for (let k = 0; k < 3; k++) { let x = r() * S, y = r() * S, a = r() * 6.3; g.beginPath(); g.moveTo(x, y); for (let i = 0; i < 26; i++) { a += (r() - 0.5) * 0.9; x += Math.cos(a) * 7; y += Math.sin(a) * 7; g.lineTo(x, y); } g.stroke(); }
  g.fillStyle = 'rgba(40,40,38,0.5)'; g.fillRect(0, 0, S, 2); g.fillRect(0, 0, 2, S);
  return tiled(c, aniso);
}

// ---- the sheet of pictures and signs
const FONT = "'Arial Narrow', 'Liberation Sans Narrow', 'Helvetica Neue', Arial, sans-serif", STENCIL = "Impact, 'Arial Black', 'Liberation Sans', sans-serif";
const vgrad = (g, x, y, w, h, a, b) => { const q = g.createLinearGradient(0, y, 0, y + h); q.addColorStop(0, a); q.addColorStop(1, b); g.fillStyle = q; g.fillRect(x, y, w, h); };
const ridge = (g, w, top, bottom, color, r, rough) => { g.fillStyle = color; g.beginPath(); g.moveTo(0, bottom); for (let x = 0; x <= w + 1; x += Math.max(2, w / 40)) g.lineTo(x, top + (r() - 0.5) * rough); g.lineTo(w, bottom); g.closePath(); g.fill(); };
const disc = (g, x, y, rad, color) => { g.fillStyle = color; g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill(); };
const ell = (g, x, y, rx, ry, color, rot = 0) => { g.fillStyle = color; g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); g.fill(); };
const poly = (g, pts, color) => { g.fillStyle = color; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); };
const line = (g, pts, color, wd) => { g.strokeStyle = color; g.lineWidth = wd; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); };
/** Words, centred on (cx, cy), `px` high, squeezed to fit `maxW` if they run wider. */
function label(g, s, cx, cy, px, color, maxW = 0, font = FONT) {
  g.font = `bold ${Math.max(5, px)}px ${font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = color;
  const m = g.measureText(s).width;
  if (maxW && m > maxW) { g.save(); g.translate(cx, cy); g.scale(maxW / m, 1); g.fillText(s, 0, 0); g.restore(); } else g.fillText(s, cx, cy);
}
/** A painted sign board: a border and its field. */
const board = (g, w, h, bg, edge) => { g.fillStyle = edge; g.fillRect(0, 0, w, h); const m = Math.max(1.5, Math.min(w, h) * 0.05); g.fillStyle = bg; g.fillRect(m, m, w - 2 * m, h - 2 * m); };

// Each: (g, w, h, r) paints one into a box w by h pixels; r() is its own run of random numbers.
const PAINT = {
  river(g, w, h, r) {   // the Apalachicola from the bank
    vgrad(g, 0, 0, w, h * 0.5, '#a9c6d8', '#efe3c8');
    ridge(g, w, h * 0.36, h * 0.52, '#3c5638', r, h * 0.05); ridge(g, w, h * 0.43, h * 0.52, '#2a3f2a', r, h * 0.04);
    vgrad(g, 0, h * 0.5, w, h * 0.5, '#9db5bd', '#3d5660');
    g.fillStyle = 'rgba(255,248,225,0.4)'; for (let i = 0; i < 10; i++) g.fillRect(w * (0.35 + r() * 0.3), h * (0.54 + i * 0.04), w * (0.04 + r() * 0.2), Math.max(1, h * 0.01));
    poly(g, [[0, h], [0, h * 0.78], [w * 0.2, h * 0.74], [w * 0.42, h * 0.9], [w * 0.5, h]], '#26361f');
    line(g, [[w * 0.13, h * 0.8], [w * 0.14, h * 0.2]], '#3a2b1e', Math.max(2, w * 0.03));
    ell(g, w * 0.14, h * 0.2, w * 0.15, h * 0.13, '#2e4a2a'); ell(g, w * 0.22, h * 0.3, w * 0.1, h * 0.08, '#35552f');
  },
  pines(g, w, h, r) {   // longleaf in evening light
    vgrad(g, 0, 0, w, h, '#e8c98f', '#f4e7c6');
    ridge(g, w, h * 0.66, h, '#7b8040', r, h * 0.02); g.fillStyle = '#8f7d40'; g.fillRect(0, h * 0.84, w, h * 0.16);
    for (let i = 0; i < 6; i++) {
      const x = w * (0.1 + i * 0.16 + (r() - 0.5) * 0.06), base = h * (0.82 + r() * 0.14), top = h * (0.1 + r() * 0.14);
      line(g, [[x, base], [x + (r() - 0.5) * w * 0.02, top]], '#4a3424', Math.max(2, w * (0.022 + r() * 0.016)));
      ell(g, x, top, w * 0.1, h * 0.07, '#2f4a2a'); ell(g, x + w * 0.03, top + h * 0.055, w * 0.08, h * 0.05, '#3a5a30');
    }
  },
  swamp(g, w, h, r) {   // cypress standing in black water
    vgrad(g, 0, 0, w, h * 0.6, '#5d7a5a', '#a9b98a'); vgrad(g, 0, h * 0.6, w, h * 0.4, '#3d4d38', '#1c2620');
    for (let i = 0; i < 6; i++) {
      const x = w * (0.1 + i * 0.16 + (r() - 0.5) * 0.06), wd = w * (0.025 + r() * 0.02), foot = h * (0.64 + r() * 0.22);
      poly(g, [[x - wd * 2.2, foot], [x - wd * 0.6, foot - h * 0.2], [x - wd * 0.5, 0], [x + wd * 0.5, 0], [x + wd * 0.6, foot - h * 0.2], [x + wd * 2.2, foot]], i % 2 ? '#2b2620' : '#3a332a');
      g.fillStyle = 'rgba(150,165,130,0.55)'; for (let k = 0; k < 3; k++) g.fillRect(x + (r() - 0.5) * w * 0.12, h * r() * 0.2, Math.max(1, w * 0.012), h * (0.08 + r() * 0.12));   // moss
    }
    g.fillStyle = 'rgba(210,225,180,0.25)'; for (let i = 0; i < 8; i++) g.fillRect(w * r(), h * (0.66 + r() * 0.3), w * (0.05 + r() * 0.15), Math.max(1, h * 0.008));
  },
  gulf(g, w, h, r) {   // the coast at sundown
    vgrad(g, 0, 0, w, h * 0.55, '#f0b27a', '#f8e2b0'); disc(g, w * 0.68, h * 0.47, h * 0.09, '#fff3d0');
    vgrad(g, 0, h * 0.55, w, h * 0.25, '#4f8fa0', '#7fb6ba');
    g.fillStyle = 'rgba(255,255,255,0.6)'; for (let i = 0; i < 5; i++) g.fillRect(w * r() * 0.8, h * (0.58 + i * 0.045), w * (0.1 + r() * 0.2), Math.max(1, h * 0.008));
    vgrad(g, 0, h * 0.8, w, h * 0.2, '#e9d9b0', '#d2bd8c');
    for (let i = 0; i < 9; i++) { const x = w * (0.04 + r() * 0.3), y = h * (0.84 + r() * 0.14); line(g, [[x, y], [x + w * 0.02, y - h * (0.15 + r() * 0.1)]], '#7d6b3a', Math.max(1, w * 0.006)); }
  },
  bass(g, w, h) {   // a mounted largemouth
    g.fillStyle = '#d9cfb8'; g.fillRect(0, 0, w, h);
    ell(g, w * 0.5, h * 0.52, w * 0.45, h * 0.38, '#6b4a2c'); ell(g, w * 0.5, h * 0.52, w * 0.42, h * 0.34, '#7d5836');
    poly(g, [[w * 0.7, h * 0.5], [w * 0.85, h * 0.32], [w * 0.8, h * 0.5], [w * 0.85, h * 0.68]], '#40502c');
    poly(g, [[w * 0.4, h * 0.36], [w * 0.5, h * 0.22], [w * 0.6, h * 0.37]], '#40502c');
    poly(g, [[w * 0.42, h * 0.62], [w * 0.46, h * 0.76], [w * 0.52, h * 0.63]], '#55663a');
    ell(g, w * 0.47, h * 0.5, w * 0.26, h * 0.17, '#4d5e34'); ell(g, w * 0.47, h * 0.57, w * 0.23, h * 0.09, '#c9c7a4');
    g.fillStyle = 'rgba(30,40,24,0.55)'; g.fillRect(w * 0.26, h * 0.485, w * 0.42, Math.max(1, h * 0.035));
    disc(g, w * 0.28, h * 0.46, Math.max(1.5, h * 0.035), '#e8d27a'); disc(g, w * 0.28, h * 0.46, Math.max(1, h * 0.018), '#111');
    line(g, [[w * 0.21, h * 0.53], [w * 0.27, h * 0.56]], '#22301a', Math.max(1, h * 0.015));
  },
  buck(g, w, h) {   // a whitetail mount
    vgrad(g, 0, 0, w, h, '#6d7a5a', '#4d5a40');
    poly(g, [[w * 0.3, h], [w * 0.36, h * 0.58], [w * 0.42, h * 0.42], [w * 0.58, h * 0.42], [w * 0.64, h * 0.58], [w * 0.7, h]], '#8a6238');
    ell(g, w * 0.33, h * 0.38, w * 0.08, h * 0.035, '#8a6238', -0.5); ell(g, w * 0.67, h * 0.38, w * 0.08, h * 0.035, '#8a6238', 0.5);
    ell(g, w * 0.5, h * 0.44, w * 0.11, h * 0.12, '#96703f'); ell(g, w * 0.5, h * 0.56, w * 0.07, h * 0.1, '#a5814e'); ell(g, w * 0.5, h * 0.635, w * 0.045, h * 0.035, '#2a1e14');
    disc(g, w * 0.44, h * 0.45, Math.max(1, w * 0.016), '#14100c'); disc(g, w * 0.56, h * 0.45, Math.max(1, w * 0.016), '#14100c');
    for (const s of [-1, 1]) {
      const x = w * 0.5 + s * w * 0.07, c = '#e0d4b4';
      line(g, [[x, h * 0.34], [x + s * w * 0.14, h * 0.2], [x + s * w * 0.12, h * 0.06]], c, Math.max(1.5, w * 0.024));
      line(g, [[x + s * w * 0.07, h * 0.27], [x + s * w * 0.05, h * 0.13]], c, Math.max(1.2, w * 0.018)); line(g, [[x + s * w * 0.13, h * 0.2], [x + s * w * 0.22, h * 0.1]], c, Math.max(1.2, w * 0.018));
    }
    ell(g, w * 0.5, h * 0.8, w * 0.07, h * 0.08, '#d8cdb4');
  },
  flowers(g, w, h, r) {
    vgrad(g, 0, 0, w, h * 0.72, '#e9dfc6', '#d8caa8'); g.fillStyle = '#7a5b3c'; g.fillRect(0, h * 0.72, w, h * 0.28);
    const cols = ['#c8423a', '#e2b53c', '#d98aa6', '#f1ead6', '#b65a8a'];
    for (let i = 0; i < 5; i++) ell(g, w * (0.3 + r() * 0.4), h * (0.36 + r() * 0.16), w * 0.07, h * 0.022, '#55793a', r() * 3);
    for (let i = 0; i < 9; i++) { const x = w * (0.22 + r() * 0.56), y = h * (0.14 + r() * 0.3); line(g, [[w * 0.5, h * 0.56], [x, y]], '#4d6b34', Math.max(1, w * 0.012)); disc(g, x, y, w * (0.05 + r() * 0.035), cols[i % cols.length]); disc(g, x, y, w * 0.018, '#5a3a1a'); }
    poly(g, [[w * 0.4, h * 0.82], [w * 0.36, h * 0.56], [w * 0.64, h * 0.56], [w * 0.6, h * 0.82]], '#3f6a8a'); ell(g, w * 0.5, h * 0.56, w * 0.14, h * 0.025, '#2f556f');
  },
  family(g, w, h) {   // a photograph in a mat
    g.fillStyle = '#efe9da'; g.fillRect(0, 0, w, h);
    const mx = w * 0.09, my = h * 0.11; vgrad(g, mx, my, w - 2 * mx, h - 2 * my, '#8fa3ab', '#6c7f74');
    g.save(); g.beginPath(); g.rect(mx, my, w - 2 * mx, h - 2 * my); g.clip();
    for (const [x, y, k, c] of [[0.3, 0.44, 1, '#3d4a5c'], [0.52, 0.42, 1, '#7a3b3b'], [0.72, 0.56, 0.72, '#c9b25a'], [0.41, 0.62, 0.62, '#5a7a8a']]) {
      ell(g, w * x, h * (y + 0.34 * k), w * 0.11 * k, h * 0.3 * k, c); disc(g, w * x, h * y, h * 0.085 * k, '#c99b78'); ell(g, w * x, h * (y - 0.05 * k), h * 0.09 * k, h * 0.055 * k, '#3a2a1c');
    }
    g.restore();
  },
  heron(g, w, h, r) {
    vgrad(g, 0, 0, w, h * 0.7, '#dfe8e6', '#c5d6d2'); vgrad(g, 0, h * 0.7, w, h * 0.3, '#9fb5b0', '#6f8a86');
    for (let i = 0; i < 12; i++) { const x = w * r(), y = h * (0.7 + r() * 0.3); line(g, [[x, y], [x + (r() - 0.5) * w * 0.06, y - h * (0.18 + r() * 0.16)]], '#5c6f3c', Math.max(1, w * 0.01)); }
    line(g, [[w * 0.47, h * 0.6], [w * 0.46, h * 0.88]], '#3c3a30', Math.max(1, w * 0.014)); line(g, [[w * 0.54, h * 0.6], [w * 0.56, h * 0.88]], '#3c3a30', Math.max(1, w * 0.014));
    line(g, [[w * 0.6, h * 0.47], [w * 0.68, h * 0.36], [w * 0.58, h * 0.28], [w * 0.64, h * 0.18]], '#8fa2b0', Math.max(2, w * 0.04));
    ell(g, w * 0.5, h * 0.52, w * 0.17, h * 0.1, '#7f93a3', -0.25);
    poly(g, [[w * 0.68, h * 0.155], [w * 0.88, h * 0.19], [w * 0.68, h * 0.2]], '#d9a23c'); disc(g, w * 0.65, h * 0.17, w * 0.045, '#e9eef0');
    line(g, [[w * 0.63, h * 0.15], [w * 0.52, h * 0.12]], '#2c3540', Math.max(1, w * 0.012)); disc(g, w * 0.665, h * 0.165, Math.max(0.8, w * 0.009), '#111');
  },
  sampler(g, w, h) {   // cross-stitch
    g.fillStyle = '#e6dcc2'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#9a3b32'; const st = Math.max(2, w * 0.03);
    for (let x = st; x < w - st * 1.5; x += st * 2) { g.fillRect(x, st, st, st * 0.6); g.fillRect(x, h - st * 1.6, st, st * 0.6); }
    for (let y = st; y < h - st * 1.5; y += st * 2) { g.fillRect(st, y, st * 0.6, st); g.fillRect(w - st * 1.6, y, st * 0.6, st); }
    label(g, 'HOME', w / 2, h * 0.3, h * 0.2, '#7a2f2a', w * 0.66); label(g, 'SWEET', w / 2, h * 0.51, h * 0.2, '#3d5a3a', w * 0.66); label(g, 'HOME', w / 2, h * 0.72, h * 0.2, '#7a2f2a', w * 0.66);
  },
  clock(g, w, h) {
    const c = Math.min(w, h) / 2, x = w / 2, y = h / 2;
    disc(g, x, y, c * 0.98, '#2a2622'); disc(g, x, y, c * 0.86, '#f3efe2');
    for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; line(g, [[x + Math.sin(a) * c * 0.68, y - Math.cos(a) * c * 0.68], [x + Math.sin(a) * c * 0.8, y - Math.cos(a) * c * 0.8]], '#222', Math.max(1, c * (i % 3 ? 0.03 : 0.07))); }
    line(g, [[x, y], [x + c * 0.32, y - c * 0.3]], '#1a1a1a', Math.max(1.5, c * 0.075)); line(g, [[x, y], [x - c * 0.2, y - c * 0.62]], '#1a1a1a', Math.max(1, c * 0.05));
    disc(g, x, y, c * 0.07, '#8a2a22');
  },
  calendar(g, w, h, r) {   // (stopped at the month of the Breach)
    g.fillStyle = '#f4f1e8'; g.fillRect(0, 0, w, h);
    vgrad(g, 0, 0, w, h * 0.42, '#7fb0c8', '#cfe0c0'); ridge(g, w, h * 0.3, h * 0.42, '#3d5a36', r, h * 0.03);
    g.fillStyle = '#a8322a'; g.fillRect(0, h * 0.42, w, h * 0.1); label(g, 'OCTOBER', w / 2, h * 0.472, h * 0.07, '#fff', w * 0.8);
    for (let row = 0; row < 5; row++) for (let col = 0; col < 7; col++) {
      const x = w * (0.08 + col * 0.125), y = h * (0.57 + row * 0.08);
      g.fillStyle = '#55524a'; g.fillRect(x, y, w * 0.06, Math.max(1, h * 0.02));
      if (row * 7 + col < 13) line(g, [[x - w * 0.01, y + h * 0.025], [x + w * 0.07, y - h * 0.012]], '#b03028', Math.max(1, w * 0.012));
    }
  },
  mirror(g, w, h) {
    const q = g.createLinearGradient(0, 0, w, h); q.addColorStop(0, '#dfe8ec'); q.addColorStop(0.45, '#aebcc4'); q.addColorStop(0.55, '#c9d5da'); q.addColorStop(1, '#8e9da6'); g.fillStyle = q; g.fillRect(0, 0, w, h);
    poly(g, [[w * 0.1, h * 0.5], [w * 0.5, 0], [w * 0.64, 0], [w * 0.1, h * 0.68]], 'rgba(255,255,255,0.35)'); poly(g, [[w * 0.5, h], [w * 0.9, h * 0.5], [w * 0.9, h * 0.58], [w * 0.58, h]], 'rgba(255,255,255,0.2)');
  },
  quilt(g, w, h) {
    const cols = ['#8a3b34', '#d9c9a0', '#3f5a70', '#c08a3c', '#5d7350', '#e8dfc8'], n = 4, cw = w / n, ch = h / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      g.fillStyle = cols[(i * 2 + j * 3) % cols.length]; g.fillRect(i * cw, j * ch, cw + 0.5, ch + 0.5);
      poly(g, (i + j) % 2 ? [[i * cw, j * ch], [(i + 1) * cw, j * ch], [i * cw, (j + 1) * ch]] : [[(i + 1) * cw, j * ch], [(i + 1) * cw, (j + 1) * ch], [i * cw, (j + 1) * ch]], cols[(i * 5 + j + 1) % cols.length]);
    }
    g.fillStyle = 'rgba(40,30,20,0.45)'; for (let i = 1; i < n; i++) { g.fillRect(i * cw - 0.5, 0, 1, h); g.fillRect(0, i * ch - 0.5, w, 1); }
  },
  bait(g, w, h) { board(g, w, h, '#f1ecd9', '#b5281f'); label(g, 'LIVE BAIT', w / 2, h * 0.4, h * 0.42, '#b5281f', w * 0.84); label(g, 'WORMS  ·  MINNOWS  ·  CRICKETS', w / 2, h * 0.76, h * 0.16, '#1f3c6a', w * 0.84); },
  drinks(g, w, h) { board(g, w, h, '#1f4f8a', '#e9eef2'); label(g, 'COLD DRINKS', w / 2, h * 0.42, h * 0.4, '#f4f8fb', w * 0.84); label(g, 'ICE  ·  SODA  ·  WATER', w / 2, h * 0.77, h * 0.16, '#bcd8ee', w * 0.8); },
  ice(g, w, h) { board(g, w, h, '#eef4f8', '#1f5fa0'); label(g, 'ICE', w / 2, h * 0.46, h * 0.56, '#1f5fa0', w * 0.76); label(g, 'BAGGED', w / 2, h * 0.84, h * 0.13, '#b5281f', w * 0.6); },
  ammo(g, w, h) { board(g, w, h, '#d8b02a', '#151515'); label(g, 'AMMO', w / 2, h * 0.42, h * 0.48, '#151515', w * 0.8); label(g, 'BUY  ·  SELL  ·  TRADE', w / 2, h * 0.79, h * 0.17, '#151515', w * 0.8); },
  prices(g, w, h) {   // a chalk board
    g.fillStyle = '#20302a'; g.fillRect(0, 0, w, h); label(g, 'TODAY', w / 2, h * 0.1, h * 0.09, '#f1eee2', w * 0.7);
    ['CORN MEAL', 'SALT PORK', 'DIESEL', '9MM  BOX', 'LAMP OIL', 'RICE', 'COFFEE'].forEach((s, i) => {
      const y = h * (0.25 + i * 0.1);
      g.font = `${Math.max(5, h * 0.06)}px ${FONT}`; g.textBaseline = 'middle';
      g.textAlign = 'left'; g.fillStyle = '#e8e4d6'; g.fillText(s, w * 0.1, y, w * 0.56); g.textAlign = 'right'; g.fillStyle = '#e9d27a'; g.fillText(String(4 + ((i * 7) % 23)), w * 0.9, y);
    });
  },
  open(g, w, h) { board(g, w, h, '#b5281f', '#f6f1e4'); label(g, 'OPEN', w / 2, h * 0.53, h * 0.62, '#f6f1e4', w * 0.76); },
  special(g, w, h) { board(g, w, h, '#f4ecd6', '#7a2a1c'); label(g, "TODAY'S SPECIAL", w / 2, h * 0.38, h * 0.34, '#7a2a1c', w * 0.86); label(g, 'PLATE LUNCH  ·  SWEET TEA  ·  PIE', w / 2, h * 0.76, h * 0.16, '#2f4a2c', w * 0.84); },
  service(g, w, h) { board(g, w, h, '#f2c21a', '#16181c'); label(g, 'OIL  ·  TIRES  ·  BRAKES', w / 2, h * 0.4, h * 0.34, '#16181c', w * 0.86); label(g, 'NO APPOINTMENT NEEDED', w / 2, h * 0.77, h * 0.16, '#16181c', w * 0.8); },
  walkins(g, w, h) { board(g, w, h, '#f6f2ea', '#5a2050'); label(g, 'WALK-INS', w / 2, h * 0.38, h * 0.42, '#5a2050', w * 0.8); label(g, 'WELCOME', w / 2, h * 0.78, h * 0.2, '#2c2c30', w * 0.6); },
  hours(g, w, h) {   // the card in the door: when it kept its hours
    board(g, w, h, '#f7f5ee', '#1d2430'); label(g, 'HOURS', w / 2, h * 0.14, h * 0.13, '#1d2430', w * 0.7);
    g.fillStyle = '#1d2430'; g.fillRect(w * 0.12, h * 0.235, w * 0.76, Math.max(1, h * 0.012));
    [['MON - FRI', '8 - 5'], ['SATURDAY', '8 - 12'], ['SUNDAY', 'CLOSED']].forEach(([d, t], i) => {
      const y = h * (0.38 + i * 0.19);
      g.font = `${Math.max(5, h * 0.085)}px ${FONT}`; g.textBaseline = 'middle';
      g.textAlign = 'left'; g.fillStyle = '#2a2d33'; g.fillText(d, w * 0.12, y, w * 0.46); g.textAlign = 'right'; g.fillStyle = i === 2 ? '#b5281f' : '#2a2d33'; g.fillText(t, w * 0.88, y, w * 0.32);
    });
  },
  sale(g, w, h) { board(g, w, h, '#c9261d', '#f8e24a'); label(g, 'SALE', w / 2, h * 0.42, h * 0.52, '#f8e24a', w * 0.7); label(g, 'ALL MARKED DOWN', w / 2, h * 0.8, h * 0.16, '#ffffff', w * 0.8); },
  atm(g, w, h) { board(g, w, h, '#1f5f3a', '#f1f4ee'); label(g, 'ATM', w / 2, h * 0.4, h * 0.5, '#f1f4ee', w * 0.6); label(g, 'INSIDE', w / 2, h * 0.8, h * 0.2, '#cfe4d4', w * 0.5); },
  cash(g, w, h) { board(g, w, h, '#b99a6b', '#8a7048'); label(g, 'CASH ONLY', w / 2, h * 0.4, h * 0.36, '#15130f', w * 0.82); label(g, 'NO CARDS  ·  NO CHECKS', w / 2, h * 0.78, h * 0.15, '#15130f', w * 0.76); },   // (marker on a box flap: the card machines went with the power)
  pawn(g, w, h) { board(g, w, h, '#14171c', '#e0b23a'); label(g, 'BUY  ·  SELL  ·  PAWN', w / 2, h * 0.4, h * 0.36, '#e0b23a', w * 0.86); label(g, 'GUNS  ·  TOOLS  ·  JEWELRY', w / 2, h * 0.77, h * 0.16, '#f1efe8', w * 0.8); },
  keepout(g, w, h) { board(g, w, h, '#e8731c', '#111'); label(g, 'POSTED', w / 2, h * 0.3, h * 0.3, '#111', w * 0.8); label(g, 'KEEP OUT', w / 2, h * 0.68, h * 0.3, '#111', w * 0.84); },
  cork(g, w, h, r) {   // a notice board
    g.fillStyle = '#b08a56'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) { g.fillStyle = `rgba(80,52,26,${0.1 + r() * 0.25})`; g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2); }
    const papers = ['#f4f1e6', '#f1e59a', '#f0c8c8', '#d9e8f0', '#f4f1e6', '#e9e2c8'];
    for (let i = 0; i < 7; i++) {
      const pw = w * (0.16 + r() * 0.1), ph = h * (0.22 + r() * 0.14);
      g.save(); g.translate(w * (0.14 + r() * 0.72), h * (0.2 + r() * 0.6)); g.rotate((r() - 0.5) * 0.3);
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(-pw / 2 + 2, -ph / 2 + 2, pw, ph); g.fillStyle = papers[i % papers.length]; g.fillRect(-pw / 2, -ph / 2, pw, ph);
      g.fillStyle = 'rgba(60,60,60,0.6)'; for (let k = 0; k < 4; k++) g.fillRect(-pw * 0.38, -ph * 0.3 + k * ph * 0.17, pw * (0.5 + r() * 0.26), Math.max(1, ph * 0.04));
      disc(g, 0, -ph * 0.42, Math.max(1.2, w * 0.012), ['#c22', '#26c', '#2a2'][i % 3]);
      g.restore();
    }
  },
  flag(g, w, h) {
    for (let i = 0; i < 13; i++) { g.fillStyle = i % 2 ? '#f1eee6' : '#a8282e'; g.fillRect(0, h * i / 13, w, h / 13 + 0.5); }
    g.fillStyle = '#28366a'; g.fillRect(0, 0, w * 0.4, h * 7 / 13);
    g.fillStyle = '#f1eee6'; const d = Math.max(1, w * 0.014); for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) g.fillRect(w * (0.03 + i * 0.062), h * (0.04 + j * 0.1), d, d);
  },
  map(g, w, h) {   // the county, the Restricted Zone hatched in red
    g.fillStyle = '#e9e2cc'; g.fillRect(0, 0, w, h);
    poly(g, [[w * 0.22, h * 0.12], [w * 0.8, h * 0.14], [w * 0.84, h * 0.6], [w * 0.7, h * 0.9], [w * 0.36, h * 0.92], [w * 0.2, h * 0.6]], '#b9c79a');
    line(g, [[w * 0.22, h * 0.1], [w * 0.18, h * 0.3], [w * 0.24, h * 0.5], [w * 0.2, h * 0.7], [w * 0.34, h * 0.94]], '#5b8aa8', Math.max(1.5, w * 0.025));
    const road = '#8a5a3a', rw = Math.max(1, w * 0.012);
    line(g, [[w * 0.2, h * 0.3], [w * 0.82, h * 0.34]], road, rw); line(g, [[w * 0.36, h * 0.14], [w * 0.4, h * 0.5], [w * 0.52, h * 0.9]], road, rw); line(g, [[w * 0.4, h * 0.5], [w * 0.82, h * 0.62]], road, rw);
    g.save(); g.beginPath(); g.ellipse(w * 0.47, h * 0.53, w * 0.13, h * 0.11, 0, 0, Math.PI * 2); g.clip();
    g.fillStyle = 'rgba(190,40,30,0.25)'; g.fillRect(0, 0, w, h); for (let k = -h; k < w; k += Math.max(3, w * 0.03)) line(g, [[k, h], [k + h, 0]], 'rgba(170,30,24,0.8)', 1);
    g.restore();
    g.strokeStyle = '#a8261e'; g.lineWidth = Math.max(1, w * 0.012); g.beginPath(); g.ellipse(w * 0.47, h * 0.53, w * 0.13, h * 0.11, 0, 0, Math.PI * 2); g.stroke();
    for (const [x, y] of [[0.3, 0.3], [0.62, 0.57], [0.5, 0.84], [0.7, 0.33]]) disc(g, w * x, h * y, Math.max(1.5, w * 0.018), '#222');
    label(g, 'LIBERTY COUNTY', w / 2, h * 0.06, h * 0.06, '#333', w * 0.8);
  },
  notice(g, w, h, r) {
    g.fillStyle = '#f3f0e6'; g.fillRect(0, 0, w, h); g.fillStyle = '#1c1c1c'; g.fillRect(0, 0, w, h * 0.16); label(g, 'NOTICE', w / 2, h * 0.085, h * 0.11, '#f3f0e6', w * 0.8);
    label(g, 'EVACUATION ORDER', w / 2, h * 0.25, h * 0.065, '#a8261e', w * 0.86);
    g.fillStyle = '#55524a'; for (let i = 0; i < 9; i++) g.fillRect(w * 0.1, h * (0.34 + i * 0.058), w * (0.6 + r() * 0.2), Math.max(1, h * 0.014));
    g.strokeStyle = '#28366a'; g.lineWidth = 1; g.beginPath(); g.arc(w * 0.24, h * 0.9, h * 0.045, 0, 6.3); g.stroke();
    line(g, [[w * 0.5, h * 0.92], [w * 0.6, h * 0.88], [w * 0.68, h * 0.93], [w * 0.84, h * 0.89]], '#28366a', 1);
  },
  roadblock(g, w, h) {
    board(g, w, h, '#f1efe8', '#151515'); g.fillStyle = '#a8261e'; g.fillRect(w * 0.04, h * 0.08, w * 0.92, h * 0.3);
    label(g, 'RESTRICTED ZONE', w / 2, h * 0.235, h * 0.2, '#fff', w * 0.84); label(g, 'NO ENTRY PAST THE LINE', w / 2, h * 0.55, h * 0.15, '#151515', w * 0.84); label(g, 'HALYARD SECURITY', w / 2, h * 0.8, h * 0.12, '#55524a', w * 0.7);
  },
  portrait(g, w, h) {
    vgrad(g, 0, 0, w, h, '#3a3530', '#1f1c1a');
    ell(g, w * 0.5, h, w * 0.42, h * 0.36, '#1c2230');
    poly(g, [[w * 0.44, h * 0.66], [w * 0.5, h * 0.84], [w * 0.56, h * 0.66]], '#e6e1d4'); poly(g, [[w * 0.485, h * 0.68], [w * 0.5, h * 0.84], [w * 0.515, h * 0.68]], '#7a2028');
    ell(g, w * 0.5, h * 0.42, w * 0.15, h * 0.17, '#c49a78'); ell(g, w * 0.5, h * 0.3, w * 0.16, h * 0.08, '#8d8a86');
    g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(w * 0.5, 0, w * 0.5, h);
  },
  diploma(g, w, h) {
    g.fillStyle = '#f1ead2'; g.fillRect(0, 0, w, h); g.strokeStyle = '#8a7a4a'; g.lineWidth = Math.max(1, w * 0.012); g.strokeRect(w * 0.05, h * 0.07, w * 0.9, h * 0.86);
    label(g, 'CERTIFICATE', w / 2, h * 0.25, h * 0.13, '#2a2a2a', w * 0.7);
    g.fillStyle = '#55524a'; for (let i = 0; i < 4; i++) g.fillRect(w * (0.2 + (i % 2) * 0.05), h * (0.42 + i * 0.09), w * (0.6 - (i % 2) * 0.1), Math.max(1, h * 0.018));
    disc(g, w * 0.78, h * 0.78, h * 0.09, '#c8a23c'); disc(g, w * 0.78, h * 0.78, h * 0.055, '#e2c05a');
  },
  caution(g, w, h) {
    board(g, w, h, '#e8c41c', '#151515'); g.fillStyle = '#151515'; g.fillRect(w * 0.04, h * 0.08, w * 0.92, h * 0.34);
    label(g, 'CAUTION', w / 2, h * 0.255, h * 0.26, '#e8c41c', w * 0.8); label(g, 'FORKLIFT TRAFFIC', w / 2, h * 0.68, h * 0.17, '#151515', w * 0.84);
  },
  extinguisher(g, w, h) {
    g.fillStyle = '#b5201a'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff'; g.fillRect(w * 0.4, h * 0.22, w * 0.2, h * 0.38); g.fillRect(w * 0.45, h * 0.13, w * 0.1, h * 0.1);
    line(g, [[w * 0.55, h * 0.17], [w * 0.72, h * 0.2], [w * 0.72, h * 0.34]], '#fff', Math.max(1, w * 0.045));
    poly(g, [[w * 0.36, h * 0.72], [w * 0.64, h * 0.72], [w * 0.5, h * 0.93]], '#fff');
  },
  stillhere(g, w, h, r) {   // spray paint on a wall, left by whoever stayed
    const c = '#8f1f1a';
    g.save(); g.translate(w / 2, h / 2); g.rotate(-0.06); g.shadowColor = c; g.shadowBlur = Math.max(1, h * 0.02);
    label(g, 'STILL', 0, -h * 0.2, h * 0.36, c, w * 0.8, STENCIL); label(g, 'HERE', w * 0.04, h * 0.2, h * 0.36, c, w * 0.74, STENCIL);
    g.restore();
    g.fillStyle = c; for (let i = 0; i < 6; i++) g.fillRect(w * (0.16 + r() * 0.68), h * 0.62, Math.max(1, w * 0.008), h * (0.06 + r() * 0.2));
  },
  searched(g, w, h) {   // a search team's mark by a door: the date, the team, what they found
    const c = '#d8641c', wd = Math.max(2, w * 0.045);
    line(g, [[w * 0.16, h * 0.16], [w * 0.84, h * 0.84]], c, wd); line(g, [[w * 0.84, h * 0.16], [w * 0.16, h * 0.84]], c, wd);
    label(g, '10-14', w / 2, h * 0.15, h * 0.13, c, w * 0.4, STENCIL); label(g, 'HS-4', w * 0.17, h * 0.5, h * 0.12, c, w * 0.24, STENCIL); label(g, 'NE', w * 0.84, h * 0.5, h * 0.12, c, w * 0.2, STENCIL); label(g, '0', w / 2, h * 0.86, h * 0.14, c, w * 0.3, STENCIL);
  },
};
/** The whole sheet, `cell` pixels to a picture's square. */
export function artSheet(cell, aniso) {
  const [c, g] = canvas(ART_COLS * cell, ART_ROWS * cell);
  ART.forEach(([name], i) => {
    const [u0, v0, u1, v1] = artUV(i), w = (u1 - u0) * c.width, h = (v1 - v0) * c.height;
    g.save(); g.translate(u0 * c.width, (1 - v1) * c.height); g.beginPath(); g.rect(0, 0, w, h); g.clip();
    try { PAINT[name]?.(g, w, h, rng(101 + i * 17)); } catch (e) { console.warn('picture not painted:', name, e); }
    g.restore();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso;
  return t;
}
