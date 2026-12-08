// The ground under a building is its floor (shared/terrain.js levelPads, padClaims; shared/world.js).
// The ground is drawn as flat triangles between samples 8 m apart, and a sample has one height: close
// neighbours are put on one level, each building has the samples under it, and the few that can share a
// level with nobody (a house on a bluff, the next one below it) stand on a foundation over the lower
// ground. What players had standing on the old ground goes up or down with it, once (server/index.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createTerrain, levelPads, padSamples, padClaims, padDrop, padLevelAt, parseElevation, parseLandcover, PAD_MARGIN, PAD_OWN, PAD_SHARE } from '../shared/terrain.js';
import { generateMap, insideBuilding, boxOverlapsBox } from '../shared/world.js';
import { moveWithGround, pieceBox } from '../shared/building.js';
import { withCounty } from '../shared/county.js';
import { makeWeapon, xpForLevel } from '../shared/items.js';

const HALF = 1000, S = 8;
/** A building's pad as world.js makes one: `w` by `d`, centred on (x, z), at level `elev`. */
const pad = (x, z, w, d, elev, extra = {}) => ({ minX: x - w / 2, minZ: z - d / 2, maxX: x + w / 2, maxZ: z + d / 2, x, z, w, d, ang: 0, rects: null, elev, margin: PAD_MARGIN, pad: 1, built: 1, ...extra });
/** The sample that stands at (x, z). */
const key = (x, z) => ((x + HALF) / S) * 100003 + (z + HALF) / S;
/** Points all over a pad's floor, a hand in from its walls. */
const floorOf = (f, step = 0.7) => { const out = []; for (let x = f.minX + 0.1; x <= f.maxX - 0.1 + 1e-9; x += step) for (let z = f.minZ + 0.1; z <= f.maxZ - 0.1 + 1e-9; z += step) out.push([x, z]); return out; };

test('a building stands on the corners of every triangle of the drawn ground its walls reach', () => {
  // The ground's cells are 8 m square, each cut from its +x corner to its +z corner.
  const small = padSamples(pad(2, 2, 2, 2, 10), HALF, 0);
  assert.deepEqual([...small].sort((a, b) => a - b), [key(0, 0), key(0, 8), key(8, 0)].sort((a, b) => a - b), 'in one triangle of a cell: its three corners');
  const whole = padSamples(pad(4, 4, 6, 6, 10), HALF, 0);
  assert.deepEqual([...whole].sort((a, b) => a - b), [key(0, 0), key(0, 8), key(8, 0), key(8, 8)].sort((a, b) => a - b), 'across the cut: all four corners of the cell');
  const round = padSamples(pad(4, 4, 6, 6, 10), HALF);
  assert.ok([...whole].every((k) => round.has(k)) && round.has(key(16, 0)) && round.has(key(-8, 8)) && round.has(key(0, 16)), `and with a step out from its walls (${PAD_OWN} m), those of the cells next door`);
  // A long thin one lying corner to corner across the cells: the box round it takes in a block of them, the building only those along its line.
  const turned = padSamples(pad(16, 12, 28, 2, 10, { ang: Math.PI / 4 }), HALF, 0);
  assert.ok(turned.has(key(16, 8)) && turned.has(key(16, 16)) && turned.has(key(8, 8)) && !turned.has(key(0, 24)) && !turned.has(key(24, 0)), 'a turned one by its real outline, not the box round it');
});

test('close neighbours are put on one level, unless one of them would have to move too far', () => {
  // A house and the one next door, two metres between their walls, 0.6 m apart in level.
  const a = pad(4, 4, 6, 6, 10), b = pad(12, 4, 6, 6, 10.6), far = pad(204, 4, 6, 6, 13);
  assert.equal(levelPads([a, b, far], HALF), 2, 'the two that stand on the same samples are tied');
  assert.ok(a.elev === 10.3 && b.elev === 10.3, `one level, the mean of their own by floor area (${a.elev}, ${b.elev})`);
  assert.ok(a.elev0 === 10 && b.elev0 === 10.6, 'each remembers the level the land gave it');
  assert.ok(far.elev === 13 && far.elev0 === undefined, 'one on its own is left alone');
  // A big one and a small one: the small one comes to the big one.
  const house = pad(6, 6, 12, 10, 20), shed = pad(15, 6, 3, 3, 21);
  levelPads([house, shed], HALF);
  assert.ok(house.elev === shed.elev && Math.abs(house.elev - 20.07) < 0.011, `by floor area (${house.elev})`);

  // A house on a bluff and the one below it: too far apart to share a level.
  const low = pad(4, 4, 6, 6, 10), high = pad(12, 4, 6, 6, 14);
  assert.equal(levelPads([low, high], HALF), 0, 'left at their own levels');
  assert.ok(low.elev === 10 && high.elev === 14 && low.elev0 === undefined && high.elev0 === undefined);
  // The samples both stand on go to the lower: the ground never stands above a floor.
  const lie = padClaims([low, high], HALF);
  assert.ok(lie.get(key(8, 0)) === 10 && lie.get(key(8, 8)) === 10, 'the samples under both go to the lower');
  assert.ok(lie.get(key(0, 0)) === 10 && lie.get(key(16, 0)) === 14 && lie.get(key(16, 8)) === 14, 'the rest are their own');
  assert.equal(padDrop(low, lie, HALF), 0, 'the lower one stands on its own ground');
  assert.equal(padDrop(high, lie, HALF), 4, 'the higher one stands over lower ground on that side');
  assert.ok(padLevelAt(low, lie, HALF, -3, -3, 3, 3), 'the lower one has level ground everywhere under it');
  assert.ok(!padLevelAt(high, lie, HALF, -3, -1.1, -1.4, 1.1), 'the higher one has none by the wall that faces the other');
  // ...and one that would have no level ground at any wall for its door is joined after all.
  levelPads([low, high], HALF, undefined, undefined, new Set([high]));
  assert.ok(low.elev === 12 && high.elev === 12, 'joined whatever the difference when it has to be');

  // A row up a slope: joined a neighbour at a time, for as long as nobody moves more than the limit.
  const row = [10, 10.9, 11.8, 12.7, 13.6].map((e, i) => pad(4 + i * 8, 4, 6, 6, e));
  levelPads(row, HALF);
  assert.deepEqual(row.map((f) => f.elev), [11.35, 11.35, 11.35, 11.35, 13.6], 'the first four share a level; the fifth would take the first too far');
  assert.ok(row.every((f) => Math.abs(f.elev - (f.elev0 ?? f.elev)) <= PAD_SHARE + 1e-9), `nobody moves more than ${PAD_SHARE} m`);
  // (Built again from the same pads in the same order, as the server and every player's game build the map, they end at the same levels.)
  const again = [10, 10.9, 11.8, 12.7, 13.6].map((e, i) => pad(4 + i * 8, 4, 6, 6, e));
  levelPads(again, HALF);
  assert.deepEqual(again.map((f) => f.elev), row.map((f) => f.elev));
});

test('the ground under a building is its floor, and a house too high for its neighbour stands on a foundation over the lower ground', () => {
  const t = createTerrain(11, 2 * HALF);
  // Somewhere dry and gentle, on the ground's own grid.
  let at = null;
  for (let x = -600; x <= 600 && !at; x += 40) for (let z = -600; z <= 600 && !at; z += 40) {
    const hs = []; for (let a = -40; a <= 120; a += 20) for (let b = -40; b <= 120; b += 20) hs.push(t.raw(x + a, z + b));
    if (Math.min(...hs) > 4 && Math.max(...hs) - Math.min(...hs) < 3) at = [Math.round(x / S) * S, Math.round(z / S) * S, Math.round(hs[0])];
  }
  assert.ok(at, 'found dry ground');
  const [X, Z, e] = at;
  const a = pad(X + 4, Z + 4, 6, 6, e), b = pad(X + 12, Z + 4, 6, 6, e + 0.6);         // neighbours that share a level
  const low = pad(X + 4, Z + 60, 6, 6, e), high = pad(X + 12, Z + 60, 6, 6, e + 4);   // and two that can't
  const empty = pad(X + 4, Z + 68, 6, 6, e - 3, { built: 0 });                        // a pad nothing was built on has no say
  const pads = [a, b, low, high, empty];
  levelPads(pads.filter((f) => f.built), 2 * HALF / 2);
  t.setFlats(pads);
  const near = (v, w) => Math.abs(v - w) < 1e-4;
  for (const f of [a, b, low]) {
    assert.ok(floorOf(f).every(([x, z]) => near(t.height(x, z), f.elev) && near(t.drawn(x, z), f.elev)), 'dead level under it: where you stand and the ground as drawn are its floor');
    // ...and a step out from its walls, where the step at its door stands (on the sides that face nobody higher or lower).
    for (const [x, z] of [[f.minX - 1.5, f.z], [f.x, f.minZ - 1.5]]) assert.ok(near(t.drawn(x, z), f.elev), 'and a step out from its walls');
  }
  assert.ok(near(a.elev, e + 0.3) && near(b.elev, e + 0.3), 'the neighbours on one level');
  // The high one: its floor is level, the drawn ground under it is never above it, and falls away to the low one.
  assert.ok(floorOf(high).every(([x, z]) => near(t.height(x, z), high.elev)), 'you stand on its floor everywhere inside');
  assert.ok(floorOf(high).every(([x, z]) => t.drawn(x, z) <= high.elev + 1e-4), 'the ground as drawn is never above its floor');
  assert.ok(t.drawn(high.minX + 0.2, high.z) < high.elev - 3, 'and by the wall that faces the low one it is well below');
  assert.ok(t.height(high.minX - 0.2, high.z) < high.elev - 3, 'outside that wall you stand on the lower ground');
  assert.ok(near(t.drawn(high.maxX + 1.5, high.z), high.elev), 'on its far side the ground is at its floor: where its door goes');
  // What the ground was before: a sample went to the nearest pad, so the second of two neighbours had the first one's level along the wall between them.
  assert.ok(near(t.heightWas(a.x, a.z), e), 'as it was: the first of the neighbours at its own level');
  assert.ok(near(t.heightWas(b.x, b.z), e + 0.3), 'the second tilted, half way to the first under its middle');
  assert.ok(near(t.heightWas(X + 300, Z + 300), t.height(X + 300, Z + 300)), 'away from buildings nothing changed');
});

test('what players built goes up or down with the ground it stands on, a base in one piece', () => {
  const now = (x) => (x < 100 ? 10.5 : x < 200 ? 20 : 29.2), was = (x) => (x < 100 ? 10 : x < 200 ? 20 : 30);
  const st = [
    { id: 'l1', type: 'locker', x: 10, z: 10, y0: 9.95, owner: 'a' },                       // in a house whose floor came up
    { id: 'w1', type: 'wall', x: 50, z: 50, y0: 9.85, owner: 'b' },                         // a base on the same ground
    { id: 's1', type: 'stairs', x: 54, z: 50, y0: 9.85, base: 9.85, owner: 'b' },
    { id: 'w2', type: 'wall', x: 150, z: 50, y0: 19.85, owner: 'b' },                       // where nothing changed
    { id: 'f1', type: 'floor', x: 94, z: 80, y0: 12.6, owner: 'c' },                        // a base that straddles the edge of the change:
    { id: 'f2', type: 'floor', x: 98, z: 80, y0: 12.6, owner: 'c' },                        // it moves as one, by what the ground moved under most of it
    { id: 'f3', type: 'floor', x: 102, z: 80, y0: 12.6, owner: 'c' },
    { id: 'x1', type: 'wall', x: 96, z: 80, y0: 12.6, owner: 'd' },                         // somebody else's, right beside it, goes by its own ground
    { id: 'g1', type: 'gate', x: 250, z: 10, y0: 30, owner: 'e' },                          // where the ground went down
    { id: 'an', type: 'wall', x: 10, z: 12, y0: 3, owner: null, annex: 1 },                 // the Annex's own, set by the map
    { id: 'bad', type: 'wall', x: 10, z: 14, owner: 'a' },                                  // (no height of its own)
  ];
  const moved = moveWithGround(st, (x) => now(x), (x) => was(x));
  const y = Object.fromEntries(st.map((s) => [s.id, s.y0]));
  assert.equal(y.l1, 10.45, 'the locker comes up with its floor');
  assert.ok(y.w1 === 10.35 && y.s1 === 10.35 && st.find((s) => s.id === 's1').base === 10.35, 'a base moves together, the foot of its stairs too');
  assert.equal(y.w2, 19.85, 'what stands on ground that did not move stays');
  assert.ok(y.f1 === 13.1 && y.f2 === 13.1 && y.f3 === 13.1, 'pieces snapped together move as one');
  assert.equal(y.x1, 13.1, 'the neighbour\'s by its own ground');
  assert.equal(y.g1, 29.2, 'down where the ground went down');
  assert.ok(y.an === 3 && y.bad === undefined, 'the Annex and anything without a height are left alone');
  assert.equal(moved, 8, 'and it says how many moved');
  assert.equal(moveWithGround(st, (x) => now(x), (x) => now(x)), 0, 'nothing moves when the ground has not');
});

const REAL = new URL('../data/real/', import.meta.url);
const rows = (name) => JSON.parse(fs.readFileSync(new URL(name, REAL))).rows;
const county = () => generateMap(1337, 30000, withCounty({ structures: rows('structures.json'), roads: rows('roads.json'), elevation: parseElevation(zlib.gunzipSync(fs.readFileSync(new URL('elevation.bin.gz', REAL)))),
  landcover: parseLandcover(zlib.gunzipSync(fs.readFileSync(new URL('landcover.bin.gz', REAL)))), infrastructure: JSON.parse(fs.readFileSync(new URL('infrastructure.json', REAL), 'utf8')) }, JSON.parse(fs.readFileSync(new URL('county.json', REAL), 'utf8'))));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 20000) { const end = Date.now() + ms; for (;;) { const v = fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out'); await sleep(50); } }
const hex = (s) => s.repeat(32 / s.length);

test('a world saved on the old ground: its stash lockers go up or down with their floors when it starts, once', async (t) => {
  const map = county(), T = map.terrain;
  // Room for a locker: inside the walls, off the doorways, on nothing.
  const clearAt = (q, x, z) => {
    const lb = pieceBox('locker', x, z, 0);
    return [[lb.minX, lb.minZ], [lb.maxX, lb.minZ], [lb.minX, lb.maxZ], [lb.maxX, lb.maxZ]].every(([cx, cz]) => insideBuilding(q, cx, cz, 0.35)) && !q.doors.some((d) => Math.hypot(d.x - x, d.z - z) < 2.6)
      && !map.grid.rect(lb.minX - 1, lb.minZ - 1, lb.maxX + 1, lb.maxZ + 1, []).some((o) => !o.gone && (o.y0 ?? 0) < q.floor + 2 && (o.y0 ?? 0) + o.h > q.floor + 0.3 && boxOverlapsBox({ ...lb, minX: lb.minX - 0.3, minZ: lb.minZ - 0.3, maxX: lb.maxX + 0.3, maxZ: lb.maxZ + 0.3 }, o));
  };
  const spotIn = (q) => { for (let x = q.minX + 1; x < q.maxX - 1; x += 0.5) for (let z = q.minZ + 1; z < q.maxZ - 1; z += 0.5) if (clearAt(q, x, z)) return { x, z }; return null; };
  const homes = map.buildings.filter((q) => q.real && q.rects && q.type === 'home' && q.doors?.length && !q.name);
  // A house whose floor moved a good step when it was put on one level with its neighbour, and one whose floor did not move at all.
  let b1 = null, s1 = null, b2 = null, s2 = null;
  for (const q of homes) {
    const s = (!b1 || !b2) && spotIn(q);
    if (!s) continue;
    const d = T.height(s.x, s.z) - T.heightWas(s.x, s.z);
    if (!b1 && Math.abs(d) > 0.4) { b1 = q; s1 = s; } else if (!b2 && Math.abs(d) < 0.001) { b2 = q; s2 = s; }
    if (b1 && b2) break;
  }
  assert.ok(b1 && b2, 'a house whose floor moved, and one whose floor did not');
  const A = hex('c3'), B = hex('d4');
  const was1 = +(T.heightWas(s1.x, s1.z) - 0.05).toFixed(2), was2 = +(T.heightWas(s2.x, s2.z) - 0.05).toFixed(2), d1 = T.height(s1.x, s1.z) - T.heightWas(s1.x, s1.z);
  const locker = (id, owner, ownerName, q, s, y0) => ({ id, type: 'locker', x: s.x, z: s.z, rot: 0, y0, stage: 0, hp: 2000, owner, ownerName, open: false, building: map.buildings.indexOf(q), crew: null, hxp: 0,
    items: [makeWeapon('carbine')], parts: 3, tech: 0, intel: 0, salvage: 0, wood: 0, stone: 0, upg: { door: 0, storage: 0, alarm: 0, generator: 0, infirmary: 0, workbench: 0 }, spawn: { x: s.x, z: s.z } });
  const person = (name, q) => ({ name, x: q.doors[0].x + q.doors[0].out[0] * 3, z: q.doors[0].z + q.doors[0].out[1] * 3, yaw: 0, hp: 100, armor: 0, inv: { primary: null, primary2: null, secondary: makeWeapon('sidearm'), armor: null, pack: [] },
    ammo: 90, mags: {}, active: 'secondary', dead: false, kills: 0, xp: xpForLevel(6), parts: 0, tech: 0, intel: 0, salvage: 0, wood: 0, stone: 0, comms: 0, cash: 0, food: 90, field: [], discovered: [], contracts: [] });
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dzground-')), 'w.json');
  // (As the last version of the game saved it: no mark that the ground has been re-levelled.)
  fs.writeFileSync(file, JSON.stringify({ seed: 1337, version: 13, size: 30000, houses: {}, bags: [], characters: { [A]: person('Ines', b1), [B]: person('Owen', b2) },
    structures: [locker('slockcc01', A, 'Ines', b1, s1, was1), locker('slockdd02', B, 'Owen', b2, s2, was2)] }));
  const start = async () => {
    const port = 36100 + Math.floor(Math.random() * 400);
    const proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: port, DATA_FILE: file, BOTS: '0', ALLOW_DEV: '1', REAL_DATA: '1', DEV_KIT: '0', RIDES: '0', SITES: '0', ANNEX: '0', HOTZONE_FIRST_MS: '99999999', EVENT_FIRST_MS: '99999999', SUPPLY_EVERY_MS: '99999999', SAVE_EVERY_MS: '300' }, stdio: ['ignore', 'pipe', 'inherit'] });
    t.after(() => proc.kill('SIGKILL'));
    let log = '';
    await new Promise((r) => proc.stdout.on('data', (d) => { log += d; if (String(d).includes('Deadzone server')) r(); }));
    return { proc, log };
  };
  const saved = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
  const first = await start();
  assert.match(first.log, /Ground re-levelled round buildings: 1 stash lockers and built pieces moved with it/, 'the world says so as it starts');
  const db = await until(() => { const s = saved(); return s?.ground === 1 ? s : null; });
  const one = db.structures.find((q) => q.id === 'slockcc01'), two = db.structures.find((q) => q.id === 'slockdd02');
  assert.ok(Math.abs(one.y0 - (was1 + d1)) < 0.011, `the locker moved with its floor (${was1} to ${one.y0}, the floor by ${d1.toFixed(2)})`);
  assert.ok(Math.abs(one.y0 - (T.height(s1.x, s1.z) - 0.05)) < 0.011, 'and stands on the floor as it is now');
  assert.ok(one.x === s1.x && one.z === s1.z && one.items.length === 1 && one.parts === 3, 'where it was, with what was in it');
  assert.equal(two.y0, was2, 'a locker on a floor that did not move stays');
  first.proc.kill('SIGKILL');
  await sleep(300);
  // Started again, the same world is not moved a second time.
  const second = await start();
  assert.doesNotMatch(second.log, /Ground re-levelled/, 'not said again');
  await sleep(900);
  assert.equal(saved().structures.find((q) => q.id === 'slockcc01').y0, one.y0, 'and not moved again');
});
