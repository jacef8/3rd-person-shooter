// Town life: the real businesses' signs on their buildings, gas stations with their canopies, pumps and
// road signs, abandoned cars left out front, and along the streets of every built-up area street
// lights, dead cars at the curb and fire hydrants. Decoration: none of it changes the map, so it can't
// move anyone's home or change the game; only the cars are solid to walk into (solidsNear). Those cars
// are wrecks (flat, rusted, glass grimed over), so nobody takes them for the rides you can drive. Built a cell at a time around you.
//
// The businesses are real (data/real/businesses.json, from Overture's places data): their names in
// their usual colours, no logos.
import * as THREE from 'three';
import { project } from '/shared/geography.js';
import { COVER } from '/shared/terrain.js';
import { buildWreck } from '/ridemodels.js';
import { BOATS } from '/shared/boats.js';
import { orientedBox, insideBuilding } from '/shared/world.js';
import { hangNames, signName, postOf, postSpot, boxFrame, BOARD } from '/signs.js';
import { tradeOf } from '/interior.js';

const CELL = 160, RANGE = 420, CAR_SEE = 190;
// Colours for well-known names (background, text, a stripe), else by kind of business.
const BRANDS = [
  [/dollar general/i, '#ffd200', '#111111', null],
  [/family dollar/i, '#e8601c', '#ffffff', null],
  [/dollar tree/i, '#1f7a3a', '#ffffff', null],
  [/piggly/i, '#d3202f', '#ffffff', null],
  [/chevron/i, '#ffffff', '#0b4ea2', '#d3202f'],
  [/\bbp\b/i, '#0f8a3c', '#ffe200', null],
  [/exxon/i, '#ffffff', '#d3202f', '#0b4ea2'],
  [/shell/i, '#ffd200', '#d3202f', null],
  [/subway/i, '#0a7a3c', '#ffc600', null],
  [/ace hardware/i, '#d3202f', '#ffffff', null],
  [/hardee|mcdonald|burger|wendy|kfc|pizza|sonic|taco/i, '#c8102e', '#ffd200', null],
  [/bank|credit union/i, '#14325c', '#ffffff', null],
  [/sheriff|police|courthouse|city hall|county|emergency|fire/i, '#203a2a', '#f2e6c8', null],
];
const BY_KIND = [
  [/restaurant|food|cafe|coffee|diner|bar|grill|bakery|sandwich|pizza|bbq/i, '#6b1d1d', '#ffe8c2'],
  [/gas|fuel|convenience/i, '#1d2b4f', '#ffffff'],
  [/grocery|market|store|shop|boutique|discount|pharmacy|drug/i, '#22303f', '#ffffff'],
  [/auto|tire|repair|mechanic|parts/i, '#2a2a2a', '#ffcf3a'],
  [/salon|beauty|spa|nail|hair|barber/i, '#5a2050', '#ffffff'],
  [/hotel|motel|inn|lodge/i, '#24325a', '#ffe7a8'],
];
const styleOf = (name, cat) => {
  for (const [re, bg, fg, stripe] of BRANDS) if (re.test(name)) return { bg, fg, stripe };
  for (const [re, bg, fg] of BY_KIND) if (re.test(cat)) return { bg, fg, stripe: null };
  return { bg: '#1d2430', fg: '#ffffff', stripe: null };
};
/** Under a filling station's canopy (13 m by 8): its middle, its four posts, and round its edge. [along it, across it] */
const CANOPY_PTS = [[0, 0], [-4.5, -2.5], [4.5, -2.5], [-4.5, 2.5], [4.5, 2.5], [-6.5, 0], [6.5, 0], [0, -4], [0, 4], [-6.5, -4], [6.5, -4], [-6.5, 4], [6.5, 4]];
const isGas = (cat, name) => /gas_station|fueling/.test(cat) || /chevron|exxon|\bbp\b|shell|marathon|texaco|citgo|sunoco/i.test(name);
const wantsParking = (cat) => /store|grocery|market|restaurant|food|sandwich|gas|fuel|pharmacy|bank|hardware|auto|shop|discount|motel|cafe/i.test(cat);
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

/**
 * A sign face (canvas texture) with the name fitted to it. Drawn in 1024 x 256 units onto a canvas
 * half that size: read from the street it looks the same, and each takes a quarter of the memory
 * (and of the time to send to the graphics chip) as a street of shops comes into view.
 * (`aspect`: how many times wider than tall the board is, where it isn't the usual four: the long low
 * board along the front of a public building. Its letters are then drawn in proportion, not stretched.)
 */
function signTexture(name, st, sub = '', aspect = 4) {
  const W = 2 * Math.round(128 * Math.max(2, Math.min(16, aspect)));
  const c = document.createElement('canvas'); c.width = W / 2; c.height = 128;
  const g = c.getContext('2d');
  g.scale(0.5, 0.5);
  g.fillStyle = st.bg; g.fillRect(0, 0, W, 256);
  if (st.stripe) { g.fillStyle = st.stripe; g.fillRect(0, 214, W, 42); }
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 10; g.strokeRect(5, 5, W - 10, 246);
  g.fillStyle = st.fg; g.textAlign = 'center'; g.textBaseline = 'middle';
  const text = signName(name).toUpperCase();
  let size = 150;
  g.font = `800 ${size}px Archivo, "Arial Black", sans-serif`;
  while (g.measureText(text).width > W - 84 && size > 40) { size -= 6; g.font = `800 ${size}px Archivo, "Arial Black", sans-serif`; }
  g.fillText(text, W / 2, sub ? 108 : 124, W - 64);
  if (sub) { g.font = '700 48px Archivo, Arial, sans-serif'; g.fillText(sub, W / 2, 196, W - 64); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}

// Shared parts.
const M = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...extra });
const MAT = {
  pole: M(0x4a4d52, { metalness: 0.4, roughness: 0.5 }), lamp: M(0xfff4d6, { emissive: 0x443a22, roughness: 0.3 }),
  hydrant: M(0xc8231e, { roughness: 0.5 }), canopy: M(0xf2f2f0, { roughness: 0.5 }), post: M(0xd8d8d8, { metalness: 0.3 }),
  island: M(0xb8b4ac), pump: M(0x2d2f33, { roughness: 0.5 }), dark: M(0x222428),
};
const GEO = {
  pole: new THREE.CylinderGeometry(0.09, 0.12, 7.5, 8).translate(0, 3.75, 0),
  arm: new THREE.BoxGeometry(0.08, 0.08, 1.8).translate(0, 7.4, 0.85),
  lamp: new THREE.BoxGeometry(0.35, 0.14, 0.6).translate(0, 7.3, 1.7),
  hydrant: new THREE.CylinderGeometry(0.16, 0.2, 0.75, 10).translate(0, 0.375, 0),
  box: new THREE.BoxGeometry(1, 1, 1),
};
for (const g of Object.values(GEO)) g.userData.shared = true;
// The light a street lamp throws on the ground at night: a soft round pool, drawn over whatever is under
// it and blended as "this many times brighter", so road lines and sidewalk joints stay in it. (A lamp is
// no real light here: forty of those would be paid for by every surface in town, day and night.)
const POOL_R = 9, POOL_GAIN = new THREE.Color(5.0, 3.2, 1.3);   // (warm: what it multiplies is the blue of moonlight)
let poolK = 0;
MAT.pool = new THREE.ShaderMaterial({
  uniforms: { uGain: { value: new THREE.Color() }, uScreen: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform vec3 uGain; uniform float uScreen; varying vec2 vUv;
    void main() {
      vec2 d = vUv - 0.5;
      vec3 gain = uGain * pow(max(0.0, 1.0 - dot(d, d) * 4.0), 2.2);
      // Blended as picture * (1 + this). With no post-processing the picture is already developed (tone
      // curve and grade done), and there "x times brighter" on a night street's dark ground comes out
      // near x^0.7 in red down to x^0.36 in blue (measured against the post-processed picture). That
      // picture also holds nothing over 1, so one pass can at most double it: the pool is drawn twice
      // there (MAT.pool2), each pass the square root of the whole.
      gl_FragColor = vec4(uScreen > 0.5 ? pow(1.0 + gain, vec3(0.35, 0.30, 0.18)) - 1.0 : gain, 1.0);
    }`,
  transparent: true, depthWrite: false, visible: false,
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.OneFactor,
  blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
});
// The second pass, for the picture drawn straight to the screen (same shader, same values).
MAT.pool2 = MAT.pool.clone(); MAT.pool2.uniforms = MAT.pool.uniforms;
let poolDirect = false;
/** Before a pool is drawn: is this going straight to the screen, or to the post-processing's own picture? */
function poolTone(renderer) { MAT.pool.uniforms.uGain.value.copy(POOL_GAIN).multiplyScalar(poolK); MAT.pool.uniforms.uScreen.value = renderer.getRenderTarget() ? 0 : 1; }
/** One lamp's pool, following the ground under it. */
function poolPatch(out, ground, x, z) {
  const N = 6, base = out.pos.length / 3;
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const px = x + (i / N - 0.5) * POOL_R * 2, pz = z + (j / N - 0.5) * POOL_R * 2;
    out.pos.push(px, ground(px, pz) + 0.12, pz); out.uv.push(i / N, j / N);
  }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const p = base + j * (N + 1) + i; out.idx.push(p, p + N + 1, p + 1, p + 1, p + N + 1, p + N + 2); }
}
// Paving: the photographed asphalt for lots, a lighter tint of it for concrete sidewalks.
const asphaltTex = new THREE.TextureLoader().load('/textures/pbr/asphalt.jpg');
asphaltTex.wrapS = asphaltTex.wrapT = THREE.RepeatWrapping; asphaltTex.colorSpace = THREE.SRGBColorSpace; asphaltTex.anisotropy = 4;
// (Sidewalk concrete: the trowelled-plaster photo at a finer scale, in a warm grey. Plain, it was a
// flat white band, the brightest thing on any street.)
const concreteTex = new THREE.TextureLoader().load('/textures/pbr/stucco.jpg');
concreteTex.wrapS = concreteTex.wrapT = THREE.RepeatWrapping; concreteTex.colorSpace = THREE.SRGBColorSpace; concreteTex.anisotropy = 4; concreteTex.repeat.set(2.5, 2.5);
const PAVE = {
  lot: new THREE.MeshStandardMaterial({ map: asphaltTex, roughness: 0.95, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  walk: new THREE.MeshStandardMaterial({ map: concreteTex, color: 0xd6d1c5, roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
  line: new THREE.MeshStandardMaterial({ color: 0xe8e6de, roughness: 0.9 }),   // (lit like everything else: unlit, the stall lines glowed at night)
};
// A lot is the same worn asphalt as the road beside it, a shade darker (the road shader draws the photo
// at 1.74 times its own brightness and pulls its brown toward grey; a lot drawn at 0.46 was near black).
PAVE.lot.color.setRGB(1.42, 1.46, 1.54);
/**
 * A patch of ground following the terrain: corner c, along u for `a` metres, along n for `b` metres.
 * `off(x, z)`: where none of it is laid (a piece of it with a corner there is left out).
 */
function drape(out, ground, c, u, n, a, b, step = 2.5, off = null) {
  const nu = Math.max(1, Math.ceil(a / step)), nn = Math.max(1, Math.ceil(b / step)), base = out.pos.length / 3, no = [];
  for (let j = 0; j <= nn; j++) for (let i = 0; i <= nu; i++) {
    const x = c[0] + u[0] * a * i / nu + n[0] * b * j / nn, z = c[1] + u[1] * a * i / nu + n[1] * b * j / nn;
    out.pos.push(x, ground(x, z) + 0.07, z); out.uv.push(x / 6, z / 6);
    if (off) no.push(off(x, z));
  }
  const up = u[0] * n[1] - u[1] * n[0] < 0;   // which way round the triangles go to face the sky
  for (let j = 0; j < nn; j++) for (let i = 0; i < nu; i++) {
    const p = base + j * (nu + 1) + i, k = p - base;
    if (off && (no[k] || no[k + 1] || no[k + nu + 1] || no[k + nu + 2])) continue;
    if (up) out.idx.push(p, p + nu + 1, p + 1, p + 1, p + nu + 1, p + nu + 2);
    else out.idx.push(p, p + 1, p + nu + 1, p + 1, p + nu + 2, p + nu + 1);
  }
}
const paveMesh = (d, mat) => {
  if (!d.idx.length) return null;
  const g = new THREE.BufferGeometry();
  g.userData.cellOwn = true;   // (made for this one cell: freed with it)
  g.setAttribute('position', new THREE.Float32BufferAttribute(d.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(d.uv, 2));
  g.setIndex(d.idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; return m;
};

export function createTownDressing(scene, map, rows, ground, realHydrants = null, onPaved = null, opts = {}) {
  // Phones and TV boxes: signs, gas stations and parked cars only close by (each is a draw or more,
  // and past ~90 m they're a few pixels).
  const DETAIL_SEE = opts.lowPower ? 90 : Infinity, CARS_SEE = opts.lowPower ? 90 : CAR_SEE;
  const PLANE = new THREE.PlaneGeometry(1, 1);
  /** A sign board: a dark box with the sign's face on the front (and the back, for a sign on a post).
   *  (Not a box with a material per side: that's six draws a sign.) */
  const signBoard = (m, both) => {
    const box = new THREE.Mesh(GEO.box, MAT.dark);
    for (const back of both ? [0, 1] : [0]) {
      const f = new THREE.Mesh(PLANE, m);
      f.position.z = back ? -0.51 : 0.51; if (back) f.rotation.y = Math.PI;
      box.add(f);
    }
    return box;
  };
  const size = map.size;
  // Businesses on the map, by cell.
  const biz = new Map();
  for (const r of rows || []) {
    const [lat, lon, cat, name] = r;
    const p = project(lat, lon, size);
    if (Math.abs(p.x) > size / 2 || Math.abs(p.z) > size / 2) continue;
    const k = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
    if (!biz.has(k)) biz.set(k, []);
    biz.get(k).push({ x: p.x, z: p.z, cat, name });
  }
  const cells = new Map();
  const pavedNear = new Map();   // the paving round each cell (pavedAt), until the cells change
  let carsAt = null;   // where parked cars were last shown or hidden by distance
  // Real fire hydrants (Liberty County's own), by cell; made-up ones only well away from any of them.
  const hyd = new Map(), hydFar = (x, z) => !(realHydrants || []).length || !(realHydrants._grid ??= (() => { const g = new Set(); for (const [la, lo] of realHydrants) { const p = project(la, lo, size); g.add(`${Math.floor(p.x / 3000)},${Math.floor(p.z / 3000)}`); } return g; })()).has(`${Math.floor(x / 3000)},${Math.floor(z / 3000)}`);
  for (const [la, lo] of realHydrants || []) { const p = project(la, lo, size); const k = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`; if (!hyd.has(k)) hyd.set(k, []); hyd.get(k).push([p.x, p.z]); }
  const solidAt = (x, z, pad = 0.6) => map.grid.near(x, z, 6).some((b) => b.h > 1 && x > b.minX - pad && x < b.maxX + pad && z > b.minZ - pad && z < b.maxZ + pad);
  const nearestRoad = (x, z, R = 120) => {
    let best = null;
    for (const r of map.roadsNear(x, z, R)) {
      const dx = r.x2 - r.x1, dz = r.z2 - r.z1, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - r.x1) * dx + (z - r.z1) * dz) / l2));
      const qx = r.x1 + dx * t, qz = r.z1 + dz * t, d = Math.hypot(qx - x, qz - z);
      if (!best || d < best.d) best = { d, x: qx, z: qz, r };
    }
    return best;
  };
  const roadClear = (x, z, gap) => { const n = nearestRoad(x, z, 30); return !n || n.d > (n.r.width || 8) / 2 + gap; };
  /**
   * Where a filling station's canopy stands, for the front of its building (`w`: its wall, as signs.js gives
   * it): out front, where there is room between the building and the road; where the road runs by the
   * door, at one end of the building instead (level with its front or back from it, end on to the road
   * where that is what fits): the first place with nothing solid, no road and no other station's canopy
   * (`taken`) under any corner of it. { x, z, turned, beside }, or null with nowhere (`frontOnly`: out front
   * or nowhere). A filling station with no pumps is no filling station.
   */
  const canopySpot = (w, taken = [], frontOnly = false) => {
    const { x: fx, z: fz, nx, nz, half: along } = w, ux = -nz, uz = nx, S1 = along + 11, S2 = along + 8.5;
    const free = (qx, qz) => taken.every((c) => Math.hypot(c.x - qx, c.z - qz) > 17);
    const fits = (qx, qz, turned) => {
      if (!free(qx, qz) || !roadClear(qx, qz, 3)) return false;
      for (const [a0, o0] of CANOPY_PTS) {
        const a = turned ? o0 : a0, o = turned ? a0 : o0, px = qx + ux * a + nx * o, pz = qz + uz * a + nz * o;
        if (solidAt(px, pz, 1) || !roadClear(px, pz, 0.6)) return false;
      }
      return true;
    };
    const at = (a, o, turned) => ({ x: fx + ux * a + nx * o, z: fz + uz * a + nz * o, turned, beside: a !== 0 });
    const front = at(0, 10, 0);
    if (!solidAt(front.x, front.z, 2) && roadClear(front.x, front.z, 3) && free(front.x, front.z)) return front;
    if (frontOnly) return null;
    for (const [a, o, t] of [[0, 8, 0], [S1, 5, 0], [-S1, 5, 0], [S1, 1, 0], [-S1, 1, 0], [S1, -4, 0], [-S1, -4, 0], [S1, 9, 0], [-S1, 9, 0], [S2, 7, 1], [-S2, 7, 1], [S2, 2, 1], [-S2, 2, 1], [S2, -4, 1], [-S2, -4, 1], [S1, -9, 0], [-S1, -9, 0]]) {
      const c = at(a, o, t);
      if (fits(c.x, c.z, t)) return c;
    }
    return null;
  };
  const inTown = (x, z) => (map.terrain.hasCover ? map.terrain.cover(x, z) === COVER.town : map.towns.some((t) => x > t.rect.minX && x < t.rect.maxX && z > t.rect.minZ && z < t.rect.maxZ));

  // Which building each business is in, and where on it its name hangs (signs.js): on a wall that faces the
  // road, in the band of it that its doors, its windows and a shop's glass leave bare, the names a building
  // goes by side by side; on a post out front where no wall has room. Worked out once for the whole county,
  // so that it is the same whichever part of town is drawn first. What the boards cover goes with each
  // building's record to whoever draws its walls (exterior.js hangs nothing else there).
  // What is out front of a building is laid out once, however many names it goes by: its lot with the first
  // of them (bz.lot: 1, with stalls painted; 2, a filling station's forecourt), its pumps with the first that
  // sells fuel (bz.pumps), the cars left on it with the first whose customers drove there (bz.cars).
  const recOf = new Map();
  for (const r of map.buildings) if (r.rects && r.real) recOf.set(r.bldg, r);
  {
    const all = [...biz.values()].flat(), firsts = new Map();
    for (const [r, marks] of hangNames(map, all)) r.boards = marks;
    // What the businesses in a building deal in goes with its record too (interior.js shopArt: what is
    // stuck up in its glass and on its walls fits them).
    for (const bz of all) if (bz.rec) { const t = tradeOf(bz.cat, bz.name); if (!(bz.rec.trades ||= []).includes(t)) { bz.rec.trades.push(t); bz.rec.trades.sort(); } }
    for (const bz of all) {
      if (!bz.rec || bz.board === false) continue;
      if (!firsts.has(bz.rec)) firsts.set(bz.rec, {});
      const o = firsts.get(bz.rec), first = (k) => { if (!o[k] || bz.name < o[k].name) o[k] = bz; };
      first('lot');
      if (isGas(bz.cat, bz.name)) first('pumps'); else if (wantsParking(bz.cat)) first('cars');
    }
    for (const o of firsts.values()) { o.lot.lot = o.pumps ? 2 : 1; if (o.pumps) o.pumps.pumps = true; if (o.cars) o.cars.cars = true; }
    // Where each station's canopy stands: picked here, the stations in the order of their names, each clear of the ones before it (two stand side by side in Blountstown).
    const taken = [];
    for (const bz of all.filter((q) => q.pumps && q.wall).sort((p, q) => (p.name < q.name ? -1 : p.name > q.name ? 1 : p.x - q.x || p.z - q.z))) { bz.canopy = canopySpot(bz.wall, taken); if (bz.canopy) taken.push(bz.canopy); }
  }
  /** A real building's footprint as a box in its own frame (round all its pieces): its middle, half its size each way, how it is turned. */
  const footOf = (r) => {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [a, b, c, d] of r.rects) { x0 = Math.min(x0, a); z0 = Math.min(z0, b); x1 = Math.max(x1, c); z1 = Math.max(z1, d); }
    const ca = Math.cos(r.ang), sa = Math.sin(r.ang), mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
    return { cx: r.cx + mx * ca - mz * sa, cz: r.cz + mx * sa + mz * ca, hw: (x1 - x0) / 2, hd: (z1 - z0) / 2, ca, sa };
  };
  /**
   * For a patch of paving with these corners: whether a point of it is on the floor of one of the county's
   * real buildings (nothing is paved there: it would lie on the floor of the room). Null with none near.
   */
  const floorsIn = (pts) => {
    const xs = pts.map((q) => q[0]), zs = pts.map((q) => q[1]), near = new Set();
    for (const b of map.grid.rect(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), [], true)) if (b.real && b.shell && recOf.has(b.bldg)) near.add(recOf.get(b.bldg));
    return near.size ? (x, z) => { for (const r of near) if (insideBuilding(r, x, z, 0.05)) return true; return false; } : null;
  };

  // The camps out in the woods (shared/world.js `locals`): each fire throws its light on the ground at night.
  const fires = new Map();
  for (const c of map.locals || []) { const k = `${Math.floor(c.x / CELL)},${Math.floor(c.z / CELL)}`; if (!fires.has(k)) fires.set(k, []); fires.get(k).push([c.x, c.z]); }

  function buildCell(cx, cz) {
    const grp = new THREE.Group(), mats = [], lights = [], hydrants = [], stripes = [], details = [];
    const lot = { pos: [], uv: [], idx: [] }, walk = { pos: [], uv: [], idx: [] }, paved = [];   // paved: [corner x, z, along x, z, across x, z, a0, a1, b0, b1], for the grass
    const add = (o) => { grp.add(o); return o; };
    const detail = (o, at = null) => { details.push([o, at]); return add(o); };   // (shown only close by on phones and TV boxes)
    const mid = { x: (cx + 0.5) * CELL, z: (cz + 0.5) * CELL };   // where a cell-wide batch (lamps, hydrants, stripes) counts from
    let cars = 0;
    const solids = [], carList = [];
    const park = (x, z, yaw, seed) => {
      if (cars >= 16 || solidAt(x, z, 1.2)) return;
      const car = buildWreck(Math.abs(seed) % 1000003);
      car.position.set(x, ground(x, z), z); car.rotation.y = yaw;
      add(car); cars++; carList.push(car);
      const def = BOATS[car.userData.wreckType];
      solids.push(orientedBox(x, z, def.wid / 2, def.len / 2, -yaw, { type: 'wreck', h: def.h - 0.15, y0: ground(x, z) }));
    };
    // ---- businesses: a sign on the building, on a wall of it that faces the road (or on a post, with no building or no room on one)
    for (const bz of biz.get(`${cx},${cz}`) || []) {
      const st = styleOf(bz.name, bz.cat), gas = isGas(bz.cat, bz.name), seed = hash(bz.name);
      const bld = bz.bld;
      if (bld?.shop || bz.board === false) continue;   // (Lamar's and the trading posts carry their own sign, nobody else's; and a building carries each of its names once)
      const road = nearestRoad(bz.x, bz.z, 150);
      const signMat = (tex) => { const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.25 }); mats.push(m); return m; };
      // A sign on a post (signs.js: on the shoulder, never in the road, and clear of anything solid), facing the road.
      const postSign = (spot) => {
        if (!spot) return;
        const [sx, sz] = spot, m = signMat(signTexture(bz.name, st)), y = ground(sx, sz), to = nearestRoad(sx, sz, 60) || road;
        const pole = detail(new THREE.Mesh(GEO.box, MAT.pole)); pole.scale.set(0.15, 4, 0.15); pole.position.set(sx, y + 2, sz);
        const s = detail(signBoard(m, true)); s.scale.set(3.2, 0.8, 0.15); s.position.set(sx, y + 4.2, sz);
        if (to) s.rotation.y = Math.atan2(to.x - sx, to.z - sz);
      };
      if (!bld) { postSign(postOf(map, bz)); continue; }   // (no building of its own: by the road)
      // The building's front: the wall of it that faces the road (signs.js); for a solid block too small to
      // walk into, the side of it that points most at the road. (fx, fz): the middle of it; (nx, nz): the way
      // it faces; `along`: half its length; `foot`: the building's footprint.
      let fx, fz, nx, nz, along, foot;
      if (bz.wall) { ({ x: fx, z: fz, nx, nz, half: along } = bz.wall); foot = footOf(bz.rec); }
      else {
        const f = boxFrame(bld), tx = road ? road.x - f.cx : 0, tz = road ? road.z - f.cz : 1;
        const faces = [[f.ca, f.sa, f.hw, f.hd], [-f.ca, -f.sa, f.hw, f.hd], [-f.sa, f.ca, f.hd, f.hw], [f.sa, -f.ca, f.hd, f.hw]];
        const [ax, az, out, half] = faces.reduce((p, q) => (q[0] * tx + q[1] * tz > p[0] * tx + p[1] * tz ? q : p));
        nx = ax; nz = az; fx = f.cx + nx * out; fz = f.cz + nz * out; along = half; foot = bz.rec ? footOf(bz.rec) : f;
      }
      const ux = -nz, uz = nx;   // along the wall
      const at = bz.board;
      if (at) {
        // Its board, where signs.js hung it: in the wall its doors and windows leave bare, as long as its name needs.
        const sign = detail(signBoard(signMat(signTexture(bz.name, st, '', at.w / at.h)), false));
        sign.scale.set(at.w, at.h, BOARD);
        sign.position.set(at.x, at.y + at.h / 2, at.z);
        sign.rotation.y = Math.atan2(at.nx, at.nz);
      } else if (at === null || along < 1.5) postSign(bz.wall ? postOf(map, bz) : postSpot(map, fx + nx * 5 + ux * (along + 2.5), fz + nz * 5 + uz * (along + 2.5), fx, fz));   // (a post at the corner of its lot)
      else {
        // A solid block: on the side of it that faces the road, inside its ends and under its top.
        const top = (bld.y0 || 0) + bld.h, w = Math.min(along * 2 - 0.5, 1.8 + bz.name.length * 0.32, 12), hgt = Math.max(0.5, Math.min(1, w / 3.6));
        const sign = detail(signBoard(signMat(signTexture(bz.name, st, '', w / hgt)), false));
        sign.scale.set(w, hgt, BOARD);
        sign.position.set(fx + nx * (0.04 + BOARD / 2), Math.min((bld.y0 || 0) + 3.4, top - 0.15 - hgt) + hgt / 2, fz + nz * (0.04 + BOARD / 2));
        sign.rotation.y = Math.atan2(nx, nz);
      }
      // Out front: a gas station's canopy and pumps, or a few customers' cars.
      const fore = bz.rec ? bz.lot || 0 : gas ? 2 : 1, pumps = bz.rec ? !!bz.pumps : gas, cars = bz.rec ? !!bz.cars : !gas && wantsParking(bz.cat);
      // Paved out front to the road (a lot, with its stalls painted), and a sidewalk round the building.
      const toRoad = road ? Math.max(0, (road.x - fx) * nx + (road.z - fz) * nz - (road.r.width || 8) / 2 + 0.3) : 12;
      const depth = Math.max(8, Math.min(32, toRoad)), wideL = along + 4;
      if (fore) {
        const c0 = [fx - ux * wideL, fz - uz * wideL];
        drape(lot, ground, c0, [ux, uz], [nx, nz], wideL * 2, depth, 2.5, floorsIn([c0, [fx + ux * wideL, fz + uz * wideL], [c0[0] + nx * depth, c0[1] + nz * depth], [fx + ux * wideL + nx * depth, fz + uz * wideL + nz * depth]]));
        paved.push([fx, fz, ux, uz, nx, nz, -wideL, wideL, 0, depth]);
        // (the sidewalk: a strip along each side of the footprint, outside it)
        const A = foot.hw + 1.8, B = foot.hd, n2 = [-foot.sa, foot.ca];
        for (const [a0, a1, b0, b1] of [[-A, A, B, B + 1.8], [-A, A, -B - 1.8, -B], [foot.hw, A, -B, B], [-A, -foot.hw, -B, B]]) {
          const P = (a, b) => [foot.cx + foot.ca * a + n2[0] * b, foot.cz + foot.sa * a + n2[1] * b];
          drape(walk, ground, P(a0, b0), [foot.ca, foot.sa], n2, a1 - a0, b1 - b0, 3, floorsIn([P(a0, b0), P(a1, b0), P(a0, b1), P(a1, b1)]));
          paved.push([foot.cx, foot.cz, foot.ca, foot.sa, n2[0], n2[1], a0, a1, b0, b1]);
        }
        if (fore === 1 && depth >= 8) for (let k = -Math.floor(wideL / 3); k <= Math.floor(wideL / 3); k++) stripes.push([fx + ux * (k * 3 + 1.5) + nx * 4.5, fz + uz * (k * 3 + 1.5) + nz * 4.5, Math.atan2(nx, nz)]);
      }
      let canopy = null;   // where its canopy stands: [x, z, half its size along the front, half its size out from it]
      if (pumps) {
        // The canopy and its pumps (canopySpot: out front, or at one end of the building where the road runs by its door).
        const spot = bz.canopy !== undefined ? bz.canopy : canopySpot({ x: fx, z: fz, nx, nz, half: along }, [], true);
        if (spot) {
          const { x: gx, z: gz, turned } = spot, gy = ground(gx, gz), yaw = Math.atan2(nx, nz) + (turned ? Math.PI / 2 : 0);
          const hw = turned ? 5 : 7.5, hd = turned ? 7.5 : 5;
          canopy = [gx, gz, hw, hd];
          if (spot.beside && fore) {   // (beside the building: paved under it too)
            const c0 = [gx - ux * hw - nx * hd, gz - uz * hw - nz * hd];
            drape(lot, ground, c0, [ux, uz], [nx, nz], hw * 2, hd * 2, 2.5, floorsIn([c0, [c0[0] + ux * hw * 2, c0[1] + uz * hw * 2], [c0[0] + nx * hd * 2, c0[1] + nz * hd * 2], [gx + ux * hw + nx * hd, gz + uz * hw + nz * hd]]));
            paved.push([gx, gz, ux, uz, nx, nz, -hw, hw, -hd, hd]);
          }
          const can = new THREE.Group(); can.position.set(gx, gy, gz); can.rotation.y = yaw; detail(can);
          const roof = new THREE.Mesh(GEO.box, MAT.canopy); roof.scale.set(13, 0.7, 8); roof.position.y = 5.1; can.add(roof);
          const bandMat = M(new THREE.Color(st.stripe || st.bg).getHex(), { roughness: 0.5 }); bandMat.userData.cellOwn = true;
          const band = new THREE.Mesh(GEO.box, bandMat); band.scale.set(13.05, 0.32, 8.05); band.position.y = 5.0; can.add(band);
          for (const [px, pz] of [[-4.5, -2.5], [4.5, -2.5], [-4.5, 2.5], [4.5, 2.5]]) { const p = new THREE.Mesh(GEO.box, MAT.post); p.scale.set(0.35, 4.8, 0.35); p.position.set(px, 2.4, pz); can.add(p); }
          for (const px of [-3, 3]) {
            const isl = new THREE.Mesh(GEO.box, MAT.island); isl.scale.set(1.1, 0.25, 4.2); isl.position.set(px, 0.12, 0); can.add(isl);
            for (const pz of [-1.1, 1.1]) { const pu = new THREE.Mesh(GEO.box, MAT.pump); pu.scale.set(0.6, 1.6, 0.5); pu.position.set(px, 1.05, pz); can.add(pu); }
          }
          can.traverse((o) => { if (o.isMesh) o.castShadow = true; });
          if (seed % 3) park(gx + (turned ? nx : ux) * 1.6, gz + (turned ? nz : uz) * 1.6, yaw + Math.PI / 2, seed);
        }
        // The tall sign by the road. (Never in front of the shop itself: where the road runs close by the
        // building, that spot is its doorstep, and the sign goes to the near end of its front instead.)
        if (road) {
          let px = road.x + (fx - road.x) * Math.min(1, ((road.r.width || 8) / 2 + 3) / Math.max(1, road.d)), pz = road.z + (fz - road.z) * Math.min(1, ((road.r.width || 8) / 2 + 3) / Math.max(1, road.d));
          const a = (px - fx) * ux + (pz - fz) * uz, out = (px - fx) * nx + (pz - fz) * nz;
          const under = (qx, qz) => canopy && Math.abs((qx - canopy[0]) * ux + (qz - canopy[1]) * uz) < canopy[2] && Math.abs((qx - canopy[0]) * nx + (qz - canopy[1]) * nz) < canopy[3];   // (not up through its own canopy)
          let ok = !solidAt(px, pz, 0.8) && !under(px, pz);
          if ((Math.abs(a) < along + 1.5 && out < 7) || under(px, pz)) {
            ok = false;
            for (const side of a < 0 ? [-1, 1] : [1, -1]) {
              const qx = fx + ux * side * (along + 2.2) + nx * Math.max(out, 2), qz = fz + uz * side * (along + 2.2) + nz * Math.max(out, 2);
              if (solidAt(qx, qz, 0.8) || !roadClear(qx, qz, 1.2) || under(qx, qz)) continue;
              px = qx; pz = qz; ok = true; break;
            }
          }
          if (ok) {
            const py = ground(px, pz), pm = signMat(signTexture(bz.name, st, 'REGULAR  ·  DIESEL'));
            pm.emissiveIntensity = 0.3;
            const pole = detail(new THREE.Mesh(GEO.box, MAT.pole)); pole.scale.set(0.3, 6.5, 0.3); pole.position.set(px, py + 3.25, pz);
            const s = detail(signBoard(pm, true)); s.scale.set(3.6, 1.6, 0.3); s.position.set(px, py + 6.8, pz);
            s.rotation.y = Math.atan2(road.r.x2 - road.r.x1, road.r.z2 - road.r.z1) + Math.PI / 2;
          }
        }
      } else if (cars) {
        const n = 2 + (seed % 3);
        for (let k = 0; k < n; k++) {
          const off = (k - (n - 1) / 2) * 3.0 + ((seed >> 4) % 3 - 1) * 0.6;
          if (Math.abs(off) > along + 2) continue;
          const px = fx + nx * 5.5 + ux * off, pz = fz + nz * 5.5 + uz * off;
          if (roadClear(px, pz, 1.5)) park(px, pz, Math.atan2(-nx, -nz) + ((seed >> k) % 2 ? Math.PI : 0) * 0, seed + k * 7);
        }
      }
    }
    // ---- streets in built-up areas: lights, cars at the curb, hydrants
    const x0 = cx * CELL, z0 = cz * CELL;
    for (const r of map.roadsNear(x0 + CELL / 2, z0 + CELL / 2, CELL * 0.75)) {
      if (r.dirt) continue;
      const mx = (r.x1 + r.x2) / 2, mz = (r.z1 + r.z2) / 2;
      if (mx < x0 || mx >= x0 + CELL || mz < z0 || mz >= z0 + CELL || !inTown(mx, mz)) continue;
      // Not along a road that's up on a bridge (or its lines down in the swamp beside one).
      if ([0.05, 0.25, 0.5, 0.75, 0.95].some((t) => { const px = r.x1 + (r.x2 - r.x1) * t, pz = r.z1 + (r.z2 - r.z1) * t; return map.terrain.underDeck?.(px, pz, 10) || map.terrain.besideDeck?.(px, pz, r.name); })) continue;   // (along all of it: these pieces can be long)
      const dx = r.x2 - r.x1, dz = r.z2 - r.z1, len = Math.hypot(dx, dz);
      if (len < 6) continue;
      const ux = dx / len, uz = dz / len, nx = -uz, nz = ux, half = (r.width || 8) / 2, seed = hash(`${Math.round(r.x1)},${Math.round(r.z1)}`);
      // Sidewalks both sides.
      for (const sd of [-1, 1]) {
        const o0 = half + 0.4, cx0 = r.x1 + nx * sd * o0, cz0 = r.z1 + nz * sd * o0;
        drape(walk, ground, [cx0, cz0], [ux, uz], [nx * sd, nz * sd], len, 2.2, 3);
        paved.push([r.x1, r.z1, ux, uz, nx * sd, nz * sd, 0, len, half + 0.4, half + 2.6]);
      }
      for (let t = 6 + (seed % 20), k = 0; t < len - 3; t += 34, k++) {
        const s = k % 2 ? 1 : -1, px = r.x1 + ux * t + nx * s * (half + 1.3), pz = r.z1 + uz * t + nz * s * (half + 1.3);
        if (!solidAt(px, pz) && map.terrain.height(px, pz) > 0.3) lights.push([px, pz, Math.atan2(-nx * s, -nz * s)]);
      }
      if (hydFar(mx, mz)) for (let t = 20 + (seed % 40); t < len - 3; t += 85) {
        const px = r.x1 + ux * t + nx * (half + 2.2), pz = r.z1 + uz * t + nz * (half + 2.2);
        if (!solidAt(px, pz)) hydrants.push([px, pz]);
      }
      if (!r.hw) for (let t = 5, k = 0; t < len - 4; t += 7, k++) {
        if ((seed >> (k % 24)) % 5) continue;   // about one curb space in five taken
        const s = (seed >> (k % 13)) % 2 ? 1 : -1, px = r.x1 + ux * t + nx * s * (half + 1.1), pz = r.z1 + uz * t + nz * s * (half + 1.1);
        park(px, pz, Math.atan2(ux, uz) + (s > 0 ? 0 : Math.PI), seed + k);
      }
    }
    if (lights.length) {
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
      for (const [geo, mat] of [[GEO.pole, MAT.pole], [GEO.arm, MAT.pole], [GEO.lamp, MAT.lamp]]) {
        const im = new THREE.InstancedMesh(geo, mat, lights.length);
        lights.forEach(([x, z, yaw], i) => { q.setFromAxisAngle(up, yaw); im.setMatrixAt(i, m4.compose(new THREE.Vector3(x, ground(x, z), z), q, one)); });
        im.castShadow = geo === GEO.pole; detail(im, mid);
      }
    }
    const campFires = fires.get(`${cx},${cz}`) || [];
    if (lights.length || campFires.length) {
      const pool = { pos: [], uv: [], idx: [] };
      for (const [x, z, yaw] of lights) poolPatch(pool, ground, x + Math.sin(yaw) * 1.7, z + Math.cos(yaw) * 1.7);   // (under the lamp's head, out on its arm)
      for (const [x, z] of campFires) poolPatch(pool, ground, x, z);
      const pg = new THREE.BufferGeometry(); pg.userData.cellOwn = true;
      pg.setAttribute('position', new THREE.Float32BufferAttribute(pool.pos, 3)); pg.setAttribute('uv', new THREE.Float32BufferAttribute(pool.uv, 2)); pg.setIndex(pool.idx);
      const pm = new THREE.Mesh(pg, MAT.pool); pm.renderOrder = -1; pm.onBeforeRender = poolTone; detail(pm, mid);
      const pm2 = new THREE.Mesh(pg, MAT.pool2); pm2.renderOrder = -1; pm2.onBeforeRender = poolTone; detail(pm2, mid);
    }
    for (const h of hyd.get(`${cx},${cz}`) || []) hydrants.push(h);
    if (hydrants.length) {
      const im = new THREE.InstancedMesh(GEO.hydrant, MAT.hydrant, hydrants.length), m4 = new THREE.Matrix4();
      hydrants.forEach(([x, z], i) => im.setMatrixAt(i, m4.makeTranslation(x, ground(x, z), z))); detail(im, mid);
    }
    for (const [d, mat] of [[lot, PAVE.lot], [walk, PAVE.walk]]) { const m = paveMesh(d, mat); if (m) add(m); }
    if (stripes.length) {
      const im = new THREE.InstancedMesh(GEO.box, PAVE.line, stripes.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
      stripes.forEach(([x, z, yaw], i) => { q.setFromAxisAngle(up, yaw); im.setMatrixAt(i, m4.compose(new THREE.Vector3(x, ground(x, z) + 0.09, z), q, new THREE.Vector3(0.12, 0.02, 5))); });
      detail(im, mid);
    }
    grp.userData.mats = mats;
    grp.userData.paved = paved;
    grp.userData.solids = solids;
    grp.userData.cars = carList;
    grp.userData.details = details;
    scene.add(grp);
    grp.updateMatrixWorld(true); grp.matrixWorldAutoUpdate = false;   // (built once and never moved: its thousands of parts aren't placed again every frame)
    onPaved?.();
    return grp;
  }
  function dispose(grp) {
    scene.remove(grp);
    for (const m of grp.userData.mats) { m.map?.dispose(); m.dispose(); }
    grp.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
      else if (o.isMesh && o.geometry?.userData.cellOwn) o.geometry.dispose();   // the paving made for this cell (shared shapes stay)
      if (o.isMesh && o.material?.userData?.cellOwn) o.material.dispose();
    });
  }
  return {
    /** Build what's near (a cell per call at most) and drop what's far. `direct`: the picture is drawn straight to the screen (no post-processing). */
    update(px, pz, direct = false) {
      poolDirect = direct;
      const ci = Math.floor(px / CELL), cj = Math.floor(pz / CELL), n = Math.ceil((opts.lowPower ? 260 : RANGE) / CELL);   // (phones and TV boxes: past Low's view, no further)
      let built = false;
      for (let r = 0; r <= n && !built; r++) for (let i = ci - r; i <= ci + r && !built; i++) for (let j = cj - r; j <= cj + r && !built; j++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
        const k = `${i},${j}`;
        if (cells.has(k)) continue;
        cells.set(k, buildCell(i, j)); built = true; carsAt = null; pavedNear.clear();
      }
      for (const [k, g] of cells) {
        const [i, j] = k.split(',').map(Number);
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) > n + 1) { dispose(g); cells.delete(k); pavedNear.clear(); }
      }
      // Parked cars only near you (a car a quarter mile off is a few pixels, and each is a draw), and on
      // phones and TV boxes the signs and gas stations too.
      if (!carsAt || Math.hypot(px - carsAt.x, pz - carsAt.z) > 8) {
        carsAt = { x: px, z: pz };
        for (const g of cells.values()) {
          for (const c of g.userData.cars || []) c.visible = Math.hypot(c.position.x - px, c.position.z - pz) < CARS_SEE;
          // (a cell-wide batch: while you're within a cell's width of its middle)
          if (DETAIL_SEE < Infinity) for (const [o, at] of g.userData.details || []) o.visible = at ? Math.hypot(at.x - px, at.z - pz) < DETAIL_SEE + CELL * 0.6 : Math.hypot(o.position.x - px, o.position.z - pz) < DETAIL_SEE;
        }
      }
    },
    /** The abandoned cars near (x, z): solid, so you walk round them, not through. */
    solidsNear(x, z, r) {
      const out = [];
      for (const [i, j] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const g = cells.get(`${Math.floor(x / CELL) + i},${Math.floor(z / CELL) + j}`);
        for (const b of g?.userData.solids || []) if (b.maxX > x - r && b.minX < x + r && b.maxZ > z - r && b.minZ < z + r) out.push(b);
      }
      return out;
    },
    /** Whether (x, z) is paved (a lot or a sidewalk). */
    pavedAt(x, z) {
      // (A lot is kept with the cell its business is in, and can lie well into the next one: the front wall
      // of a big building is a long way from where the business is on the map. So: the paving of the nine
      // cells round the point, gathered once for each cell until the cells change.)
      const ci = Math.floor(x / CELL), cj = Math.floor(z / CELL), k = ci * 100003 + cj;
      let list = pavedNear.get(k);
      if (!list) {
        list = [];
        for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) for (const p of cells.get(`${i},${j}`)?.userData.paved || []) list.push(p);
        pavedNear.set(k, list);
      }
      for (const [cx, cz, ux, uz, nx, nz, a0, a1, b0, b1] of list) {
        const a = (x - cx) * ux + (z - cz) * uz, b = (x - cx) * nx + (z - cz) * nz;
        if (a >= a0 && a <= a1 && b >= b0 && b <= b1) return true;
      }
      return false;
    },
    /**
     * For night: how bright the street lamps and signs glow (0..1), and how dark it is (0 by day, 1 at
     * night). A lamp lit on a rainy afternoon shows as lit, but its light on the ground is lost in the day's.
     */
    setGlow(k, dark = 0) {
      MAT.lamp.emissive.setRGB(0.27 + k * 0.73, 0.23 + k * 0.6, 0.13 + k * 0.35); MAT.lamp.emissiveIntensity = 1 + k * dark * 5;   // (bright enough at night for the bloom to catch)
      for (const g of cells.values()) for (const m of g.userData.mats) m.emissiveIntensity = 0.25 + k * 0.75;
      poolK = dark * Math.sqrt(dark); MAT.pool.visible = poolK > 0.02; MAT.pool2.visible = MAT.pool.visible && poolDirect;   // (by the dark alone: at dusk the pools are already coming up)
    },
  };
}
