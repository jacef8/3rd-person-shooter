// Ways round things (server/nav.js): a route from behind a house to inside it goes round the walls and
// in through the doorway, never through a wall; tiles are built a few at a time; far goals get no route.
import test from 'node:test';
import assert from 'node:assert/strict';
import { generateMap } from '../shared/world.js';
import { initNav, navTick, route, navStats, NAV } from '../server/nav.js';

const map = generateMap(1337);
const solids = (x, z, r) => map.grid.near(x, z, r);
const ready = initNav(map.terrain, solids, map.half + 64);

function ask(x, z, gx, gz) {
  for (let i = 0; i < 200; i++) {
    const r = route(x, map.terrain.height(x, z), z, gx, gz, map.terrain.height(gx, gz));
    if (r) return r;
    navTick();
  }
  return null;
}
const inside = (b, x, z, m) => x > b.minX - m && x < b.maxX + m && z > b.minZ - m && z < b.maxZ + m;

test('from behind a house to inside it: round the walls and in through the doorway', async () => {
  assert.ok(await ready, 'the mesh starts');
  // A stash house with its doorway on the far side from where we start.
  const h = map.houses.find((q) => q.door && q.kind === 'house' && solids(q.x, q.z, 12).filter((b) => b.houseId === q.id && b.type === 'housewall').length >= 3);
  assert.ok(h, 'a house');
  const walls = solids(h.x, h.z, 14).filter((b) => b.houseId === h.id && b.type === 'housewall');
  const d = h.door, dcx = (d.minX + d.maxX) / 2, dcz = (d.minZ + d.maxZ) / 2;
  // Start 6 m out behind the house (opposite its doorway), end in the middle of it.
  const ox = h.x - (dcx - h.x), oz = h.z - (dcz - h.z), l = Math.hypot(ox - h.x, oz - h.z);
  const sx = h.x + (ox - h.x) / l * (l + 6), sz = h.z + (oz - h.z) / l * (l + 6);
  const pts = ask(sx, sz, h.x, h.z);
  assert.ok(pts && pts.length >= 3, `a route with corners: ${JSON.stringify(pts)}`);
  const end = pts[pts.length - 1];
  assert.ok(Math.hypot(end[0] - h.x, end[1] - h.z) < 1, 'it ends inside, where we asked');
  assert.ok(pts.some(([x, z]) => Math.hypot(x - dcx, z - dcz) < 1.5), 'it goes in through the doorway');
  // Walk it in 10 cm steps: never inside a wall.
  let px = sx, pz = sz;
  for (const [x, z] of pts) {
    const n = Math.ceil(Math.hypot(x - px, z - pz) / 0.1);
    for (let i = 1; i <= n; i++) {
      const qx = px + (x - px) * i / n, qz = pz + (z - pz) * i / n;
      for (const w of walls) assert.ok(!inside(w, qx, qz, 0.15), `through a wall at ${qx.toFixed(1)}, ${qz.toFixed(1)}`);
    }
    px = x; pz = z;
  }
});

test('tiles are built a few at a time; a goal too far off gets no route', async () => {
  assert.ok(await ready);
  const t = map.towns[0], before = navStats.built;
  route(t.x, map.terrain.height(t.x, t.z), t.z, t.x + 80, t.z + 80);
  navTick();
  assert.ok(navStats.built - before <= NAV.buildsPerTick, 'no more than a few tiles in one tick');
  const far = NAV.tile * NAV.cs * (NAV.maxSpan + 1);
  assert.equal(route(t.x, 0, t.z, t.x + far, t.z), null, 'too far: walk straight, as before');
});
