// The inside of a building: what its rooms are finished with and what is in them besides the furniture.
// A building's kind and its condition decide it (a kept house, a worn shop, a derelict barn), and both
// come from the building itself, so a house is the same house for everyone and every time.
//
//   walls    painted board, wood panelling, a wainscot, painted block, bare sheet steel or planks
//   ceilings a painted ceiling with a fan or a lamp, pine boards, open beams, a tile grid with light
//            panels (shops and offices), steel deck on joists (warehouses), a loft's joists (barns)
//   floors   boards, carpet, tile, concrete, packed dirt
//   and      skirting, door and window casings, curtains and blinds, pictures and signs, rugs
//
// All for drawing only (the walls and the furniture are what's solid). No three.js and no page here:
// this runs on the worker that builds the near world as well as on the page (client/chunkgeo.js).
import { hash, pushBox, pushQuad, pushBeam, frameOf, wallRuns } from './geo.js';
import { wearOf, condOf, chimneyAt, facingRun } from '../shared/bldg.js';
export { wearOf, condOf };

export const WALL = 0.3;                                          // how thick a building's walls are (shared/world.js)
export const WIN = { sill: 0.9, h: 1.25, w: 1.0, every: 3.2 };    // a house's windows: sill above the floor, the glass, and how far apart
export const CEIL_TILE = [0.61, 1.22];                            // one panel of a tile ceiling (2 ft by 4 ft)

// ---- colours (as paint: picked by eye; client/chunkgeo.js turns the finished buffers into albedo)
export const ROOM_PAINTS = [[0.9, 0.88, 0.82], [0.86, 0.84, 0.76], [0.8, 0.84, 0.8], [0.78, 0.83, 0.86], [0.88, 0.82, 0.72], [0.84, 0.78, 0.7], [0.9, 0.86, 0.7], [0.82, 0.8, 0.84], [0.74, 0.8, 0.74], [0.9, 0.9, 0.88]];
export const SHOP_PAINTS = [[0.88, 0.87, 0.82], [0.84, 0.84, 0.8], [0.86, 0.82, 0.72], [0.8, 0.84, 0.84]];
export const DADO = [[0.5, 0.6, 0.54], [0.64, 0.54, 0.42], [0.48, 0.56, 0.66], [0.66, 0.4, 0.34], [0.58, 0.58, 0.6]];   // the darker band round the foot of a shop's or an office's walls
export const PANEL = [[0.5, 0.36, 0.24], [0.42, 0.3, 0.2], [0.58, 0.44, 0.3]];                                          // wood panelling
export const CARPETS = [[0.46, 0.4, 0.34], [0.36, 0.4, 0.44], [0.44, 0.34, 0.3], [0.38, 0.42, 0.36], [0.52, 0.48, 0.42]];
export const BOARD_FLOORS = [[0.58, 0.44, 0.3], [0.5, 0.36, 0.24], [0.64, 0.52, 0.38], [0.44, 0.33, 0.24]];
export const TILE_FLOORS = [[0.84, 0.83, 0.78], [0.78, 0.76, 0.68], [0.7, 0.74, 0.72], [0.8, 0.72, 0.6]];
export const RUGS = [[[0.5, 0.16, 0.14], [0.78, 0.7, 0.52]], [[0.16, 0.24, 0.36], [0.7, 0.68, 0.6]], [[0.3, 0.36, 0.26], [0.74, 0.66, 0.46]], [[0.4, 0.3, 0.22], [0.66, 0.56, 0.4]], [[0.34, 0.2, 0.3], [0.72, 0.64, 0.6]]];   // [border, field]
export const CURTAINS = [[0.72, 0.68, 0.56], [0.5, 0.24, 0.2], [0.3, 0.4, 0.5], [0.42, 0.5, 0.36], [0.82, 0.8, 0.74], [0.62, 0.46, 0.3]];
export const PLY = [0.6, 0.47, 0.3];
const TRIM = [0.93, 0.92, 0.88], BLIND = [0.86, 0.85, 0.8], STEEL = [0.36, 0.37, 0.39], OXIDE = [0.42, 0.2, 0.15], GALV = [0.66, 0.68, 0.7];
const BEAM = [0.48, 0.36, 0.25], DARK = [0.1, 0.1, 0.11], WHITE = [0.9, 0.9, 0.88], LAMP = [1, 0.96, 0.86], TUBE = [0.98, 1, 1], VOID = [0.045, 0.045, 0.05], STAIN = [0.84, 0.74, 0.56];

// ---- pictures and signs: one sheet of them (painted on the page, client/roomtex.js), 8 across by 4 down.
// Each: its name, how wide and high it hangs (metres), and its frame's colour (none: it is cut out of the
// sheet by its own outline, like a clock or spray paint).
export const ART_COLS = 8, ART_ROWS = 5;
const WOODF = [0.36, 0.25, 0.15], BLACKF = [0.1, 0.1, 0.1], GOLDF = [0.62, 0.5, 0.24], WHITEF = [0.88, 0.87, 0.83], METALF = [0.5, 0.52, 0.54];
export const ART = [
  ['river', 0.9, 0.6, WOODF], ['pines', 0.6, 0.8, WOODF], ['swamp', 0.9, 0.6, GOLDF], ['gulf', 0.8, 0.55, WHITEF],
  ['bass', 0.8, 0.5, WOODF], ['buck', 0.55, 0.7, BLACKF], ['flowers', 0.5, 0.65, GOLDF], ['family', 0.6, 0.45, BLACKF],
  ['heron', 0.5, 0.7, WHITEF], ['sampler', 0.5, 0.4, WOODF], ['clock', 0.36, 0.36, null], ['calendar', 0.34, 0.5, null],
  ['mirror', 0.5, 0.75, GOLDF], ['quilt', 0.7, 0.7, WOODF], ['bait', 0.9, 0.45, null], ['drinks', 0.9, 0.45, null],
  ['ice', 0.6, 0.6, null], ['ammo', 0.9, 0.4, null], ['prices', 0.7, 0.9, BLACKF], ['open', 0.6, 0.35, null],
  ['keepout', 0.6, 0.45, null], ['cork', 1.0, 0.7, WOODF], ['flag', 1.1, 0.6, null], ['map', 0.9, 0.9, BLACKF],
  ['notice', 0.45, 0.6, null], ['roadblock', 0.75, 0.5, METALF], ['portrait', 0.5, 0.65, GOLDF], ['diploma', 0.5, 0.4, BLACKF],
  ['caution', 0.6, 0.45, null], ['extinguisher', 0.3, 0.4, null], ['stillhere', 1.3, 0.8, null], ['searched', 1.0, 1.0, null],
  ['special', 0.9, 0.45, null], ['service', 0.9, 0.45, null], ['walkins', 0.9, 0.4, null], ['hours', 0.5, 0.62, null],
  ['sale', 0.9, 0.45, null], ['atm', 0.6, 0.35, null], ['pawn', 0.9, 0.45, null], ['cash', 0.6, 0.4, null],
];
export const ART_AT = Object.fromEntries(ART.map((a, i) => [a[0], i]));
/** Where a picture is on the sheet: [u0, v0, u1, v1] (v up). It fills its square as far as its shape lets it. */
export function artUV(i) {
  const [, w, h] = ART[i], col = i % ART_COLS, row = Math.floor(i / ART_COLS), a = w / h, m = 0.04;
  const fw = (a >= 1 ? 1 : a) * (1 - 2 * m), fh = (a >= 1 ? 1 / a : 1) * (1 - 2 * m);
  return [(col + 0.5 - fw / 2) / ART_COLS, 1 - (row + 0.5 + fh / 2) / ART_ROWS, (col + 0.5 + fw / 2) / ART_COLS, 1 - (row + 0.5 - fh / 2) / ART_ROWS];
}
export const ART_FOR = {
  home: ['river', 'pines', 'swamp', 'gulf', 'bass', 'buck', 'flowers', 'family', 'heron', 'sampler', 'mirror', 'quilt', 'clock', 'calendar', 'family', 'river'],
  farmhouse: ['bass', 'buck', 'river', 'pines', 'sampler', 'quilt', 'clock', 'calendar', 'family', 'heron'],
  building: ['bait', 'drinks', 'ice', 'ammo', 'prices', 'cork', 'clock', 'calendar', 'notice', 'bass', 'map', 'open'],
  civic: ['flag', 'map', 'notice', 'portrait', 'diploma', 'cork', 'clock', 'roadblock', 'portrait', 'diploma'],
  warehouse: ['caution', 'notice', 'calendar', 'caution', 'cork'],
  barn: ['keepout', 'calendar', 'buck'],
};

/**
 * What a business deals in, from how the county's list files it and what it is called
 * (data/real/businesses.json): what it sticks up in its glass and on its walls goes by this, so that a
 * sandwich shop is not selling live bait. 'other' where there is no telling. (Whole words of the listing,
 * the first trade that has one: a retirement home is no tyre shop.)
 */
const TRADES = [
  ['fuel', /_(gas|fueling|fuel|convenience|truck_stop)_/],
  ['food', /_(restaurant|sandwich|pizza|pizzeria|coffee|bakery|ice_cream|shaved_ice|food|bar|grill|cafe|diner|deli|bbq|barbecue|kitchen|donuts?)_/],
  ['clinic', /_(clinic|doctors?|dental|dentistry|dentist|medical|medicine|health|hospital|pharmacy|veterinarian|chiropractic|psychology|counseling|practice|rehabilitation|outpatient)_/],
  ['office', /_(insurance|bank|credit_union|real_estate|realty|tax|financial|mortgage|lender|attorney|law|trusts|money_transfer|agency|consulting|engineering|software|office|title)_/],
  ['outfit', /_(hunting|fishing|sporting|shooting|hardware|lumber|building_supply|farm_equipment|feed|pawn|guns?|tackle|outfitters)_/],
  ['auto', /_(auto|automotive|tires?|car_rental|truck_rental|mechanic|towing|collision|muffler)_/],
  ['salon', /_(salon|barber|spa|nails?|tanning|skin_care|beauty|groomer|hair)_/],
  ['grocer', /_(grocery|supermarket|liquor|butcher|meat|farmers_market|smoke|bottled_water|produce)_/],
  ['retail', /_(store|shop|shopping|boutique|flea_market|florist|flowers|antiques?|second_hand|mall|thrift|gifts)_/],
];
export function tradeOf(cat = '', name = '') {
  for (const words of [cat, name]) {
    const w = `_${String(words).toLowerCase().replace(/[^a-z]+/g, '_')}_`;
    for (const [trade, re] of TRADES) if (re.test(w)) return trade;
  }
  return 'other';
}
// What each trade puts up: `glass`, in its front windows; `wall`, on the walls inside (with the clock, the
// calendar and the notices any shop has).
const TRADE_ART = {
  fuel: { glass: ['drinks', 'ice', 'bait', 'atm', 'prices'], wall: ['drinks', 'ice', 'bait', 'atm', 'prices', 'bass'] },
  food: { glass: ['special', 'drinks', 'hours'], wall: ['special', 'drinks', 'bass', 'river'] },
  clinic: { glass: ['hours', 'walkins'], wall: ['hours', 'diploma', 'flowers', 'heron'] },
  office: { glass: ['hours'], wall: ['hours', 'diploma', 'river', 'pines'] },
  outfit: { glass: ['bait', 'ammo', 'ice', 'prices'], wall: ['bait', 'ammo', 'prices', 'bass', 'buck'] },
  auto: { glass: ['service', 'hours'], wall: ['service', 'caution', 'prices'] },
  salon: { glass: ['walkins', 'hours'], wall: ['walkins', 'mirror', 'flowers', 'diploma'] },
  grocer: { glass: ['drinks', 'ice', 'sale', 'prices'], wall: ['drinks', 'ice', 'sale', 'prices'] },
  retail: { glass: ['sale', 'hours'], wall: ['sale', 'hours'] },
  pawn: { glass: ['pawn', 'ammo', 'cash'], wall: ['pawn', 'prices', 'buck', 'bass'] },   // (a trader's own shop: client/worldview.js. No card of hours: Lamar's is a real shop, and its hours are its own)
  other: { glass: ['hours'], wall: ['hours'] },
};
const ANY_SHOP = ['cork', 'clock', 'calendar', 'notice', 'map', 'open', 'cash'];
/**
 * What a shop (`r`: its record; `r.trades`: what the businesses in it deal in, by the county's list)
 * puts up in its glass and on its walls. A shop nobody has a name for is a country store: bait, ice,
 * cold drinks and shells.
 */
export function shopArt(r) {
  const trades = (r.trades || []).filter((t) => TRADE_ART[t]);
  if (!trades.length) return { glass: ['bait', 'drinks', 'ice', 'ammo', 'prices'], wall: ART_FOR.building };
  const uniq = (a) => [...new Set(a)];
  return { glass: uniq(trades.flatMap((t) => TRADE_ART[t].glass)), wall: uniq(trades.flatMap((t) => TRADE_ART[t].wall)).concat(ANY_SHOP) };
}

const bits = (s, k) => ((s >>> k) & 255) / 255;
/**
 * What a building is like inside and out, from the building itself (`r`: a building record, or one of
 * its wall boxes: `look` or `bldg`, `type`, and `name` or `nm` if it has a name).
 *   wear 0..1 and cond: 0 kept, 1 worn, 2 derelict (a named place, one somebody runs, is kept up)
 *   wall, ceil, floor: its rooms' finishes;  trim, ceilColor, lit (are its lamps on)
 */
export function styleOf(r) {
  const s = hash(((r.look ?? r.bldg ?? 1) | 0) * 31 + 17), s2 = hash(s ^ 0x5bd1e995), t = r.type;
  const wear = wearOf(r), cond = wear < 0.45 ? 0 : wear < 0.8 ? 1 : 2;
  const dull = [1, 0.92, 0.8][cond];
  const tone = (c) => [c[0] * dull, c[1] * dull * (cond ? 0.985 : 1), c[2] * dull * (cond ? 0.95 : 1)];   // grubbier, and yellowed, with neglect
  const st = { seed: s, seed2: s2, type: t, wear, cond, tone, lit: cond < 2, trim: tone(TRIM), ceilColor: tone([0.9, 0.9, 0.88]) };
  if (t === 'home' || t === 'farmhouse') {
    const paint = tone(ROOM_PAINTS[s2 % ROOM_PAINTS.length]), wood = tone(PANEL[(s2 >>> 4) % PANEL.length]);
    const k = bits(s, 8) + (t === 'farmhouse' ? 0.25 : 0), c = bits(s, 16), fl = bits(s2, 8);
    st.wall = k < 0.6 ? { kind: 'paint', color: paint } : k < 0.8 ? { kind: 'panel', color: wood } : { kind: 'paint', color: paint, dado: { kind: 'panel', color: wood, h: 0.95 } };
    st.ceil = c < 0.5 ? 'flat' : c < 0.75 ? 'boards' : 'beams';
    st.floor = fl < 0.5 ? { kind: 'boards', color: BOARD_FLOORS[(s2 >>> 16) % BOARD_FLOORS.length] } : fl < 0.8 ? { kind: 'carpet', color: tone(CARPETS[(s2 >>> 16) % CARPETS.length]) } : { kind: 'vct', color: tone([0.86, 0.8, 0.66]) };
    if (st.wall.kind === 'panel') st.trim = wood.map((x) => x * 0.8);
    st.wood = wood;
  } else if (t === 'civic') {
    st.wall = { kind: 'paint', color: tone(SHOP_PAINTS[s2 % SHOP_PAINTS.length]), dado: { kind: 'paint', color: tone(DADO[(s2 >>> 4) % DADO.length]), h: 1.05 } };
    st.ceil = 'tile';
    st.floor = bits(s2, 8) < 0.6 ? { kind: 'vct', color: tone(TILE_FLOORS[(s2 >>> 16) % TILE_FLOORS.length]) } : { kind: 'carpet', color: tone([0.3, 0.36, 0.44]) };
  } else if (t === 'warehouse') {
    st.wall = { kind: 'metal', color: tone([0.82, 0.82, 0.8]) };
    st.ceil = 'deck';
    st.floor = { kind: 'concrete', color: tone([0.76, 0.75, 0.72]) };
    st.steel = (s2 >>> 4) % 3 === 0 ? OXIDE : STEEL;
  } else if (t === 'barn') {
    st.wall = { kind: 'planks', color: tone([0.5, 0.4, 0.3]) };
    st.ceil = 'loft';
    st.floor = bits(s2, 8) < 0.7 ? { kind: 'dirt', color: [0.56, 0.47, 0.35] } : { kind: 'boards', color: BOARD_FLOORS[3] };
  } else {   // a shop, an office: anything else you walk into
    const paint = tone(SHOP_PAINTS[s2 % SHOP_PAINTS.length]), k = bits(s, 8), fl = bits(s2, 8);
    const dado = { kind: k < 0.4 ? 'block' : 'paint', color: tone(DADO[(s2 >>> 4) % DADO.length]), h: 1.0 };
    st.wall = k < 0.4 ? { kind: 'block', color: paint, dado } : k < 0.8 ? { kind: 'paint', color: paint, dado } : { kind: 'brick', color: [0.62, 0.36, 0.28] };
    st.ceil = bits(s, 16) < 0.85 ? 'tile' : 'open';
    st.floor = fl < 0.55 ? { kind: 'vct', color: tone(TILE_FLOORS[(s2 >>> 16) % TILE_FLOORS.length]) } : fl < 0.8 ? { kind: 'concrete', color: tone([0.76, 0.75, 0.72]) } : { kind: 'boards', color: BOARD_FLOORS[(s2 >>> 16) % BOARD_FLOORS.length] };
  }
  return st;
}
const BOARDS = 2.4;   // boards: metres to one turn of their texture (the plank photo, laid twice across that: nine boards to 1.2 m)
// (metal: the inside of a steel building is its liner sheet, pale and matt: the `liner` buffer, the same
// ribbed sheet as outside with paint on it. Drawn as the outside is, bare metal that shows the sky, a
// room it cannot see left it near black.)
const FINISH = { paint: ['plain', 0], panel: ['boards', BOARDS], block: ['block', 4], brick: ['brick', 4], metal: ['liner', 4], planks: ['planks', 4] };
/** How the side of a wall that looks into a room is drawn (for geo.js pushBox `o.faces`). `B`: the chunk's buffers; `fy`: the floor. */
export function wallFinish(B, st, fy) {
  const [buf, tile] = FINISH[st.wall.kind], d = st.wall.dado;
  const out = { buf: B[buf], color: st.wall.color, tile };
  if (d) { const [db, dt] = FINISH[d.kind]; out.band = { y: fy + d.h, color: d.color, buf: B[db], tile: dt }; }
  return out;
}
/** A room's ceiling: what the underside of the box over it is drawn with ([buffer, colour, tile], for geo.js pushBox `under`). */
export function ceilingFinish(B, st) {
  switch (st.ceil) {
    case 'tile': return [B.ceiltile, [0.97, 0.97, 0.96].map((c) => c * [1, 0.97, 0.9][st.cond]), [CEIL_TILE[0] * 2, CEIL_TILE[1] * 2]];
    case 'boards': return [B.boards, st.tone([0.86, 0.74, 0.56]), BOARDS];
    case 'loft': return [B.boards, [0.66, 0.54, 0.4], BOARDS];
    case 'deck': return [B.liner, st.tone([0.8, 0.81, 0.81]), 2];
    case 'open': return [B.plain, [0.1, 0.1, 0.11]];
    default: return [B.plain, st.ceilColor];
  }
}
/** A room's floor: the top of its slab ({ buf, color, tile }). */
export function floorFinish(B, st) {
  const f = st.floor;
  if (f.kind === 'boards') return { buf: B.boards, color: f.color, tile: BOARDS };
  if (f.kind === 'vct') return { buf: B.vct, color: f.color, tile: 1.22 };
  if (f.kind === 'concrete') return { buf: B.concrete, color: f.color, tile: 4 };
  return { buf: B.plain, color: f.color, tile: 0 };
}

/**
 * The walls of a building's rooms as they are from inside, in its own frame: each the inner face of an
 * outside wall (or a side of the wall across a big room). `along`: the axis it runs on, from `a` to `b`;
 * `at`: where its face is on the other axis; `n`: which way along that axis is into the room.
 */
export function roomRuns(r, f) {
  const out = [];
  for (const q of wallRuns(f.rects)) out.push({ along: q.nz ? 'x' : 'z', at: q.at - (q.nx || q.nz) * WALL, n: -(q.nx || q.nz), a: q.a + WALL, b: q.b - WALL, outer: q });
  if (r.part && f.rects.length === 1) {
    const [ax, mid, g0, g1] = r.part, [x0, z0, x1, z1] = f.rects[0], a0 = (ax ? z0 : x0) + WALL, a1 = (ax ? z1 : x1) - WALL;
    for (const n of [-1, 1]) for (const [a, b] of [[a0, g0], [g1, a1]]) if (b - a > 0.2) out.push({ along: ax ? 'z' : 'x', at: mid + n * WALL / 2, n, a, b, part: 1 });
  }
  return out.filter((q) => q.b - q.a > 0.3);
}
/** The rooms themselves, as rectangles of clear floor in the building's frame. */
export function roomsOf(r, f) {
  const out = [];
  for (const [x0, z0, x1, z1] of f.rects) {
    if (x1 - x0 < 2.4 || z1 - z0 < 2.4) continue;
    if (r.part && f.rects.length === 1) {
      const [ax, mid] = r.part;
      if (ax) out.push([x0 + WALL, z0 + WALL, mid - WALL / 2, z1 - WALL], [mid + WALL / 2, z0 + WALL, x1 - WALL, z1 - WALL]);
      else out.push([x0 + WALL, z0 + WALL, x1 - WALL, mid - WALL / 2], [x0 + WALL, mid + WALL / 2, x1 - WALL, z1 - WALL]);
    } else out.push([x0 + WALL, z0 + WALL, x1 - WALL, z1 - WALL]);
  }
  return out;
}
/** A box against a room's wall: `w` along it, `d` deep, centred `u` along the wall and `out` into the room from its face. */
export function onWall(f, buf, run, u, out, y0, h, w, d, c, noBottom = false) {
  const lx = run.along === 'x' ? u : run.at + run.n * out, lz = run.along === 'x' ? run.at + run.n * out : u;
  f.box(buf, lx, lz, run.along === 'x' ? w / 2 : d / 2, run.along === 'x' ? d / 2 : w / 2, y0, h, c, noBottom);
}
/**
 * A flat panel hung on a room's wall, facing the room: `w` by `h`, its middle `u` along the wall and `yc`
 * up, `out` from the wall's face. `uv`: [u0, v0, u1, v1] of its picture, the right way round for whoever
 * looks at it. `tilt`: hung crooked by this much (radians).
 */
export function wallPanel(f, buf, run, u, out, yc, w, h, color, uv = null, tilt = 0) {
  const dir = (run.along === 'x' ? run.n < 0 : run.n > 0) ? -1 : 1;   // which way along the wall is the viewer's right
  const ct = Math.cos(tilt), sn = Math.sin(tilt);
  const P = (sx, sy) => {
    const du = (sx * w / 2) * ct - (sy * h / 2) * sn, dy = (sx * w / 2) * sn + (sy * h / 2) * ct, uu = u + du * dir;
    const lx = run.along === 'x' ? uu : run.at + run.n * out, lz = run.along === 'x' ? run.at + run.n * out : uu, [wx, wz] = f.W(lx, lz);
    return [wx, yc + dy, wz];
  };
  pushQuad(buf, [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)], color, uv && [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]]);
}
// Six pleats replace the six faces of a box. Splay the hem slightly and
// shade the valleys so the folds stay legible even in the shade.
function curtain(f, buf, run, center, top, width, drop, color) {
  const alongX = run.along === 'x', dir = (alongX ? run.n < 0 : run.n > 0) ? -1 : 1;
  const dark = color.map(c => c * 0.73);
  const edge = (i, bottom) => {
    const u = center + dir * (i / 6 - 0.5) * (width + (bottom ? 0.05 : 0));
    const at = run.at + run.n * (0.08 + (i % 2 ? 0.035 : 0) + (bottom ? 0.045 : 0));
    const [x, z] = alongX ? f.W(u, at) : f.W(at, u);
    return [x, bottom ? top - drop : top, z];
  };
  let a = edge(0, true), b = edge(0, false);
  for (let i = 1; i <= 6; i++) {
    const c = edge(i, true), d = edge(i, false);
    pushQuad(buf, [a, c, d, b], color, null, i % 2 ? [dark, color, color, dark] : [color, dark, dark, color]);
    a = c; b = d;
  }
}

/** A pane of glass seen from indoors: the sky in the top of it, the green of outdoors lower down. Sized and placed as wallPanel. */
const SKY_PANE = [1, 1, 1], LAND_PANE = [0.62, 0.68, 0.56];
function glassPane(f, B, run, u, out, yc, w, h) {
  const base = B.skyglass.col.length;
  wallPanel(f, B.skyglass, run, u, out, yc, w, h, SKY_PANE);
  for (let i = 0; i < 6; i++) B.skyglass.col[base + i] = LAND_PANE[i % 3];   // (its first two corners are the bottom ones)
}
/** A flat panel lying level, facing down (`down`) or up: a light panel in a ceiling, a rug's pattern. In the building's frame. */
function levelPanel(f, buf, x0, z0, x1, z1, y, color, down, uv = null) {
  const a = f.W(x0, z0), b = f.W(x1, z0), c = f.W(x1, z1), d = f.W(x0, z1);
  const p = down ? [[a[0], y, a[1]], [b[0], y, b[1]], [c[0], y, c[1]], [d[0], y, d[1]]] : [[a[0], y, a[1]], [d[0], y, d[1]], [c[0], y, c[1]], [b[0], y, b[1]]];
  pushQuad(buf, p, color, uv && (down ? [[uv[0], uv[1]], [uv[2], uv[1]], [uv[2], uv[3]], [uv[0], uv[3]]] : [[uv[0], uv[1]], [uv[0], uv[3]], [uv[2], uv[3]], [uv[2], uv[1]]]));
}

/**
 * A house's chimney, if it has one (two houses in nine): a brick stack up the outside of a gable end of
 * its biggest piece, in the middle of the wall (under the ridge), and a fireplace behind it indoors.
 * { run, u, w, d, top }: the wall it stands against (one of `runs`), how far along it, how wide and deep
 * it is, and where its top is. Null without one. The same from outside and from in.
 */
export const chimneyOf = (r, f, runs) => chimneyAt(r, f.rects, (r.doors || []).map((d) => f.L(d.x, d.z)), runs);   // (the rule itself: shared/bldg.js, where the map reads it too)
/**
 * A public building's rows of windows from the ground up ([{ y, h }]): tall ones on the ground floor, as a
 * hall or a courthouse has, and a second row over them where there is wall enough left under the eave
 * (or under the cap of a flat roof) for one.
 */
export function civicRows(r) {
  const fy = r.pad ?? (r.floor ?? 0) + 0.05, ceil = r.ceil ?? r.top - 0.3;
  const rows = [{ y: fy + WIN.sill, h: Math.max(WIN.h, Math.min(2.0, ceil - 0.3 - fy - WIN.sill)) }];
  const y1 = ceil + 0.55, top1 = r.roof ? r.top - 0.35 : r.top - 0.8;
  if (top1 - y1 >= 0.8) rows.push({ y: y1, h: Math.min(WIN.h, top1 - y1) });
  return rows;
}
/**
 * Where a public building carries its name: a band of bare wall along its front (the wall its first door
 * is in), over the heads of the ground-floor windows and under the sills of the row above (or under the
 * eave, or the cap of a flat roof), so that no board is hung across a window.
 * { run, u, y, h, a, b }: the wall, where the doorway is along it, the bottom of the band, how tall it
 * is, and how far along the wall it runs. Null where the building has no such wall, or no room on it.
 */
export function signBand(r, f, runs) {
  if (r.type !== 'civic' || !r.doors?.length) return null;
  const [dx, dz] = f.L(r.doors[0].x, r.doors[0].z);
  const run = runs.find((q) => (q.nz ? Math.abs(dz - q.at) < 0.5 && dx > q.a && dx < q.b : Math.abs(dx - q.at) < 0.5 && dz > q.a && dz < q.b));
  if (!run || run.len < 4.4) return null;
  const rows = civicRows(r), y = rows[0].y + rows[0].h + 0.2;                               // (clear of the stone round the windows below)
  const top = rows.length > 1 ? rows[1].y - 0.26 : r.roof ? r.top - 0.12 : r.top - 0.56;   // (and of the sill above, the eave, or the roof's cap)
  if (top - y < 0.5) return null;
  const h = Math.min(top - y, 0.95);
  return { run, u: run.nz ? dx : dz, y: y + (top - y - h) / 2, h, a: run.a + 0.5, b: run.b - 0.5 };
}
/**
 * The boards in that band, one for each name the building goes by (`names`, in the order they hang):
 * [{ u, w }], where each is along the wall and how wide. Side by side, together centred over the doorway
 * as nearly as the wall allows; each as long as its name needs at that height, and all of them narrowed
 * alike on a wall too short for them.
 */
export function signBoards(band, names) {
  const GAP = 0.6, gaps = GAP * (names.length - 1), avail = band.b - band.a;
  let ws = names.map((n) => Math.max(2.4, Math.min(12, band.h * (0.4 * n.length + 0.8))));
  const sum = ws.reduce((t, w) => t + w, 0);
  if (sum + gaps > avail) ws = ws.map((w) => w * Math.max(0.1, avail - gaps) / sum);
  const total = ws.reduce((t, w) => t + w, 0) + gaps, mid = Math.max(band.a + total / 2, Math.min(band.b - total / 2, band.u));
  let at = mid - total / 2;
  return ws.map((w) => { const u = at + w / 2; at += w + GAP; return { u, w }; });
}
/**
 * Where a house's windows are (and a public building's), the same seen from outside and from in: along
 * each outside wall every few metres, clear of the doors, the corners, a chimney and the ladder up to a
 * flat roof, on each storey.
 * [{ run, u, y, h, f, k, board }]: the wall, how far along it, the bottom of the glass and how tall it is,
 * which storey, a number of its own, and whether it has been boarded over (a derelict house: two in
 * five; a worn one, the odd window).
 */
export function windowsOf(r, f, runs) {
  const floor = r.floor ?? 0, fy = r.pad ?? floor + 0.05, wallTop = r.top - (r.roof ? 0 : 0.3);
  const doors = (r.doors || []).map((d) => f.L(d.x, d.z)), storeys = Math.max(1, Math.round((wallTop - floor) / 3.2)), out = [];
  const cond = condOf(r), seed = hash(((r.look ?? r.bldg ?? 1) | 0) * 131 + 7), ch = chimneyOf(r, f, runs);
  const rows = r.type === 'civic' ? civicRows(r) : null, lad = r.ladder || null;
  for (const run of runs) {
    const onThis = doors.filter(([lx, lz]) => (run.nz ? Math.abs(lz - run.at) < 0.5 && lx > run.a && lx < run.b : Math.abs(lx - run.at) < 0.5 && lz > run.a && lz < run.b)).map(([lx, lz]) => (run.nz ? lx : lz));
    const n = Math.floor((run.len - 1.4) / WIN.every);
    for (let k = 0; k < n; k++) {
      const u = run.a + (run.len - (n - 1) * WIN.every) / 2 + k * WIN.every;
      if (onThis.some((du) => Math.abs(du - u) < 1.9)) continue;
      if (ch && ch.run === run && Math.abs(ch.u - u) < 1.75) continue;   // (the chimney stands there)
      if (lad && Math.abs((run.nz ? lad[1] : lad[0]) - run.at) < 0.6 && Math.abs((run.nz ? lad[0] : lad[1]) - u) < 1.0) continue;   // (and there, the ladder to the roof)
      for (let s = 0; s < (rows ? rows.length : storeys); s++) {
        const y = rows ? rows[s].y : fy + WIN.sill + s * 3.2, h = rows ? rows[s].h : WIN.h;
        if (!rows && y + h > wallTop - 0.3) break;
        const k = hash(seed + Math.round(u * 10) * 13 + Math.round(run.at * 10) * 7 + (run.nx * 3 + run.nz) * 101 + s * 977);
        out.push({ run, u, y, h, f: s, k, board: cond === 2 ? k % 5 < 2 : cond === 1 ? k % 16 === 0 : false });
      }
    }
  }
  return out;
}
/**
 * The wall of a shop that faces the road (`toward`: a point on it), where its glass front goes: the
 * piece and side that look out on it. Null if none does. Distances along the wall are from its middle
 * (wx, wz), along (ux, uz); (nx, nz) is the way out. `panes`: the middle of each pane of glass, `pw`
 * wide, from `y0` up `gh` (a pane that a real doorway opens through is left out); `doors`: the real
 * doorways in this wall ({ u, top }). The same from outside and from in.
 */
export function shopFront(r, f, toward) {
  const [lx, lz] = f.L(toward.x, toward.z);
  // An outside wall (never the seam where two pieces of the building meet: there is no wall there), four
  // metres of it or more, with the road out in front: the longest that faces the road squarely. (The
  // map puts the shop's door in the same wall, by the same rule: shared/bldg.js facingRun.)
  const q = facingRun(wallRuns(f.rects), lx, lz);
  if (!q) return null;
  const qm = (q.a + q.b) / 2, best = { nx: q.nx, nz: q.nz, wx: q.nx ? q.at : qm, wz: q.nz ? q.at : qm, len: q.len, ux: q.nz, uz: -q.nx };
  const floor = r.floor ?? 0, real = r.pad !== undefined, front = Math.min(best.len - 1.2, Math.max(4, best.len * 0.7));
  // The glass stands on a bulkhead, knee high above the floor inside (a real building's floor is a step or two above the ground).
  const y0 = real ? r.pad + 0.45 : floor + 0.5, gh = Math.min(real ? 2.0 : 2.3, r.top - y0 - 0.7);
  if (gh < 1.6) return null;
  const n = Math.max(2, Math.round(front / 2.1)), pw = front / n;
  const doors = (r.doors || []).map((d) => [f.L(d.x, d.z), d.top]).filter(([[dx, dz]]) => Math.abs((dx - best.wx) * best.nx + (dz - best.wz) * best.nz) < 0.5)
    .map(([[dx, dz], top]) => ({ u: (dx - best.wx) * best.ux + (dz - best.wz) * best.uz, top: top ?? floor + 2.42 })).filter((d) => Math.abs(d.u) < best.len / 2 + 0.1);
  // (`boards`: which panes are boarded over, pane by pane: most of a derelict shop's, the odd one of a worn shop's)
  const panes = [], boards = [], cond = condOf(r), seed = hash(((r.look ?? r.bldg ?? 1) | 0) * 151 + 3);
  for (let i = 0; i < n; i++) {
    const u = -front / 2 + pw * (i + 0.5);
    if (doors.some((d) => Math.abs(d.u - u) < pw / 2 + 0.95)) continue;
    const k = hash(seed + i * 37);
    panes.push(u); boards.push(cond === 2 ? k % 5 < 3 : cond === 1 ? k % 9 === 0 : false);
  }
  return { ...best, front, n, pw, y0, gh, floor, doors, panes, boards, cond };
}

/**
 * Where a building carries the names of the businesses in it: the bands of bare wall on its sides that
 * look out on the road (`toward`: a point on it), the one that faces it most squarely first; a shop with
 * a glass front has the wall that is in first of all (the wall its own `front` picks), and a public
 * building only its own (signBand). Each is over the heads of the doors and the ground-floor windows
 * (over a shop's glass and its awning), under the windows of the floor above, the eave, or the top of a
 * flat roof's parapet; and leaves out what else is on that wall: a house's porch roof and its chimney,
 * the ladder up to a flat roof.
 * [{ run, y0, y1, most, hang, spans, out, u, score, glass }]: the wall; how high the band is, from y0
 * up to y1; how tall a board this kind of place hangs, at the most; where in the band it hangs ('low':
 * just over the awning, 'mid', 'high': up under the eave); the stretches of the wall one may hang on
 * ([[from, to], …] along it); how far a board's back stands off the wall (a flat roof's parapet is proud
 * of it); where a lone name is centred; how squarely the wall faces the road; whether it is a shop's
 * glass front. None where no wall has room.
 */
export function nameBands(r, f, runs, toward = null) {
  if (r.type === 'civic') { const b = signBand(r, f, runs); return b ? [{ ...b, y0: b.y, y1: b.y + b.h, most: b.h, hang: 'mid', spans: [[b.a, b.b]], out: 0.09, score: 0, glass: false }] : []; }
  const floor = r.floor ?? 0, fy = r.pad ?? floor + 0.05, flat = !r.roof, wallTop = r.top - (flat ? 0.3 : 0), t = r.type, homey = t === 'home' || t === 'farmhouse';
  const doors = (r.doors || []).map((d) => [...f.L(d.x, d.z), d.top ?? fy + 2.42]);
  const onLine = (q, lx, lz) => Math.abs((q.nz ? lz : lx) - q.at) < 0.5, along = (q, lx, lz) => (q.nz ? lx : lz);
  const doorsOn = (q) => doors.filter(([lx, lz]) => onLine(q, lx, lz) && along(q, lx, lz) > q.a && along(q, lx, lz) < q.b).map(([lx, lz, top]) => [along(q, lx, lz), top]);
  // The walls with the road out in front of them, the one that faces it most squarely first (as a shop's
  // front is picked); a shop's glass front before any. With no road to face (or one that runs through the
  // building's own ground): the wall its first door is in, or its longest.
  const sf = t === 'building' && r.front ? shopFront(r, f, r.front) : null, to = r.front || toward, MIN = 3.2;
  let walls = [];
  if (to) {
    const [lx, lz] = f.L(to.x, to.z);
    walls = runs.map((q) => {
      const m = (q.a + q.b) / 2, dx = lx - (q.nx ? q.at : m), dz = lz - (q.nz ? q.at : m), out = dx * q.nx + dz * q.nz, dist = Math.hypot(dx, dz) || 1;
      return { q, out, score: (out / dist) * Math.min(q.len, 14) - dist * 0.02 };
    }).filter((w) => w.out >= 1 && w.q.len >= MIN).sort((a, b) => b.score - a.score);
  }
  let glass = null;
  if (sf) { const c = sf.nz ? sf.wx : sf.wz; glass = runs.find((q) => q.nx === sf.nx && q.nz === sf.nz && Math.abs(q.at - (sf.nz ? sf.wz : sf.wx)) < 0.05 && q.a <= c + 0.5 && q.b >= c - 0.5) || null; }
  if (glass) walls = [walls.find((w) => w.q === glass) || { q: glass, score: 0 }, ...walls.filter((w) => w.q !== glass)];
  if (!walls.length) {
    const q = (doors.length && runs.find((w) => w.len >= MIN && onLine(w, doors[0][0], doors[0][1]) && along(w, doors[0][0], doors[0][1]) > w.a && along(w, doors[0][0], doors[0][1]) < w.b)) || runs.filter((w) => w.len >= MIN).sort((a, b) => b.len - a.len)[0];
    if (q) walls = [{ q, score: 0 }];
  }
  const wins = homey ? windowsOf(r, f, runs) : [], ch = homey ? chimneyOf(r, f, runs) : null, lad = r.ladder || null, bands = [];
  for (const { q: run, score } of walls) {
    let y0, y1, out = 0.04, most = 1.0, hang = 'mid';
    if (run === glass) {
      y0 = floor + 3.3;                                             // (chunkgeo.js pushStorefront: the head of the glass and the awning over it end 3.2 m up)
      const upper = floor + 3.6 + 1.6 < r.top - 0.4;                // (and it has a row of windows on the floor above, from 3.9 m up)
      y1 = upper ? floor + 3.8 : flat ? r.top + 0.55 : r.top - 0.12;
      if (!upper && flat) out = 0.13;                               // (in front of the parapet: 0.1 m proud of the wall, from just under the roof to 0.7 m over it)
      most = 0.9; hang = 'low';
    } else if (homey) {
      const up = wins.filter((w) => w.run === run && w.f > 0);
      y0 = fy + WIN.sill + WIN.h + 0.2;                             // (over the frames of the ground-floor windows)
      y1 = up.length ? Math.min(...up.map((w) => w.y)) - 0.26 : wallTop - 0.32;   // (under the sills above, or the frieze board under the eaves)
      most = 0.6;
    } else {
      y0 = Math.max(fy + 2.42, ...doorsOn(run).map(([, top]) => top)) + 0.3;      // (over a door's frame, and the rail a barn door slides on)
      y1 = t === 'building' && flat ? r.top + 0.55 : wallTop - 0.15;
      if (t === 'building') { most = 0.9; if (flat) out = 0.13; }
      if (t === 'warehouse') hang = 'high';
    }
    if (y1 - y0 < 0.45) continue;
    // Where along it: in from the corners, and not where something stands the height of the band.
    let spans = [[run.a + 0.4, run.b - 0.4]];
    const cut = (a, b) => { spans = spans.flatMap(([p, q]) => (b <= p || a >= q ? [[p, q]] : [[p, a], [b, q]].filter(([c, d]) => d - c > 0.05))); };
    for (const [du, top] of doorsOn(run)) if (top + 0.3 > y0 + 1e-9) cut(du - 1.05, du + 1.05);
    if (homey && doors.length) {
      // (the porch roof over the first door, as chunkgeo.js pushHouseDetail builds it: on the first wall in line with that door)
      const [lx, lz] = doors[0], q = runs.find((w) => onLine(w, lx, lz));
      if (q && q.nx === run.nx && q.nz === run.nz && Math.abs(q.at - run.at) < 0.01) { const pw = Math.min(q.len - 0.4, 4.2), u = along(q, lx, lz); cut(u - pw / 2 - 0.15, u + pw / 2 + 0.15); }
    }
    if (ch && ch.run === run) cut(ch.u - ch.w / 2 - 0.2, ch.u + ch.w / 2 + 0.2);
    if (lad && Math.abs((run.nz ? lad[1] : lad[0]) - run.at) < 0.6) cut((run.nz ? lad[0] : lad[1]) - 0.6, (run.nz ? lad[0] : lad[1]) + 0.6);
    spans = spans.filter(([a, b]) => b - a >= 1.6);
    if (spans.length) bands.push({ run, y0, y1, most, hang, spans, out, u: (run.a + run.b) / 2, score, glass: run === glass });
  }
  return bands;
}
/**
 * The boards along one of those bands, one for each name (`items`: [{ name, u }] in the order they stand
 * along the wall, `u` where each would be centred: over its own part of the building). Each as long as
 * its name needs, as near its own place as the others and the wall allow, never across a stretch the
 * band leaves out; a lone name no longer than four fifths of the stretch it hangs on, if it can be. On a
 * wall too short for them at their full size they are all made smaller alike, `k` tenths of it (down to half).
 * { k, y, h, at }: that, the foot of the boards and how tall they are, and where each is and how wide
 * ([{ u, w }]). Null where even at half size they will not all fit.
 */
export function boardsAlong(band, items) {
  const GAP = 0.6, n = items.length, H = Math.min(band.y1 - band.y0, band.most);
  if (!n) return null;
  const nat = items.map((it) => Math.max(2.4, Math.min(12, H * (0.4 * it.name.length + 0.8))));
  // (a lone name: first with a tenth of the stretch left bare at either end of it, then, if it must, from end to end)
  for (const spans of n === 1 ? [band.spans.map(([a, b]) => [a + (b - a) * 0.1, b - (b - a) * 0.1]), band.spans] : [band.spans]) for (let k = 10; k >= 5; k--) {
    const ws = nat.map((w) => Math.max(1.6, w * k / 10)), h = Math.max(Math.min(H, 0.45), H * k / 10);
    // The furthest back along the wall each can hang (the boards before it packed as far back as they go), and the furthest on.
    const lo = [], hi = new Array(n);
    let si = 0, x = -Infinity;
    for (let i = 0; i < n && si < spans.length; i++) {
      while (si < spans.length && Math.max(x, spans[si][0]) + ws[i] > spans[si][1] + 1e-9) si++;
      if (si < spans.length) { lo.push(Math.max(x, spans[si][0])); x = lo[i] + ws[i] + GAP; }
    }
    if (lo.length < n) continue;
    si = spans.length - 1; x = Infinity;
    for (let i = n - 1; i >= 0; i--) {
      while (Math.min(x, spans[si][1]) - ws[i] < spans[si][0] - 1e-9) si--;
      hi[i] = Math.min(x, spans[si][1]) - ws[i]; x = hi[i] - GAP;
    }
    // Where each would hang if there were only the other boards to make room for: as near its own place
    // as their order allows, a crowd of them spread evenly about the middle of the places they share.
    const off = [], want = [], blocks = [];
    for (let i = 0, c = 0; i < n; i++) { off.push(c); c += ws[i] + GAP; }
    items.forEach((it, i) => {
      blocks.push([it.u - ws[i] / 2 - off[i], 1]);
      while (blocks.length > 1 && blocks[blocks.length - 2][0] / blocks[blocks.length - 2][1] > blocks[blocks.length - 1][0] / blocks[blocks.length - 1][1]) { const b = blocks.pop(); blocks[blocks.length - 1][0] += b[0]; blocks[blocks.length - 1][1] += b[1]; }
    });
    for (const [sum, cnt] of blocks) for (let j = 0; j < cnt; j++) want.push(sum / cnt + off[want.length]);
    // Then on the wall: the nearest place to that which is on a stretch it may hang on, clear of the one before, and leaves the rest their room.
    const at = [];
    let end = -Infinity;
    for (let i = 0; i < n; i++) {
      let best = hi[i];
      for (const [a, b] of spans) {
        const s0 = Math.max(a, lo[i], end + GAP), s1 = Math.min(b - ws[i], hi[i]);
        if (s1 < s0 - 1e-9) continue;
        const s = Math.max(s0, Math.min(s1, want[i]));
        if (Math.abs(s - want[i]) < Math.abs(best - want[i])) best = s;
      }
      at.push({ u: best + ws[i] / 2, w: ws[i] });
      end = best + ws[i];
    }
    const slack = band.y1 - band.y0 - h;
    return { k, h, y: band.hang === 'low' ? band.y0 + Math.min(0.15, slack / 2) : band.hang === 'high' ? band.y1 - h : band.y0 + slack / 2, at };
  }
  return null;
}

/** What stands against a wall and is too tall to hang a picture over: [from, to] along the wall, each. */
function tallAlong(run, furn, over = 0) {
  const out = [];
  for (const [x0, z0, x1, z1, h, kind] of furn) {
    if (over ? !(h > over || kind === 'kitchen') : !(h > 1.15 || kind === 'kitchen' || kind === 'tv' || kind === 'desk')) continue;
    const near = run.along === 'x' ? (run.n > 0 ? z0 - run.at : run.at - z1) : (run.n > 0 ? x0 - run.at : run.at - x1);
    if (near > 0.5 || near < -0.4) continue;
    out.push(run.along === 'x' ? [x0 - 0.2, x1 + 0.2] : [z0 - 0.2, z1 + 0.2]);
  }
  return out;
}
const cut = (spans, a, b) => spans.flatMap(([p, q]) => (b <= p || a >= q ? [[p, q]] : [[p, a], [b, q]].filter(([m, n]) => n - m > 0.25)));

/**
 * Fit out a building's rooms (see the top of this file). `B`: the chunk's buffers; `r`: its record, with
 * `furn` (its furniture as [x0, z0, x1, z1, h, kind] in its own frame) and `front` (a shop's road side).
 */
export function pushRooms(B, r) {
  if (!r.rects || r.pad === undefined || r.ceil === undefined) return;
  const st = styleOf(r), f = frameOf(r), fy = r.pad, cy = r.ceil, room = cy - fy, s = st.seed, t = r.type;
  if (room < 2.2) return;
  const D = B.furn, runs = roomRuns(r, f), rooms = roomsOf(r, f), homey = t === 'home' || t === 'farmhouse', shop = !homey && t !== 'barn' && t !== 'warehouse';
  const doors = (r.doors || []).map((d) => f.L(d.x, d.z));
  const doorsOn = (run) => (run.outer ? doors.filter(([lx, lz]) => (run.along === 'x' ? Math.abs(lz - run.outer.at) < 0.5 && lx > run.outer.a && lx < run.outer.b : Math.abs(lx - run.outer.at) < 0.5 && lz > run.outer.a && lz < run.outer.b)).map(([lx, lz]) => (run.along === 'x' ? lx : lz)) : []);
  const outers = runs.filter((q) => q.outer).map((q) => q.outer);
  const wins = homey || t === 'civic' ? windowsOf(r, f, outers).filter((w) => w.f === 0) : [];
  const front = r.front && shop ? shopFront(r, f, r.front) : null;
  const furn = r.furn || [];
  let n = 0;   // (counts what has been placed: the building's own numbers pick each thing)
  const rnd = () => ((hash(s + (n++) * 7919) >>> 8) & 0xffff) / 65536;   // 0 up to (never) 1

  // ---- ceilings
  for (const [x0, z0, x1, z1] of rooms) {
    const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, alongX = w >= d, span = Math.min(w, d), run = Math.max(w, d);
    // A beam across the room's short way, `u` along its long way; `drop`: its underside below the ceiling.
    const across = (u, wd, dp, c, drop = dp) => (alongX ? f.box(D, u, cz, wd / 2, d / 2, cy - drop, dp, c) : f.box(D, cx, u, w / 2, wd / 2, cy - drop, dp, c));
    const along = (v, wd, dp, c, drop = dp) => (alongX ? f.box(D, cx, v, w / 2, wd / 2, cy - drop, dp, c) : f.box(D, v, cz, wd / 2, d / 2, cy - drop, dp, c));
    const u0 = alongX ? x0 : z0, v0 = alongX ? z0 : x0;
    const lamp = (lx, lz, drop, size, col, on = st.lit) => {   // a lamp hanging `drop` below the ceiling on a cord
      if (drop > 0.08) f.box(D, lx, lz, 0.012, 0.012, cy - drop, drop, DARK);
      f.box(on ? B.glow : D, lx, lz, size / 2, size / 2, cy - drop - size * 0.8, size * 0.8, on ? col : [0.5, 0.5, 0.48]);
    };
    if (st.ceil === 'tile') {
      // The tile grid is the texture (laid from the piece's own corner); what is modelled is what sits
      // in it: light panels in rows, an air grille here and there, and what neglect does to it.
      const [tw, tl] = CEIL_TILE, [px0, pz0] = f.rects.find((q) => x0 >= q[0] - 0.01 && x1 <= q[2] + 0.01 && z0 >= q[1] - 0.01 && z1 <= q[3] + 0.01) || [x0 - WALL, z0 - WALL];
      const i0 = Math.ceil((x0 - px0) / tw), i1 = Math.floor((x1 - px0) / tw) - 1, j0 = Math.ceil((z0 - pz0) / tl), j1 = Math.floor((z1 - pz0) / tl) - 1;
      const tileAt = (i, j, y, buf, c, uv) => levelPanel(f, buf, px0 + i * tw + 0.012, pz0 + j * tl + 0.012, px0 + (i + 1) * tw - 0.012, pz0 + (j + 1) * tl - 0.012, y, c, true, uv);
      let lights = 0;
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const h = hash(s + i * 131 + j * 7), light = ((i % 4) + 4) % 4 === 1 && ((j % 3) + 3) % 3 === 1, grille = !light && ((i % 6) + 6) % 6 === 4 && ((j % 5) + 5) % 5 === 3;
        if (light) {
          const dead = st.cond === 2 || (st.cond === 1 && h % 7 === 0);
          tileAt(i, j, cy - 0.012, dead ? D : B.glow, dead ? [0.62, 0.63, 0.62] : TUBE);
          lights++;
        } else if (grille) {
          levelPanel(f, D, px0 + i * tw + 0.02, pz0 + j * tl + 0.02, px0 + (i + 1) * tw - 0.02, pz0 + j * tl + tw - 0.02, cy - 0.01, [0.78, 0.78, 0.77], true);
          levelPanel(f, D, px0 + i * tw + 0.12, pz0 + j * tl + 0.12, px0 + (i + 1) * tw - 0.12, pz0 + j * tl + tw - 0.12, cy - 0.014, [0.3, 0.3, 0.31], true);
        } else if (st.cond && h % (st.cond === 2 ? 11 : 67) === 0) tileAt(i, j, cy - 0.008, D, VOID);                                        // a tile gone: the dark above
        else if (st.cond && h % (st.cond === 2 ? 7 : 29) === 1) tileAt(i, j, cy - 0.006, B.ceiltile, STAIN, [i / 2, j / 2, (i + 1) / 2, (j + 1) / 2]);   // water-stained
      }
      if (!lights && i1 >= i0 && j1 >= j0) tileAt(Math.round((i0 + i1) / 2), Math.round((j0 + j1) / 2), cy - 0.012, st.lit ? B.glow : D, st.lit ? TUBE : [0.62, 0.63, 0.62]);
    } else if (st.ceil === 'open') {
      // A shop with no ceiling hung: black-painted deck, bar joists, a run of duct and lamps on cords.
      for (let u = u0 + 0.75; u < u0 + run - 0.3; u += 1.5) across(u, 0.07, 0.28, [0.14, 0.14, 0.15]);
      along(v0 + span * 0.3, 0.5, 0.34, GALV, 0.85);
      for (let u = u0 + Math.min(1.8, run / 2); u < u0 + run - 0.8; u += 3.4) lamp(alongX ? u : cx + span * 0.12, alongX ? cz + span * 0.12 : u, 0.9, 0.26, LAMP);
    } else if (st.ceil === 'deck') {
      // Steel deck on purlins, a girder or two under them, and lamps hung high.
      const steel = st.steel || STEEL;
      for (let u = u0 + 1.2; u < u0 + run - 0.4; u += 2.4) across(u, 0.1, 0.24, steel);
      const girders = span > 9 ? [0.3, 0.7] : [0.5];
      for (const g of girders) along(v0 + span * g, 0.16, 0.38, steel, 0.24 + 0.38);
      for (const g of girders) for (let u = u0 + Math.min(3, run / 2); u < u0 + run - 1.5; u += 6) {
        const lx = alongX ? u : v0 + span * g, lz = alongX ? v0 + span * g : u;
        f.box(D, lx, lz, 0.22, 0.22, cy - 0.62 - 0.3, 0.3, [0.2, 0.21, 0.22]);
        levelPanel(f, st.lit ? B.glow : D, lx - 0.17, lz - 0.17, lx + 0.17, lz + 0.17, cy - 0.62 - 0.305, st.lit ? TUBE : [0.55, 0.55, 0.52], true);
      }
      // Clear sheets let into the roof between the purlins, every third bay: the day comes in through
      // them (and nothing at night). Grimed over where nobody has been up to hose them down.
      if (span > 5) for (let k = 1, u = u0 + 1.2 + 2.4; u + 2.4 < u0 + run - 0.6; k++, u += 2.4) {
        if (k % 3 !== 1) continue;
        const a = u + 0.45, b = u + 1.95, m = Math.min(1.4, span * 0.14), sky = st.cond === 2 ? [0.62, 0.6, 0.5] : st.cond ? [0.82, 0.8, 0.7] : [0.94, 0.93, 0.86];
        if (alongX) levelPanel(f, B.skyglass, a, v0 + m, b, v0 + span - m, cy - 0.006, sky, true); else levelPanel(f, B.skyglass, v0 + m, a, v0 + span - m, b, cy - 0.006, sky, true);
      }
    } else if (st.ceil === 'loft') {
      // A barn: the loft's floor on joists, a heavy beam down the middle, one bulb.
      for (let u = u0 + 0.5; u < u0 + run - 0.2; u += 1.0) across(u, 0.09, 0.2, BEAM);
      along(v0 + span / 2, 0.2, 0.26, BEAM.map((c) => c * 0.85), 0.2 + 0.26);
      if (st.cond < 2) lamp(cx, cz + (alongX ? span * 0.2 : 0), 0.75, 0.1, LAMP);
    } else {
      // A house. Beams if it has them; a fan or a lamp in the middle of each room; and what a leaking roof leaves.
      if (st.ceil === 'beams') for (let u = u0 + 0.7; u < u0 + run - 0.4; u += 1.3) across(u, 0.11, 0.15, st.wood ? st.wood.map((c) => c * 0.7) : BEAM);
      const pickF = hash(s + Math.round(cx * 3) * 31 + Math.round(cz * 3)) % 10, low = st.ceil === 'beams' ? 0.16 : 0;
      if (span > 3.4 && pickF < 5 && room - low > 2.6) {
        // A ceiling fan: rod, motor, four blades, a light under it.
        const y = cy - low - 0.3;
        f.box(D, cx, cz, 0.02, 0.02, y, 0.3 + low, DARK);
        f.box(D, cx, cz, 0.1, 0.1, y - 0.14, 0.14, st.cond ? [0.42, 0.36, 0.26] : [0.86, 0.85, 0.8]);
        const blade = st.wood ? st.wood.map((c) => c * 0.9) : [0.5, 0.38, 0.26];
        f.box(D, cx + 0.38, cz, 0.3, 0.065, y - 0.09, 0.015, blade); f.box(D, cx - 0.38, cz, 0.3, 0.065, y - 0.09, 0.015, blade);
        f.box(D, cx, cz + 0.38, 0.065, 0.3, y - 0.09, 0.015, blade); f.box(D, cx, cz - 0.38, 0.065, 0.3, y - 0.09, 0.015, blade);
        f.box(st.lit ? B.glow : D, cx, cz, 0.075, 0.075, y - 0.24, 0.1, st.lit ? LAMP : [0.6, 0.6, 0.56]);
      } else if (pickF < 8 && st.cond < 2) {
        // A flush lamp: a white dish on the ceiling.
        f.box(D, cx, cz, 0.19, 0.19, cy - low - 0.03, 0.03, WHITE);
        f.box(st.lit ? B.glow : D, cx, cz, 0.15, 0.15, cy - low - 0.1, 0.07, st.lit ? LAMP : [0.6, 0.6, 0.56]);
      } else lamp(cx, cz, 0.45 + low, 0.08, LAMP);   // a bare bulb
      if (st.cond && st.ceil !== 'beams') {
        // Water stains: a brown patch or two (and, in a derelict house, a hole to the dark of the roof).
        for (let k = 0; k < st.cond * 2; k++) {
          const px = x0 + 0.6 + rnd() * Math.max(0.1, w - 1.8), pz = z0 + 0.6 + rnd() * Math.max(0.1, d - 1.8), sw = 0.5 + rnd() * 0.9, sd = 0.4 + rnd() * 0.7;
          const c = st.ceil === 'boards' ? [0.3, 0.24, 0.17] : [st.ceilColor[0] * 0.78, st.ceilColor[1] * 0.68, st.ceilColor[2] * 0.5];
          levelPanel(f, D, px, pz, Math.min(x1 - 0.1, px + sw), Math.min(z1 - 0.1, pz + sd), cy - 0.006, c, true);
          levelPanel(f, D, px + sw * 0.25, pz + sd * 0.2, Math.min(x1 - 0.1, px + sw * 0.85), Math.min(z1 - 0.1, pz + sd * 0.8), cy - 0.012, c.map((v) => v * 0.82), true);
          if (st.cond === 2 && k === 0) levelPanel(f, D, px + sw * 0.4, pz + sd * 0.35, Math.min(x1 - 0.1, px + sw * 0.75), Math.min(z1 - 0.1, pz + sd * 0.7), cy - 0.018, VOID, true);
        }
      }
    }
  }

  // ---- along the walls: skirting, the casing round each doorway, a cornice; and a shop's or a barn's own
  const base = homey ? st.trim : shop ? [0.17, 0.17, 0.18] : null;
  for (const run of runs) {
    const ds = doorsOn(run);
    let spans = [[run.a, run.b]];
    for (const du of ds) spans = cut(spans, du - 0.93, du + 0.93);
    if (base) for (const [a, b] of spans) onWall(f, D, run, (a + b) / 2, 0.011, fy, 0.1, b - a, 0.022, base, true);
    if (homey && st.ceil !== 'boards') onWall(f, D, run, (run.a + run.b) / 2, 0.03, cy - 0.07, 0.07, run.b - run.a, 0.06, st.trim);
    if (st.wall.dado && st.wall.dado.kind === 'panel') for (const [a, b] of spans) onWall(f, D, run, (a + b) / 2, 0.02, fy + st.wall.dado.h - 0.02, 0.05, b - a, 0.04, st.trim);   // the rail on top of a wainscot
    for (const du of ds) {
      const top = Math.min(cy - 0.12, fy + 2.42);
      if (homey || shop) {
        for (const k of [-1, 1]) onWall(f, D, run, du + k * 0.87, 0.015, fy, top - fy + 0.1, 0.12, 0.03, st.trim, true);
        onWall(f, D, run, du, 0.015, top, 0.12, 1.86, 0.03, st.trim);
        onWall(f, D, run, du + 1.12, 0.008, fy + 1.12, 0.12, 0.075, 0.016, WHITE);   // the light switch
      }
      if (shop && cy - top > 0.5) {   // the way out, lit
        onWall(f, D, run, du, 0.03, top + 0.2, 0.2, 0.42, 0.06, DARK);
        wallPanel(f, st.lit ? B.glow : D, run, du, 0.065, top + 0.3, 0.36, 0.14, st.lit ? [0.2, 1, 0.42] : [0.2, 0.36, 0.24]);
      }
    }
    if (t === 'warehouse') {   // girts across the sheeting, and a post every few metres
      for (const y of [fy + 1.15, fy + 2.4]) if (y < cy - 0.3) onWall(f, D, run, (run.a + run.b) / 2, 0.035, y, 0.09, run.b - run.a, 0.07, st.steel || STEEL);
      for (let u = run.a + 0.12; u <= run.b; u += Math.max(3, (run.b - run.a - 0.24) / Math.max(1, Math.round((run.b - run.a) / 5)))) if (!ds.some((du) => Math.abs(du - u) < 1.1)) onWall(f, D, run, u, 0.07, fy, cy - fy, 0.14, 0.14, st.steel || STEEL, true);
    } else if (t === 'barn') {   // posts, and a rail along them
      for (let u = run.a + 0.1; u <= run.b; u += Math.max(2.4, (run.b - run.a - 0.2) / Math.max(1, Math.round((run.b - run.a) / 3)))) if (!ds.some((du) => Math.abs(du - u) < 1.1)) onWall(f, D, run, u, 0.06, fy, cy - fy, 0.13, 0.12, BEAM, true);
      for (const [a, b] of spans) onWall(f, D, run, (a + b) / 2, 0.04, fy + 1.25, 0.1, b - a, 0.05, BEAM);
    }
  }

  // ---- a fireplace behind the chimney (chimneyOf), where the house has one and nothing stands in its way:
  // brick round a dark firebox with the last fire's logs in it, a hearth stone, a mantel shelf and what is on it
  const used = new Set();
  let hearth = null;
  const ch = homey ? chimneyOf(r, f, outers) : null, chRun = ch ? runs.find((q) => q.outer === ch.run) : null;
  if (chRun && ch.u > chRun.a + 1.3 && ch.u < chRun.b - 1.3 && room > 2.5) {
    const run = chRun, u = ch.u, deep = 0.8, far = run.at + run.n * deep;
    const hx0 = run.along === 'x' ? u - 1.0 : Math.min(run.at, far), hx1 = run.along === 'x' ? u + 1.0 : Math.max(run.at, far);
    const hz0 = run.along === 'x' ? Math.min(run.at, far) : u - 1.0, hz1 = run.along === 'x' ? Math.max(run.at, far) : u + 1.0;
    if (!furn.some(([x0, z0, x1, z1]) => x0 < hx1 && x1 > hx0 && z0 < hz1 && z1 > hz0)) {
      hearth = { run, u };
      const lx = run.along === 'x' ? u : run.at + run.n * 0.07, lz = run.along === 'x' ? run.at + run.n * 0.07 : u;
      pushBox(B.brick, { ang: f.ang, ca: f.ca, sa: f.sa, cx: f.ox + lx * f.ca - lz * f.sa, cz: f.oz + lx * f.sa + lz * f.ca, hw: run.along === 'x' ? 0.75 : 0.07, hd: run.along === 'x' ? 0.07 : 0.75, y0: fy, h: 1.22 }, st.tone([0.6, 0.34, 0.27]), 4, true);
      onWall(f, D, run, u, 0.146, fy + 0.1, 0.64, 0.76, 0.012, VOID);                           // the firebox
      onWall(f, D, run, u, 0.38, fy, 0.1, 1.7, 0.76, [0.43, 0.43, 0.44], true);                // the hearth stone
      for (const k of [-1, 1]) onWall(f, D, run, u + k * 0.2, 0.3, fy + 0.1, 0.16, 0.035, 0.26, DARK);   // andirons
      for (const [du, dy, c] of [[-0.02, 0.17, [0.2, 0.15, 0.11]], [0.05, 0.25, [0.13, 0.11, 0.1]]]) onWall(f, D, run, u + du, 0.28, fy + dy, 0.09, 0.5, 0.1, c);   // what is left of the logs
      onWall(f, D, run, u, 0.26, fy + 0.1, 0.03, 0.56, 0.26, [0.36, 0.35, 0.34]);               // ash
      onWall(f, D, run, u, 0.14, fy + 1.22, 0.07, 1.84, 0.28, st.wood ? st.wood.map((c) => c * 0.82) : BEAM);   // the mantel
      // On the mantel and over it, where somebody still dusts: candlesticks, and the picture the room is hung round.
      if (st.cond < 2) {
        for (const k of [-1, 1]) { onWall(f, D, run, u + k * 0.66, 0.14, fy + 1.29, 0.2, 0.045, 0.045, [0.66, 0.54, 0.26]); onWall(f, D, run, u + k * 0.66, 0.14, fy + 1.49, 0.12, 0.025, 0.025, [0.9, 0.88, 0.8]); }
        const name = ['mirror', 'river', 'buck', 'swamp', 'clock'][s % 5], i = ART_AT[name], [, aw, ah, frame] = ART[i], yc = fy + 1.29 + 0.2 + ah / 2;
        if (yc + ah / 2 < cy - 0.15) {
          used.add(name);
          if (frame) wallPanel(f, D, run, u, 0.02, yc, aw + 0.07, ah + 0.07, frame);
          wallPanel(f, B.art, run, u, frame ? 0.03 : 0.014, yc, aw, ah, st.tone([1, 1, 1]), artUV(i));
        }
      }
    }
  }

  // ---- the windows from inside: casing, the daylight in the glass, a stool, and curtains or a blind (a public
  // building's: blinds, where it has anything)
  const dress = homey ? s % 10 : 6 + s % 4, cloth = st.tone(CURTAINS[(s >>> 5) % CURTAINS.length]);
  for (const w of wins) {
    const run = runs.find((q) => q.outer === w.run);
    if (!run || w.u < run.a + 0.7 || w.u > run.b - 0.7) continue;
    if (tallAlong(run, furn, 1.35).some(([a, b]) => w.u > a - 0.45 && w.u < b + 0.45)) continue;   // (what stands against the wall there hides it)
    const y = w.y, h = Math.min(w.h, cy - 0.25 - y), wk = hash(s + Math.round(w.u * 10) * 13 + Math.round(run.at * 10));
    if (h < 0.6) continue;
    onWall(f, D, run, w.u, 0.012, y - 0.1, h + 0.2, WIN.w + 0.24, 0.024, st.trim);
    if (w.board) {   // boarded over (outside too: exterior.js): the back of the sheet, dark against the room
      onWall(f, D, run, w.u, 0.02, y, h, WIN.w, 0.012, PLY.map((c) => c * 0.55));
      onWall(f, D, run, w.u, 0.06, y - 0.14, 0.04, WIN.w + 0.3, 0.12, st.trim);
      continue;
    }
    glassPane(f, B, run, w.u, 0.026, y + h / 2, WIN.w, h);
    onWall(f, D, run, w.u, 0.035, y + h / 2 - 0.02, 0.04, WIN.w, 0.02, st.trim);   // the meeting rail
    onWall(f, D, run, w.u, 0.06, y - 0.14, 0.04, WIN.w + 0.3, 0.12, st.trim);      // the stool
    if (dress < 6) {   // curtains on a rod
      onWall(f, D, run, w.u, 0.09, y + h + 0.14, 0.025, WIN.w + 0.6, 0.025, DARK);
      const open = st.cond ? 0.24 + (wk % 3) * 0.05 : 0.3, drop = y + h + 0.13 - Math.max(fy + 0.12, y - 0.35);
      for (const k of [-1, 1]) curtain(f, D, run, w.u + k * (WIN.w / 2 + 0.3 - (open + 0.14) / 2), y + h + 0.13, open + 0.14, drop, cloth);
    } else if (dress < 9) {   // a blind, let down part of the way
      const let_ = st.cond ? 0.35 + (wk % 5) * 0.14 : 0.45 + (wk % 3) * 0.1, bh = Math.min(h, h * let_);
      onWall(f, D, run, w.u, 0.045, y + h - bh, bh, WIN.w + 0.02, 0.018, st.tone(BLIND));
      onWall(f, D, run, w.u, 0.05, y + h - bh - 0.03, 0.035, WIN.w + 0.03, 0.03, st.tone(BLIND).map((c) => c * 0.9));
    }
  }
  // ---- a shop's glass front from inside: the same panes as outside (shopFront), with the day in them
  let frontRun = null, frontSpan = null;
  if (front) {
    const { nx, nz, wx, wz, pw, front: fw, gh } = front, along = nz ? 'x' : 'z', c0 = nz ? wx : wz, sgn = nz ? nz : -nx;
    frontRun = runs.find((q) => q.outer && q.outer.nx === nx && q.outer.nz === nz && Math.abs(q.outer.at - (nz ? wz : wx)) < 0.05 && q.a <= c0 + 0.5 && q.b >= c0 - 0.5) || null;
    if (frontRun) {
      const run = frontRun, y0 = front.y0, top = Math.min(front.y0 + gh, cy - 0.15), FR = [0.14, 0.13, 0.12];
      frontSpan = [c0 - fw / 2 - 0.2, c0 + fw / 2 + 0.2];
      front.panes.forEach((pu, pi) => {
        const u = c0 + sgn * pu;
        if (u - pw / 2 < run.a || u + pw / 2 > run.b) return;
        if (front.boards[pi]) onWall(f, D, run, u, 0.02, y0, top - y0, pw - 0.12, 0.012, PLY.map((c) => c * 0.55));
        else glassPane(f, B, run, u, 0.02, (y0 + top) / 2, pw - 0.12, top - y0);
        for (const k of [-1, 1]) onWall(f, D, run, u + k * (pw / 2 - 0.03), 0.03, y0 - 0.05, top - y0 + 0.1, 0.07, 0.06, FR, true);
        onWall(f, D, run, u, 0.03, top, 0.08, pw, 0.06, FR);
        onWall(f, D, run, u, 0.05, y0 - 0.08, 0.05, pw, 0.1, FR);   // the ledge along the foot of the glass
      });
    }
  }

  // ---- pictures and signs on the free stretches of wall
  const pool = t === 'building' ? shopArt(r).wall : ART_FOR[t] || ART_FOR.building, chance = [0.75, 0.5, 0.3][st.cond];
  for (const run of runs) {
    let spans = [[run.a + 0.4, run.b - 0.4]];
    for (const du of doorsOn(run)) spans = cut(spans, du - 1.3, du + 1.3);
    for (const w of wins) if (runs.find((q) => q.outer === w.run) === run) spans = cut(spans, w.u - 1.0, w.u + 1.0);
    if (run === frontRun && frontSpan) spans = cut(spans, frontSpan[0], frontSpan[1]);
    if (hearth && run === hearth.run) spans = cut(spans, hearth.u - 1.25, hearth.u + 1.25);
    for (const [a, b] of tallAlong(run, furn)) spans = cut(spans, a, b);
    for (const [a, b] of spans) {
      const slots = Math.max(1, Math.floor((b - a) / 3.2));
      for (let k = 0; k < slots; k++) {
        if (rnd() > chance) continue;
        let name = pool[Math.floor(rnd() * pool.length)];
        if (used.has(name)) name = pool[(pool.indexOf(name) + 1 + used.size) % pool.length];
        if (used.has(name)) continue;
        const i = ART_AT[name], [, aw, ah, frame] = ART[i], wide = (b - a) / slots;
        if (aw + 0.3 > wide) continue;
        used.add(name);
        const u = a + wide * (k + 0.5) + (rnd() - 0.5) * Math.min(0.6, wide - aw - 0.3), yc = fy + (name === 'clock' ? 1.95 : 1.55) + (rnd() - 0.5) * 0.1;
        if (yc + ah / 2 > cy - 0.15) continue;
        const tilt = st.cond && rnd() < 0.5 ? (rnd() - 0.5) * (st.cond === 2 ? 0.3 : 0.1) : 0;
        if (frame) { wallPanel(f, D, run, u, 0.02, yc, aw + 0.07, ah + 0.07, frame, null, tilt); wallPanel(f, B.art, run, u, 0.03, yc, aw, ah, st.tone([1, 1, 1]), artUV(i), tilt); }
        else wallPanel(f, B.art, run, u, 0.014, yc, aw, ah, st.tone([1, 1, 1]), artUV(i), tilt);
      }
      // Spray paint, where nobody has lived for a while.
      if (st.cond === 2 && b - a > 2.2 && rnd() < 0.35) { const i = ART_AT.stillhere; wallPanel(f, B.art, run, (a + b) / 2, 0.008, fy + 1.3, ART[i][1], ART[i][2], [0.9, 0.9, 0.9], artUV(i)); }
    }
    if (shop && run.outer && rnd() < 0.5 && run.b - run.a > 3) {   // a fire extinguisher by the wall, under its sign
      const u = run.a + 0.6 + rnd() * 0.4;
      if (!doorsOn(run).some((du) => Math.abs(du - u) < 1.4) && !tallAlong(run, furn).some(([a, b]) => u > a - 0.3 && u < b + 0.3) && !(run === frontRun)) {
        onWall(f, D, run, u, 0.07, fy + 0.85, 0.42, 0.13, 0.13, [0.72, 0.1, 0.08]);
        onWall(f, D, run, u, 0.07, fy + 1.27, 0.07, 0.05, 0.05, DARK);
        const i = ART_AT.extinguisher; wallPanel(f, B.art, run, u, 0.008, fy + 1.75, ART[i][1], ART[i][2], [1, 1, 1], artUV(i));
      }
    }
  }

  // ---- on the floor: a rug under the table, a mat inside each door
  for (const [x0, z0, x1, z1, , kind] of furn) {
    if (!homey || kind !== 'table' || st.floor.kind === 'carpet' && s % 3 === 0) continue;
    const [edge, field] = RUGS[(s >>> 9) % RUGS.length].map(st.tone), g = 0.55;
    const inRoom = rooms.find((q) => x0 > q[0] && x1 < q[2] && z0 > q[1] && z1 < q[3]);
    if (!inRoom) continue;
    const rx0 = Math.max(inRoom[0] + 0.15, x0 - g), rz0 = Math.max(inRoom[1] + 0.15, z0 - g), rx1 = Math.min(inRoom[2] - 0.15, x1 + g), rz1 = Math.min(inRoom[3] - 0.15, z1 + g);
    levelPanel(f, D, rx0, rz0, rx1, rz1, fy + 0.05, edge, false);
    levelPanel(f, D, rx0 + 0.14, rz0 + 0.14, rx1 - 0.14, rz1 - 0.14, fy + 0.056, field, false);
    levelPanel(f, D, rx0 + 0.3, rz0 + 0.3, rx1 - 0.3, rz1 - 0.3, fy + 0.062, edge.map((c) => c * 1.15), false);
    levelPanel(f, D, rx0 + 0.36, rz0 + 0.36, rx1 - 0.36, rz1 - 0.36, fy + 0.068, field, false);
  }
  for (const run of runs) for (const du of doorsOn(run)) {
    const mat = homey ? [0.3, 0.24, 0.18] : [0.16, 0.16, 0.17], dw = homey ? 0.9 : 1.5, dd = homey ? 0.55 : 1.0;
    if (t === 'barn' || t === 'warehouse') continue;
    const lx = run.along === 'x' ? du : run.at + run.n * (0.25 + dd / 2), lz = run.along === 'x' ? run.at + run.n * (0.25 + dd / 2) : du;
    levelPanel(f, D, lx - (run.along === 'x' ? dw : dd) / 2, lz - (run.along === 'x' ? dd : dw) / 2, lx + (run.along === 'x' ? dw : dd) / 2, lz + (run.along === 'x' ? dd : dw) / 2, fy + 0.052, mat, false);
  }
  // What two years of nobody leaves on a floor: leaves blown in, paper, a board or two.
  if (st.cond === 2) for (const [x0, z0, x1, z1] of rooms) {
    const litter = Math.min(14, Math.round((x1 - x0) * (z1 - z0) / 6));
    for (let k = 0; k < litter; k++) {
      const px = x0 + 0.3 + rnd() * (x1 - x0 - 0.9), pz = z0 + 0.3 + rnd() * (z1 - z0 - 0.9), sz = 0.12 + rnd() * 0.5, kind = rnd();
      const c = kind < 0.5 ? [0.3, 0.24, 0.14] : kind < 0.8 ? [0.74, 0.72, 0.66] : [0.42, 0.33, 0.22];
      levelPanel(f, D, px, pz, px + sz, pz + sz * (0.3 + rnd() * 0.8), fy + 0.047 + k * 0.0004, c.map((v) => v * (0.8 + rnd() * 0.3)), false);
    }
  }
}

/**
 * Under the tin roof of a river shack or fish camp (`h`: its footprint and the top of its walls, the
 * ridge along x `rise` above them): rafters, a ridge board, ties across and a lamp. For drawing only.
 */
export function pushShackRoofFrame(B, h, rise, eave) {
  const zm = (h.minZ + h.maxZ) / 2, half = (h.maxZ - h.minZ) / 2 + eave, wood = [0.4, 0.3, 0.2], D = B.furn;
  const at = (z) => h.top + rise * (1 - Math.abs(z - zm) / half) - 0.09;
  for (let x = h.minX + 0.5; x < h.maxX - 0.2; x += 1.2) {
    for (const k of [-1, 1]) pushBeam(D, [x, at(zm + k * (half - eave - 0.05)), zm + k * (half - eave - 0.05)], [x, at(zm) + 0.02, zm], 0.06, 0.14, wood, false);
    if (Math.round((x - h.minX) / 1.2) % 2 === 0) pushBeam(D, [x, h.top + rise * 0.45, zm - half * 0.5], [x, h.top + rise * 0.45, zm + half * 0.5], 0.05, 0.12, wood, false);
  }
  pushBeam(D, [h.minX + 0.3, at(zm) - 0.02, zm], [h.maxX - 0.3, at(zm) - 0.02, zm], 0.05, 0.2, wood);
  for (const z of [h.minZ + 0.42, h.maxZ - 0.42]) pushBeam(D, [h.minX + 0.3, h.top - 0.06, z], [h.maxX - 0.3, h.top - 0.06, z], 0.1, 0.1, wood);   // the plates on top of the walls
  const cx = (h.minX + h.maxX) / 2;
  pushBeam(D, [cx, h.top + rise * 0.45, zm], [cx, h.top + rise * 0.45 - 0.5, zm], 0.02, 0.02, DARK, false);
  pushBox(B.glow, { minX: cx - 0.05, minZ: zm - 0.05, maxX: cx + 0.05, maxZ: zm + 0.05, y0: h.top + rise * 0.45 - 0.62, h: 0.12 }, LAMP, 0);
}
