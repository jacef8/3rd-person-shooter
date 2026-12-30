// The drawn buildings' geometry (client/chunkgeo.js: it runs on the worker thread, and here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { pushFurniture, pushHouseDetail, buildChunkBuffers, albedoOf, pushHomeRoof, newBuf, COLORS, CEILING, CEILINGS, SHACK_RISE, SHACK_EAVE } from '../client/chunkgeo.js';
import { generateMap } from '../shared/world.js';

const near = (a, b, eps = 1e-4) => Math.abs(a - b) < eps;

test('wall and roof colours are turned into albedo once, on the finished buffers', () => {
  assert.deepEqual([...albedoOf(new Float32Array([0, 0.5, 1]))].map((v) => +v.toFixed(4)), [0, 0.2176, 1]);
  // A plank wall of a river shack: every corner of its sides carries the wall colour to the power 2.2.
  const wall = { id: 7, type: 'plankwall', houseId: 3, minX: 0, minZ: 0, maxX: 12, maxZ: 0.3, y0: 2, h: 3.4 };
  const out = buildChunkBuffers({ boxes: [wall], bldgs: [] });
  assert.ok(out.planks, 'a plank wall is drawn with the plank texture');
  const want = COLORS.plankwall.map((v) => v ** 2.2), col = out.planks.col;
  let sides = 0;
  for (let i = 0; i < col.length; i += 3) {
    const k = col[i] / want[0];   // (the top is a shade darker: the same colour, scaled)
    assert.ok(near(col[i + 1] / want[1], k, 1e-3) && near(col[i + 2] / want[2], k, 1e-3), 'the wall colour, whatever its shade');
    if (near(k, 1, 1e-3)) sides++;
  }
  assert.ok(sides >= 16, 'four sides at the full colour');
});

test('a shack gets a tin roof that matches the limit the camera is held under', () => {
  const home = { id: 3, minX: 100, minZ: 200, maxX: 112, maxZ: 212, top: 5.4 };
  const buf = newBuf(false);
  pushHomeRoof(buf, home);
  let lo = Infinity, hi = -Infinity, z0 = Infinity, z1 = -Infinity, x0 = Infinity, x1 = -Infinity;
  for (let i = 0; i < buf.pos.length; i += 3) {
    x0 = Math.min(x0, buf.pos[i]); x1 = Math.max(x1, buf.pos[i]);
    lo = Math.min(lo, buf.pos[i + 1]); hi = Math.max(hi, buf.pos[i + 1]);
    z0 = Math.min(z0, buf.pos[i + 2]); z1 = Math.max(z1, buf.pos[i + 2]);
  }
  assert.ok(near(lo, home.top) && near(hi, home.top + SHACK_RISE), `eaves at the wall top, ridge ${SHACK_RISE} m above (got ${lo}..${hi})`);
  assert.ok(near(z0, home.minZ - SHACK_EAVE) && near(z1, home.maxZ + SHACK_EAVE) && near(x0, home.minX - SHACK_EAVE) && near(x1, home.maxX + SHACK_EAVE), 'overhanging the walls by the eave');
  // The ridge runs along x, over the middle (client/worldview.js roofOver works from that).
  for (let i = 0; i < buf.pos.length; i += 3) if (near(buf.pos[i + 1], hi)) assert.ok(near(buf.pos[i + 2], (home.minZ + home.maxZ) / 2), 'the ridge is over the middle');
  // And through the chunk builder it lands in the roof buffer, colours as albedo.
  const out = buildChunkBuffers({ boxes: [], bldgs: [], homes: [home] });
  assert.ok(out.roof && out.roof.pos.length === buf.pos.length);
  assert.ok(near(out.roof.col[0], buf.col[0] ** 2.2, 1e-4));
});

test("the box over a room is drawn with a painted ceiling underneath, not the outside wall's colour", () => {
  // A house's lid (shared/world.js marks it): sides and top stay with the wall, the underside goes to the
  // plain buffer in the ceiling colour.
  const lid = { id: 9, type: 'home', bldg: 4, lid: 1, minX: 0, minZ: 0, maxX: 8, maxZ: 6, y0: 2.7, h: 0.3 };
  const down = (buf) => { let n = 0; for (let i = 1; i < buf.nor.length; i += 3) if (buf.nor[i] === -1) n++; return n; };
  const out = buildChunkBuffers({ boxes: [lid], bldgs: [] });
  assert.equal(down(out.plain), 4, 'one face looking down, in the plain buffer');
  assert.ok(Object.entries(out).every(([k, b]) => k === 'plain' || down(b) === 0), 'and in no other');
  const want = CEILING.map((v) => v ** 2.2);
  for (let i = 0; i < out.plain.col.length; i += 3) for (let k = 0; k < 3; k++) assert.ok(near(out.plain.col[i + k], want[k], 1e-3), 'in the ceiling colour, as albedo');
  // A barn's is bare boards; a box that is no lid keeps its own colour underneath.
  const barn = buildChunkBuffers({ boxes: [{ ...lid, type: 'barn' }], bldgs: [] });
  assert.ok(near(barn.plain.col[0], CEILINGS.barn[0] ** 2.2, 1e-3));
  const wall = buildChunkBuffers({ boxes: [{ ...lid, lid: undefined }], bldgs: [] });
  assert.ok(!wall.plain || down(wall.plain) === 0, 'an ordinary box is all one material');
});

test('every walk-in building has a lid over each room, and nothing else is one', () => {
  const map = generateMap(1337, 600, {});
  const lids = map.boxes.filter((b) => b.lid);
  assert.ok(lids.length > 0, 'the made-up town has buildings with ceilings');
  for (const b of lids) assert.ok((b.y0 || 0) > 2 && ['building', 'home', 'barn', 'warehouse', 'civic', 'farmhouse'].includes(b.type), `a lid is a building's, above head height (${b.type} at ${b.y0})`);
});

test('house glass faces outward on rotated homes and stays within the trim', () => {
  for (const ang of [0, 0.73]) {
    const trim = newBuf(), glass = newBuf();
    const r = { rects: [[-4, -3, 4, 3]], cx: 13, cz: -5, ang, top: 3.4, doors: [], look: 12 };
    pushHouseDetail(trim, glass, r, [0.3, 0.3, 0.3]);
    assert.ok(glass.pos.length > 0);
    assert.equal(glass.idx.length, glass.pos.length / 2);
    for (let i = 0; i < glass.pos.length; i += 3) {
      const nx = glass.nor[i], nz = glass.nor[i + 2];
      const depth = (glass.pos[i] - r.cx) * nx + (glass.pos[i + 2] - r.cz) * nz;
      assert.ok(near(depth, 4.078) || near(depth, 3.078));
    }
  }
});

test('porch shingles face up on all four walls of a rotated home', () => {
  const ang = 0.73, ca = Math.cos(ang), sa = Math.sin(ang);
  for (const [dx, dz] of [[0, 4], [0, -4], [5, 0], [-5, 0]]) {
    const styles = new Set();
    for (let look = 1; look <= 12; look++) {
      const door = { x: dx * ca - dz * sa, z: dx * sa + dz * ca, top: 2.3 };
      const r = { rects: [[-5, -4, 5, 4]], cx: 0, cz: 0, ang, top: 3.5, doors: [door], look };
      const roof = newBuf(), glass = newBuf();
      pushHouseDetail(newBuf(), glass, r, [0.3, 0.3, 0.3], glass, roof);
      styles.add(roof.idx.length / 6);
      assert.ok(roof.pos.every(Number.isFinite));
      for (let i = 1; i < roof.nor.length; i += 3) assert.ok(roof.nor[i] > 0.9);
    }
    assert.deepEqual(styles, new Set([1, 2]));
  }
});

test('upholstery stays in the furniture buffer with bounded, valid geometry', () => {
  for (const [furn, fl, fd, h] of [['bed', 1.6, 2.1, 0.6], ['chair', 0.85, 0.85, 0.9], ['couch', 2.1, 0.9, 0.85]]) {
    const b = newBuf();
    pushFurniture(b, { furn, fl, fd, h, cx: 2, cz: 3, fr: [Math.sin(0.7), Math.cos(0.7)], fs: 13 });
    assert.equal(b.pos.length, b.nor.length);
    assert.equal(b.pos.length, b.col.length);
    assert.ok(b.idx.length > 0 && b.idx.length <= 600 * 3, furn);
    assert.ok(b.idx.every(i => i >= 0 && i < b.pos.length / 3));
    assert.ok(b.pos.every(Number.isFinite) && b.col.every(Number.isFinite));
    for (let i = 0; i < b.nor.length; i += 3) assert.ok(near(Math.hypot(...b.nor.slice(i, i + 3)), 1));
  }
});
