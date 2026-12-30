import test from 'node:test';
import assert from 'node:assert/strict';
import { bearing, zoomAt, rimMarkers } from '../client/mapview.js';

test('waypoint bearings are clockwise from north with south at positive Z', () => {
  assert.equal(bearing(0, -5), 'N 000°');
  assert.equal(bearing(4, -4), 'NE 045°');
  assert.equal(bearing(4, 0), 'E 090°');
  assert.equal(bearing(0, 5), 'S 180°');
  assert.equal(bearing(-3, 0), 'W 270°');
  assert.equal(bearing(-0.001, -50), 'N 000°');
});

test('a zoom holds its geographic anchor at the moved pinch midpoint in both orientations', () => {
  for (const [w, h] of [[390, 844], [844, 390]]) {
    const v = { cx: 0, cz: 0, zoom: 1 };
    for (const zoom of [0.25, 3.2, 14, 100]) {
      const anchor = { x: 675, z: -400 };
      zoomAt(v, 30000, w, h, zoom, 141, 188, anchor);
      assert.equal(v.zoom, Math.min(60, Math.max(1, zoom)));
      const k = Math.min(w, h) * v.zoom / 30000;
      assert.ok(Math.abs(w / 2 + (anchor.x - v.cx) * k - 141) < 1e-6);
      assert.ok(Math.abs(h / 2 + (anchor.z - v.cz) * k - 188) < 1e-6);
    }
  }
});

test('rim pins keep the waypoint on top, retain enemies, and limit clutter around crew', () => {
  const pin = (key, x, distance) => ({ key, x, y: 10, r: 6, distance });
  const pins = [pin('drop', 20, 120), pin('waypoint', 20, 650), pin('enemy', 39, 240),
    pin('contract', 60, 180), pin('event', 100, 300), pin('drop', 101, 170), pin('home', 140, 880)];
  const shown = rimMarkers(pins, [pin('crew', 55, 130)], 4);
  assert.deepEqual(shown.map(p => p.key), ['drop', 'home', 'enemy', 'waypoint']);
  assert.equal(shown[0].x, 101);
});

test('an enemy and waypoint on the same bearing remain distinct', () => {
  const pin = { x: 100, y: 18, distance: 250, r: 10 };
  const [enemy, wp] = rimMarkers([{ ...pin, key: 'enemy' }, { ...pin, key: 'waypoint' }], [], 1);
  assert.equal(enemy.x, wp.x);
  assert.ok(enemy.y - wp.y > enemy.r + wp.r);
});
