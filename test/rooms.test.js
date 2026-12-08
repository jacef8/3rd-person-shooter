// The inside of buildings (client/interior.js, drawn by client/chunkgeo.js): a room's walls, ceiling and
// floor are finished by the kind of building it is and the state it is in, and what hangs on its walls
// faces the room. All from the building itself, so a house is the same house for everyone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { generateMap } from '../shared/world.js';
import { parseElevation, parseLandcover } from '../shared/terrain.js';
import { withCounty } from '../shared/county.js';
import { buildChunkBuffers, CHUNK, CHUNK_BUFS, isChunkBox, paint } from '../client/chunkgeo.js';
import { project } from '../shared/geography.js';
import { newBuf, frameOf, wallRuns, roadPoint } from '../client/geo.js';
import { styleOf, condOf, roomRuns, wallPanel, shopFront, windowsOf, chimneyOf, civicRows, signBand, signBoards, nameBands, boardsAlong, WIN, ART, ART_AT, ART_FOR, ART_COLS, ART_ROWS, artUV, tradeOf, shopArt } from '../client/interior.js';
import * as signs from '../client/signs.js';
const { hangNames, shopRoad, signName, postOf, BOARD } = signs;

const REAL = new URL('../data/real/', import.meta.url);
const rows = (name) => JSON.parse(fs.readFileSync(new URL(name, REAL))).rows;
const real = () => withCounty({ structures: rows('structures.json'), roads: rows('roads.json'), elevation: parseElevation(zlib.gunzipSync(fs.readFileSync(new URL('elevation.bin.gz', REAL)))),
  landcover: parseLandcover(zlib.gunzipSync(fs.readFileSync(new URL('landcover.bin.gz', REAL)))), infrastructure: JSON.parse(fs.readFileSync(new URL('infrastructure.json', REAL), 'utf8')) }, JSON.parse(fs.readFileSync(new URL('county.json', REAL), 'utf8')));
const map = generateMap(1337, 30000, real());
const walkIn = map.buildings.filter((r) => r.rects && r.pad !== undefined && r.ceil !== undefined);
const boxesOf = (r) => map.grid.rect(r.minX, r.minZ, r.maxX, r.maxZ, [], true).filter((b) => b.bldg === r.bldg);
/** A building's furniture in its own frame, as the page hands it to the chunk builder (client/worldview.js). */
const furnitureOf = (r) => {
  const ca = Math.cos(r.ang), sa = Math.sin(r.ang);
  return boxesOf(r).filter((q) => q.type === 'furn').map((q) => {
    const wx = q.cx ?? (q.minX + q.maxX) / 2, wz = q.cz ?? (q.minZ + q.maxZ) / 2, hw = q.hw ?? (q.maxX - q.minX) / 2, hd = q.hd ?? (q.maxZ - q.minZ) / 2;
    const dx = wx - r.cx, dz = wz - r.cz, lx = dx * ca + dz * sa, lz = -dx * sa + dz * ca;
    return [lx - hw, lz - hd, lx + hw, lz + hd, q.h, q.furn];
  });
};
/** The point of road a building faces, as the page finds it. */
const roadFront = (r) => {
  const cx = (r.minX + r.maxX) / 2, cz = (r.minZ + r.maxZ) / 2;
  let front = null, nd = 60;
  for (const q of map.roadsNear(cx, cz, 60)) {
    const dx = q.x2 - q.x1, dz = q.z2 - q.z1, l2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((cx - q.x1) * dx + (cz - q.z1) * dz) / l2));
    const px = q.x1 + dx * u, pz = q.z1 + dz * u, d = Math.hypot(px - cx, pz - cz);
    if (d < nd) { nd = d; front = { x: px, z: pz }; }
  }
  return front;
};
const albedo = (c) => c.map((v) => v ** 2.2);
const near = (a, b, eps = 2e-3) => Math.abs(a - b) < eps;
/** Does a buffer hold a corner of this colour (as albedo)? */
const hasColor = (buf, c) => { if (!buf) return false; const w = albedo(c); for (let i = 0; i < buf.col.length; i += 3) if (near(buf.col[i], w[0]) && near(buf.col[i + 1], w[1]) && near(buf.col[i + 2], w[2])) return true; return false; };

test('a picture hangs facing the room, and the right way round for whoever looks at it', () => {
  for (const ang of [0, 0.3, 1.9, -2.4]) {
    const r = { cx: 10, cz: 20, ang, rects: [[-8, -4, 8, 4]], pad: 0, ceil: 3, top: 3.3, floor: -0.6, doors: [], type: 'home', look: 5, part: [1, 0.5, -1, 0.6] };
    const f = frameOf(r), runs = roomRuns(r, f);
    assert.equal(runs.length, 8, 'four outside walls and both sides of the wall across the room, either side of its gap');
    for (const run of runs) {
      const buf = newBuf(true);
      wallPanel(f, buf, run, (run.a + run.b) / 2, 0.02, 1.5, 0.8, 0.6, [1, 1, 1], [0, 0, 1, 1]);
      const n = buf.nor.slice(0, 3), p0 = buf.pos.slice(0, 3), p1 = buf.pos.slice(3, 6), p3 = buf.pos.slice(9, 12);
      const li = run.along === 'x' ? [0, run.n] : [run.n, 0], into = [li[0] * f.ca - li[1] * f.sa, li[0] * f.sa + li[1] * f.ca];
      assert.ok(n[0] * into[0] + n[2] * into[1] > 0.99, 'it faces into the room');
      const right = [n[2], -n[0]];   // the right hand of someone facing the wall
      assert.ok((p1[0] - p0[0]) * right[0] + (p1[2] - p0[2]) * right[1] > 0 && p3[1] > p0[1], 'left to right and bottom to top as its picture is');
      assert.deepEqual([buf.uv[0], buf.uv[1], buf.uv[2], buf.uv[7]], [0, 0, 1, 1]);
    }
  }
});

test('every picture a room can hang is on the sheet, in its own square, in its own shape', () => {
  assert.equal(ART.length, ART_COLS * ART_ROWS);
  assert.equal(new Set(ART.map((a) => a[0])).size, ART.length, 'no name twice');
  ART.forEach(([name, w, h], i) => {
    const [u0, v0, u1, v1] = artUV(i), col = i % ART_COLS, row = Math.floor(i / ART_COLS);
    assert.ok(u0 > col / ART_COLS && u1 < (col + 1) / ART_COLS && v1 < 1 - row / ART_ROWS && v0 > 1 - (row + 1) / ART_ROWS, `${name} keeps inside its square`);
    // (the sheet is ART_COLS squares wide by ART_ROWS high, so a square of it is square)
    assert.ok(near(((u1 - u0) * ART_COLS) / ((v1 - v0) * ART_ROWS), w / h, 1e-6), `${name} is drawn in the shape it hangs in`);
  });
  for (const [type, pool] of Object.entries(ART_FOR)) for (const name of pool) assert.ok(name in ART_AT, `${type} rooms hang "${name}", which is on the sheet`);
});

test('what a shop sticks up in its glass and on its walls fits what it deals in', () => {
  // By the business's kind first, then by its name; by whole words (a retirement home is not a tyre shop).
  const cases = [['sandwich_shop', 'Subway', 'food'], ['gas_station', 'Exxon', 'fuel'], ['convenience_store', 'Express Lane', 'fuel'], ['retirement_home', 'Blountstown Health and Rehab Center', 'clinic'],
    ['courier_and_delivery_service', 'UPS', 'other'], ['auto_insurance', 'Farm Bureau Insurance', 'office'], ['tire_dealer_and_repair', 'City Tire Company Inc.', 'auto'], ['beauty_salon', "Myrlene's Beauty Shop", 'salon'],
    ['bank_or_credit_union', 'Centennial Bank', 'office'], ['pharmacy', 'Buy-Rite Drugs', 'clinic'], ['grocery_store', 'Piggly Wiggly', 'grocer'], ['hardware_store', 'Bristol Ace Hardware', 'outfit'],
    ['fashion_boutique', 'Sassi Frass Boutique LLC', 'retail'], ['rv_park', 'River Landing RV Park', 'other'], ['', 'Knight\'s Kitchen', 'food'], ['', 'Somebody & Sons', 'other']];
  for (const [cat, name, trade] of cases) assert.equal(tradeOf(cat, name), trade, `${name} (${cat})`);
  const trades = [...new Set(cases.map((c) => c[2])), 'pawn'];
  for (const t of trades) {
    const { glass, wall } = shopArt({ trades: [t] });
    assert.ok(glass.length && wall.length, `${t}: something to stick up`);
    for (const name of [...glass, ...wall]) assert.ok(name in ART_AT, `${t} shops put up "${name}", which is on the sheet`);
  }
  // Nobody but a place that sells it advertises bait, and a sandwich shop's glass says nothing of ammunition.
  for (const t of ['food', 'clinic', 'office', 'salon', 'retail', 'auto', 'other']) for (const name of ['bait', 'ammo']) assert.ok(!shopArt({ trades: [t] }).glass.includes(name), `${t}: no ${name}`);
  assert.ok(shopArt({ trades: ['pawn'] }).glass.includes('pawn'), 'the pawn shop says what it is');
  // Two businesses under one roof: both show; a building nobody is known to run keeps the country store's.
  const both = shopArt({ trades: ['food', 'fuel'] });
  assert.ok(both.glass.includes('special') && both.glass.includes('ice'));
  assert.deepEqual(shopArt({}).glass, ['bait', 'drinks', 'ice', 'ammo', 'prices']);
  assert.deepEqual(shopArt({ trades: ['contact'] }).glass, shopArt({}).glass, "a trader's post that is no shop of its own keeps them too");
});

test('a building is finished the same from its record and from any of its walls, and a kept place has its lamps on', () => {
  let named = 0;
  for (const r of walkIn.slice(0, 600)) {
    const st = styleOf(r), wall = boxesOf(r).find((b) => b.shell && b.inF);
    assert.ok(wall, 'a walk-in building has walls that look into its rooms');
    assert.equal(wall.fy, r.pad, 'each says where the floor is');
    const sw = styleOf(wall);
    assert.deepEqual([sw.cond, sw.wall.kind, sw.ceil, sw.floor.kind, sw.wall.color], [st.cond, st.wall.kind, st.ceil, st.floor.kind, st.wall.color]);
    assert.equal(st.lit, st.cond < 2);
    if (r.name) { named++; assert.ok(st.cond < 2, `somebody runs ${r.name}: it is not derelict`); }
  }
  const all = walkIn.map((r) => styleOf(r).cond), share = (c) => all.filter((v) => v === c).length / all.length;
  assert.ok(share(0) > 0.3 && share(1) > 0.2 && share(2) > 0.1 && share(2) < 0.3, `kept, worn and derelict places are all about (${[0, 1, 2].map((c) => share(c).toFixed(2))})`);
});

test('the side of a wall that looks into a room is the room\'s wall, not the outside of the house', () => {
  const house = walkIn.find((r) => r.type === 'home' && styleOf(r).wall.kind === 'paint' && !styleOf(r).wall.dado && paint({ type: 'home', real: 1, look: r.look })[1] === 'siding');
  const st = styleOf(house), wall = boxesOf(house).find((b) => b.shell && b.inF && !b.lid && (b.inF === 1 || b.inF === 2 || b.inF === 4 || b.inF === 8));
  const out = buildChunkBuffers({ boxes: [wall], bldgs: [] });
  assert.ok(hasColor(out.plain, st.wall.color), 'the room side is painted the room\'s colour');
  assert.equal(out.plain.pos.length / 3, 4, 'one face of it');
  assert.equal(out.siding.pos.length / 3, 20, 'the other five are the house\'s siding');
  assert.ok(!hasColor(out.siding, st.wall.color));
  // A wall inside the building (across a big room) is a room's wall on every side.
  const big = walkIn.find((r) => r.part && styleOf(r).wall.kind === 'paint' && !styleOf(r).wall.dado), inner = boxesOf(big).find((b) => b.inF === 15);
  assert.ok(inner, 'a big room has a wall across it');
  const o2 = buildChunkBuffers({ boxes: [inner], bldgs: [] }), [, tex] = paint(inner);
  assert.equal(o2.plain.pos.length / 3 - (tex ? 0 : 8), 16, 'all four sides');
});

test('ceilings are what that kind of building has: tile in a shop, boards on a barn\'s joists, a painted ceiling at home', () => {
  const lidOf = (r) => boxesOf(r).find((b) => b.lid);
  const down = (buf) => { let n = 0; for (let i = 1; i < buf.nor.length; i += 3) if (buf.nor[i] < -0.99) n++; return n; };
  const shop = walkIn.find((r) => r.type === 'building' && styleOf(r).ceil === 'tile'), lid = lidOf(shop);
  const a = buildChunkBuffers({ boxes: [lid], bldgs: [] });
  assert.equal(a.ceiltile.pos.length / 3, 4, 'the underside of a shop\'s ceiling is ceiling tile');
  assert.equal(down(a.ceiltile), 4);
  // Laid from the piece's own corner, a panel 0.61 m by 1.22 m (two by two to the sheet): the lamps and grilles are set in the same grid.
  const w = lid.hw !== undefined ? lid.hw * 2 : lid.maxX - lid.minX, d = lid.hd !== undefined ? lid.hd * 2 : lid.maxZ - lid.minZ;
  const us = [], vs = [];
  for (let i = 0; i < 8; i += 2) { us.push(a.ceiltile.uv[i]); vs.push(a.ceiltile.uv[i + 1]); }
  assert.ok(near(Math.max(...us) - Math.min(...us), w / 1.22, 1e-3) && near(Math.max(...vs) - Math.min(...vs), d / 2.44, 1e-3) && near(Math.min(...us), 0) && near(Math.min(...vs), 0));
  const barn = walkIn.find((r) => r.type === 'barn'), b = buildChunkBuffers({ boxes: [lidOf(barn)], bldgs: [] });
  assert.equal(b.boards.pos.length / 3, 4, 'a barn: the boards of the loft floor');
  const home = walkIn.find((r) => r.type === 'home' && styleOf(r).ceil === 'flat'), c = buildChunkBuffers({ boxes: [lidOf(home)], bldgs: [] });
  assert.ok(hasColor(c.plain, styleOf(home).ceilColor) && !c.boards && !c.ceiltile, 'a painted ceiling');
  const pine = walkIn.find((r) => r.type === 'home' && styleOf(r).ceil === 'boards'), e = buildChunkBuffers({ boxes: [lidOf(pine)], bldgs: [] });
  assert.equal(e.boards.pos.length / 3, 4, 'or pine boards');
});

test('a house\'s windows are the same windows from indoors as from outside', () => {
  let houses = 0, seen = 0, lit = 0;
  for (const r of walkIn.filter((q) => q.type === 'home').slice(0, 120)) {
    const out = buildChunkBuffers({ boxes: [], bldgs: [{ ...r, furn: furnitureOf(r), roof: null }] });
    if (!out.skyglass || !(out.panes || out.litpanes)) continue;
    const panes = [];   // outside: a box of glass each (24 corners), dark or with a lamp on behind it
    for (const g of [out.panes, out.litpanes]) {
      if (!g) continue;
      for (let i = 0; i < g.pos.length; i += 72) { let x = 0, y0 = Infinity, y1 = -Infinity, z = 0; for (let k = 0; k < 72; k += 3) { x += g.pos[i + k] / 24; z += g.pos[i + k + 2] / 24; y0 = Math.min(y0, g.pos[i + k + 1]); y1 = Math.max(y1, g.pos[i + k + 1]); } panes.push([x, y0, y1, z]); }
    }
    if (condOf(r) === 2) assert.ok(!out.litpanes, 'nobody is home in a derelict house: no lit windows');
    else if (out.litpanes) lit++;
    for (let i = 0; i < out.skyglass.pos.length; i += 12) {   // indoors: a flat pane each (4 corners)
      let x = 0, y0 = Infinity, y1 = -Infinity, z = 0;
      for (let k = 0; k < 12; k += 3) { x += out.skyglass.pos[i + k] / 4; z += out.skyglass.pos[i + k + 2] / 4; y0 = Math.min(y0, out.skyglass.pos[i + k + 1]); y1 = Math.max(y1, out.skyglass.pos[i + k + 1]); }
      const twin = panes.find((p) => Math.hypot(p[0] - x, p[3] - z) < 0.45 && near(p[1], y0, 0.01) && p[2] >= y1 - 0.01);
      assert.ok(twin, `the glass seen from indoors at ${x.toFixed(1)}, ${z.toFixed(1)} is a window outside too`);
      assert.ok(y0 - r.pad > 0.85 && y0 - r.pad < 0.95, 'its sill is at table height above the floor');
      seen++;
    }
    assert.ok(out.skyglass.pos.length / 12 <= panes.length, 'no window indoors that the outside lacks');
    houses++;
  }
  assert.ok(houses > 60 && seen > houses * 2, `plenty of houses with windows (${houses}, ${seen} panes)`);
  assert.ok(lit > 8 && lit < houses, `some houses have a light on after dark, not all (${lit} of ${houses})`);
});

test('a public building has windows on every wall: tall ones at ground level, a row above where the wall allows, the same glass indoors as out', () => {
  const civic = walkIn.filter((q) => q.type === 'civic');
  assert.ok(civic.length >= 20, `${civic.length} public buildings`);
  let two = 0, seen = 0, ladders = 0;
  for (const r of civic) {
    const f = frameOf(r), rows = civicRows(r), wins = windowsOf(r, f, wallRuns(f.rects)), what = r.name || 'a public building';
    assert.ok(wins.filter((w) => w.f === 0).length >= 3, `${what} has windows at ground level`);
    assert.ok(rows[0].h > 1.5 && near(rows[0].y - r.pad, 0.9) && rows[0].y + rows[0].h < r.ceil - 0.25, `${what}: tall ones, their sills at table height and their heads under the ceiling`);
    if (rows[1]) {
      two++;
      assert.ok(rows[1].y > r.ceil + 0.4 && rows[1].h >= 0.8 && rows[1].y + rows[1].h <= r.top - (r.roof ? 0.34 : 0.79), `${what}: the row above is in the wall over the ceiling, under the eave or the cap of the roof`);
    }
    for (const w of wins) assert.ok(w.y === rows[w.f].y && w.h === rows[w.f].h, 'every window is in one of its rows');
    if (r.ladder) { ladders++; for (const w of wins) assert.ok(!(Math.abs((w.run.nz ? r.ladder[1] : r.ladder[0]) - w.run.at) < 0.6 && Math.abs((w.run.nz ? r.ladder[0] : r.ladder[1]) - w.u) < 1.0), `${what}: no window behind the ladder up to its roof`); }
    const out = buildChunkBuffers({ boxes: [], bldgs: [{ ...r, furn: furnitureOf(r) }] });
    const panes = [];   // outside: a box of glass each (24 corners), dark or with a lamp on behind it
    for (const g of [out.panes, out.litpanes]) {
      if (!g) continue;
      for (let i = 0; i < g.pos.length; i += 72) { let x = 0, y0 = Infinity, y1 = -Infinity, z = 0; for (let k = 0; k < 72; k += 3) { x += g.pos[i + k] / 24; z += g.pos[i + k + 2] / 24; y0 = Math.min(y0, g.pos[i + k + 1]); y1 = Math.max(y1, g.pos[i + k + 1]); } panes.push([x, y0, y1, z]); }
    }
    assert.equal(panes.length, wins.filter((w) => !w.board).length, `${what}: a pane of glass outside for every window that is not boarded over, and no other glass`);
    if (condOf(r) === 2) assert.ok(!out.litpanes, 'nobody is in a derelict one: no lit windows');
    for (let i = 0; out.skyglass && i < out.skyglass.pos.length; i += 12) {   // indoors: a flat pane each (4 corners)
      let x = 0, y0 = Infinity, y1 = -Infinity, z = 0;
      for (let k = 0; k < 12; k += 3) { x += out.skyglass.pos[i + k] / 4; z += out.skyglass.pos[i + k + 2] / 4; y0 = Math.min(y0, out.skyglass.pos[i + k + 1]); y1 = Math.max(y1, out.skyglass.pos[i + k + 1]); }
      const twin = panes.find((p) => Math.hypot(p[0] - x, p[3] - z) < 0.45 && near(p[1], y0, 0.01) && near(p[2], y1, 0.01));
      assert.ok(twin, `${what}: the glass seen from indoors at ${x.toFixed(1)}, ${z.toFixed(1)} is the same window outside`);
      seen++;
    }
  }
  assert.ok(two >= 12 && two < civic.length, `some are tall enough for two rows, not all (${two} of ${civic.length})`);
  assert.ok(seen > civic.length * 2, `their windows show indoors too (${seen} panes)`);
  assert.ok(ladders >= 2, `the flat-roofed ones have a ladder up (${ladders})`);
});

test('a public building carries its name in the wall its windows leave bare: no board hangs across a window', () => {
  const civic = walkIn.filter((q) => q.type === 'civic');
  let bands = 0, between = 0, centred = 0;
  for (const r of civic) {
    const f = frameOf(r), runs = wallRuns(f.rects), band = signBand(r, f, runs), what = r.name || 'a public building';
    if (!band) continue;
    bands++;
    const [dx, dz] = f.L(r.doors[0].x, r.doors[0].z), rows = civicRows(r);
    assert.ok(band.run.nz ? near(dz, band.run.at, 0.5) && near(dx, band.u, 1e-9) : near(dx, band.run.at, 0.5) && near(dz, band.u, 1e-9), `${what}: on its front, the wall its first door is in`);
    assert.ok(band.h >= 0.5 && band.h <= 0.95, `${what}: a low board, tall enough to read (${band.h.toFixed(2)} m)`);
    // No window of that wall reaches into the band: not its glass, not the stone round it (0.14 under, 0.16 over), not its sill (0.22 under).
    for (const w of windowsOf(r, f, runs)) if (w.run === band.run) assert.ok(w.y + w.h + 0.16 <= band.y + 1e-9 || w.y - 0.22 >= band.y + band.h - 1e-9, `${what}: the band is clear of the window at ${w.u.toFixed(1)}, row ${w.f}`);
    if (rows[1]) between++;
    assert.ok(band.y + band.h <= r.top - (r.roof ? 0.1 : 0.5) + 1e-9, `${what}: under the eave, or the cap of a flat roof`);
    assert.ok(band.a >= band.run.a + 0.5 - 1e-9 && band.b <= band.run.b - 0.5 + 1e-9 && band.b - band.a >= 3.4, `${what}: kept in from the corners of the wall`);
    for (const names of [['Bristol City Hall'], ['Hosford-Telogia Volunteer Fire Department', 'Liberty County Sheriff\'s Department'], ['Clerk of Court', 'Tax Collector', 'Property Appraiser']]) {
      const at = signBoards(band, names);
      assert.equal(at.length, names.length, 'a board for every name');
      at.forEach((p, i) => {
        assert.ok(p.w > 0.3 && p.u - p.w / 2 >= band.a - 1e-6 && p.u + p.w / 2 <= band.b + 1e-6, `${what}: every board is on the wall (${names.length} names)`);
        if (i) assert.ok(p.u - p.w / 2 >= at[i - 1].u + at[i - 1].w / 2 + 0.5, `${what}: two boards never touch`);
      });
      if (names.length === 1 && band.u - at[0].w / 2 >= band.a && band.u + at[0].w / 2 <= band.b) { assert.ok(near(at[0].u, band.u, 1e-6), `${what}: one name hangs over the doorway`); centred++; }
    }
  }
  assert.ok(bands >= 20 && bands <= civic.length, `most public buildings have room for their name (${bands} of ${civic.length})`);
  assert.ok(between >= 8 && between < bands, `on the tall ones it hangs between the two rows of windows (${between} of ${bands})`);
  assert.ok(centred >= bands / 2, `and mostly right over the door (${centred} of ${bands})`);
});

test('any other building carries its names on a wall that faces the road, in the wall its doors, its windows and its glass leave bare', () => {
  const kinds = {};
  let none = 0, glassed = 0, upper = 0;
  const fitted = [0, 0, 0, 0];   // (how many of the buildings had room for each of the four sets of names below)
  for (const r of walkIn) {
    if (r.type === 'civic') continue;
    const f = frameOf(r), runs = wallRuns(f.rects), front = shopRoad(map, r), road = front || roadPoint(map, (r.minX + r.maxX) / 2, (r.minZ + r.maxZ) / 2, 150);
    const rec = front ? { ...r, front } : r, bands = nameBands(rec, f, runs, road), what = `a ${r.type} at ${Math.round(r.cx)}, ${Math.round(r.cz)}`;
    if (!bands.length) { none++; continue; }
    kinds[r.type] = (kinds[r.type] || 0) + 1;
    const homey = r.type === 'home' || r.type === 'farmhouse', flat = !r.roof, floor = r.floor;
    const wins = homey ? windowsOf(r, f, runs) : [], ch = homey ? chimneyOf(r, f, runs) : null, sf = front ? shopFront(rec, f, front) : null;
    const doors = (r.doors || []).map((d) => [...f.L(d.x, d.z), d.top ?? r.pad + 2.42]);
    const along = (q, lx, lz) => (q.nz ? lx : lz), onLine = (q, lx, lz) => Math.abs((q.nz ? lz : lx) - q.at) < 0.5;
    const covers = (b, a0, a1) => b.spans.some(([a, c]) => a < a1 - 1e-9 && c > a0 + 1e-9);   // (a board could hang across that stretch of the wall)
    bands.forEach((b, i) => {
      const q = b.run, m = (q.a + q.b) / 2;
      assert.ok(runs.includes(q) && q.len >= 3.2, `${what}: on one of its own outside walls`);
      assert.ok(bands.findIndex((o) => o.run === q) === i, `${what}: each wall once`);
      // The road is out in front of that wall (unless the building has no road to face: then its door wall, or its longest).
      if (road && !(bands.length === 1 && b.score === 0)) {
        const [lx, lz] = f.L(road.x, road.z);
        assert.ok((lx - (q.nx ? q.at : m)) * q.nx + (lz - (q.nz ? q.at : m)) * q.nz >= 1 - 1e-9, `${what}: the wall looks out on the road`);
      }
      if (i > (bands[0].glass ? 1 : 0)) assert.ok(b.score <= bands[i - 1].score + 1e-9, `${what}: the wall that faces the road most squarely first`);
      assert.ok(!b.glass || i === 0, `${what}: a shop's glass front before any other wall`);
      // How high: over head height, a readable board's worth of it, under the roof line.
      assert.ok(b.y1 - b.y0 >= 0.45 - 1e-9 && b.most >= 0.5 && b.most <= 1, `${what}: room for a board (${(b.y1 - b.y0).toFixed(2)} m of wall)`);
      assert.ok(b.y0 >= r.pad + 2.3, `${what}: over head height (${(b.y0 - r.pad).toFixed(2)} m up)`);
      assert.ok(b.y1 <= (flat ? (r.type === 'building' ? r.top + 0.6 : r.top - 0.4) : r.top - 0.1) + 1e-9, `${what}: under the eave, or the top of a flat roof's parapet`);
      // Where along it: in from the corners, each stretch long enough for a short board, in order.
      b.spans.forEach(([a, c], k) => {
        assert.ok(a >= q.a + 0.4 - 1e-9 && c <= q.b - 0.4 + 1e-9 && c - a >= 1.6 - 1e-9, `${what}: a stretch of the wall, in from its corners`);
        if (k) assert.ok(a > b.spans[k - 1][1], `${what}: the stretches in order along the wall`);
      });
      // Every door in that wall: its frame is under the band, or no board hangs over it.
      for (const [lx, lz, top] of doors) if (onLine(q, lx, lz) && along(q, lx, lz) > q.a && along(q, lx, lz) < q.b) assert.ok(top + 0.16 <= b.y0 + 1e-9 || !covers(b, along(q, lx, lz) - 0.93, along(q, lx, lz) + 0.93), `${what}: clear of the door frame`);
      // A house: over its window frames and under the sills above; never behind the chimney or the porch roof.
      for (const w of wins) if (w.run === q) assert.ok(w.y + w.h + 0.1 <= b.y0 + 1e-9 || w.y - 0.2 >= b.y1 - 1e-9, `${what}: the band is clear of the window at ${w.u.toFixed(1)}, storey ${w.f}`);
      if (homey) assert.ok(b.y1 <= r.top - 0.28 + 1e-9, `${what}: under the frieze board below the eaves`);
      if (ch && ch.run === q) assert.ok(!covers(b, ch.u - ch.w / 2, ch.u + ch.w / 2), `${what}: not across the chimney`);
      if (homey && doors.length && onLine(q, doors[0][0], doors[0][1])) {
        const first = runs.find((o) => onLine(o, doors[0][0], doors[0][1]));
        if (first.nx === q.nx && first.nz === q.nz) { const pw = Math.min(first.len - 0.4, 4.2), u = along(q, doors[0][0], doors[0][1]); assert.ok(!covers(b, u - pw / 2, u + pw / 2), `${what}: not through the porch roof`); }
      }
      if (r.ladder && Math.abs((q.nz ? r.ladder[1] : r.ladder[0]) - q.at) < 0.6) assert.ok(!covers(b, (q.nz ? r.ladder[0] : r.ladder[1]) - 0.4, (q.nz ? r.ladder[0] : r.ladder[1]) + 0.4), `${what}: not across the ladder to the roof`);
      // A shop's glass front: over the head of the glass and the awning; under the windows of the floor above, where it has them.
      if (b.glass) {
        glassed++;
        assert.ok(sf && q.nx === sf.nx && q.nz === sf.nz && near(q.at, sf.nz ? sf.wz : sf.wx, 0.05), `${what}: the wall its glass is in`);
        assert.ok(b.y0 >= sf.y0 + sf.gh + 0.14 - 1e-9 && b.y0 >= floor + 3.2, `${what}: over the glass, its frame and the awning`);
        if (floor + 3.6 + 1.6 < r.top - 0.4) { upper++; assert.ok(b.y1 <= floor + 3.9 - 0.05, `${what}: under the windows of the floor above`); }
        else if (flat) assert.ok(b.out >= 0.12, `${what}: in front of the parapet, which is proud of the wall`);
      }
    });
    // Boards along the first of them: one name, a long one, three places along the building, and a crowd all in one spot.
    const b = bands[0], q = b.run;
    [['Subway'], ['Liberty Hardware & Farm Supply Co.'], ['Nail Spa', 'Bristol Tax & Accounting', 'Dollar General'], ['A', 'B', 'C', 'D', 'E', 'F'].map((c) => `Shop ${c} of Six`)].forEach((names, set) => {
      const spread = names.length === 3, items = names.map((name, k) => ({ name, u: names.length === 1 ? b.u : spread ? q.a + q.len * (k + 0.5) / 3 : b.u }));
      const got = boardsAlong(b, items);
      if (names.length === 1 && names[0] === 'Subway') assert.ok(got, `${what}: a short name always has room`);
      if (!got) return;
      fitted[set]++;
      assert.ok(got.k >= 5 && got.k <= 10 && got.at.length === names.length, `${what}: a board for every name, no smaller than half size`);
      assert.ok(got.h >= Math.min(0.45, b.y1 - b.y0) - 1e-9 && got.h <= b.most + 1e-9 && got.y >= b.y0 - 1e-9 && got.y + got.h <= b.y1 + 1e-9, `${what}: the boards are in the band, tall enough to read`);
      got.at.forEach((p, k) => {
        assert.ok(p.w >= 1.6 - 1e-9 && p.w <= 12 + 1e-9, `${what}: a board ${p.w.toFixed(2)} m long`);
        assert.ok(b.spans.some(([a, c]) => p.u - p.w / 2 >= a - 1e-6 && p.u + p.w / 2 <= c + 1e-6), `${what}: every board on one stretch of bare wall (${names.length} names)`);
        if (k) assert.ok(p.u - p.w / 2 >= got.at[k - 1].u + got.at[k - 1].w / 2 + 0.6 - 1e-6, `${what}: boards side by side, never touching`);
      });
      // (a lone name on a clear wall hangs in the middle of it)
      if (names.length === 1 && b.spans.length === 1 && got.k === 10) assert.ok(near(got.at[0].u, Math.max(b.spans[0][0] + got.at[0].w / 2, Math.min(b.spans[0][1] - got.at[0].w / 2, b.u)), 0.2 * (b.spans[0][1] - b.spans[0][0])), `${what}: a lone name in the middle of its wall`);
    });
  }
  const total = Object.values(kinds).reduce((a, c) => a + c, 0);
  assert.ok(total > 5000 && none < total * 0.02, `nearly every building has a wall for its name (${total}, ${none} without)`);
  for (const k of ['home', 'building', 'barn', 'warehouse']) assert.ok(kinds[k] > 20, `${k}s among them (${kinds[k]})`);
  assert.ok(glassed > 100 && upper > 5 && upper < glassed, `shops carry theirs over the glass (${glassed}), under the upstairs windows where they have them (${upper})`);
  assert.ok(fitted[0] === total && fitted[1] > total * 0.85 && fitted[2] > total * 0.5 && fitted[3] > total * 0.1 && fitted[3] < fitted[2], `and the boards fit: a short name everywhere, a long one nearly so, three on most, six only on a long wall (${fitted.join(', ')} of ${total})`);
});

test('every business in the county has its name on a real wall of its building, or on a post where there is no room', () => {
  const places = [];
  for (const [lat, lon, cat, name] of rows('businesses.json')) { const p = project(lat, lon, map.size); if (Math.abs(p.x) <= map.size / 2 && Math.abs(p.z) <= map.size / 2) places.push({ x: p.x, z: p.z, cat, name }); }
  const hung = hangNames(map, places);
  let boards = 0, posts = 0, away = 0, firsts = 0;
  const byRec = new Map();
  for (const p of places) {
    if (!p.rec) { away++; continue; }
    if (!byRec.has(p.rec)) byRec.set(p.rec, []);
    byRec.get(p.rec).push(p);
    assert.ok(p.bld && p.bld.bldg === p.rec.bldg && !p.bld.shop && p.reach <= 32, `${p.name}: in a building within reach of where it is on the map`);
  }
  for (const [r, list] of byRec) {
    const f = frameOf(r), runs = wallRuns(f.rects), marks = hung.get(r) || [], what = `${r.name || `a ${r.type}`} (${list.map((p) => p.name).join(', ')})`.slice(0, 140);
    const homey = r.type === 'home' || r.type === 'farmhouse', wins = homey || r.type === 'civic' ? windowsOf(r, f, runs) : [];
    const on = list.filter((p) => p.board);
    assert.equal(marks.length, on.length, `${what}: the chunk builder is told of every board`);
    assert.ok(list.every((p) => p.board || p.board === null || p.board === false), `${what}: every name is hung, posted, or one the building already carries`);
    const carried = list.filter((p) => p.board !== false).map((p) => signName(p.name));
    assert.equal(new Set(carried).size, carried.length, `${what}: each name once`);
    firsts += list.filter((p) => p.wall?.first).length;
    assert.ok(list.filter((p) => p.wall?.first).length <= 1, `${what}: what is out front of it is laid out once`);
    list.filter((p) => p.board === null).forEach((p, i, all) => assert.ok(all.some((o) => o.post === i), `${what}: its posts stand in a row, not on one spot`));
    posts += list.filter((p) => p.board === null).length;
    on.forEach((p) => {
      boards++;
      // The board is on a wall of this building: square to it, just proud of it, within its ends.
      const B = p.board, [lx, lz] = f.L(B.x, B.z), nx = B.nx * f.ca + B.nz * f.sa, nz = -B.nx * f.sa + B.nz * f.ca;
      const q = runs.find((o) => near(o.nx, nx, 1e-6) && near(o.nz, nz, 1e-6) && Math.abs((o.nz ? lz : lx) - o.at - (o.nx + o.nz) * (0.04 + BOARD / 2)) < 0.12 && (o.nz ? lx : lz) - B.w / 2 >= o.a + 0.4 - 1e-6 && (o.nz ? lx : lz) + B.w / 2 <= o.b - 0.4 + 1e-6);
      assert.ok(q, `${what}: ${p.name} hangs flat on one of its outside walls, inside the wall's ends`);
      const u = q.nz ? lx : lz, mark = marks.find((m) => runs[m[0]] === q && near(m[1], u - B.w / 2, 0.01) && near(m[2], u + B.w / 2, 0.01) && near(m[3], B.y, 0.01) && near(m[4], B.y + B.h, 0.01));
      assert.ok(mark, `${what}: ${p.name}: the same stretch of wall the chunk builder keeps clear`);
      assert.ok(B.w >= 1.6 - 1e-9 && B.w <= 12 + 1e-9 && B.h >= 0.45 - 1e-9 && B.h <= 1 + 1e-9, `${what}: ${p.name}: a board ${B.w.toFixed(1)} by ${B.h.toFixed(2)} m`);
      assert.ok(B.y >= r.pad + 2.3 && B.y + B.h <= (r.roof ? r.top - 0.1 : r.type === 'building' || r.type === 'civic' ? r.top + 0.6 : r.top - 0.4) + 1e-9, `${what}: ${p.name}: over head height, under the roof line`);
      for (const w of wins) if (w.run === q && u - B.w / 2 < w.u + WIN.w / 2 + 0.12 && u + B.w / 2 > w.u - WIN.w / 2 - 0.12) assert.ok(w.y + w.h + 0.1 <= B.y + 1e-9 || w.y - 0.2 >= B.y + B.h - 1e-9, `${what}: ${p.name}: not across a window`);
      for (const d of r.doors || []) { const [dx, dz] = f.L(d.x, d.z); if (Math.abs((q.nz ? dz : dx) - q.at) < 0.5 && Math.abs((q.nz ? dx : dz) - u) < B.w / 2 + 0.93) assert.ok((d.top ?? r.pad + 2.42) + 0.16 <= B.y + 1e-9, `${what}: ${p.name}: not across a door frame`); }
    });
    marks.forEach((m, i) => { for (let j = 0; j < i; j++) if (marks[j][0] === m[0]) assert.ok(m[1] >= marks[j][2] + 0.5 || m[2] <= marks[j][1] - 0.5, `${what}: two boards never touch`); });
  }
  // The names on posts: each post on the shoulder, never in a road, and clear of anything solid.
  let wanted = 0, stood = 0;
  for (const p of places) {
    if (p.bld ? !(p.rec && p.board === null) : false) continue;
    wanted++;
    const s = postOf(map, p);
    if (!s) continue;
    stood++;
    const n = roadPoint(map, s[0], s[1], 30);
    assert.ok(!n || n.d >= (n.r.width || 8) / 2 + 1.2 - 1e-6, `${p.name}: its post is off the road`);
    assert.ok(!map.grid.near(s[0], s[1], 6).some((b) => b.h > 1 && s[0] > b.minX - 0.8 && s[0] < b.maxX + 0.8 && s[1] > b.minZ - 0.8 && s[1] < b.maxZ + 0.8), `${p.name}: its post is clear of anything solid`);
    assert.ok(Math.hypot(s[0] - p.x, s[1] - p.z) < 70, `${p.name}: its post is near where it is on the map`);
  }
  assert.ok(wanted > 30 && stood >= wanted * 0.9, `the posts have somewhere to stand (${stood} of ${wanted})`);
  assert.ok(boards > 250 && posts <= boards * 0.05, `the names are on the buildings (${boards} boards, ${posts} on posts)`);
  assert.equal(firsts, [...byRec.values()].filter((l) => l.some((p) => p.wall)).length, 'one front to a building');
  assert.ok(away > 20 && away < places.length / 3, `the rest have no building near them: a post by the road (${away})`);
});

test('the page\'s own modules import every sign helper they call (they load in no test, only in the game)', () => {
  const made = Object.keys(signs);
  for (const file of ['towns.js', 'worldview.js']) {
    const src = fs.readFileSync(new URL(`../client/${file}`, import.meta.url), 'utf8');
    const got = (src.match(/import \{([^}]+)\} from '\/signs\.js';/)?.[1] || '').split(',').map((n) => n.trim()).filter(Boolean);
    assert.ok(got.length, `${file} takes its sign helpers from signs.js`);
    for (const n of got) assert.ok(made.includes(n), `${file} imports ${n}: signs.js has it`);
    for (const n of made) {
      const used = new RegExp(`(?<![\\w.$'"/])${n}(?![\\w$'"])`).test(src.replace(/import \{[^}]+\} from '[^']+';/g, '').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, ''));
      const own = new RegExp(`\\b(?:const|let|function)\\s+${n}\\b|[{,]\\s*${n}\\s*[,}=]`).test(src.replace(/import \{[^}]+\} from '[^']+';/g, ''));
      if (used && !own) assert.ok(got.includes(n), `${file} calls ${n}: it imports it`);
    }
  }
});

test('a shop\'s glass front has its way in, never runs across a doorway or behind the roof ladder, and is the same glass inside and out', () => {
  let fronts = 0, withDoor = 0, ladders = 0;
  for (const r of walkIn.filter((q) => q.type === 'building')) {
    const front = roadFront(r);
    if (!front) continue;
    const f = frameOf(r), sf = shopFront(r, f, front);
    if (!sf) continue;
    fronts++;
    if (sf.doors.length) withDoor++;
    // The ladder up to its flat roof goes up the back or a side: the map knows which wall is the front (shared/bldg.js facingRun).
    if (r.ladder) { ladders++; assert.ok(!(Math.abs((r.ladder[0] - sf.wx) * sf.nx + (r.ladder[1] - sf.wz) * sf.nz) < 0.6 && Math.abs((r.ladder[0] - sf.wx) * sf.ux + (r.ladder[1] - sf.wz) * sf.uz) < sf.len / 2 + 0.1), `no ladder up the glass front of the shop at ${r.cx.toFixed(0)}, ${r.cz.toFixed(0)}`); }
    assert.ok(near(sf.y0, r.pad + 0.45), 'the glass stands on a knee-high bulkhead above the floor inside');
    // Behind every pane there is wall (in the map everyone collides with): a doorway there would be open.
    for (const u of sf.panes) {
      const lx = sf.wx + sf.ux * u - sf.nx * 0.15, lz = sf.wz + sf.uz * u - sf.nz * 0.15, [x, z] = f.W(lx, lz), y = sf.y0 + sf.gh / 2;
      const wall = map.grid.near(x, z, 1).some((b) => b.bldg === r.bldg && b.shell && !b.lid && (b.y0 || 0) <= y && (b.y0 || 0) + b.h >= y && (b.cx === undefined
        ? x > b.minX - 0.01 && x < b.maxX + 0.01 && z > b.minZ - 0.01 && z < b.maxZ + 0.01
        : Math.abs((x - b.cx) * b.ca + (z - b.cz) * b.sa) < b.hw + 0.01 && Math.abs(-(x - b.cx) * b.sa + (z - b.cz) * b.ca) < b.hd + 0.01));
      assert.ok(wall, `a pane of the front at ${x.toFixed(1)}, ${z.toFixed(1)} has wall behind it`);
    }
    const out = buildChunkBuffers({ boxes: [], bldgs: [{ ...r, furn: furnitureOf(r), front, roof: null }] });
    assert.ok((out.skyglass ? out.skyglass.pos.length / 12 : 0) <= sf.panes.length, 'indoors shows no more panes than the front has');
  }
  // (A shop's door is in its front wherever one can stand there: all of them, bar the odd one on a slope whose front has no level step.)
  assert.ok(fronts > 100 && withDoor >= fronts * 0.97 && ladders > 100, `shop fronts checked: ${fronts}, ${withDoor} with a doorway in the front wall, ${ladders} with a ladder elsewhere`);
});

test('every building near Bristol fits out clean: no bad numbers in anything drawn', () => {
  const byChunk = new Map();
  for (const r of map.buildings) {
    const cx = Math.floor((r.minX + r.maxX) / 2 / CHUNK), cz = Math.floor((r.minZ + r.maxZ) / 2 / CHUNK);
    if (Math.hypot((cx + 0.5) * CHUNK + 5022, (cz + 0.5) * CHUNK - 734) > 900) continue;
    const k = `${cx},${cz}`;
    if (!byChunk.has(k)) byChunk.set(k, []);
    byChunk.get(k).push(r);
  }
  assert.ok(byChunk.size > 40, 'the town spreads over many chunks');
  const used = new Set();
  for (const [k, list] of byChunk) {
    const [cx, cz] = k.split(',').map(Number), x0 = cx * CHUNK, z0 = cz * CHUNK;
    const boxes = map.grid.rect(x0, z0, x0 + CHUNK, z0 + CHUNK).filter((b) => { const mx = (b.minX + b.maxX) / 2, mz = (b.minZ + b.maxZ) / 2; return mx >= x0 && mx < x0 + CHUNK && mz >= z0 && mz < z0 + CHUNK && isChunkBox(b); });
    const bldgs = list.map((r) => { const q = r.rects && r.pad !== undefined ? { ...r, furn: furnitureOf(r) } : r, front = (q.type === 'building' || q.type === 'civic') && roadFront(q); return front ? { ...q, front } : q; });
    const out = buildChunkBuffers({ boxes, bldgs });
    for (const name of CHUNK_BUFS) {
      const b = out[name];
      if (!b) continue;
      used.add(name);
      for (const a of [b.pos, b.nor, b.col, b.uv].filter(Boolean)) assert.ok(a.every(Number.isFinite), `${name} in chunk ${k}`);
      assert.ok(b.col.every((v) => v >= 0 && v <= 1.0001), `${name} colours in chunk ${k}`);
      assert.equal(b.idx.length % 3, 0);
    }
  }
  for (const name of ['boards', 'ceiltile', 'vct', 'concrete', 'art', 'glow', 'skyglass', 'furn']) assert.ok(used.has(name), `the town uses the ${name} buffer`);
});
