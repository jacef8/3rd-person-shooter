import test from 'node:test';
import assert from 'node:assert/strict';
import { fieldPack } from '../client/fieldpack.js';

test('civilian packs share one mesh geometry per outfit but cloak independently', () => {
  for (const outfit of ['james', 'liza', 'remy']) {
    const pack = fieldPack(outfit), other = fieldPack(outfit);
    assert.equal(pack.geometry, other.geometry);
    assert.notEqual(pack.material, other.material);
    const g = pack.geometry;
    assert.ok(g.index.count > 0 && g.index.count <= 700 * 3);
    assert.ok(g.index.array.every(i => i < g.attributes.position.count));
    for (const attr of ['position', 'normal', 'color']) {
      assert.equal(g.attributes[attr].count, g.attributes.position.count);
      assert.ok(g.attributes[attr].array.every(Number.isFinite), outfit);
    }
  }
  for (const outfit of ['swat1', 'swat2', 'swat3']) assert.equal(fieldPack(outfit), null);
});
