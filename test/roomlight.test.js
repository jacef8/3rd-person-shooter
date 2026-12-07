// A room's own light stops at the room's walls (client/roomlight.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installRoomLight, roomShape, setRoom, roomShare } from '../client/roomlight.js';
import { insideBuilding } from '../shared/world.js';

const SKY = new THREE.Color(1, 1, 1), FLOOR = new THREE.Color(0.5, 0.5, 0.5);
// An L-shaped house standing at an angle: two pieces that meet along one edge (as the real ones do).
const HOUSE = { cx: 4000, cz: -7000, ang: 0.6, rects: [[-9.4, -6.8, 6.3, 12.2], [1.3, -14.8, 10.3, -6.8]], top: 12 };
const world = (b, lx, lz) => [b.cx + lx * Math.cos(b.ang) - lz * Math.sin(b.ang), b.cz + lx * Math.sin(b.ang) + lz * Math.cos(b.ang)];

test("three.js's lighting code is taught the room, once", () => {
  const chunks = { lights_pars_begin: THREE.ShaderChunk.lights_pars_begin, lights_fragment_begin: THREE.ShaderChunk.lights_fragment_begin };
  const probe = installRoomLight(chunks);
  assert.ok(probe?.isLightProbe, 'the light that carries the room');
  assert.ok(chunks.lights_fragment_begin.includes('dzSkyOrRoom( getHemisphereLightIrradiance('), 'the sky light goes through the room test');
  assert.ok(!chunks.lights_fragment_begin.includes('getLightProbeIrradiance'), 'the numbers are not read as a light probe');
  const once = chunks.lights_pars_begin;
  assert.ok(installRoomLight(chunks), 'asking again is harmless');
  assert.equal(chunks.lights_pars_begin, once);
  assert.equal(chunks.lights_pars_begin.split('vec3 dzSkyOrRoom').length, 2, 'declared once');
  // A three.js whose lighting code reads differently is left alone.
  const other = { lights_pars_begin: 'x', lights_fragment_begin: 'irradiance += somethingElse();' };
  assert.equal(installRoomLight(other), null);
  assert.deepEqual(other, { lights_pars_begin: 'x', lights_fragment_begin: 'irradiance += somethingElse();' });
});

test('the light fills the room and stops at its walls, wherever the camera stands', () => {
  const probe = new THREE.LightProbe(), room = roomShape(HOUSE);
  for (const cam of [{ x: 3998, y: 10, z: -7003 }, { x: 4003.5, y: 10.6, z: -6995 }]) {
    setRoom(probe, room, cam, 1, SKY, FLOOR);
    let inside = 0, outside = 0;
    for (let lx = -14; lx <= 14; lx += 0.37) {
      for (let lz = -18; lz <= 16; lz += 0.41) {
        const [x, z] = world(HOUSE, lx, lz), share = roomShare(probe, x - cam.x, 10.5 - cam.y, z - cam.z);
        if (insideBuilding(HOUSE, x, z, 0)) { inside++; assert.equal(share, 1, `inside at ${lx.toFixed(2)}, ${lz.toFixed(2)}`); }
        else if (!insideBuilding(HOUSE, x, z, -0.51)) { outside++; assert.equal(share, 0, `outside at ${lx.toFixed(2)}, ${lz.toFixed(2)}`); }
        else assert.ok(share >= 0 && share <= 1);
      }
    }
    assert.ok(inside > 500 && outside > 500);
  }
  // Where the two pieces meet there is no seam, and the corner the L leaves open is outdoors.
  setRoom(probe, room, { x: 4000, y: 10, z: -7000 }, 1, SKY, FLOOR);
  const at = (lx, lz, y = 10.5) => { const [x, z] = world(HOUSE, lx, lz); return roomShare(probe, x - 4000, y - 10, z + 7000); };
  assert.equal(at(3.5, -6.8), 1, 'on the line between the pieces');
  assert.equal(at(-4, -10), 0, 'the open corner of the L');
  // Up to the top of the walls (and a little over), not above the roof.
  assert.equal(at(0, 0, 12.2), 1);
  assert.equal(at(0, 0, 13), 0);
  const edge = at(0, 0, 12.55);
  assert.ok(edge > 0 && edge < 1, 'fading just over the walls');
  // Just outside a wall, the light is spilling out: less with every step.
  assert.ok(at(-9.5, 0) > at(-9.7, 0) && at(-9.7, 0) > at(-9.85, 0) && at(-9.95, 0) === 0);
});

test('how much of the light is on, and off outdoors', () => {
  const probe = new THREE.LightProbe(), room = roomShape(HOUSE), cam = { x: 4000, y: 10, z: -7000 };
  setRoom(probe, room, cam, 0.4, SKY, FLOOR);
  assert.ok(Math.abs(roomShare(probe, 0, 0.5, 0) - 0.4) < 1e-6, 'on the way in or out');
  assert.deepEqual(probe.sh.coefficients[5].toArray(), [1, 1, 1]);
  assert.deepEqual(probe.sh.coefficients[6].toArray(), [0.5, 0.5, 0.5]);
  setRoom(probe, room, cam, 0, SKY, FLOOR);
  assert.equal(roomShare(probe, 0, 0.5, 0), 0);
  assert.equal(probe.sh.coefficients[1].z, 0, 'the shader skips the room altogether');
  setRoom(probe, null, cam, 1, SKY, FLOOR);
  assert.equal(probe.sh.coefficients[1].z, 0, 'no room: none');
});

test('a plain box, a shack under a pitched roof, and a building in many pieces', () => {
  const probe = new THREE.LightProbe(), cam = { x: 105, y: 3, z: 205 };
  // A river shack: twelve metres square, walls to 5.4 m, the tin roof 1.3 m higher at the ridge.
  setRoom(probe, roomShape({ minX: 100, minZ: 200, maxX: 112, maxZ: 212, top: 5.4, rise: 1.3 }, 1.3), cam, 1, SKY, FLOOR);
  assert.equal(roomShare(probe, 1, 0, 1), 1);
  assert.equal(roomShare(probe, 0, 6.6 - 3, 0), 1, 'the underside of the roof at the ridge');
  assert.equal(roomShare(probe, 0, 8 - 3, 0), 0);
  assert.equal(roomShare(probe, -6, 0, 1), 0, 'a metre outside the west wall');
  assert.equal(roomShare(probe, 6.9, 0, 6.9), 1, 'the far corner');
  // More than three pieces: the box round them all.
  const big = { cx: 0, cz: 0, ang: 0, top: 5, rects: [[0, 0, 10, 10], [10, 0, 20, 4], [20, 0, 30, 10], [30, 0, 40, 4], [40, 0, 50, 10]] };
  const shape = roomShape(big);
  assert.deepEqual(shape.flat.slice(0, 4), [0, 0, 50, 10]);
  assert.ok(shape.flat.slice(4).every((v) => v > 1e5), 'the other two are nowhere');
  setRoom(probe, shape, { x: 5, y: 2, z: 5 }, 1, SKY, FLOOR);
  assert.equal(roomShare(probe, 40, 0, 0), 1);
  assert.equal(roomShare(probe, 50, 0, 0), 0);
  // Three pieces are kept as they are.
  assert.deepEqual(roomShape({ ...big, rects: big.rects.slice(0, 3) }).flat, [0, 0, 10, 10, 10, 0, 20, 4, 20, 0, 30, 10]);
});
