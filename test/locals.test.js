// The locals' camps (shared/data/locals.json): small camps out in the country, each on its own ground.
// Whoever sees you on it tells you once to leave. Go, and nothing happens; stay, crowd them, shoot, or be
// seen taking from their stores, and the whole camp turns on you. What a camp holds lies by its fire.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import WebSocket from 'ws';
import { generateMap } from '../shared/world.js';
import { parseElevation, parseLandcover } from '../shared/terrain.js';
import { segDist } from '../shared/geography.js';
import { withCounty } from '../shared/county.js';
import { makeWeapon, xpForLevel, ARCHETYPES, MODELS, PARTS, PAINTS, ARMORS, partFits } from '../shared/items.js';
import { OUTFITS, DYES } from '../shared/looks.js';
import { TOOLS } from '../shared/building.js';
import { timeOfDay, darkness, DAY_MS, DAYLIGHT } from '../shared/clock.js';
import { worldClock } from '../client/daynight.js';
import LOCALS from '../shared/data/locals.json' with { type: 'json' };
import HOMESTEAD from '../shared/data/homestead.json' with { type: 'json' };
import COMBAT from '../shared/data/combat.json' with { type: 'json' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(25); }
  throw new Error('timed out');
}
const map = generateMap(1337);
const KINDS = Object.entries(LOCALS.kinds);

test('locals: the data holds together (guns, clothes, stores and gear are all real things)', () => {
  const goods = new Set(['ammo', 'rockets', 'parts', 'tech', 'intel', 'salvage', 'wood', 'stone', ...Object.keys(HOMESTEAD.goods)]);
  const outfits = new Set(OUTFITS.map((o) => o.id)), dyes = new Set(DYES.map((d) => d.id));
  let weight = 0;
  for (const [key, K] of KINDS) {
    weight += K.weight;
    assert.ok(K.name && K.people && K.member && K.icon && K.holds, `${key}: named`);
    assert.ok(K.members >= 1 && K.walkers <= K.members && K.weapons.length >= 1 && K.hp > 0 && K.damageMul > 0, `${key}: its people`);
    for (const w of K.weapons) assert.ok(ARCHETYPES[w], `${key}: ${w} is a gun`);
    for (const [w, m] of Object.entries(K.model || {})) assert.ok(MODELS[w]?.[m], `${key}: ${w} comes as a ${m}`);
    for (const o of K.outfits) assert.ok(outfits.has(o), `${key}: outfit ${o}`);
    assert.ok(dyes.has(K.dye), `${key}: dye ${K.dye}`);
    const T = K.tactics;
    assert.ok(['push', 'hold', 'standoff'].includes(T.style) && T.sight > 0 && T.graceMs >= 3000 && T.bestMin < T.bestMax && T.leash >= K.territory * 0.9, `${key}: tactics`);
    assert.ok(K.says.length >= 2, `${key}: something to say`);
    assert.ok(K.stores.length >= 1);
    for (const s of K.stores) {
      if (s.gear) assert.ok(LOCALS.gear[s.gear], `${key}: gear ${s.gear}`);
      else assert.ok(goods.has(s.kind) && s.name && s.amount[0] > 0 && s.amount[1] >= s.amount[0], `${key}: a store of ${s.kind}`);
    }
  }
  assert.ok(weight > 0);
  for (const [key, G] of Object.entries(LOCALS.gear)) {
    if (key.startsWith('_')) continue;
    if (G.tool) assert.ok(TOOLS[G.tool] && G.gain > 1 && G.name, `${key}: a better ${G.tool}`);
    else if (G.armor) assert.ok(ARMORS[G.armor]?.found, `${key}: a vest you can only find`);
    else {
      for (const w of [].concat(G.weapon)) {
        assert.ok(ARCHETYPES[w], `${key}: ${w}`);
        if (G.model) assert.ok(MODELS[w]?.[G.model], `${key}: ${w} as a ${G.model}`);
        if (typeof G.parts === 'object') for (const part of Object.values(G.parts)) assert.ok(PARTS[part] && partFits(part, w), `${key}: ${part} fits a ${w}`);
      }
      assert.ok(PAINTS[G.paint], `${key}: paint ${G.paint}`);
    }
  }
  // A vest that can only be found is on nobody's blueprints list, and costs nothing to "build".
  assert.ok(ARMORS.hide.found && ARMORS.hide.armor > 0);
  // What the camps hold is worth carrying to town, and jerky is food.
  assert.ok(HOMESTEAD.goods.jerky.food > 0);
  // Fewer soldiers about than there were: the country has other people in it now.
  assert.ok(COMBAT.bots.ambient <= 6);
});

test('locals: the clock the server reads is the one the sky is drawn from', () => {
  for (const f of [0, 0.1, 0.37, 0.5, 0.74, 0.76, 0.8, 0.9, 0.99]) {
    const now = 1_700_000_000_000 - (1_700_000_000_000 % DAY_MS) + f * DAY_MS;
    assert.ok(Math.abs(worldClock(now).t - timeOfDay(now)) < 1e-9, `at ${f} of the cycle`);
    assert.equal(darkness(timeOfDay(now)) > 0.5, f > DAYLIGHT + 0.005 && f < 0.995, `dark at ${f}?`);
  }
});

test('locals: camps are laid out whole, apart from each other, and the same every time', () => {
  const L = map.locals;
  assert.ok(L.length >= 20, `${L.length} camps on the test world`);
  assert.deepEqual(generateMap(1337).locals, L, 'the same seed lays the same camps');
  for (const c of L) {
    const K = LOCALS.kinds[c.kind], pieces = map.boxes.filter((b) => b.type === 'encamp' && b.camp === c.id);
    assert.ok(K, c.kind);
    assert.equal(c.r, K.territory);
    assert.ok(pieces.some((b) => b.furn === 'fire' && Math.hypot(b.cx - c.x, b.cz - c.z) < 0.2), 'a fire in the middle');
    assert.ok(pieces.some((b) => b.furn === 'tent' || b.furn === 'leanto'), 'somewhere to sleep');
    assert.ok(c.loop.length >= 4 && c.stores.length >= 4, 'a round to walk and somewhere to keep things');
    for (const [x, z] of [...c.loop, ...c.stores, ...c.posts, ...c.work]) {
      assert.ok(map.terrain.height(x, z) > 0.3, 'dry ground');
      assert.ok(Math.hypot(x - c.x, z - c.z) <= c.r, 'on their own ground');
    }
    const inside = (b, x, z, pad) => { const dx = x - b.cx, dz = z - b.cz; return Math.abs(dx * b.ca + dz * b.sa) < b.hw + pad && Math.abs(dz * b.ca - dx * b.sa) < b.hd + pad; };   // (each piece is a turned box)
    for (const [x, z] of c.stores) assert.ok(!pieces.some((b) => inside(b, x, z, 0.3)), 'the stores lie in the open');
    for (const o of L) if (o !== c) assert.ok(Math.hypot(o.x - c.x, o.z - c.z) >= LOCALS.minApart, 'camps keep apart');
  }
  // Switched off, the map is as it was before there were any.
  const none = generateMap(1337, undefined, { locals: false });
  assert.equal(none.locals.length, 0);
  assert.ok(!none.boxes.some((b) => b.type === 'encamp'));
});

test('locals: on the real county, every kind of camp is there, most of them on the county\'s own bank and none on the Annex\'s ground', () => {
  const REAL = new URL('../data/real/', import.meta.url);
  const rows = (name) => JSON.parse(fs.readFileSync(new URL(name, REAL))).rows;
  const real = withCounty({ structures: rows('structures.json'), roads: rows('roads.json'), elevation: parseElevation(zlib.gunzipSync(fs.readFileSync(new URL('elevation.bin.gz', REAL)))),
    landcover: parseLandcover(zlib.gunzipSync(fs.readFileSync(new URL('landcover.bin.gz', REAL)))), infrastructure: JSON.parse(fs.readFileSync(new URL('infrastructure.json', REAL), 'utf8')) }, JSON.parse(fs.readFileSync(new URL('county.json', REAL), 'utf8')));
  const m = generateMap(1337, 30000, real), L = m.locals;
  assert.equal(L.length, LOCALS.count);
  for (const [key] of KINDS) assert.ok(L.filter((c) => c.kind === key).length >= 3, `${key} camps: ${L.filter((c) => c.kind === key).length}`);
  for (const c of L) for (const o of L) if (o !== c) assert.ok(Math.hypot(o.x - c.x, o.z - c.z) >= LOCALS.minApart);
  for (const [x, z, r] of LOCALS.keepOut) assert.ok(!L.some((c) => Math.hypot(c.x - x, c.z - z) < r), 'none on ground that is kept clear');
  // Which bank: Bristol's side of the Apalachicola is the county's own.
  const river = m.terrain.geo.rivers.find((r) => r.pts.some(([x, z]) => Math.abs(x) < 15000 && Math.abs(z) < 15000)), bristol = m.towns.find((t) => t.name === 'Bristol');
  assert.ok(river && bristol);
  {
    const side = (x, z) => { let best = Infinity, s = 1; for (let i = 0; i < river.pts.length - 1; i++) { const [ax, az] = river.pts[i], [bx, bz] = river.pts[i + 1], d = segDist(x, z, ax, az, bx, bz).d; if (d < best) { best = d; s = (bx - ax) * (z - az) - (bz - az) * (x - ax) >= 0 ? 1 : -1; } } return s; };
    const home = side(bristol.x, bristol.z), own = L.filter((c) => side(c.x, c.z) === home).length;
    assert.ok(own >= L.length * 0.6, `${own} of ${L.length} camps on Bristol's bank`);
  }
});

// ---- the camps in play
const person = (name, x, z, extra = {}, w = makeWeapon('carbine')) => ({ name, x, z, yaw: 0, hp: 100, armor: 0, inv: { primary: w, primary2: null, secondary: null, armor: null, pack: [] }, ammo: 900, mags: { [w.id]: 30 }, active: 'primary',
  dead: false, kills: 0, xp: xpForLevel(8), cash: 1000, comms: 0, food: 90, field: [], discovered: [], contracts: [], ...extra });
async function world(t, characters, env = {}) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dzloc-')), 'w.json');
  fs.writeFileSync(file, JSON.stringify({ seed: 1337, version: 13, size: 30000, bags: [], structures: [], houses: {}, characters }));
  const port = 35200 + Math.floor(Math.random() * 400);
  const proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: port, DATA_FILE: file, BOTS: '0', ALLOW_DEV: '1', REAL_DATA: '0', DEV_KIT: '0', RIDES: '0', NIGHT: '0', ANNEX: '0',
    HOTZONE_FIRST_MS: '99999999', SUPPLY_EVERY_MS: '99999999', EVENT_FIRST_MS: '99999999', ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => proc.kill('SIGKILL'));
  await new Promise((r) => proc.stdout.on('data', (d) => { if (String(d).includes('Deadzone server')) r(); }));
  return async (name, token) => {
    const ws = new WebSocket(`ws://localhost:${port}`);
    const c = { msgs: [], toasts: [], warns: [], shots: [], at: null, tp: 0, pose: {} };
    ws.on('message', (raw) => {
      const m = JSON.parse(raw);
      if (m.t === 'you') c.you = m; else if (m.t === 'snap') c.snap = m; else if (m.t === 'locals') c.camps = m.camps; else if (m.t === 'toast') c.toasts.push(m.text);
      else if (m.t === 'localWarn') c.warns.push({ ...m, at: Date.now() }); else if (m.t === 'shot') c.shots.push({ ...m, at: Date.now() }); else if (m.t === 'correct' && m.force) c.tp = m.tp; else if (m.t === 'feed' || m.t === 'xp') c.msgs.push(m);
    });
    await new Promise((r) => ws.on('open', r));
    c.send = (m) => ws.send(JSON.stringify(m));
    c.send({ t: 'join', name, token });
    await until(() => c.you && !c.you.dead);
    /** Stand at a place (and stay there until told otherwise). */
    c.go = async (x, z, pose = {}) => { c.at = { x, z }; c.pose = pose; c.send({ t: 'dev', x, z }); await sleep(350); };
    const hold = setInterval(() => { if (c.at) c.send({ t: 'state', tp: c.tp, x: c.at.x, z: c.at.z, yaw: 0, pitch: 0, ...c.pose }); }, 120);
    t.after(() => { clearInterval(hold); ws.close(); });
    c.folk = (camp) => (c.snap?.bots || []).filter((b) => b.kind === 'local' && b.camp === camp.id);
    c.toast = (re, ms) => until(() => c.toasts.find((x) => re.test(x)), ms);
    return c;
  };
}
/** A spot `r` metres from a camp's fire, toward its front (where nothing stands between it and the people by the fire). */
const beside = (c, r, turn = 0) => { const a = Math.atan2(c.head[1], c.head[0]) + turn; return { x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r }; };
const campOf = (kind, n = 0) => map.locals.filter((c) => c.kind === kind)[n];

test('locals: told once to leave; go and nothing happens, come back and stay and the camp turns on you', async (t) => {
  const camp = campOf('timber'), K = LOCALS.kinds.timber, A = 'c1'.repeat(16);
  const far = beside(camp, 260);
  const join = await world(t, { [A]: person('Walker', far.x, far.z, { hp: 100000 }) }, { LOCALS_HOSTILE_MS: '5000' });
  const a = await join('Walker', A);
  // Coming near, you learn what it is and what its people keep; it is on your map from then on.
  assert.ok(!(a.camps || []).length, 'nothing known yet');
  await a.go(...Object.values(beside(camp, 200)));
  await a.toast(/Timber camp close by.*sawn lumber/);
  const seen = await until(() => a.camps?.find((c) => c.id === camp.id));
  assert.equal(seen.state, 'stocked');
  assert.equal(seen.mood, 0);
  assert.equal(seen.n, K.members);
  // Its people are home: some by the fire, some out walking the bounds.
  const folk = await until(() => a.folk(camp).length === K.members && a.folk(camp));
  assert.ok(folk.every((b) => b.name === K.member && b.lk && b.g && b.mood === 0 && b.maxHp === K.hp));
  assert.ok(folk.some((b) => Math.hypot(b.x - camp.x, b.z - camp.z) > 20), 'somebody is out on the round');
  // Off their ground they have nothing to say, however long you stand there.
  await a.go(...Object.values(beside(camp, camp.r + 12)));
  await sleep(1500);
  assert.equal(a.warns.length, 0);
  // On it, by the fire: told once, with a count.
  await a.go(...Object.values(beside(camp, 8)));
  const w = await until(() => a.warns.find((m) => m.text));
  assert.ok(K.says.includes(w.text) && w.who === K.member && w.ms === K.tactics.graceMs && w.r === camp.r);
  assert.equal((await until(() => a.camps.find((c) => c.id === camp.id && c.mood === 1))).mood, 1);
  // Go when told and that is the end of it.
  await a.go(...Object.values(beside(camp, camp.r + 40)));
  await until(() => a.warns.find((m) => m.off && !m.hostile), 8000);
  await sleep(1200);
  assert.ok(!a.toasts.some((x) => /done talking|had enough|shoot you/.test(x)));
  assert.ok(!a.shots.some((s) => a.folk(camp).some((b) => b.id === s.from)), 'nobody fired');
  assert.ok(a.folk(camp).every((b) => b.mood === 0));
  // Back for more: less time, and staying put by them this time is the last straw.
  const before = a.warns.length;
  await a.go(...Object.values(beside(camp, 8)));
  const w2 = await until(() => a.warns.slice(before).find((m) => m.text));
  assert.ok(w2.ms < w.ms, `less time the second time (${w2.ms} ms)`);
  await a.toast(/had enough of you|done talking/, 12000);
  assert.ok(a.warns.some((m) => m.hostile));
  await until(() => a.folk(camp).length && a.folk(camp).every((b) => b.mood === 2));
  await until(() => a.shots.some((s) => a.folk(camp).some((b) => b.id === s.from)), 15000);
  await until(() => a.you.hp < 100000, 20000);   // and they hit what they shoot at
  // Gone long enough, they let it go.
  await a.go(...Object.values(beside(camp, camp.r + 160)));
  await a.toast(/let it go/, 12000);
  await until(() => a.camps.find((c) => c.id === camp.id).mood === 0);
});

test('locals: the count is kept: still coming gets one last word, and nobody fires the moment a camp turns', async (t) => {
  assert.ok(LOCALS.crowdM >= 4 && LOCALS.hurryMs >= 2500 && LOCALS.lastWords.length >= 2 && LOCALS.drawMs[0] >= 800 && LOCALS.drawMs[1] >= LOCALS.drawMs[0] && LOCALS.drawProvokedMs[0] >= 200);
  const camp = campOf('timber'), K = LOCALS.kinds.timber, A = 'c4'.repeat(16);
  const far = beside(camp, camp.r + 60);
  const join = await world(t, { [A]: person('Dawdler', far.x, far.z, { hp: 100000 }) });
  const a = await join('Dawdler', A);
  await until(() => a.folk(camp).length === K.members);
  const theirs = (s) => a.folk(camp).some((b) => b.id === s.from);
  // Just inside the edge, in plain view: told to leave, with the whole count.
  await a.go(...Object.values(beside(camp, camp.r - 8)));
  const w = await until(() => a.warns.find((m) => m.text), 30000);
  assert.equal(w.ms, K.tactics.graceMs);
  // Standing where you were told, however near one of them walks by, the count is the count.
  await sleep(2600);
  assert.ok(!a.warns.some((m) => m.hostile || m.hurry), 'nothing more is said for standing still');
  // Keep coming instead: one last word, and little of the count left.
  await a.go(...Object.values(beside(camp, camp.r - 8 - LOCALS.crowdM - 3)));
  const h = await until(() => a.warns.find((m) => m.hurry));
  assert.ok(LOCALS.lastWords.includes(h.text) && h.ms <= LOCALS.hurryMs && h.ms >= 1000, `a last word and ${h.ms} ms`);
  assert.ok(!a.warns.some((m) => m.hostile));
  // They turn when that runs out, not before; and then nobody fires at once.
  const turned = await until(() => a.warns.find((m) => m.hostile), 8000);
  assert.ok(turned.at - h.at >= h.ms - 400, `turned ${turned.at - h.at} ms after the last word`);
  assert.ok(!a.shots.some((s) => theirs(s) && s.at < turned.at), 'not a shot before the count was up');
  const first = await until(() => a.shots.find((s) => theirs(s)), 15000);
  assert.ok(first.at - turned.at >= LOCALS.drawMs[0] - 250, `the first shot came ${first.at - turned.at} ms after they turned`);
});

test('locals: a camp\'s stores are a choice to take, seen taking them is a fight, and an emptied camp comes back', async (t) => {
  const camp = campOf('timber', 1), K = LOCALS.kinds.timber, A = 'c2'.repeat(16);
  const near = beside(camp, 150);
  const join = await world(t, { [A]: person('Taker', near.x, near.z, { hp: 100000 }) }, { LOCALS_RESTOCK_MS: '6000', LOCALS_REGROUP_MS: '3000', LOCALS_HOSTILE_MS: '4000' });
  const a = await join('Taker', A);
  await until(() => a.folk(camp).length === K.members);
  // What they keep lies by the fire: lumber by the stack, and the axe nobody else has.
  await a.go(...Object.values(beside(camp, 30)));
  const stores = await until(() => { const l = (a.snap?.loot || []).filter((q) => q.lc); return l.length >= 4 && l; });
  assert.equal(stores.filter((l) => l.kind === 'wood' && /lumber/.test(l.name)).length, 3);
  const axe = stores.find((l) => l.kind === 'tool' && l.name === 'Felling axe');
  assert.ok(axe, 'the felling axe');
  assert.ok(stores.every((l) => Math.hypot(l.x - camp.x, l.z - camp.z) < 12));
  // Walking over it takes nothing.
  await a.go(axe.x + 0.8, axe.z);
  a.send({ t: 'takeLoot', id: axe.id, auto: 1 });
  await sleep(600);
  assert.ok((a.snap.loot || []).some((l) => l.id === axe.id) && !a.you.inv.pack.some((i) => i.kind === 'tool'), 'still theirs');
  // Taking it in front of them is another matter.
  a.send({ t: 'takeLoot', id: axe.id });
  const mine = await until(() => a.you.inv.pack.find((i) => i.kind === 'tool' && i.name === 'Felling axe'));
  assert.equal(mine.gain, LOCALS.gear.fellingAxe.gain);
  assert.ok(mine.maxDur > 0 && mine.dur === mine.maxDur);
  await a.toast(/saw you take it|had enough of you|done talking/);
  assert.equal((await until(() => a.camps?.find((c) => c.id === camp.id && c.state === 'picked'))).mood, 2);
  // They come for you; put them down and what is left is yours.
  const eye = () => map.terrain.height(a.at.x, a.at.z) + 1.6;
  const end = Date.now() + 60000;
  while (a.folk(camp).length && Date.now() < end) {
    const b = a.folk(camp).sort((p, q) => Math.hypot(p.x - a.at.x, p.z - a.at.z) - Math.hypot(q.x - a.at.x, q.z - a.at.z))[0];
    const by = map.terrain.height(b.x, b.z) + (b.crouch ? 0.8 : 1.1);
    a.pose = { aim: true };
    a.send({ t: 'shoot', dir: [b.x - a.at.x, by - eye(), b.z - a.at.z], at: [b.x, by, b.z], tid: b.id });
    await sleep(110);
    if (!a.you.mag && !a.you.reloading) { a.send({ t: 'reload' }); await until(() => a.you.mag > 0, 8000); }
  }
  assert.equal(a.folk(camp).length, 0, 'all four down');
  await a.toast(/Nobody left at the timber camp/);
  assert.equal(a.msgs.filter((m) => m.t === 'xp' && /Logger down/.test(m.reason) && m.amount >= LOCALS.xp.kill).length, K.members, 'paid for each');
  assert.equal(a.you.kills, K.members);
  assert.equal(a.camps.find((c) => c.id === camp.id).n, 0);
  const wood0 = a.you.wood || 0;
  for (const l of stores.filter((q) => q.id !== axe.id)) { await a.go(l.x + 0.8, l.z); a.send({ t: 'takeLoot', id: l.id }); await sleep(250); }
  await until(() => (a.you.wood || 0) >= wood0 + 3 * K.stores[0].amount[0]);
  assert.equal((await until(() => a.camps.find((c) => c.id === camp.id && c.state === 'cleared'))).state, 'cleared');
  await until(() => a.msgs.some((m) => m.t === 'feed' && /Taker cleaned out a timber camp/.test(m.text)));
  assert.ok(a.msgs.some((m) => m.t === 'xp' && /Timber camp cleaned out/.test(m.reason) && m.amount === LOCALS.xp.cleared));
  // Not while you stand there; but walk off a way and the stores and the people are back.
  await sleep(1500);
  assert.equal(a.camps.find((c) => c.id === camp.id).state, 'cleared');
  await a.go(...Object.values(beside(camp, 210)));
  await until(() => a.camps.find((c) => c.id === camp.id && c.state === 'stocked' && c.n === K.members), 20000);
  await until(() => a.folk(camp).length === K.members, 10000);
});

test('locals: a hog camp keeps catch dogs: they come for whoever the camp has turned on, and somebody who did them no harm is let run', async (t) => {
  const camp = campOf('hog'), K = LOCALS.kinds.hog, A = 'c3'.repeat(16);
  const near = beside(camp, 150);
  const join = await world(t, { [A]: person('Stranger', near.x, near.z, { hp: 100000 }) });
  const a = await join('Stranger', A);
  const dogs = () => (a.snap?.bots || []).filter((b) => b.kind === 'dog' && Math.hypot(b.x - camp.x, b.z - camp.z) < LOCALS.dog.leash + 20);
  await until(() => a.folk(camp).length === K.members && dogs().length === K.dogs);
  assert.ok(dogs().every((d) => d.name === LOCALS.dog.name && Math.hypot(d.x - camp.x, d.z - camp.z) < 25), 'by the fire until there is trouble');
  // Stand on their ground past the count.
  const spot = beside(camp, 20);
  await a.go(spot.x, spot.z);
  await until(() => a.warns.find((m) => m.text));
  await a.toast(/had enough of you|done talking/, 20000);
  const hp = a.you.hp;
  await until(() => dogs().some((d) => Math.hypot(d.x - spot.x, d.z - spot.z) < 2.5), 15000);
  await until(() => a.you.hp < hp, 10000);
  // They want you gone, not dead: well clear of their ground nobody follows, and nothing more comes your way.
  assert.ok(LOCALS.letGoM >= 15 && LOCALS.grudgeMs >= 5000 && camp.r + LOCALS.letGoM + 8 < LOCALS.dog.leash);
  const clear = beside(camp, camp.r + LOCALS.letGoM + 8), fromFire = (d) => Math.hypot(d.x - camp.x, d.z - camp.z);
  await a.go(clear.x, clear.z);
  await sleep(600);
  const left = a.you.hp;
  await sleep(4500);
  assert.ok(dogs().every((d) => fromFire(d) < 45), `the dogs turn back (${dogs().map((d) => Math.round(fromFire(d))).join(', ')} m from the fire)`);
  assert.ok(a.you.hp >= left, 'nobody fires at somebody who went');
  assert.equal(a.camps.find((c) => c.id === camp.id).mood, 2, 'which is not to say they have let it go');
  // Step back onto their ground before they have, and the dogs are on you again.
  const back = beside(camp, camp.r - 4);
  await a.go(back.x, back.z);
  await until(() => dogs().some((d) => Math.hypot(d.x - back.x, d.z - back.z) < 2.5), 15000);
  // Shoot on it, and there is no running from that: they come as far as their leash.
  a.send({ t: 'shoot', dir: [0, 1, 0] });
  await sleep(300);
  await a.go(clear.x, clear.z);
  await until(() => dogs().some((d) => Math.hypot(d.x - clear.x, d.z - clear.z) < 2.5), 15000);
});
