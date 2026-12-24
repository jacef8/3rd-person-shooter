// Front porch railings and posts (shared/world.js) are solid, matching the drawing in
// client/chunkgeo.js pushHouseDetail. The step opening and the front door stay clear.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { generateMap, moveWithCollision, PLAYER_RADIUS, circleOverlapsBox } from '../shared/world.js';
import { parseElevation, parseLandcover } from '../shared/terrain.js';
import { withCounty } from '../shared/county.js';
import { wallRuns } from '../shared/bldg.js';

const REAL = new URL('../data/real/', import.meta.url);
const rows = (name) => JSON.parse(fs.readFileSync(new URL(name, REAL))).rows;
const map = generateMap(1337, 30000, withCounty({
  structures: rows('structures.json'), roads: rows('roads.json'),
  elevation: parseElevation(zlib.gunzipSync(fs.readFileSync(new URL('elevation.bin.gz', REAL)))),
  landcover: parseLandcover(zlib.gunzipSync(fs.readFileSync(new URL('landcover.bin.gz', REAL)))),
  infrastructure: JSON.parse(fs.readFileSync(new URL('infrastructure.json', REAL), 'utf8')),
}, JSON.parse(fs.readFileSync(new URL('county.json', REAL), 'utf8'))));

const homes = map.buildings.filter((r) => r.real && r.rects && r.type === 'home' && r.doors?.length && r.pad !== undefined);
const porchOf = (r) => map.boxes.filter((b) => b.porch && b.bldg === r.bldg);

/** Building frame, same as chunkgeo.js pushHouseDetail. */
function frame(r) {
  const ang = r.ang || 0, ca = Math.cos(ang), sa = Math.sin(ang), ox = r.cx, oz = r.cz;
  return {
    ang, ca, sa, ox, oz,
    L: (x, z) => { const dx = x - ox, dz = z - oz; return [dx * ca + dz * sa, -dx * sa + dz * ca]; },
    W: (lx, lz) => [ox + lx * ca - lz * sa, oz + lx * sa + lz * ca],
  };
}

function porchGeom(r) {
  const f = frame(r), fy = r.pad ?? r.floor ?? 0;
  const front = r.doors[0], [lx, lz] = f.L(front.x, front.z);
  const runs = wallRuns(r.rects);
  const run = runs.find((q) => (q.nz ? Math.abs(lz - q.at) < 0.5 : Math.abs(lx - q.at) < 0.5));
  if (!run) return null;
  const u = run.nz ? lx : lz, pw = Math.min(run.len - 0.4, 4.2), dep = 2.1, pu = pw / 2 - 0.12;
  const at = (uu, out) => (run.nz ? [uu, run.at + run.nz * out] : [run.at + run.nx * out, uu]);
  const outN = run.nz ? [0, run.nz] : [run.nx, 0];
  const along = run.nz ? [1, 0] : [0, 1];
  return { f, fy, run, u, pw, dep, pu, at, outN, along, front };
}

function walk(x, z, dx, dz) {
  const solids = map.grid.near(x + dx / 2, z + dz / 2, Math.hypot(dx, dz) / 2 + 6);
  return moveWithCollision(x, z, dx, dz, PLAYER_RADIUS, solids, map.terrain, map.terrain.height(x, z));
}

function clearStart(x, z) {
  return !map.grid.near(x, z, 2).some((b) => circleOverlapsBox(x, z, PLAYER_RADIUS, b));
}

function pickHome(pred) {
  for (const r of homes) {
    if (!pred(r)) continue;
    const g = porchGeom(r);
    if (!g || porchOf(r).length < 6) continue;
    const spots = [
      g.at(g.u, g.dep + 1.7),
      g.at(g.u - g.pu - 1.3, 1.05),
      g.at(g.u + g.pu + 1.3, 1.05),
      g.at(g.u + (g.pu + 0.7) / 2, g.dep + 1.15),
    ];
    if (spots.some(([lx, lz]) => { const [x, z] = g.f.W(lx, lz); return !clearStart(x, z) || map.terrain.height(x, z) < 0.4; })) continue;
    return { r, g };
  }
  return null;
}

function blockedByRail(home, uu, out0, du, dout) {
  const { g } = home;
  const [x0, z0] = g.f.W(...g.at(uu, out0));
  const [x1, z1] = g.f.W(...g.at(uu + du, out0 + dout));
  if (!clearStart(x0, z0)) return false;
  const p = walk(x0, z0, x1 - x0, z1 - z0);
  const [lx, lz] = g.f.L(p.x, p.z);
  const along = g.run.nz ? lx : lz, out = g.run.nz ? (lz - g.run.at) * g.run.nz : (lx - g.run.at) * g.run.nx;
  // Still on the starting side of the rail: didn't walk through it.
  if (Math.abs(du) > Math.abs(dout)) return Math.sign(du) > 0 ? along < uu + du - 0.15 : along > uu + du + 0.15;
  return dout < 0 ? out > out0 + dout + 0.2 : out < out0 + dout - 0.2;
}

test('homes with a front porch get solid rail and post collision', () => {
  const withPorch = homes.filter((r) => porchOf(r).length >= 6);
  assert.ok(withPorch.length > 50, `porch collision on ${withPorch.length} homes`);
  for (const r of withPorch.slice(0, 40)) {
    const rails = porchOf(r);
    assert.equal(rails.length, 6, 'two posts, two side rails, two front rails');
    assert.ok(rails.every((b) => b.type === 'rail' && b.h >= 1), 'porch pieces are solid rails');
  }
});

function checkHouse(label, home) {
  const { r, g } = home;
  // Side rail: walk in from outside the porch, sideways into the left-hand rail.
  const sideOut = 1.05;
  assert.ok(blockedByRail(home, g.u - g.pu - 1.3, sideOut, 1.6, 0), `${label}: walking into a side rail is blocked`);
  assert.ok(blockedByRail(home, g.u + g.pu + 1.3, sideOut, -1.6, 0), `${label}: walking into the other side rail is blocked`);
  // Front rail: walk toward the house into a front-rail segment, not the step opening.
  const frontU = g.u + (g.pu + 0.7) / 2;
  assert.ok(blockedByRail(home, frontU, g.dep + 1.15, 0, -1.5), `${label}: walking into a front rail is blocked`);
  // Straight up the steps, through the opening, onto the porch and in the front door.
  const [sx, sz] = g.f.W(...g.at(g.u, g.dep + 1.7));
  const [tx, tz] = [g.front.x - g.front.out[0] * 1.8, g.front.z - g.front.out[1] * 1.8];
  const p = walk(sx, sz, tx - sx, tz - sz);
  const inside = p.x > r.minX && p.x < r.maxX && p.z > r.minZ && p.z < r.maxZ;
  const distIn = Math.hypot(p.x - tx, p.z - tz);
  assert.ok(inside || distIn < 0.7, `${label}: walked up the steps and through the door (ended ${p.x.toFixed(2)},${p.z.toFixed(2)})`);
  // The opening itself is not filled by a porch box.
  const [ox, oz] = g.f.W(...g.at(g.u, g.dep - 0.09));
  assert.ok(!porchOf(r).some((b) => circleOverlapsBox(ox, oz, 0.2, b)), `${label}: step opening stays clear`);
}

test('axis-aligned house: porch rails block, the steps and front door stay open', () => {
  const home = pickHome((r) => Math.abs(r.ang || 0) < 0.02);
  assert.ok(home, 'an axis-aligned house with a clear porch approach');
  checkHouse('axis-aligned', home);
});

test('rotated house: porch rails block, the steps and front door stay open', () => {
  const home = pickHome((r) => Math.abs(r.ang || 0) > 0.2);
  assert.ok(home, 'a rotated house with a clear porch approach');
  checkHouse('rotated', home);
});

test('porch rails do not seal the front door of homes', () => {
  let tried = 0, walked = 0;
  for (const r of homes) {
    const g = porchGeom(r);
    if (!g || porchOf(r).length < 6) continue;
    const [sx, sz] = g.f.W(...g.at(g.u, g.dep + 1.7));
    if (!clearStart(sx, sz) || map.terrain.height(sx, sz) < 0.4) continue;
    tried++;
    const [tx, tz] = [g.front.x - g.front.out[0] * 1.8, g.front.z - g.front.out[1] * 1.8];
    const p = walk(sx, sz, tx - sx, tz - sz);
    if ((p.x > r.minX && p.x < r.maxX && p.z > r.minZ && p.z < r.maxZ) || Math.hypot(p.x - tx, p.z - tz) < 0.8) walked++;
    if (tried >= 40) break;
  }
  assert.ok(tried >= 20, `tried ${tried} porches`);
  assert.ok(walked / tried > 0.9, `walked in through ${walked}/${tried} porch doors`);
});
