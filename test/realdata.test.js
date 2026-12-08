// The real-world map: real ground elevation, the real river course and highways, real buildings you
// can walk into, real road names. Built from the files tools/import_real_world.py writes to data/real/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import WebSocket from 'ws';
import { generateMap, mapChecksum, moveWithCollision, PLAYER_RADIUS } from '../shared/world.js';
import { parseElevation, parseLandcover, DEEP_WATER, BRIDGE_DECK, RELIEF, COVER } from '../shared/terrain.js';
import { floats } from '../shared/boats.js';
import { segDist } from '../shared/geography.js';
import { withCounty } from '../shared/county.js';

const REAL = new URL('../data/real/', import.meta.url);
const rows = (name) => JSON.parse(fs.readFileSync(new URL(name, REAL))).rows;
// The open data with Liberty County's own GIS merged in, as the server and the clients build it.
const real = () => withCounty({ structures: rows('structures.json'), roads: rows('roads.json'), elevation: parseElevation(zlib.gunzipSync(fs.readFileSync(new URL('elevation.bin.gz', REAL)))),
  landcover: parseLandcover(zlib.gunzipSync(fs.readFileSync(new URL('landcover.bin.gz', REAL)))), infrastructure: JSON.parse(fs.readFileSync(new URL('infrastructure.json', REAL), 'utf8')) }, JSON.parse(fs.readFileSync(new URL('county.json', REAL), 'utf8')));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(25); }
  throw new Error('timed out');
}

test('the real-world map: ground, river, bridge, buildings and roads all line up', () => {
  const map = generateMap(1337, 30000, real());
  const T = map.terrain;
  assert.equal(mapChecksum(map), mapChecksum(generateMap(1337, 30000, real())), 'the same data always builds the same world');

  // Real ground: Bristol stands on the bluff side well above the river, Blountstown on the floodplain.
  const elev = (n) => map.towns.find((t) => t.name === n).elev;
  assert.ok(elev('Bristol') > 25 * RELIEF && elev('Blountstown') < 15 * RELIEF && elev('Bristol') > 3 * elev('Blountstown'), `Bristol ${elev('Bristol')}, Blountstown ${elev('Blountstown')}`);

  // Real buildings: thousands, mostly houses, each one enterable and on level ground.
  const built = map.buildings.filter((b) => b.real);
  assert.ok(built.length > 6000, `${built.length} real buildings`);
  const kinds = built.reduce((a, b) => (a[b.type] = (a[b.type] || 0) + 1, a), {});
  assert.ok(kinds.home > 4000 && kinds.barn > 300 && kinds.building > 100 && kinds.civic > 10, JSON.stringify(kinds));
  assert.ok(built.every((b) => b.doors.length >= 1), 'every one has a doorway');
  // Every floor is dead level, and the ground as it's drawn is never above one. (The ground's samples are
  // 8 m apart: close neighbours share a level, each building has the samples under it, and the few too
  // far apart in level to share one stand on a foundation over the lower ground: terrain.js levelPads.)
  const over = [];
  for (const b of built) {
    // All over each piece of its real outline, a hand in from its walls, turned as the building is.
    const ca = Math.cos(b.ang || 0), sa = Math.sin(b.ang || 0), cx = b.cx ?? (b.minX + b.maxX) / 2, cz = b.cz ?? (b.minZ + b.maxZ) / 2;
    let low = 0;
    for (const [x0, z0, x1, z1] of b.rects || [[b.minX - cx, b.minZ - cz, b.maxX - cx, b.maxZ - cz]]) {
      for (let lx = x0 + 0.1; lx <= x1 - 0.1 + 1e-9; lx += (x1 - x0 - 0.2) / Math.ceil((x1 - x0) / 1.5)) for (let lz = z0 + 0.1; lz <= z1 - 0.1 + 1e-9; lz += (z1 - z0 - 0.2) / Math.ceil((z1 - z0) / 1.5)) {
        const x = cx + lx * ca - lz * sa, z = cz + lx * sa + lz * ca, g = T.drawn(x, z) - b.pad;
        if (Math.abs(T.height(x, z) - b.pad) > 0.005) assert.fail(`a ${b.type} at ${cx.toFixed(0)}, ${cz.toFixed(0)}: you stand ${(T.height(x, z) - b.pad).toFixed(2)} m off its floor`);
        if (g > 0.005) assert.fail(`a ${b.type} at ${cx.toFixed(0)}, ${cz.toFixed(0)}: the ground stands ${g.toFixed(2)} m over its floor`);
        low = Math.min(low, g);
      }
    }
    if (low < -0.02) over.push(b);
  }
  // The ones on a foundation over lower ground: a handful, their walls go down to under it, and their
  // doors are where the ground outside is at the floor's level (you walk straight in, and out again).
  assert.ok(over.length > 5 && over.length < 120, `${over.length} of ${built.length} stand over lower ground on one side`);
  for (const b of over) {
    const what = `a ${b.type} at ${b.cx.toFixed(0)}, ${b.cz.toFixed(0)} that stands over lower ground`;
    const walls = map.boxes.filter((q) => q.shell && q.bldg === b.bldg && q.inF && q.inF !== 15), foot = Math.min(...walls.map((q) => q.y0));
    for (const q of walls) if (q.y0 < b.pad) for (const [x, z] of [[q.minX, q.minZ], [q.maxX, q.minZ], [q.minX, q.maxZ], [q.maxX, q.maxZ], [(q.minX + q.maxX) / 2, (q.minZ + q.maxZ) / 2]]) assert.ok(T.drawn(x, z) > foot + 0.1, `${what}: its walls go down into the ground all round`);
    assert.ok(b.foot === undefined || Math.abs(b.foot - foot) < 0.011, `${what}: how far down they go is on its record, for whoever draws its foundation`);
    for (const d of b.doors) {
      for (const o of [0.3, 0.8, 1.4]) assert.ok(Math.abs(T.height(d.x + d.out[0] * o, d.z + d.out[1] * o) - b.pad) < 0.01, `${what}: the ground outside its door is at its floor`);
      const from = { x: d.x + d.out[0] * 2, z: d.z + d.out[1] * 2 };
      const inside = moveWithCollision(from.x, from.z, -d.out[0] * 3.2, -d.out[1] * 3.2, PLAYER_RADIUS, map.grid.near(from.x, from.z, 8), T, T.height(from.x, from.z));
      assert.ok((inside.x - d.x) * d.out[0] + (inside.z - d.z) * d.out[1] < -0.3 && Math.abs(inside.y - b.pad) < 0.01, `${what}: you walk in at its door, onto its floor`);
      const out = moveWithCollision(inside.x, inside.z, d.out[0] * 3.2, d.out[1] * 3.2, PLAYER_RADIUS, map.grid.near(from.x, from.z, 8), T, inside.y);
      assert.ok((out.x - d.x) * d.out[0] + (out.z - d.z) * d.out[1] > 0.8, `${what}: and out again`);
    }
  }
  // Landmarks keep their real names; shops and brands don't get one.
  const names = built.filter((b) => b.name).map((b) => b.name);
  for (const n of ['Liberty County Courthouse', 'Bristol City Hall', 'Calhoun County Public Library']) assert.ok(names.includes(n), n);
  assert.ok(!names.some((n) => /dollar|burger|subway|texaco|piggly|hardware|motel/i.test(n)), 'no brand names');
  // You can walk in through a doorway of the courthouse.
  const court = built.find((b) => b.name === 'Liberty County Courthouse'), d = court.doors[0];
  const start = { x: d.x + d.out[0] * 2, z: d.z + d.out[1] * 2 };
  const end = moveWithCollision(start.x, start.z, -d.out[0] * 5, -d.out[1] * 5, PLAYER_RADIUS, map.grid.near(start.x, start.z, 8), T);
  assert.ok(end.x > court.minX && end.x < court.maxX && end.z > court.minZ && end.z < court.maxZ, 'walked in the door');

  // Real roads carry their real names and route numbers.
  const roadNames = new Set(map.roads.map((r) => r.name).filter(Boolean));
  for (const n of ['SR 20', 'Church Street', 'Pea Ridge Road']) assert.ok(roadNames.has(n) || [...roadNames].some((q) => q.includes(n)), n);
  assert.ok(map.roads.filter((r) => r.name).length > 4000 && map.roads.some((r) => r.dirt), 'named roads and dirt tracks');

  // The Trammell Bridge: SR 20's two spans across the Apalachicola and its swamp, a level above the
  // ground. You walk the whole of each from end to end, up over the channel; boats and people pass under.
  const spans = map.bridges.filter((b) => b.road === 'SR 20' && b.river === 'Apalachicola River');
  assert.equal(spans.length, 2, 'two spans');
  for (const br of spans) {
    assert.ok(br.pts.length * 10 > 2000 && br.name === 'Trammell Bridge', `${br.span}: a long bridge`);
    let p = { x: br.pts[0][0], z: br.pts[0][1], y: T.height(br.pts[0][0], br.pts[0][1]) }, top = 0;
    for (let i = 1; i < br.pts.length; i++) {
      p = moveWithCollision(p.x, p.z, br.pts[i][0] - p.x, br.pts[i][1] - p.z, PLAYER_RADIUS, map.grid.near(p.x, p.z, 4), T, p.y);
      top = Math.max(top, p.y);
    }
    assert.ok(Math.hypot(p.x - br.pts.at(-1)[0], p.z - br.pts.at(-1)[1]) < 2, `${br.span}: walked across`);
    assert.ok(top >= br.crest - 0.5, `${br.span}: up over the channel (${top.toFixed(1)} m)`);
  }
  const br = spans[0];
  assert.ok(T.drawn(br.x, br.z) < DEEP_WATER, 'open water is drawn under the deck');
  assert.ok(floats(T, br.x, br.z), 'boats pass under the bridge');
  // Across the swamp under the trestle, on foot.
  const mid = br.pts[Math.floor(br.pts.length * 0.7)], a0 = br.pts[0], a1 = br.pts.at(-1), L = Math.hypot(a1[0] - a0[0], a1[1] - a0[1]);
  const nx = -(a1[1] - a0[1]) / L, nz = (a1[0] - a0[0]) / L, sx = mid[0] + nx * 50, sz = mid[1] + nz * 50;
  const under = moveWithCollision(sx, sz, -nx * 100, -nz * 100, PLAYER_RADIUS, map.grid.near(mid[0], mid[1], 60), T, T.height(sx, sz));
  assert.ok(Math.hypot(under.x - sx, under.z - sz) > 90 && under.y < mid[2] - 2, 'walked under the deck');
  assert.ok(map.boxes.some((q) => q.type === 'rail'), 'railings');
  // The river is a continuous channel from the top of the map to the bottom.
  for (let i = 0; i < map.river.length - 1; i++) {
    const [x1, z1] = map.river[i], [x2, z2] = map.river[i + 1];
    if (Math.max(Math.abs(x1), Math.abs(z1), Math.abs(x2), Math.abs(z2)) > map.half - 50) continue;
    assert.ok(floats(T, (x1 + x2) / 2, (z1 + z2) / 2), 'navigable');
  }
  // Real lakes and ponds are cut in: Lake Mystic is water.
  const mystic = map.labels.find((l) => l.text === 'Lake Mystic' && l.kind === 'water');
  assert.ok(mystic && T.height(mystic.x, mystic.z) < 0, 'Lake Mystic');

  // Everything the game places still stands on dry ground it can use.
  assert.equal(map.towns.length, 6);
  assert.equal(map.contacts.length, 6);
  for (const c of map.contacts) assert.ok(T.height(c.x, c.z) > 0.5, `${c.name} is on dry ground`);
  for (const dk of map.docks) { assert.ok(floats(T, dk.wx, dk.wz), `${dk.name} mooring floats`); assert.ok(T.height(dk.x, dk.z) > 0.3, `${dk.name} post is dry`); }
  assert.ok(map.docks.length >= 5 && map.camps.length >= 2, 'landings and swamp camps');
  for (const lz of map.landingZones) assert.ok(T.height(lz.x, lz.z) > 0.5, `${lz.name} is dry`);
  // The Authority's compound in each town is small, and the real downtown around it is left standing.
  for (const t of map.towns) assert.ok(t.rect.maxX - t.rect.minX < 200, `${t.name} compound`);
  const bristol = map.towns.find((t) => t.name === 'Bristol');
  assert.ok(built.filter((q) => Math.abs((q.minX + q.maxX) / 2 - bristol.x) < 400 && Math.abs((q.minZ + q.maxZ) / 2 - bristol.z) < 400).length > 60, 'real Bristol stands around the compound');
});

test('the server runs on the real map and hands the same data to clients', async (t) => {
  const port = 27100 + Math.floor(Math.random() * 500);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dzreal-')), 'w.json');
  const proc = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, PORT: port, DATA_FILE: file, BOTS: '0', ALLOW_DEV: '1', REAL_DATA: '1', EVENT_FIRST_MS: '99999999', SUPPLY_EVERY_MS: '99999999' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(() => proc.kill('SIGKILL'));
  const banner = await new Promise((r) => proc.stdout.on('data', (d) => { if (String(d).includes('Deadzone server')) r(String(d)); }));
  assert.match(banner, /\d{4} real buildings, \d{4} real roads/);
  // The elevation file is stored gzipped and arrives as plain bytes.
  const res = await fetch(`http://localhost:${port}/data/real/elevation.bin`);
  assert.equal(res.status, 200);
  const grid = parseElevation(new Uint8Array(await res.arrayBuffer()));
  assert.ok(grid && grid.n === 3001 && grid.step === 10, 'the 10 m lidar grid');
  assert.ok((await (await fetch(`http://localhost:${port}/data/real/roads.json`)).json()).rows.length > 2000);
  // A player joins, builds the same world from the same files, deploys and walks.
  const ws = new WebSocket(`ws://localhost:${port}`);
  const got = [];
  ws.on('message', (raw) => got.push(JSON.parse(raw)));
  await new Promise((r) => ws.on('open', r));
  ws.send(JSON.stringify({ t: 'join', name: 'Surveyor', token: 'ab'.repeat(16) }));
  const welcome = await until(() => got.find((m) => m.t === 'welcome'));
  assert.deepEqual(welcome.real, { county: true, structures: true, roads: true, elevation: true, landcover: true, infrastructure: true });
  const map = generateMap(welcome.seed, welcome.size, real());
  assert.equal(mapChecksum(map), welcome.mapSum, 'client and server build the same world');
  ws.send(JSON.stringify({ t: 'deploy', kind: 'contact', id: 0 }));
  await until(() => got.find((m) => m.t === 'deployed'));
  const at = await until(() => got.filter((m) => m.t === 'correct' && m.force).pop());
  const snap = await until(() => got.find((m) => m.t === 'snap'));
  assert.ok(Array.isArray(snap.boats));
  ws.send(JSON.stringify({ t: 'state', tp: at.tp, x: at.x + 0.5, z: at.z, yaw: 0, pitch: 0 }));
  await sleep(300);
  assert.ok(map.terrain.height(at.x, at.z) > 0.5, 'deployed on dry ground');
  ws.close();
});

test('the real woods are thick, the real farm fields and pasture are open', () => {
  const map = generateMap(1337, 30000, real());
  const T = map.natureTileSize, t = map.terrain;
  const per = { [COVER.woods]: [], [COVER.crops]: [], [COVER.grass]: [] };
  for (let tx = 0; tx < 30000 / T; tx += 3) for (let tz = 0; tz < 30000 / T; tz += 3) {
    const x0 = -15000 + tx * T, z0 = -15000 + tz * T, n = {};
    for (let a = 8; a < T; a += 16) for (let b = 8; b < T; b += 16) { const c = t.cover(x0 + a, z0 + b); n[c] = (n[c] || 0) + 1; }
    const top = Object.entries(n).find(([, v]) => v >= 56);   // seven-eighths one kind of cover
    if (top && per[top[0]]) per[top[0]].push(map.natureTile(tx, tz).length);
  }
  const avg = (l) => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length);
  assert.ok(per[COVER.woods].length > 100 && per[COVER.crops].length > 3 && per[COVER.grass].length > 20, 'the map has woods, fields and pasture');
  assert.ok(avg(per[COVER.woods]) > 120, `woods: ${avg(per[COVER.woods]).toFixed(0)} trees per 128 m square`);
  assert.ok(avg(per[COVER.crops]) < 6, `fields: ${avg(per[COVER.crops]).toFixed(1)} trees`);
  assert.ok(avg(per[COVER.grass]) < 8, `pasture: ${avg(per[COVER.grass]).toFixed(1)} trees`);
});

test('real infrastructure stands where it really is', () => {
  const map = generateMap(1337, 30000, real());
  const count = (t) => map.boxes.filter((b) => b.type === t).length;
  assert.ok(count('beacon') >= 6, `${count('beacon')} cell and radio towers with their lights`);
  assert.ok(count('tank') >= 2, 'water towers and tanks');
  assert.ok(count('equipment') > 20, 'substations');
  assert.ok(count('solar') > 2000, 'the Flowers Creek solar farm');
  const supports = map.powerLines.reduce((a, l) => a + l.length, 0);
  assert.ok(map.powerLines.length > 8 && supports > 400, `${supports} power line supports on ${map.powerLines.length} lines`);
  assert.ok(map.rails.some((r) => /Marianna and Blountstown/.test(r.name || '')) && map.rails.some((r) => /^AN /.test(r.name || '')), 'the M&B and Apalachicola Northern railways');
  // Each town's landing is at its real public boat ramp.
  const landing = (n) => map.docks.find((d) => d.name === n);
  assert.equal(landing('Bristol Landing').real, 'Liberty County Boat Landing-Bristol');
  assert.equal(landing('Blountstown Landing').real, 'Neal Landing');
  assert.equal(landing('Estiffanulga Landing').real, 'Estiffanulga County Park boat ramp');
  assert.ok(landing('Harry Donar Landing'), 'Harry Donar Landing on Beaverdam Creek');
  for (const d of map.docks) assert.ok(floats(map.terrain, d.wx, d.wz), `${d.name} mooring floats`);
  // The Lake Mystic airstrip: clear of trees, with its hangar and plane.
  const strip = map.airstrips[0];
  assert.ok(strip && Math.hypot(strip.x2 - strip.x1, strip.z2 - strip.z1) > 400);
  assert.ok(map.boxes.some((b) => b.type === 'plane') && map.boxes.some((b) => b.type === 'hangar'));
  const T = map.natureTileSize, mx = (strip.x1 + strip.x2) / 2, mz = (strip.z1 + strip.z2) / 2, tx = Math.floor((mx + 15000) / T), tz = Math.floor((mz + 15000) / T);
  for (const tr of map.natureTile(tx, tz)) assert.ok(segDist((tr.minX + tr.maxX) / 2, (tr.minZ + tr.maxZ) / 2, strip.x1, strip.z1, strip.x2, strip.z2).d > strip.width / 2, 'no tree on the runway');
  assert.ok(map.labels.some((l) => l.kind === 'place' && l.text === 'Alum Bluff Overlook'));
  // Churches stay unnamed; of the schools, Hosford School is named (asked for: its building has no name in the data).
  assert.ok(!map.labels.some((l) => /church/i.test(l.text) && l.kind === 'place'), 'churches are not named');
  assert.deepEqual(map.labels.filter((l) => /school/i.test(l.text) && l.kind === 'place').map((l) => l.text), ['Hosford School']);
});
