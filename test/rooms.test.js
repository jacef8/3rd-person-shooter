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
import { newBuf, frameOf, wallRuns } from '../client/geo.js';
import { styleOf, condOf, roomRuns, wallPanel, shopFront, windowsOf, civicRows, signBand, signBoards, ART, ART_AT, ART_FOR, ART_COLS, ART_ROWS, artUV } from '../client/interior.js';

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

test('a shop\'s glass front never runs across a doorway, and is the same glass inside and out', () => {
  let fronts = 0, withDoor = 0;
  for (const r of walkIn.filter((q) => q.type === 'building')) {
    const front = roadFront(r);
    if (!front) continue;
    const f = frameOf(r), sf = shopFront(r, f, front);
    if (!sf) continue;
    fronts++;
    if (sf.doors.length) withDoor++;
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
  assert.ok(fronts > 100 && withDoor > 10, `shop fronts checked: ${fronts}, ${withDoor} with a doorway in the front wall`);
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
