// Full-map rendering for the map screen (M), the deploy/redeploy screen and fast travel.
const COL = { grass: '#3f4d31', town: '#4b4f55', building: '#7b7f86', road: '#e4ddcc', street: '#c9c2b0', route: '#f0b54a', dirt: '#b08d58', tree: '#24391f', house: '#a8774c', farm: '#8a6d4c', home: '#9a9186', civic: '#a65f4b' };
/** Fill a box on a canvas: a turned one as its real four corners. `X`/`Z` map world to pixels. */
export function fillBox(g, b, X, Z, min = 1) {
  if (b.ang === undefined) { g.fillRect(X(b.minX), Z(b.minZ), Math.max(min, X(b.maxX) - X(b.minX)), Math.max(min, Z(b.maxZ) - Z(b.minZ))); return; }
  g.beginPath();
  for (const [lx, lz] of [[-b.hw, -b.hd], [b.hw, -b.hd], [b.hw, b.hd], [-b.hw, b.hd]]) g.lineTo(X(b.cx + lx * b.ca - lz * b.sa), Z(b.cz + lx * b.sa + lz * b.ca));
  g.closePath(); g.fill();
}
/**
 * Railways drawn close up (the zoomed-in map and the minimap): grey ballast, dark ties across it and
 * the two steel rails, at their real size once zoomed in that far. `sx`/`sz` turn world x/z into the
 * canvas, `k` is canvas units per metre; only the parts inside the box are drawn.
 */
export function drawRails(g, map, sx, sz, k, minX, minZ, maxX, maxZ) {
  const segs = [];
  for (const r of map.rails || []) for (let i = 0; i < r.pts.length - 1; i++) {
    const [x1, z1] = r.pts[i], [x2, z2] = r.pts[i + 1];
    if (Math.max(x1, x2) < minX || Math.min(x1, x2) > maxX || Math.max(z1, z2) < minZ || Math.min(z1, z2) > maxZ) continue;
    segs.push([x1, z1, x2, z2, r.narrow]);
  }
  if (!segs.length) return;
  g.save(); g.lineCap = 'butt'; g.setLineDash([]);
  const line = (x1, z1, x2, z2) => { g.beginPath(); g.moveTo(sx(x1), sz(z1)); g.lineTo(sx(x2), sz(z2)); g.stroke(); };
  g.strokeStyle = '#8b857c'; for (const [x1, z1, x2, z2, n] of segs) { g.lineWidth = Math.max(5, (n ? 2.6 : 3.4) * k); line(x1, z1, x2, z2); }   // ballast
  g.strokeStyle = '#4a3a2c'; g.setLineDash([Math.max(1, 0.24 * k), Math.max(1.5, 0.36 * k)]);
  for (const [x1, z1, x2, z2, n] of segs) { g.lineWidth = Math.max(4, (n ? 1.8 : 2.6) * k); line(x1, z1, x2, z2); }   // ties
  g.setLineDash([]); g.strokeStyle = '#2a2a2c';
  for (const [x1, z1, x2, z2, n] of segs) {   // the two rails (one dark line when they'd sit on top of each other)
    const half = (n ? 0.5 : 0.72), len = Math.hypot(x2 - x1, z2 - z1) || 1, ox = -(z2 - z1) / len * half, oz = (x2 - x1) / len * half;
    g.lineWidth = Math.max(0.8, 0.12 * k);
    if (half * 2 * k < 3) { g.lineWidth = Math.max(1.4, 0.8 * k); line(x1, z1, x2, z2); continue; }
    line(x1 + ox, z1 + oz, x2 + ox, z2 + oz); line(x1 - ox, z1 - oz, x2 - ox, z2 - oz);
  }
  g.restore();
}
/** Map colours: state routes amber, main roads light, streets a shade darker, dirt tracks brown. */
const roadColor = (r) => (r.dirt ? COL.dirt : r.hw ? COL.route : (r.width || 12) >= 8 ? COL.road : COL.street);
const HIDDEN = new Set(['furn', 'yard', 'encamp', 'deckslab', 'border', 'cover', 'rock', 'car', 'terminal', 'boulder', 'cactus', 'canopy', 'caveroof', 'jetty', 'scrub', 'tree', 'pine', 'rail', 'tower', 'beacon', 'pole', 'fence', 'equipment', 'marker', 'windsock', 'plane']);
const boxColor = (b) => (b.type === 'solar' ? '#2b3a5c' : b.type === 'tank' ? '#d8dde2' : b.type === 'housewall' || b.type === 'crate' ? COL.house : b.type === 'farmhouse' || b.type === 'barn' ? COL.farm : b.type === 'home' ? COL.home : b.type === 'civic' ? COL.civic : COL.building);
// Label chips: solid panels with sharp text (no outlines or glows).
const PLACE_INK = { pawn: '#ffd27a', airstrip: '#ffffff', sheriff: '#9cc3ff', 'fire station': '#ff9f8a', hospital: '#ff9f8a', 'gas station': '#ffd27a', prison: '#c9b8ff', overlook: '#9fe39f', park: '#9fe39f', campground: '#9fe39f', 'post office': '#e8e8e8', school: '#ffe08a' };
const CHIP = { bg: '#0d1924ec', line: '#ffffff2e', ink: '#ffffff', road: '#ffd27a', place: '#9fe39f', routeBg: '#1d3f73', routeLine: '#5d8fd6' };

const GC = { plains: [104, 124, 68], forest: [58, 86, 44], desert: [214, 206, 170], mountain: [128, 104, 66], swamp: [52, 68, 40], sand: [204, 189, 140], water: [47, 107, 138], deep: [30, 72, 100] };
// Real land cover (terrain.cover), as the 3D ground's colours (screen colours: worldview.js turns them
// into how much light the ground gives back). Up close the woods are their floor: pine straw and
// leaves. From far off (FAR_RGB) they're the tops of the trees. Each farm field has its own crop.
const COVER_RGB = { 1: [116, 96, 64], 2: [104, 106, 62], 3: [100, 128, 58], 5: [100, 118, 66], 6: [198, 182, 136], 9: [78, 96, 56] };
const FAR_RGB = { ...COVER_RGB, 1: [54, 80, 42] };
const FIELDS = [[150, 122, 80], [112, 140, 60], [166, 154, 94], [136, 128, 70]];
/** The real ground cover's colour (0-255 RGB) at a point, or null where there's no land cover data. `far`: as seen from a long way off. */
export function coverColor(terrain, x, z, far = false) {
  const c = terrain.cover ? terrain.cover(x, z) : 0;
  if (!c || c === 8) return null;
  if (c === 4) { const i = Math.floor(x / 90), j = Math.floor(z / 90); return FIELDS[(Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0 & 3]; }
  return (far ? FAR_RGB : COVER_RGB)[c] || null;
}
/** The real cover's colour, from far off, blended across the four nearest cells (10 m): soft edges, not squares. */
function coverColorSmooth(terrain, x, z) {
  const S = terrain.coverStep || 20, fx = x / S, fz = z / S, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
  let r = 0, g = 0, b = 0, w = 0;
  for (const [di, dj, wt] of [[0, 0, (1 - u) * (1 - v)], [1, 0, u * (1 - v)], [0, 1, (1 - u) * v], [1, 1, u * v]]) {
    const c = coverColor(terrain, (i + di) * S, (j + dj) * S, true);
    if (!c || wt === 0) continue;
    r += c[0] * wt; g += c[1] * wt; b += c[2] * wt; w += wt;
  }
  return w ? [r / w, g / w, b / w] : null;
}
/** Ground colour (0-255 RGB) of dry land at a point, as seen from far off: the real cover (or the biome blend), with sand along the water's edge. */
export function landColor(terrain, x, z, h) {
  // With real land cover, that's the colour (fast: no biome blend), sand right at the water.
  if (terrain.hasCover) {
    if (h < 0.7) return GC.sand;
    const cc = coverColorSmooth(terrain, x, z);
    if (cc) return cc;
  }
  const b = terrain.biome(x, z);
  if (h < 0.7 && b.sea < 0.5) return GC.sand;
  const c = [0, 0, 0];
  for (const k of ['plains', 'forest', 'desert', 'mountain']) for (let i = 0; i < 3; i++) c[i] += GC[k][i] * b[k];
  for (let i = 0; i < 3; i++) c[i] += GC.swamp[i] * b.sea;
  const cc = coverColor(terrain, x, z, true);
  if (cc) for (let i = 0; i < 3; i++) c[i] = cc[i] * 0.85 + c[i] * 0.15;
  return c;
}
// The maps' own palette (not the 3D ground's): a few calm, flat colours, so the map reads like a map
// (woods, open ground, fields, town, wetland, water) instead of a patchwork of every field and tree.
const MAP_RGB = { 0: [62, 84, 74], 1: [38, 63, 56], 2: [52, 76, 65], 3: [74, 94, 74], 4: [88, 104, 80], 5: [68, 78, 81], 6: [143, 133, 103], 8: [39, 108, 145], 9: [41, 68, 65] };
const MAP_SAND = [179, 166, 123], MAP_WATER = [39, 108, 145], MAP_DEEP = [23, 71, 105];
// The map's colours, worked out once per world: the land cover on a 25 m grid, softened twice (about a
// 75 m blur), so a wood reads as a soft-edged shape, not a stack of 10 m blocks. Built a slice at a time
// in the background (a TV box or phone never stalls on it); a single look-up per point until it's done.
const mapCover = { terrain: null, n: 0, step: 25, half: 0, rgb: null };
export function prepareMapColors(map, step = 25) {
  const t = map.terrain;
  if (!t.hasCover) return Promise.resolve();
  if (mapCover.terrain === t && mapCover.rgb) return Promise.resolve();
  const n = Math.ceil(map.size / step) + 1, half = map.half;
  const a = new Uint8Array(n * n * 3), b = new Uint8Array(n * n * 3);
  const sliced = (rows, fn) => new Promise((done) => {
    let j = 0;
    const go = () => {
      const until = performance.now() + 10;
      while (j < rows && performance.now() < until) fn(j++);
      if (j < rows) setTimeout(go, 0); else done();
    };
    go();
  });
  // Soften along one direction: each cell becomes ¼ ½ ¼ of itself and its neighbours.
  const blur = (src, dst, dx, dy) => (j) => {
    for (let i = 0; i < n; i++) {
      const i0 = Math.max(0, i - dx), i1 = Math.min(n - 1, i + dx), j0 = Math.max(0, j - dy), j1 = Math.min(n - 1, j + dy);
      const o = (j * n + i) * 3, p = (j0 * n + i0) * 3, q = (j1 * n + i1) * 3;
      for (let c = 0; c < 3; c++) dst[o + c] = (src[p + c] + 2 * src[o + c] + src[q + c] + 2) >> 2;
    }
  };
  return sliced(n, (j) => {
    for (let i = 0; i < n; i++) {
      const c = MAP_RGB[t.cover(-half + i * step, -half + j * step)] || MAP_RGB[0], o = (j * n + i) * 3;
      a[o] = c[0]; a[o + 1] = c[1]; a[o + 2] = c[2];
    }
  }).then(() => sliced(n, blur(a, b, 1, 0))).then(() => sliced(n, blur(b, a, 0, 1)))
    .then(() => sliced(n, blur(a, b, 1, 0))).then(() => sliced(n, blur(b, a, 0, 1)))
    .then(() => { if (map.terrain === t) Object.assign(mapCover, { terrain: t, n, step, half, rgb: a }); });
}
/** The map's colour for dry land at a point: its land cover, softened (see prepareMapColors). */
function mapLandRgb(terrain, x, z, h) {
  if (h < 0.7) return MAP_SAND;
  if (!terrain.hasCover) return landColor(terrain, x, z, h);
  const m = mapCover;
  if (m.terrain !== terrain || !m.rgb) return MAP_RGB[terrain.cover(x, z)] || MAP_RGB[0];
  const fx = Math.max(0, Math.min(m.n - 1.001, (x + m.half) / m.step)), fz = Math.max(0, Math.min(m.n - 1.001, (z + m.half) / m.step));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, d = m.rgb, n = m.n;
  const o00 = (j * n + i) * 3, o10 = o00 + 3, o01 = o00 + n * 3, o11 = o01 + 3;
  const w00 = (1 - u) * (1 - v), w10 = u * (1 - v), w01 = (1 - u) * v, w11 = u * v;
  return [
    d[o00] * w00 + d[o10] * w10 + d[o01] * w01 + d[o11] * w11,
    d[o00 + 1] * w00 + d[o10 + 1] * w10 + d[o01 + 1] * w01 + d[o11 + 1] * w11,
    d[o00 + 2] * w00 + d[o10 + 2] * w10 + d[o01 + 2] * w01 + d[o11 + 2] * w11,
  ];
}
/** Map colour (0-255 RGB) for a point: land colour, water, gently shaded by slope. */
export function mapGroundColor(map, x, z, H = map.terrain.height) {
  const h = H(x, z);
  if (h < -6) return MAP_DEEP;
  if (h < 0) return MAP_WATER;
  // Hill shading from the slope toward the light (north-west), soft: hills show, the map stays calm.
  const shade = Math.max(0.88, Math.min(1.12, 1 + (h - H(x - 12, z - 12)) * 0.02));
  return mapLandRgb(map.terrain, x, z, h).map((v) => Math.min(255, v * shade));
}

// Both maps point north. In game +Z is south and a yaw of zero faces +Z.
export function bearing(dx, dz) {
  if (dx === 0 && dz === 0) return 'Here';
  const degrees = (Math.round(Math.atan2(dx, -dz) * 180 / Math.PI) + 360) % 360;
  return ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(degrees / 45) % 8] + ' ' + String(degrees).padStart(3, '0') + '°';
}

// Keep the same point under a wheel cursor or between two moving fingers.
// drawMap applies the world bounds once, after the new centre is known.
export function zoomAt(view, size, width, height, zoom, x, y, anchor) {
  if (!width || !height) return;
  view.zoom = Math.max(1, Math.min(60, zoom));
  const metres = size / (Math.min(width, height) * view.zoom);
  view.cx = anchor.x - (x - width / 2) * metres;
  view.cz = anchor.z - (y - height / 2) * metres;
}

export function drawHeading(g, x, y, yaw, s) {
  g.save();
  g.translate(x, y);
  g.rotate(Math.PI - yaw);
  g.beginPath();
  g.moveTo(0, -1.45 * s); g.lineTo(s, s); g.lineTo(0, 0.58 * s); g.lineTo(-s, s); g.closePath();
  g.lineJoin = 'round';
  g.strokeStyle = '#0a1926'; g.lineWidth = 0.55 * s; g.stroke();
  g.fillStyle = '#49cfff'; g.fill();
  g.strokeStyle = '#f3fcff'; g.lineWidth = 0.2 * s; g.stroke();
  g.restore();
}

export function drawBearingLine(g, x, y, tx, ty, scale = 1) {
  g.save();
  g.beginPath(); g.moveTo(x, y); g.lineTo(tx, ty);
  g.lineCap = 'round'; g.setLineDash([5 * scale, 6 * scale]);
  g.strokeStyle = '#391f10'; g.lineWidth = 4 * scale; g.stroke();
  g.strokeStyle = '#ffb256'; g.lineWidth = 2 * scale; g.stroke();
  g.restore();
}

// Nearby locations retain their exact position. On the rim, reserve room for
// navigation and threats first, then show the nearest events in open sectors.
const RIM_PRIORITY = { waypoint: 5, enemy: 4, objective: 3, pickup: 2, extract: 2, home: 2, contract: 1 };
export function rimMarkers(events, reserved, limit) {
  const chosen = [];
  for (const e of events.sort((a, b) => (RIM_PRIORITY[b.key] || 0) - (RIM_PRIORITY[a.key] || 0) || a.distance - b.distance)) {
    const overlaps = t => Math.hypot(e.x - t.x, e.y - t.y) < e.r + t.r + 3;
    if (e.key !== 'enemy' && e.key !== 'waypoint' && (chosen.length >= limit || chosen.some(overlaps) || reserved.some(overlaps))) continue;
    // A threat on the same bearing as a pin sits just inside its badge.
    if (e.key === 'enemy' && chosen.some(t => t.key === 'waypoint' && overlaps(t))) {
      const scale = 1 - (e.r * 2 + 8) / Math.hypot(e.x - 100, e.y - 100);
      chosen.push({ ...e, x: 100 + (e.x - 100) * scale, y: 100 + (e.y - 100) * scale });
      continue;
    }
    chosen.push(e);
  }
  return chosen.reverse();
}

// ---- map icons: one look on the minimap and the big map, each a coloured badge with a symbol, and a
// name for the key (the big map lists the ones on screen).
export const ICONS = {
  crew: { color: '#7dff9a', glyph: '', label: 'Crewmate' },
  friend: { color: '#49e4e2', glyph: 'F', label: 'Friend' },
  enemy: { color: '#ff4d4d', glyph: '', label: 'Enemy spotted' },
  home: { color: '#4fbf6a', glyph: '⌂', label: 'Your stash house' },
  hideout: { color: '#9fe39f', glyph: '▲', label: 'Your hideout' },
  waypoint: { color: '#ff7a1a', glyph: 'W', label: 'Waypoint' },
  contract: { color: '#ffc53d', glyph: '!', label: 'Contract' },
  objective: { color: '#ffc53d', glyph: '★', label: 'Objective' },
  ping: { color: '#ffffff', glyph: '◆', label: 'Ping' },
  drop: { color: '#ff3b3b', glyph: '+', label: 'Supply drop' },
  extract: { color: '#ff2a2a', glyph: 'H', label: 'Extraction' },
  pickup: { color: '#5dff8a', glyph: 'H', label: 'Hot-zone pickup' },
  hotzone: { color: '#ff5a1f', glyph: '!', label: 'Hot zone' },
  annex: { color: '#58c8ff', glyph: 'A', label: 'The Annex' },
  hotloot: { color: '#ff5a1f', glyph: '$', label: 'Hot loot carrier' },
  event: { color: '#c77dff', glyph: '★', label: 'World event' },
  trader: { color: '#7fd6ff', glyph: '$', label: 'Contact (trader)' },
  alert: { color: '#ff3b3b', glyph: '!', label: 'Base under attack' },
  enemystash: { color: '#ff8a2a', glyph: '⌂', label: 'Enemy stash house' },
  ride: { color: '#7dff9a', glyph: 'V', label: 'Your vehicle' },
  camp: { color: '#9fe39f', glyph: 'C', label: 'Safe camp' },
  dock: { color: '#7fd6ff', glyph: 'D', label: 'Boat dock' },
  lz: { color: '#cfcfcf', glyph: 'L', label: 'Landing zone' },
  died: { color: '#ff4d4d', glyph: '✕', label: 'Where you died' },
  site: { color: '#ffc53d', glyph: '◆', label: 'Place to loot (grey: cleared)' },
  local: { color: '#e6dcc3', glyph: '▲', label: 'Locals\' camp (amber: told to leave · red: hostile · grey: empty)' },
};
/** Draw an icon: a coloured badge, a dark outline, and its symbol (radius s). */
export function drawIcon(g, x, y, key, s = 7, color = null) {
  const ic = ICONS[key] || ICONS.ping, col = color || ic.color;
  g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2);
  g.fillStyle = col; g.fill();
  g.lineWidth = Math.max(1.5, s * 0.28); g.strokeStyle = ic.glyph ? '#0f1218' : '#ffffff'; g.stroke();
  if (ic.glyph) {
    g.fillStyle = '#0f1218'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = `900 ${Math.round(s * 1.35)}px 'Atkinson Hyperlegible', Segoe UI, system-ui, sans-serif`;
    g.fillText(ic.glyph, x, y + s * 0.08);
    g.textBaseline = 'alphabetic';
  }
}
/**
 * One coarse sampling of the whole map: height and land colour every `step` metres. Shared by the
 * map screen and the far landscape, so the county is only walked over once at load.
 */
export function sampleLand(map, step) {
  const n = Math.round(map.size / step) + 1, t = map.terrain;
  const h = new Float32Array(n * n), rgb = new Uint8Array(n * n * 3);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = -map.half + i * step, z = -map.half + j * step, k = j * n + i;
    const y = h[k] = t.exact(x, z);
    const c = landColor(t, x, z, y);
    rgb[k * 3] = c[0]; rgb[k * 3 + 1] = c[1]; rgb[k * 3 + 2] = c[2];
  }
  return { n, step, h, rgb };
}

/** sampleLand a slice at a time (about 12 ms a go), so a fine sample doesn't stall the game. */
export function sampleLandAsync(map, step) {
  const n = Math.round(map.size / step) + 1, t = map.terrain;
  const h = new Float32Array(n * n), rgb = new Uint8Array(n * n * 3);
  let j = 0;
  return new Promise((done) => {
    const slice = () => {
      const until = performance.now() + 12;
      while (j < n && performance.now() < until) {
        for (let i = 0; i < n; i++) {
          const x = -map.half + i * step, z = -map.half + j * step, k = j * n + i;
          const y = h[k] = t.exact(x, z);
          const c = landColor(t, x, z, y);
          rgb[k * 3] = c[0]; rgb[k * 3 + 1] = c[1]; rgb[k * 3 + 2] = c[2];
        }
        j++;
      }
      if (j < n) setTimeout(slice, 0); else done({ n, step, h, rgb });
    };
    slice();
  });
}

/** Draw the static world once into an offscreen canvas. */
export function buildMapBase(map, px = 1400, land = sampleLand(map, map.size / Math.round(px / 6))) {
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const g = c.getContext('2d');
  const k = px / map.size;
  const X = (x) => (x + map.half) * k, Z = (z) => (z + map.half) * k;
  // Terrain: the coarse land samples, coloured for the map (water, hill shading) and scaled up smoothly.
  const res = land.n;
  const tc = Object.assign(document.createElement('canvas'), { width: res, height: res });
  const tg = tc.getContext('2d');
  const img = tg.createImageData(res, res);
  const relief = 0.04 * 17 / (land.step * Math.SQRT2);   // the same slope shading as the close-up map
  for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
    const k = j * res + i, h = land.h[k], o = k * 4;
    let col;
    if (h < -6) col = MAP_DEEP;
    else if (h < 0) col = MAP_WATER;
    else {
      const shade = Math.max(0.88, Math.min(1.12, 1 + (h - land.h[Math.max(0, j - 1) * res + Math.max(0, i - 1)]) * relief * 0.5));
      const base = mapLandRgb(map.terrain, -map.half + i * land.step, -map.half + j * land.step, h);
      col = [base[0] * shade, base[1] * shade, base[2] * shade];
    }
    img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
  }
  tg.putImageData(img, 0, 0);
  g.imageSmoothingEnabled = true;
  // Samples sit on the grid's corners, so the image overhangs the map by half a cell each side.
  const cell = px / (res - 1);
  g.drawImage(tc, -cell / 2, -cell / 2, px + cell, px + cell);
  g.strokeStyle = COL.road; g.lineCap = 'round';
  // Minor roads first, highways on top.
  for (const r of [...map.roads].sort((a, b) => (a.hw ? 1 : 0) - (b.hw ? 1 : 0) || (a.width || 12) - (b.width || 12))) { g.strokeStyle = roadColor(r); g.lineWidth = Math.max(r.hw ? 3 : (r.width || 12) >= 8 ? 1.6 : r.dirt ? 0.8 : 1, (r.width || 12) * k); g.beginPath(); g.moveTo(X(r.x1), Z(r.z1)); g.lineTo(X(r.x2), Z(r.z2)); g.stroke(); }
  // Power lines (thin grey) and railways (dark, with cross-ties).
  g.lineCap = 'butt';
  for (const line of map.powerLines || []) { g.strokeStyle = 'rgba(205,210,218,0.55)'; g.lineWidth = 1; g.beginPath(); line.forEach((q, i) => (i ? g.lineTo(X(q.x), Z(q.z)) : g.moveTo(X(q.x), Z(q.z)))); g.stroke(); }
  for (const r of map.rails || []) {
    g.beginPath(); r.pts.forEach(([x, z], i) => (i ? g.lineTo(X(x), Z(z)) : g.moveTo(X(x), Z(z))));
    g.strokeStyle = '#2b2622'; g.lineWidth = r.narrow ? 1.6 : 2.6; g.setLineDash([]); g.stroke();
    g.strokeStyle = '#cfc6b8'; g.lineWidth = r.narrow ? 0.6 : 1; g.setLineDash([3, 3]); g.stroke(); g.setLineDash([]);
  }
  for (const a of map.airstrips || []) { g.strokeStyle = '#d9dccf'; g.lineWidth = Math.max(3, a.width * k); g.beginPath(); g.moveTo(X(a.x1), Z(a.z1)); g.lineTo(X(a.x2), Z(a.z2)); g.stroke(); }
  g.lineCap = 'round';
  for (const t of map.towns) { if (t.paved === false) continue; g.fillStyle = COL.town; g.fillRect(X(t.rect.minX), Z(t.rect.minZ), (t.rect.maxX - t.rect.minX) * k, (t.rect.maxZ - t.rect.minZ) * k); }
  for (const b of map.boxes) {
    if (HIDDEN.has(b.type)) continue;
    g.fillStyle = boxColor(b);
    fillBox(g, b, X, Z);
  }
  return c;
}

/**
 * Every name on the map in one pass, most important first, so none ever sits on another and none
 * spills off the county into the margins:
 *   the highlighted pick and the road you're on > towns > state routes (once per stretch) >
 *   landings, camps and other marked places (a little zoomed in) > rivers and lakes >
 *   main roads > public places > every street and named building (zoomed in close).
 * `extra` holds the markers' names: [{ text, x, y (screen), highlight, color, min }].
 */
function drawNames(g, map, roads, v, extra = [], avoid = []) {
  const taken = [];
  const mx0 = Math.max(4, v.sx(-map.half)), mx1 = Math.min(v.W - 4, v.sx(map.half)), my0 = Math.max(4, v.sz(-map.half)), my1 = Math.min(v.H - 4, v.sz(map.half));
  const chip = (text, x, y, color, style = '') => {
    const route = style === 'route', town = style === 'town', water = style === 'water';
    g.font = town ? `800 15px Archivo, Segoe UI, system-ui, sans-serif` : `${water ? 'italic ' : ''}700 ${route ? 13 : 12}px 'Atkinson Hyperlegible', Segoe UI, system-ui, sans-serif`;
    const w = Math.ceil(g.measureText(text).width) + (town ? 18 : 14), h = town ? 26 : route ? 22 : 20, x0 = Math.round(x - w / 2), y0 = Math.round(y - h / 2);
    if (x0 < mx0 || y0 < my0 || x0 + w > mx1 || y0 + h > my1) return false;   // on the county, not the margins
    if (taken.some((t) => x0 < t[0] + t[2] + 6 && x0 + w + 6 > t[0] && y0 < t[1] + t[3] + 4 && y0 + h + 4 > t[1])) return false;
    // Important icons and controls keep their space even under a town name.
    if (avoid.some((t) => (!town || t.ui) && x0 < t[0] + t[2] && x0 + w > t[0] && y0 < t[1] + t[3] && y0 + h > t[1])) return false;
    taken.push([x0, y0, w, h]);
    // Ordinary street and water names follow the map without blocking it.
    if (style === 'street' || water) {
      g.save();
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.strokeStyle = '#101a21'; g.lineWidth = 3.5; g.lineJoin = 'round';
      g.strokeText(text, x, y); g.fillStyle = color; g.fillText(text, x, y);
      g.restore();
      return true;
    }
    g.fillStyle = route ? CHIP.routeBg : CHIP.bg; g.strokeStyle = route ? CHIP.routeLine : town ? '#ff7a1a' : CHIP.line; g.lineWidth = route || town ? 1.5 : 1;
    g.beginPath(); g.roundRect(x0 + 0.5, y0 + 0.5, w, h, route ? 4 : 6); g.fill(); g.stroke();
    g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, x0 + w / 2, y0 + h / 2 + 1);
    g.textBaseline = 'alphabetic';
    return true;
  };
  const onScreen = (x, z) => x > v.minX && x < v.maxX && z > v.minZ && z < v.maxZ;
  // Road names, best stretch per name per screen cell.
  const tierOf = (r) => (r.hw || /^(SR|US|CR|I)[ -]\d/.test(r.name) ? 0 : (r.width || 0) >= 8 ? 1 : 2);
  const minK = [0, 0.04, 0.12];   // routes always; main roads a little in; every street once you're in on a town
  const cell = [v.k < 0.05 ? 520 : 360, 440, 360];   // one label per this many pixels of road
  const best = new Map();
  for (const r of roads) {
    if (!r.name) continue;
    const tier = r.name === v.hereRoad ? -1 : tierOf(r);   // the road you're on comes first
    if (tier >= 0 && v.k < minK[tier]) continue;
    const mxw = (r.x1 + r.x2) / 2, mzw = (r.z1 + r.z2) / 2;
    if (Math.abs(mxw) > map.half - 150 || Math.abs(mzw) > map.half - 150) continue;   // stretches off the county
    const x1 = v.sx(r.x1), y1 = v.sz(r.z1), x2 = v.sx(r.x2), y2 = v.sz(r.z2);
    const len = Math.hypot(x2 - x1, y2 - y1), mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    if (mx < 0 || my < 0 || mx > v.W || my > v.H) continue;
    if (len < (tier <= 0 ? 4 : 24)) continue;
    const c = cell[Math.max(0, tier)];
    const key = `${r.name}|${Math.floor(mx / c)}|${Math.floor(my / c)}`;
    const e = best.get(key);
    const nearCentre = tier === -1 && Math.abs(mx - v.W / 2) < 60 && Math.abs(my - v.H / 2) < 24;
    if (!e || len > e.len) best.set(key, { name: r.name, tier, len, x: mx, y: nearCentre ? v.H / 2 + 30 : my });
  }
  const roadsBy = (tier) => [...best.values()].filter((e) => e.tier === tier).sort((a, b) => b.len - a.len);
  const labels = map.labels || [];
  // Keep names visible even when a teammate is standing on your arrow.
  for (const m of extra) if (m.team) {
    for (const dy of [0, -20, 62, 84, -42]) if (chip(m.text, m.x, m.y + dy, m.color)) break;
  }
  // 1. The highlighted pick, and the road you're on.
  for (const m of extra) if (m.highlight && !chip(m.text, m.x, m.y, '#ffc53d')) chip(m.text, m.x, m.y - 16, '#ffc53d');
  const named = new Set();
  const streets = (tier, color) => {
    for (const e of roadsBy(tier)) {
      if (!named.has(e.name) && chip(e.name, e.x, e.y, color, 'street')) named.add(e.name);
    }
  };
  streets(-1, '#ffc53d');
  // 2. Towns.
  for (const l of labels) if (l.kind === 'town' && onScreen(l.x, l.z)) {
    for (const dy of [0, -32, 32, -58, 58]) if (chip(l.text, v.sx(l.x), v.sz(l.z) + dy, '#ffffff', 'town')) break;
  }
  // 2b. Schools (before the shops and streets crowding round them in a small town).
  if (v.k > 0.03) for (const l of labels) if (l.kind === 'place' && l.place === 'school' && onScreen(l.x, l.z)) chip(l.text, v.sx(l.x), v.sz(l.z), PLACE_INK.school);
  // 3. State routes.
  for (const e of roadsBy(0)) chip(e.name, e.x, e.y, '#ffffff', 'route');
  // 4. Landings, camps, landing zones and other marked places (their dots always show).
  for (const m of extra) if (!m.team && !m.highlight && v.k >= (m.min ?? 0.05)) chip(m.text, m.x, m.y, m.color || '#ffffff');
  // 5. Rivers and lakes.
  if (v.k > 0.035) for (const l of labels) if (l.kind === 'water' && onScreen(l.x, l.z)) chip(l.text, v.sx(l.x), v.sz(l.z), '#a9d7f2', 'water');
  // 6. Main roads, public places, parks and landmarks, then every street and named building.
  streets(1, CHIP.road);
  if (v.k > 0.05) for (const l of labels) if ((l.kind === 'place' || l.kind === 'landmark') && l.place !== 'school' && !l.hidden && onScreen(l.x, l.z)) chip(l.text, v.sx(l.x), v.sz(l.z), PLACE_INK[l.place] || CHIP.place);
  streets(2, CHIP.ink);
  if (v.k > 0.12) for (const b of map.buildings) if (b.name && b.maxX > v.minX && b.minX < v.maxX && b.maxZ > v.minZ && b.minZ < v.maxZ) chip(b.name, v.sx((b.minX + b.maxX) / 2), v.sz(b.minZ) - 12, CHIP.place);
}

/**
 * Draw the map with live markers. `view` = { cx, cz, zoom } (zoom 1 = whole map).
 * markers: [{ x, z, kind, label, color, size, highlight }]
 */
const detail = { k: 0, minX: 0, maxX: 0, minZ: 0, maxZ: 0, canvas: null, px: 2, budget: 30, colors: null, job: null, more: null, asked: false };
/** The close-up map's ground: screen pixels per sample (3 on phones and TV boxes: under half the work),
 *  milliseconds of work per redraw, and how to ask for the next redraw while it's filling in. */
export function setMapDetail(px, budget, more) { Object.assign(detail, { px, budget, more, k: 0, job: null }); }
export function drawMap(canvas, map, base, view, markers, hereRoad = null) {
  const g = canvas.getContext('2d');
  // Drawn in screen points, at the screen's own pixel density (sharp on phones).
  const dpr = canvas._dpr || 1;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  const W = canvas.width / dpr, H = canvas.height / dpr;
  if (!W || !H) return null;
  const span = map.size / view.zoom;               // metres across the shorter side
  const k = Math.min(W, H) / span;
  // Center an axis if the entire county fits. Otherwise clamp to its edge.
  const hx = W / 2 / k, hz = H / 2 / k;
  view.cx = hx >= map.half ? 0 : Math.max(-map.half + hx, Math.min(map.half - hx, view.cx));
  view.cz = hz >= map.half ? 0 : Math.max(-map.half + hz, Math.min(map.half - hz, view.cz));
  const sx = (x) => W / 2 + (x - view.cx) * k, sz = (z) => H / 2 + (z - view.cz) * k;
  g.fillStyle = '#0d1014'; g.fillRect(0, 0, W, H);
  const bk = base.width / map.size;
  const srcX = (view.cx - W / 2 / k + map.half) * bk, srcZ = (view.cz - H / 2 / k + map.half) * bk;
  g.drawImage(base, srcX, srcZ, W / k * bk, H / k * bk, 0, 0, W, H);
  const minX = view.cx - W / 2 / k, maxX = view.cx + W / 2 / k, minZ = view.cz - H / 2 / k, maxZ = view.cz + H / 2 / k;
  // Roads on screen (zoomed out, a straight pass over the list beats thousands of grid cells).
  const wide = (maxX - minX) * (maxZ - minZ) > 4e6;
  const inView = wide ? map.roads.filter((r) => r.maxX >= minX && r.minX <= maxX && r.maxZ >= minZ && r.minZ <= maxZ) : map.roadGrid ? map.roadGrid.rect(minX, minZ, maxX, maxZ) : [];
  // Zoomed in past the base image's detail (the map is 30 km across): draw roads and buildings live.
  if (k > base.width / map.size * 1.5) {
    // Sharper ground for the area on screen and a margin round it, one sample per 2 screen pixels,
    // kept while you pan inside it (redone only on a zoom or past the margin).
    const d = detail;
    // (Kept through small zoom steps - holding a trigger to zoom changes it every frame - and redone
    // once it's a third sharper or blurrier than the screen, or when the map's colours come in.)
    if (!d.k || Math.abs(Math.log(k / d.k)) > 0.3 || d.colors !== mapCover.rgb || minX < d.minX || maxX > d.maxX || minZ < d.minZ || maxZ > d.maxZ) {
      const padX = (maxX - minX) * 0.25, padZ = (maxZ - minZ) * 0.25;
      Object.assign(d, { k, colors: mapCover.rgb, minX: minX - padX, maxX: maxX + padX, minZ: minZ - padZ, maxZ: maxZ + padZ });
      const cw = Math.ceil((d.maxX - d.minX) * k / d.px), ch = Math.ceil((d.maxZ - d.minZ) * k / d.px);
      const c = d.canvas || (d.canvas = document.createElement('canvas'));
      c.width = cw; c.height = ch;
      d.job = { img: c.getContext('2d').createImageData(cw, ch), cw, ch, i: 0 };
    }
    // Filled in a strip at a time (the base picture shows through until it's done): zooming never stalls.
    const job = d.job;
    if (job) {
      const until = performance.now() + d.budget, { cw, ch, img } = job;
      while (job.i < cw && performance.now() < until) {
        const i = job.i++;
        for (let j = 0; j < ch; j++) {
          const col = mapGroundColor(map, d.minX + ((i + 0.5) / cw) * (d.maxX - d.minX), d.minZ + ((j + 0.5) / ch) * (d.maxZ - d.minZ));
          const o = (j * cw + i) * 4;
          img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
        }
      }
      d.canvas.getContext('2d').putImageData(img, 0, 0);
      if (job.i >= cw) d.job = null;
      else if (d.more && !d.asked) { d.asked = true; requestAnimationFrame(() => { d.asked = false; d.more(); }); }
    }
    g.imageSmoothingEnabled = true;
    g.drawImage(d.canvas, sx(d.minX), sz(d.minZ), (d.maxX - d.minX) * k, (d.maxZ - d.minZ) * k);
    drawRails(g, map, sx, sz, k, minX, minZ, maxX, maxZ);   // (under the roads: they cross over it)
    g.strokeStyle = COL.road; g.lineCap = 'round';
    for (const r of [...inView].sort((a, b) => (a.hw ? 1 : 0) - (b.hw ? 1 : 0))) { g.strokeStyle = roadColor(r); g.lineWidth = Math.max(r.hw ? 3 : 1.5, (r.width || 12) * k); g.beginPath(); g.moveTo(sx(r.x1), sz(r.z1)); g.lineTo(sx(r.x2), sz(r.z2)); g.stroke(); }
    for (const b of map.grid.rect(minX, minZ, maxX, maxZ, [], true)) {
      if (b.nature || HIDDEN.has(b.type)) continue;
      g.fillStyle = boxColor(b);
      fillBox(g, b, sx, sz);
    }
  }
  // A light survey grid tied to world coordinates, at most one line per 80px.
  const stepM = [50, 100, 250, 500, 1000, 2500, 5000, 10000].find(m => k * m >= 80) || 10000;
  const left = Math.max(0, sx(-map.half)), right = Math.min(W, sx(map.half));
  const top = Math.max(0, sz(-map.half)), bottom = Math.min(H, sz(map.half));
  g.save();
  g.beginPath(); g.rect(left, top, right - left, bottom - top); g.clip();
  g.beginPath();
  for (let x = Math.ceil(minX / stepM) * stepM; x <= maxX; x += stepM) { g.moveTo(sx(x), top); g.lineTo(sx(x), bottom); }
  for (let z = Math.ceil(minZ / stepM) * stepM; z <= maxZ; z += stepM) { g.moveTo(left, sz(z)); g.lineTo(right, sz(z)); }
  g.lineWidth = 1; g.strokeStyle = 'rgba(205,235,245,0.13)'; g.stroke();
  const player = markers.find(m => m.kind === 'player'), waypoint = markers.find(m => m.icon === 'waypoint');
  if (player && waypoint) drawBearingLine(g, sx(player.x), sz(player.z), sx(waypoint.x), sz(waypoint.z));
  g.restore();
  const names = [], used = new Set(), avoid = [], closeTeam = [];
  g.textAlign = 'center';
  for (const m of markers) {
    let x = sx(m.x), y = sz(m.z);
    const margin = m.kind === 'ring' ? m.radius * k + 2 : 20;
    if (x < -margin || y < -margin || x > W + margin || y > H + margin) continue;
    const s = m.size || 7;
    const team = m.icon === 'crew' || m.icon === 'friend';
    if (team && player) {
      // Keep the precise position at the end of a short leader line when
      // teammates spawn together or share a vehicle under the player arrow.
      const px = sx(player.x), py = sz(player.z);
      if (Math.hypot(x - px, y - py) < 26) {
        const bearing = Math.atan2(y - py, x - px);
        for (const step of [0, 1, -1, 2, -2, 3, -3, 4]) {
          const a = bearing + step * Math.PI / 4;
          const bx = px + 29 * Math.cos(a), by = py + 29 * Math.sin(a);
          if (bx < 10 || by < 10 || bx > W - 10 || by > H - 10) continue;
          if (closeTeam.some(p => Math.hypot(bx - p.x, by - p.y) < 21)) continue;
          g.beginPath(); g.moveTo(x, y); g.lineTo(bx, by);
          g.strokeStyle = ICONS[m.icon].color; g.lineWidth = 2; g.stroke();
          x = bx; y = by;
          closeTeam.push({ x, y });
          break;
        }
      }
    }
    g.fillStyle = m.color || '#fff';
    g.strokeStyle = '#000'; g.lineWidth = 2;
    if (m.icon) {
      drawIcon(g, x, y, m.icon, Math.max(6, (m.size || 6) + 1), m.color);
      used.add(m.icon);
    } else if (m.kind === 'player') {
      drawHeading(g, x, y, m.yaw, 10);
    } else if (m.kind === 'ring') {
      g.beginPath(); g.arc(x, y, m.radius * k, 0, Math.PI * 2); g.strokeStyle = m.color; g.lineWidth = 2; g.stroke();
    } else if (m.kind === 'diamond') {
      g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s, y); g.lineTo(x, y + s); g.lineTo(x - s, y); g.closePath(); g.fill(); g.stroke();
    } else {
      g.beginPath(); g.arc(x, y, s, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    if (m.highlight) { g.beginPath(); g.arc(x, y, s + 6, 0, Math.PI * 2); g.strokeStyle = '#ffc53d'; g.lineWidth = 3; g.stroke(); }
    if (m.label) names.push({ team, color: team ? ICONS[m.icon].color : null, text: m.label, x, y: y - s - 14, highlight: !!m.highlight, min: m.labelMin });
    if (m.kind !== 'ring') {
      const radius = m.kind === 'player' ? 18 : s + 2;
      const bounds = [x - radius, y - radius, radius * 2, radius * 2];
      bounds.ui = team || m.kind === 'player' || m.icon === 'waypoint' || m.highlight;
      avoid.push(bounds);
    }
  }
  // The scale (bottom left) and the zoom buttons (bottom right): names keep clear. (The key, what each
  // icon on screen means, is beside the map: `keys` in the result.)
  const keys = Object.keys(ICONS).filter((kk) => used.has(kk));
  avoid.push(Object.assign([0, H - 46, 165, 46], { ui: true }), Object.assign([W - 60, H - 108, 60, 108], { ui: true }));
  avoid.push(Object.assign([0, 0, 110, 58], { ui: true }));
  if (H > W) avoid.push(Object.assign([W - 108, 0, 108, 58], { ui: true }));
  drawNames(g, map, inView, { minX, minZ, maxX, maxZ, k, sx, sz, W, H, hereRoad }, names, avoid);
  // Scale bar in feet / miles.
  const STEPS = [[25, 'ft'], [50, 'ft'], [100, 'ft'], [250, 'ft'], [500, 'ft'], [1000, 'ft'], [0.25, 'mi'], [0.5, 'mi'], [1, 'mi'], [2, 'mi'], [5, 'mi']];
  const toM = ([v, u]) => (u === 'ft' ? v / 3.28084 : v * 1609.344);
  const step = STEPS.find((st) => toM(st) * k >= Math.min(60, W / 5)) || STEPS[STEPS.length - 1];
  const bw = toM(step) * k, bx = 16, by = H - 18;
  g.fillStyle = CHIP.bg; g.fillRect(bx - 6, by - 20, bw + 12, 28);
  g.strokeStyle = '#eee'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(bx, by - 5); g.lineTo(bx, by); g.lineTo(bx + bw, by); g.lineTo(bx + bw, by - 5); g.stroke();
  g.fillStyle = '#ffffff'; g.font = "700 13px 'Atkinson Hyperlegible', Segoe UI, sans-serif"; g.textAlign = 'center';
  g.fillText(`${step[0]} ${step[1]}`, bx + bw / 2, by - 7);
  return { toWorld: (px, py) => ({ x: view.cx + (px - W / 2) / k, z: view.cz + (py - H / 2) / k }), k, keys };
}
