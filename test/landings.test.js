// Landings and fish camps: a level pier on piles with timber steps up the bank, all of it walkable;
// where you're put, you stand on the boards and not in them; and the ground you stand on is the
// ground that's drawn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import WebSocket from 'ws';
import { generateMap, moveWithCollision, platformTop, standAt, rampTop, blocksAt, orientedBox, boxOverlapsBox, PLAYER_RADIUS, STEP_UP } from '../shared/world.js';
import { parseElevation, parseLandcover } from '../shared/terrain.js';
import { withCounty } from '../shared/county.js';
import { floats } from '../shared/boats.js';
import { makeWeapon, xpForLevel } from '../shared/items.js';
import { pushSteps, newBuf, STEP_RISE, STEP_SET, COLORS, buildChunkBuffers } from '../client/chunkgeo.js';
import RIVER from '../shared/data/river.json' with { type: 'json' };
import { piersOf, walkPier, flightClearance, frame } from './support/landings.js';

const P = RIVER.pier;
const map = generateMap(1337);
const REAL = new URL('../data/real/', import.meta.url);
const rows = (name) => JSON.parse(fs.readFileSync(new URL(name, REAL))).rows;
const real = () => withCounty({ structures: rows('structures.json'), roads: rows('roads.json'), elevation: parseElevation(zlib.gunzipSync(fs.readFileSync(new URL('elevation.bin.gz', REAL)))),
  landcover: parseLandcover(zlib.gunzipSync(fs.readFileSync(new URL('landcover.bin.gz', REAL)))), infrastructure: JSON.parse(fs.readFileSync(new URL('infrastructure.json', REAL), 'utf8')) }, JSON.parse(fs.readFileSync(new URL('county.json', REAL), 'utf8')));

/** Everything a landing has to be, checked on one map. */
function checkLandings(m, label) {
  const piers = piersOf(m), T = m.terrain;
  for (const d of m.docks) assert.ok(piers.some((q) => Math.hypot(q.F.cx - d.x, q.F.cz - d.z) < 40), `${label}: ${d.name} has a pier`);
  const camps = m.houses.filter((h) => h.kind === 'boathouse'), withPier = camps.filter((h) => piers.some((q) => Math.hypot(q.F.cx - h.x, q.F.cz - h.z) < 45));
  assert.ok(withPier.length >= camps.length * 0.9, `${label}: ${withPier.length} of ${camps.length} fish camps have a pier`);
  let stepped = 0, landings = 0;
  for (const q of piers) {
    const { pier, F, flights, name } = q, at = `${label}: ${name}`;
    // The deck: level, just over the water, its far end out where a boat floats, its shore end in the bank.
    assert.ok(Math.abs(pier.y0 + pier.h - P.top) < 1e-9, `${at}: the deck is ${P.top} m over the water`);
    assert.ok(F.hw * 2 >= P.minLen && F.hw * 2 <= P.maxLen + 5, `${at}: ${(F.hw * 2).toFixed(1)} m long`);
    const end = [F.cx + F.ca * (F.hw - 0.3), F.cz + F.sa * (F.hw - 0.3)], shore = [F.cx - F.ca * (F.hw - 0.1), F.cz - F.sa * (F.hw - 0.1)];
    assert.ok(T.height(...end) < 0, `${at}: its end is over the water`);
    assert.ok(T.height(...shore) >= P.top - 0.15, `${at}: its shore end is in the bank (or a low step over a flat shelf), not hanging short of it (ground ${T.height(...shore).toFixed(2)})`);
    // The steps: no steeper than the limit, clear of the bank under them, one flight starting where the last ends.
    for (const fl of flights) {
      const r = fl.ramp;
      assert.ok(r.rise > 0 && r.rise / r.len <= P.maxSlope + 1e-6, `${at}: a flight rises ${r.rise.toFixed(2)} in ${r.len.toFixed(2)} m`);
      assert.ok(flightClearance(m, fl, F) >= P.clear - 0.08, `${at}: the steps stand clear of the bank (${flightClearance(m, fl, F).toFixed(2)} m at the least)`);
    }
    // And the walk: down the steps, out along the deck, and back.
    const w = walkPier(m, q);
    assert.equal(w.stuck, null, `${at}: walked the whole way`);
    assert.ok(w.onDeck, `${at}: the walk comes out on the deck`);
    assert.ok(w.drop <= 0.2 && w.rise <= 0.2, `${at}: no jump on the way (drop ${w.drop.toFixed(2)}, rise ${w.rise.toFixed(2)})`);
    assert.ok(w.sunk < 0.02, `${at}: never standing inside a board (${w.sunk.toFixed(2)})`);
    if (flights.length) { stepped++; assert.ok(w.topStep > -0.01 && w.topStep <= 0.35, `${at}: a step down off the top tread, no more (${w.topStep.toFixed(2)})`); }
    else assert.ok(Math.abs(w.topStep) < 0.12, `${at}: the deck meets the bank (${w.topStep.toFixed(2)})`);
    // A landing at the top: level with the last tread, and reaching the bank.
    if (q.landing) {
      const L = frame(q.landing), topFlight = flights.reduce((a, b) => (b.ramp.base + b.ramp.rise > a.ramp.base + a.ramp.rise ? b : a));
      assert.ok(Math.abs(q.landing.y0 + q.landing.h - (topFlight.ramp.base + topFlight.ramp.rise)) < 1e-6, `${at}: the landing is level with the top of the steps`);
      assert.ok(L.hw * 2 >= 0.79 && L.hw * 2 <= 3.01, `${at}: a landing ${(L.hw * 2).toFixed(1)} m long`);
      landings++;
    }
  }
  assert.ok(stepped >= piers.length * 0.5, `${label}: ${stepped} of ${piers.length} piers have steps up the bank`);
  return { piers: piers.length, landings };
}

test('every landing and fish camp: a pier over the water and steps up the bank, walkable both ways', () => {
  assert.ok(checkLandings(map, 'test map').piers >= map.docks.length);
});
test('the same on the real county', () => {
  const m = generateMap(1337, 30000, real());
  const n = checkLandings(m, 'Liberty County');
  assert.ok(n.piers >= m.docks.length + 10, `${n.piers} piers`);
  assert.ok(n.landings >= 1, 'somewhere a bank falls away sideways and the steps end on a landing');
  // Boats still tie up: each mooring floats, and the pier lies beside it, not across it.
  for (const d of m.docks) {
    assert.ok(floats(m.terrain, d.wx, d.wz), `${d.name}: the mooring floats`);
    assert.equal(platformTop(m.grid.near(d.wx, d.wz, 4, [], true), d.wx, d.wz, 2), -Infinity, `${d.name}: no deck over the mooring itself`);
  }
});

test('the ground you stand on is the two triangles each 8 m square is drawn with', () => {
  const T = map.terrain, half = T.half;
  // The most twisted square near the river: the old smooth blend of its four corners lay well off the drawn triangles.
  let best = null;
  for (const d of map.docks) for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) {
    const X = Math.floor((d.x + half) / 8 + i) * 8 - half, Z = Math.floor((d.z + half) / 8 + j) * 8 - half;
    const a = T.height(X, Z), b = T.height(X + 8, Z), c = T.height(X, Z + 8), e = T.height(X + 8, Z + 8), twist = Math.abs(a - b - c + e);
    if (!best || twist > best.twist) best = { X, Z, a, b, c, e, twist };
  }
  const { X, Z, a, b, c, e } = best;
  assert.ok(best.twist > 0.4, `a twisted square to test on (${best.twist.toFixed(2)})`);
  const eq = (got, want, what) => assert.ok(Math.abs(got - want) < 1e-6, `${what}: ${got} vs ${want}`);
  eq(T.height(X + 4, Z + 4), (b + c) / 2, 'the middle is on the cut, from the +x corner to the +z corner');
  assert.ok(Math.abs(T.height(X + 4, Z + 4) - (a + b + c + e) / 4) > 0.1, 'not the blend of all four corners');
  eq(T.height(X + 2, Z + 2), a + (b - a) * 0.25 + (c - a) * 0.25, 'the near triangle is flat');
  eq(T.height(X + 1, Z + 5), a + (b - a) * 0.125 + (c - a) * 0.625, 'the near triangle is flat');
  eq(T.height(X + 6, Z + 6), e + (c - e) * 0.25 + (b - e) * 0.25, 'the far triangle is flat');
  eq(T.height(X + 7, Z + 3), e + (c - e) * 0.125 + (b - e) * 0.625, 'the far triangle is flat');
  eq(T.drawn(X + 5.5, Z + 3.25), T.height(X + 5.5, Z + 3.25), 'drawn and stood on are one surface');
});

test('put somewhere, you stand on the deck that is there, not on the ground under it', () => {
  const flat = { height: () => 0 };
  const slab = (top, type = 'jetty') => ({ type, minX: 0, maxX: 4, minZ: 0, maxZ: 4, y0: top - 0.25, h: 0.25 });
  assert.equal(standAt([slab(0.4)], flat, 2, 2), 0.4, 'on a pier');
  assert.equal(standAt([slab(0.4)], flat, 6, 2), 0, 'beside it, on the ground');
  assert.equal(standAt([slab(STEP_UP)], flat, 2, 2), STEP_UP, 'as high as a step up');
  assert.equal(standAt([slab(STEP_UP + 0.05)], flat, 2, 2), 0, 'no higher: that takes a climb');
  assert.equal(standAt([slab(0.4, 'pole')], flat, 2, 2), 0, 'not on something nobody stands on');
  assert.equal(standAt([], flat, 2, 2), 0);
});

test('steps on a turned box: the ramp runs along the box whichever way it faces', () => {
  const flat = { height: () => 0 };
  for (const ang of [0, 0.6, 2.2, -1.9, Math.PI]) {
    const ux = Math.cos(ang), uz = Math.sin(ang);
    // A flight 4 m long: its top over the origin, its foot 4 m along (ux, uz), rising 2 m.
    const b = orientedBox(ux * 2, uz * 2, 2, 1.2, ang, { id: 1, type: 'jetty', y0: -0.3, h: 0.3 });
    b.ramp = b.ang !== undefined ? { ax: 'l', s: -1, lo: b.hw, len: 4, land: 0, base: 0, rise: 2 } : { ax: 'x', s: -1, lo: b.maxX, len: 4, land: 0, base: 0, rise: 2 };
    b.butt = 1;
    const eq = (got, want, what) => assert.ok(Math.abs(got - want) < 1e-6, `turned ${ang.toFixed(2)}: ${what}: ${got} vs ${want}`);
    eq(rampTop(b, ux * 4, uz * 4), 0, 'the foot');
    eq(rampTop(b, ux * 2, uz * 2), 1, 'half way');
    eq(rampTop(b, ux * 3 - uz * 0.9, uz * 3 + ux * 0.9), 0.5, 'the same right across its width');
    eq(rampTop(b, 0, 0), 2, 'the top');
    // Walked up from beyond the foot: on the ramp all the way, never a jump.
    let x = ux * 5, z = uz * 5, y = 0, worst = 0;
    for (let i = 0; i < 70; i++) {
      const p = moveWithCollision(x, z, -ux * 0.07, -uz * 0.07, PLAYER_RADIUS, [b], flat, y);
      worst = Math.max(worst, Math.abs(p.y - y)); x = p.x; z = p.z; y = p.y;
    }
    assert.ok(Math.hypot(x - ux * 0.1, z - uz * 0.1) < 0.2 && Math.abs(y - rampTop(b, x, z)) < 1e-6 && y > 1.9, `turned ${ang.toFixed(2)}: walked to the top (${y.toFixed(2)})`);
    assert.ok(worst < 0.1, `turned ${ang.toFixed(2)}: no jump on the way (${worst.toFixed(2)})`);
    // From beside it: a wall where it stands high, a step where it's low.
    assert.equal(blocksAt(b, 0, ux * 0.5 - uz * 1.0, uz * 0.5 + ux * 1.0), true, 'its high end is in the way');
    assert.equal(blocksAt(b, 0, ux * 3.6 - uz * 1.0, uz * 3.6 + ux * 1.0), false, 'its low end is a step');
  }
});

test('steps are drawn as treads on the line you walk', () => {
  const b = orientedBox(10, 20, 2.4, 1.2, 0.7, { id: 1, type: 'jetty', y0: 0.1, h: 0.3 });
  b.ramp = { ax: 'l', s: -1, lo: b.hw, len: 4.8, land: 0, base: 0.4, rise: 1.9 };
  const planks = newBuf(true), plain = newBuf(true);
  pushSteps(planks, plain, b, COLORS.jetty);
  const n = Math.round(1.9 / STEP_RISE), step = 1.9 / n, run = 4.8 / n;
  assert.equal(n, 10);
  // Every corner drawn lies within the flight's own outline (give or take a board's nose), between
  // just under its foot and its top.
  let lo = Infinity, hi = -Infinity;
  for (const buf of [planks, plain]) for (let i = 0; i < buf.pos.length; i += 3) {
    const dx = buf.pos[i] - b.cx, dz = buf.pos[i + 2] - b.cz, along = dx * b.ca + dz * b.sa, across = -dx * b.sa + dz * b.ca;
    assert.ok(Math.abs(along) <= b.hw + 0.06 && Math.abs(across) <= b.hd + 1e-6, `inside the flight (${along.toFixed(2)}, ${across.toFixed(2)})`);
    lo = Math.min(lo, buf.pos[i + 1]); hi = Math.max(hi, buf.pos[i + 1]);
  }
  assert.ok(lo >= 0.4 - 0.36 && lo < 0.4, `down to just under the foot (${lo.toFixed(2)})`);
  // The treads' tops: one per step, each crossing the walking line a third of the way back from its nose.
  const tops = new Set();
  for (let i = 0; i < planks.pos.length; i += 3) if (planks.nor[i + 1] > 0.99) tops.add(planks.pos[i + 1].toFixed(3));
  const want = Array.from({ length: n }, (_, i) => (0.4 + step * (i + STEP_SET)).toFixed(3));
  for (const y of want) assert.ok(tops.has(y), `a tread at ${y} (have ${[...tops].join(', ')})`);
  assert.ok(Math.abs(hi - Math.max(+want[n - 1], 0.4 + 1.9 + 0.03)) < 0.02, `up to the top (${hi.toFixed(2)})`);
  // The line you walk is never more than a boot's sole under a tread's nose, nor a hand's width over its back.
  assert.ok(step * STEP_SET < 0.08 && step * (1 - STEP_SET) < 0.14);
  assert.ok(run > 0.3, 'treads deep enough for a foot');
  // In a chunk, a flight is drawn as steps (not as one sloped slab) and a pier as a deck of boards.
  const pier = orientedBox(14, 24, 3, 1.2, 0.7, { id: 2, type: 'jetty', y0: 0.15, h: 0.25 });
  const out = buildChunkBuffers({ boxes: [b, pier], bldgs: [] });
  assert.ok(out.planks && out.planks.pos.length > planks.pos.length, 'boards for both');
});

// ---- on a live server
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 8000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(25); }
  throw new Error('timed out');
}
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dzl-'));
let portBase = 27200 + Math.floor(Math.random() * 600);
const hex = (s) => s.repeat(32 / s.length);
function character(name, x, z, extra = {}) {
  const w = makeWeapon('carbine');
  return { name, x, z, yaw: 0, hp: 100, armor: 0, inv: { primary: w, secondary: null, armor: null, pack: [] }, ammo: 400, mags: { [w.id]: 30 }, active: 'primary', dead: false, kills: 0, xp: xpForLevel(8), parts: 100, tech: 50, intel: 0, salvage: 50, wood: 100, stone: 0, comms: 0, cash: 2000, food: 90, field: [], discovered: [], contracts: [], ...extra };
}
async function server(name, characters, env = {}) {
  const port = portBase++;
  const file = path.join(dir, `${name}.json`);
  fs.writeFileSync(file, JSON.stringify({ seed: 1337, version: 13, size: 30000, houses: {}, bags: [], structures: [], characters }));
  const proc = spawn(process.execPath, ['server/index.js'], {
    env: { ...process.env, REAL_DATA: '0', PORT: port, DATA_FILE: file, BOTS: '0', ALLOW_DEV: '1', SUPPLY_EVERY_MS: '99999999', EVENT_FIRST_MS: '99999999', SAVE_EVERY_MS: '300', ...env },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((r) => proc.stdout.on('data', (d) => { if (String(d).includes('Deadzone server')) r(); }));
  return { proc, port, file };
}
function conn(port, name, token) {
  const ws = new WebSocket(`ws://localhost:${port}`);
  const c = { ws, msgs: [] };
  ws.on('message', (raw) => {
    const m = JSON.parse(raw); c.msgs.push(m);
    if (m.t === 'you') c.you = m; if (m.t === 'snap') c.snap = m;
    if (m.t === 'correct' && m.force) { c.tpn = m.tp; c.put = m; }
  });
  c.send = (m) => ws.send(JSON.stringify(m.t === 'state' ? { tp: c.tpn || 0, ...m } : m));
  c.close = () => new Promise((r) => { ws.once('close', r); ws.close(); });
  return new Promise((r) => ws.on('open', () => { c.send({ t: 'join', name, token }); r(c); }));
}

test('set down on a pier you stand on its boards, and everyone else sees you there', async (t) => {
  const A = hex('a1'), B = hex('b2');
  const home = map.docks.find((d) => d.name === 'Bristol Landing');
  const q = piersOf(map).find((p) => p.name === 'Bristol Landing');
  const on = [q.F.cx + q.F.ca * 1.0, q.F.cz + q.F.sa * 1.0];   // out on the deck, over the water
  assert.ok(map.terrain.height(...on) < P.top - 0.3, 'the ground is well under the deck there');
  const srv = await server('pier', { [A]: character('Deckhand', home.x, home.z), [B]: character('Watcher', home.x + 2, home.z + 2) });
  t.after(() => srv.proc.kill('SIGKILL'));
  const a = await conn(srv.port, 'Deckhand', A), b = await conn(srv.port, 'Watcher', B);
  await until(() => a.you && b.you);
  a.send({ t: 'dev', x: on[0], z: on[1] });
  const put = await until(() => a.put && Math.hypot(a.put.x - on[0], a.put.z - on[1]) < 0.01 && a.put);
  assert.ok(Math.abs(put.y - P.top) < 0.005, `told to stand on the deck (y ${put.y})`);
  const seen = await until(() => { const p = b.snap?.players?.find((v) => v.name === 'Deckhand'); return p && Math.hypot(p.x - on[0], p.z - on[1]) < 0.05 && p; });
  assert.ok(Math.abs(seen.y - P.top) < 0.011, `the other player is told the height too (y ${seen.y})`);
  // Walking about on it keeps it; back on the open bank the height isn't sent (it's the ground's).
  a.send({ t: 'state', x: on[0] + q.F.ca * 0.3, z: on[1] + q.F.sa * 0.3, yaw: 0, pitch: 0 });
  const walked = await until(() => { const p = b.snap?.players?.find((v) => v.name === 'Deckhand'); return p && Math.hypot(p.x - on[0], p.z - on[1]) > 0.2 && p; });
  assert.ok(Math.abs(walked.y - P.top) < 0.011, `still on the boards after a step (y ${walked.y})`);
  a.send({ t: 'dev', x: home.x + 4, z: home.z });
  const ashore = await until(() => { const p = b.snap?.players?.find((v) => v.name === 'Deckhand'); return p && Math.hypot(p.x - home.x - 4, p.z - home.z) < 1.5 && p; });
  assert.equal(ashore.y, undefined, 'on plain ground no height is sent');
});

test('two boxes overlap by their own walls, turned or not: not by the area round them', () => {
  const sq = { minX: 0, minZ: 0, maxX: 2, maxZ: 2 };
  assert.ok(boxOverlapsBox(sq, { minX: 1.5, minZ: 1.5, maxX: 3, maxZ: 3 }) && boxOverlapsBox({ minX: 1.5, minZ: 1.5, maxX: 3, maxZ: 3 }, sq), 'square to the map: into each other');
  assert.ok(!boxOverlapsBox(sq, { minX: 2, minZ: 0, maxX: 3, maxZ: 2 }), 'touching along a side is not overlapping');
  assert.ok(!boxOverlapsBox(sq, { minX: 2.4, minZ: 0, maxX: 3, maxZ: 2 }) && boxOverlapsBox(sq, { minX: 2.4, minZ: 0, maxX: 3, maxZ: 2 }, -0.5), 'unless clear air between them is asked for');
  assert.ok(boxOverlapsBox(sq, { minX: 1.9, minZ: 0, maxX: 3, maxZ: 2 }) && !boxOverlapsBox(sq, { minX: 1.9, minZ: 0, maxX: 3, maxZ: 2 }, 0.2), 'or a little way in is let pass');
  // A long thin box at 45 degrees: the area round it takes in the square's corner, the box itself is well clear of it.
  const wall = orientedBox(4, 4, 4, 0.15, Math.PI / 4);
  const corner = { minX: 5.2, minZ: 1.6, maxX: 6.4, maxZ: 2.2 };
  assert.ok(corner.maxX > wall.minX && corner.minX < wall.maxX && corner.maxZ > wall.minZ && corner.minZ < wall.maxZ, 'inside the area round the turned box');
  assert.ok(!boxOverlapsBox(corner, wall) && !boxOverlapsBox(wall, corner), 'and not in the box');
  const onIt = { minX: 3.4, minZ: 3.7, maxX: 4.6, maxZ: 4.3 };
  assert.ok(boxOverlapsBox(onIt, wall) && boxOverlapsBox(wall, onIt), 'one standing across it is');
  // Two turned boxes side by side, a hand's width apart, and then pushed together.
  const a = orientedBox(0, 0, 2, 0.5, 0.6), n = [-Math.sin(0.6), Math.cos(0.6)];
  assert.ok(!boxOverlapsBox(a, orientedBox(n[0] * 1.1, n[1] * 1.1, 2, 0.5, 0.6)) && boxOverlapsBox(a, orientedBox(n[0] * 0.9, n[1] * 0.9, 2, 0.5, 0.6)));
  assert.ok(boxOverlapsBox(a, orientedBox(0.3, 0.2, 0.2, 0.2, 1.3)), 'a small one wholly inside a big one');
});
