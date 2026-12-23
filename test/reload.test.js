import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// Exercise the real handlers without starting a world or exporting server internals.
const server = readFileSync(new URL('../server/index.js', import.meta.url), 'utf8');
const client = readFileSync(new URL('../client/main.js', import.meta.url), 'utf8');
function section(src, start, end) {
  const i = src.indexOf(start), j = src.indexOf(end, i + start.length);
  assert.ok(i >= 0 && j > i, start);
  return src.slice(i, j);
}
function setup() {
  const gun = { id: 'a', mag: 30, reloadMs: 2200 };
  const p = { inv: { primary: gun, secondary: { id: 'b' }, pack: [] },
    active: 'primary', mags: { a: 5, b: 2 }, ammo: 100, rockets: 1, reloadUntil: 0 };
  const env = { p, Date: { now: () => 100 }, weaponStats: w => w,
    GUN_SLOTS: ['primary', 'primary2', 'secondary'], maxArmor: () => 0,
    packSize: () => 10, tutEvent() {}, state: { me: p }, performance: { now: () => env.now },
    now: 0, sounds: 0, sfx: { reload() { env.sounds++; } } };
  const helpers = ['activeWeapon', 'stats', 'dirty'].map(name =>
    section(server, 'function ' + name + '(', '\n')).join('\n');
  const inventory = section(server, 'function invAction(', "} else if (msg.action === 'drop')") + '}}';
  const reload = section(server, 'function cancelReload(', 'function handleReload(')
    + section(server, 'function handleReload(', '\n}') + '\n}';
  const fx = section(client, 'function stopReloadFx(', 'function startReloadFx(')
    + section(client, 'function startReloadFx(', '\n}') + '\n}';
  const self = section(client, 'const previous = state.me;\n      if ((!m.reloading', 'startReloadFx();') + 'startReloadFx();';
  runInNewContext([helpers, inventory, reload, fx, 'function you(m) {' + self + '}'].join('\n'), env);
  env.handleReload(p);
  p.dirty = false;
  return env;
}

test('finish uses current reserve and space, even when empty', () => {
  for (const left of [0, 3, 100]) {
    const { p, tickReload, handleReload } = setup();
    const due = p.reloadUntil;
    p.ammo = left;
    p.inv.primary.mag = 12;
    p.mags.a = 7;
    tickReload(p, due - 1);
    assert.equal(p.mags.a, 7);
    handleReload(p);
    assert.equal(p.reloadUntil, due);
    tickReload(p, due);
    tickReload(p, due + 1);
    assert.equal(p.mags.a, Math.min(12, 7 + left));
    assert.equal(p.mags.a + p.ammo, 7 + left);
    assert.ok(p.ammo >= 0 && !p.reloadUntil && p.dirty);
  }
});

test('putting the same gun back before a tick cannot revive a reload', () => {
  const { p, invAction, tickReload } = setup();
  const due = p.reloadUntil;
  p.inv.primary.kind = 'weapon';
  invAction(p, { action: 'unequip', slot: 'primary' });
  assert.equal(p.active, 'secondary');
  assert.ok(!p.reloadUntil && p.dirty);
  invAction(p, { action: 'equip', itemId: 'a' });
  assert.equal(p.active, 'primary');
  tickReload(p, due);
  assert.deepEqual([p.ammo, p.mags.a], [100, 5]);
});

test('death and replacement cancel even before the deadline', () => {
  for (const change of [p => p.dead = true, p => p.inv.primary = { id: 'c' }]) {
    const { p, tickReload } = setup();
    change(p);
    tickReload(p, p.reloadUntil - 1);
    assert.ok(!p.reloadUntil && p.dirty);
    assert.deepEqual([p.ammo, p.mags.a], [100, 5]);
  }
});

test('launcher draws only from rockets', () => {
  const { p, cancelReload, handleReload, tickReload } = setup();
  cancelReload(p);
  Object.assign(p.inv.primary, { explosive: true, mag: 1, reloadMs: 3400 });
  p.mags.a = 0;
  handleReload(p);
  tickReload(p, p.reloadUntil);
  assert.deepEqual([p.ammo, p.rockets, p.mags.a], [100, 0, 1]);
});

test('consecutive reloads animate once each and a long reload stays active', () => {
  const e = setup();
  const { p, startReloadFx, you, state } = e;
  startReloadFx();
  you({ ...p, reloading: true });
  e.now = 500;
  startReloadFx();
  assert.equal(state.reloadAt, 0);
  you({ ...p, reloading: false });
  e.now = 5100;
  startReloadFx();
  assert.equal(state.reloadAt, 5100);
  you({ ...p, reloading: true });
  you({ ...p, reloading: false });
  p.inv.primary.reloadMs = 7040;
  e.now = 8000;
  startReloadFx();
  e.now += 6100;
  startReloadFx();
  assert.equal(state.reloadAt, 8000);
  assert.equal(state.reloadMs, 7040);
  assert.equal(e.sounds, 3);
});

test('shoot and both switch requests stay locked until the finish tick', () => {
  const e = setup();
  const { p } = e;
  p.inv.primary.rpm = 640;
  e.Date.now = () => p.reloadUntil;
  e.fire = () => {};
  const shoot = section(server, 'function handleShoot(', '\n}') + '\n}';
  const switches = section(server, "case 'swap': {   // next gun", "case 'interact':");
  runInNewContext(shoot + '\nfunction change(p, msg) { switch (msg.t) {' + switches + '}}', e);
  const shot = { dir: [0, 0, -1] };
  e.handleShoot(p, shot);
  e.change(p, { t: 'swap' });
  assert.equal(p.active, 'primary');
  e.change(p, { t: 'weapon', slot: 'secondary' });
  assert.equal(p.active, 'primary');
  assert.equal(p.mags.a, 5);
  e.invAction(p, { action: 'unequip', slot: 'primary' });
  e.Date.now = () => 5000;
  p.inv.secondary.rpm = 640;
  p.lastShot = 0;
  e.handleShoot(p, shot);
  assert.equal(p.mags.b, 1);
});
