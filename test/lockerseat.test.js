// A claimed building's stash locker stands on clear floor (server/index.js). What a building is furnished
// with comes from the map, so a later version of the game can put a sofa where somebody's locker stands:
// when the world starts, such a locker is moved to the nearest clear floor in the same building.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import WebSocket from 'ws';
import { generateMap, insideBuilding, boxOverlapsBox } from '../shared/world.js';
import { parseElevation, parseLandcover } from '../shared/terrain.js';
import { withCounty } from '../shared/county.js';
import { pieceBox, PIECES } from '../shared/building.js';
import { makeWeapon, xpForLevel } from '../shared/items.js';

const REAL = new URL('../data/real/', import.meta.url);
const rows = (name) => JSON.parse(fs.readFileSync(new URL(name, REAL))).rows;
const map = generateMap(1337, 30000, withCounty({ structures: rows('structures.json'), roads: rows('roads.json'), elevation: parseElevation(zlib.gunzipSync(fs.readFileSync(new URL('elevation.bin.gz', REAL)))),
  landcover: parseLandcover(zlib.gunzipSync(fs.readFileSync(new URL('landcover.bin.gz', REAL)))), infrastructure: JSON.parse(fs.readFileSync(new URL('infrastructure.json', REAL), 'utf8')) }, JSON.parse(fs.readFileSync(new URL('county.json', REAL), 'utf8'))));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000) { const end = Date.now() + ms; for (;;) { const v = fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await sleep(50); } }
const hex = (s) => s.repeat(32 / s.length);

/** What stands on a building's floor, in the way of a locker: its walls, its furniture. */
const inTheWay = (q) => map.grid.rect(q.minX - 1, q.minZ - 1, q.maxX + 1, q.maxZ + 1, []).filter((o) => !o.gone && (o.y0 ?? 0) < q.floor + 2 && (o.y0 ?? 0) + o.h > q.floor + 0.3);
/** Room for a locker at (x, z): inside the walls, off the doorways, in nothing solid (`exact`: by the real shape of what's there, not the area round it). */
const clearAt = (q, x, z, exact) => {
  const lb = pieceBox('locker', x, z, 0);
  return [[lb.minX, lb.minZ], [lb.maxX, lb.minZ], [lb.minX, lb.maxZ], [lb.maxX, lb.maxZ]].every(([cx, cz]) => insideBuilding(q, cx, cz, 0.35)) && !q.doors.some((d) => Math.hypot(d.x - x, d.z - z) < 2.6)
    && !inTheWay(q).some((o) => (exact ? boxOverlapsBox(lb, o) : lb.maxX > o.minX && lb.minX < o.maxX && lb.maxZ > o.minZ && lb.minZ < o.maxZ));
};

test('a stash locker that furniture now stands in (the map changed under it) is moved onto clear floor when the world starts, with all that is in it', async (t) => {
  // A house with a piece of furniture big enough to stand a locker in, and another with clear floor to stand one on.
  const homes = map.buildings.filter((q) => q.real && q.rects && q.type === 'home' && q.doors?.length && q.floor !== undefined && !q.name);
  let b1 = null, f1 = null, b2 = null, s2 = null;
  for (const q of homes) {
    if (!b1) {
      const f = inTheWay(q).find((o) => o.type === 'furn' && o.bldg === q.bldg && o.h > 0.6 && insideBuilding(q, o.cx ?? (o.minX + o.maxX) / 2, o.cz ?? (o.minZ + o.maxZ) / 2, 0.6));
      if (f) { b1 = q; f1 = f; continue; }
    } else if (!b2) {
      for (let x = q.minX + 1; x < q.maxX - 1 && !s2; x += 0.5) for (let z = q.minZ + 1; z < q.maxZ - 1 && !s2; z += 0.5) if (clearAt(q, x, z, false)) { b2 = q; s2 = { x, z }; }
    }
    if (b1 && b2) break;
  }
  assert.ok(b1 && b2, 'a furnished house, and one with clear floor');
  const at1 = { x: f1.cx ?? (f1.minX + f1.maxX) / 2, z: f1.cz ?? (f1.minZ + f1.maxZ) / 2 };
  assert.ok(!clearAt(b1, at1.x, at1.z, true), 'the first locker stands in a piece of furniture');
  const A = hex('a7'), B = hex('b8');
  const locker = (id, owner, ownerName, q, x, z, items) => ({ id, type: 'locker', x, z, rot: 0, y0: map.terrain.height(x, z) - 0.05, stage: 0, hp: 2000, owner, ownerName, open: false, building: map.buildings.indexOf(q), crew: null, hxp: 0,
    items, parts: 7, tech: 0, intel: 0, salvage: 0, wood: 0, stone: 0, upg: { door: 0, storage: 0, alarm: 0, generator: 0, infirmary: 0, workbench: 0 }, spawn: { x, z } });
  const person = (name, q) => ({ name, x: q.doors[0].x + q.doors[0].out[0] * 3, z: q.doors[0].z + q.doors[0].out[1] * 3, yaw: 0, hp: 100, armor: 0, inv: { primary: null, primary2: null, secondary: makeWeapon('sidearm'), armor: null, pack: [] },
    ammo: 90, mags: {}, active: 'secondary', dead: false, kills: 0, xp: xpForLevel(6), parts: 0, tech: 0, intel: 0, salvage: 0, wood: 0, stone: 0, comms: 0, cash: 0, food: 90, field: [], discovered: [], contracts: [] });
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dzlock-')), 'w.json');
  fs.writeFileSync(file, JSON.stringify({ seed: 1337, version: 13, size: 30000, ground: 1, houses: {}, bags: [], characters: { [A]: person('Quin', b1), [B]: person('Rex', b2) },
    structures: [locker('slockaa01', A, 'Quin', b1, at1.x, at1.z, [makeWeapon('dmr'), makeWeapon('sidearm')]), locker('slockbb02', B, 'Rex', b2, s2.x, s2.z, [makeWeapon('carbine')])] }));
  const port = 35100 + Math.floor(Math.random() * 400);
  const proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: port, DATA_FILE: file, BOTS: '0', ALLOW_DEV: '1', REAL_DATA: '1', DEV_KIT: '0', RIDES: '0', SITES: '0', ANNEX: '0', HOTZONE_FIRST_MS: '99999999', EVENT_FIRST_MS: '99999999', SUPPLY_EVERY_MS: '99999999', SAVE_EVERY_MS: '300' }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => proc.kill('SIGKILL'));
  let log = '';
  await new Promise((r) => proc.stdout.on('data', (d) => { log += d; if (String(d).includes('Deadzone server')) r(); }));
  assert.match(log, /Stash lockers: 1 moved onto clear floor/, 'the world says so as it starts');
  const saved = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')).structures; } catch { return null; } };
  const one = await until(() => saved()?.find((q) => q.id === 'slockaa01' && Math.hypot(q.x - at1.x, q.z - at1.z) > 0.3));
  assert.ok(Math.hypot(one.x - at1.x, one.z - at1.z) < 12.5, 'moved, and not far');
  assert.ok(clearAt(b1, one.x, one.z, true), 'onto clear floor in the same house: inside its walls, off its doorways, in no wall or furniture (so it is not moved again next time)');
  assert.ok(one.items.length === 2 && one.parts === 7 && one.owner === A, 'with all that was in it, and still its owner\'s');
  const two = saved().find((q) => q.id === 'slockbb02');
  assert.ok(two.x === s2.x && two.z === s2.z, 'a locker on clear floor stays where it was put');
  // Its owner finds it where it now stands, and the house is still theirs.
  const ws = new WebSocket(`ws://localhost:${port}`);
  const c = {};
  ws.on('message', (raw) => { const m = JSON.parse(raw); if (m.t === 'you') c.you = m; if (m.t === 'snap') c.snap = m; });
  await new Promise((r) => ws.on('open', r));
  ws.send(JSON.stringify({ t: 'join', name: 'Quin', token: A }));
  await until(() => c.you?.claim);
  const seen = await until(() => c.snap?.structs.find((q) => q.id === 'slockaa01'));
  assert.ok(Math.abs(seen.x - one.x) < 0.01 && Math.abs(seen.z - one.z) < 0.01, 'shown where it stands now');
  ws.close();
});

test('a stash house whose doorways the map has moved: its doors go to the doorways when the world starts, and a locker left standing in one is moved clear', async (t) => {
  // A house with two doorways and clear floor for a locker, and another with clear floor.
  const homes = map.buildings.filter((q) => q.real && q.rects && q.type === 'home' && q.doors?.length && q.floor !== undefined && !q.name);
  const clearIn = (q) => { for (let x = q.minX + 1; x < q.maxX - 1; x += 0.5) for (let z = q.minZ + 1; z < q.maxZ - 1; z += 0.5) if (clearAt(q, x, z, false)) return { x, z }; return null; };
  let b1 = null, s1 = null, b2 = null;
  for (const q of homes) {
    if (!b1 && q.doors.length === 2 && Math.hypot(q.doors[0].x - q.doors[1].x, q.doors[0].z - q.doors[1].z) > 4) { const s = clearIn(q); if (s) { b1 = q; s1 = s; continue; } }
    if (b1 && !b2 && clearIn(q)) b2 = q;
    if (b1 && b2) break;
  }
  assert.ok(b1 && b2, 'a house with two doorways, and another');
  const A = hex('c9'), B = hex('da');
  const piece = (id, type, owner, ownerName, x, z, extra) => ({ id, type, x, z, rot: 0, y0: map.terrain.height(x, z) - 0.05, stage: 0, hp: PIECES[type].stages[0].hp, owner, ownerName, open: false, ...extra });
  const locker = (id, owner, ownerName, q, x, z) => piece(id, 'locker', owner, ownerName, x, z, { building: map.buildings.indexOf(q), crew: null, hxp: 0, items: [makeWeapon('carbine')], parts: 3, tech: 0, intel: 0, salvage: 0, wood: 0, stone: 0,
    upg: { door: 0, storage: 0, alarm: 0, generator: 0, infirmary: 0, workbench: 0 }, spawn: { x, z } });
  // How a door hangs in a doorway (server/index.js doorwayTurn).
  const hung = (d) => { const sn = Math.sin(d.ang ?? 0), cs = Math.cos(d.ang ?? 0); return d.ang === undefined || Math.abs(sn) < 0.01 || Math.abs(cs) < 0.01 ? { rot: d.ang === undefined ? (d.out[0] === 0 ? 0 : 1) : Math.abs(sn) < 0.01 ? 0 : 1 } : { rot: 0, ang: d.ang }; };
  const [d0, d1] = b1.doors;
  // The first house: one door in its doorway, the other 2.5 m along the wall from the second doorway (where that doorway "used to be").
  const off = { x: d1.x - d1.out[1] * 2.5, z: d1.z + d1.out[0] * 2.5 };
  // The second: its locker a step inside its first doorway.
  const e0 = b2.doors[0], in2 = { x: e0.x - e0.out[0] * 1.0, z: e0.z - e0.out[1] * 1.0 };
  assert.ok(insideBuilding(b2, in2.x, in2.z, 0), 'the second locker stands inside, in the way of the door');
  const person = (name, q) => ({ name, x: q.doors[0].x + q.doors[0].out[0] * 3, z: q.doors[0].z + q.doors[0].out[1] * 3, yaw: 0, hp: 100, armor: 0, inv: { primary: null, primary2: null, secondary: makeWeapon('sidearm'), armor: null, pack: [] },
    ammo: 90, mags: {}, active: 'secondary', dead: false, kills: 0, xp: xpForLevel(6), parts: 0, tech: 0, intel: 0, salvage: 0, wood: 0, stone: 0, comms: 0, cash: 0, food: 90, field: [], discovered: [], contracts: [] });
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dzdoor-')), 'w.json');
  fs.writeFileSync(file, JSON.stringify({ seed: 1337, version: 13, size: 30000, ground: 1, houses: {}, bags: [], characters: { [A]: person('Sal', b1), [B]: person('Tess', b2) }, structures: [
    locker('slockcc03', A, 'Sal', b1, s1.x, s1.z), piece('sdoorcc01', 'door', A, 'Sal', d0.x, d0.z, { claimOf: 'slockcc03', ...hung(d0), stage: 1, open: true }), piece('sdoorcc02', 'door', A, 'Sal', off.x, off.z, { claimOf: 'slockcc03', rot: 1, stage: 1 }),
    locker('slockdd04', B, 'Tess', b2, in2.x, in2.z), ...b2.doors.map((d, i) => piece(`sdoordd0${i}`, 'door', B, 'Tess', d.x, d.z, { claimOf: 'slockdd04', ...hung(d) })),
  ] }));
  const port = 35600 + Math.floor(Math.random() * 300);
  const proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: port, DATA_FILE: file, BOTS: '0', ALLOW_DEV: '1', REAL_DATA: '1', DEV_KIT: '0', RIDES: '0', SITES: '0', ANNEX: '0', HOTZONE_FIRST_MS: '99999999', EVENT_FIRST_MS: '99999999', SUPPLY_EVERY_MS: '99999999', SAVE_EVERY_MS: '300' }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => proc.kill('SIGKILL'));
  let log = '';
  await new Promise((r) => proc.stdout.on('data', (d) => { log += d; if (String(d).includes('Deadzone server')) r(); }));
  assert.match(log, /Stash house doors: 1 moved to its doorway/, 'the world says so as it starts');
  assert.match(log, /Stash lockers: 1 moved onto clear floor/, 'and that a locker was moved');
  const saved = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')).structures; } catch { return null; } };
  const two = await until(() => saved()?.find((q) => q.id === 'sdoorcc02' && Math.hypot(q.x - off.x, q.z - off.z) > 0.3));
  assert.ok(Math.abs(two.x - d1.x) < 1e-6 && Math.abs(two.z - d1.z) < 1e-6, 'the door left in the wall now hangs in the doorway that had none');
  assert.deepEqual({ rot: two.rot, ...(two.ang === undefined ? {} : { ang: two.ang }) }, hung(d1), 'turned to the wall that doorway is in');
  assert.ok(Math.abs(two.y0 - (map.terrain.height(d1.x, d1.z) - 0.05)) < 0.011 && two.stage === 1 && two.claimOf === 'slockcc03' && two.owner === A, 'on the ground there, and otherwise as it was: its upgrade, its claim, its owner');
  const one = saved().find((q) => q.id === 'sdoorcc01');
  assert.ok(one.x === d0.x && one.z === d0.z && one.open === true, 'a door in its doorway stays as it was');
  const lk = saved().find((q) => q.id === 'slockdd04');
  assert.ok(Math.hypot(lk.x - in2.x, lk.z - in2.z) > 0.3 && clearAt(b2, lk.x, lk.z, true), 'the locker that stood in a doorway is on clear floor, off the doorways');
  assert.ok(lk.items.length === 1 && lk.parts === 3 && lk.owner === B, 'with all that was in it');
  for (const [i, d] of b2.doors.entries()) { const q = saved().find((v) => v.id === `sdoordd0${i}`); assert.ok(q.x === d.x && q.z === d.z, 'its doors, in their doorways, stay'); }
  // A second start finds nothing to do.
  proc.kill('SIGKILL');
  await sleep(300);
  const again = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: port + 1, DATA_FILE: file, BOTS: '0', ALLOW_DEV: '1', REAL_DATA: '1', DEV_KIT: '0', RIDES: '0', SITES: '0', ANNEX: '0', HOTZONE_FIRST_MS: '99999999', EVENT_FIRST_MS: '99999999', SUPPLY_EVERY_MS: '99999999', SAVE_EVERY_MS: '300' }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => again.kill('SIGKILL'));
  let log2 = '';
  await new Promise((r) => again.stdout.on('data', (d) => { log2 += d; if (String(d).includes('Deadzone server')) r(); }));
  assert.ok(!/Stash house doors:|Stash lockers:/.test(log2), 'nothing is moved a second time');
});
