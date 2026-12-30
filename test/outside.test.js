// The outside of buildings: what stands in their yards (shared/world.js puts it in the map, solid, the
// same for everyone), what hangs on their walls (client/exterior.js, for looking at only), and the state
// each is in, which its paint, its windows and its rooms all agree on.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { generateMap } from '../shared/world.js';
import { parseElevation, parseLandcover } from '../shared/terrain.js';
import { withCounty } from '../shared/county.js';
import { wallRuns, condOf } from '../shared/bldg.js';
import { buildChunkBuffers, CHUNK_BUFS, OUTSIDE_BUFS, INSIDE_BUFS, paint, wallColor, roofColor, weathered, pushFlatRoof, pushHouseDetail } from '../client/chunkgeo.js';
import { newBuf, frameOf } from '../client/geo.js';
import { chimneyOf, windowsOf, styleOf } from '../client/interior.js';
import { pushYard, pushOutside, pushTube } from '../client/exterior.js';
import { hangNames } from '../client/signs.js';
import { project } from '../shared/geography.js';

const REAL = new URL('../data/real/', import.meta.url);
const rows = (name) => JSON.parse(fs.readFileSync(new URL(name, REAL))).rows;
const real = () => withCounty({ structures: rows('structures.json'), roads: rows('roads.json'), elevation: parseElevation(zlib.gunzipSync(fs.readFileSync(new URL('elevation.bin.gz', REAL)))),
  landcover: parseLandcover(zlib.gunzipSync(fs.readFileSync(new URL('landcover.bin.gz', REAL)))), infrastructure: JSON.parse(fs.readFileSync(new URL('infrastructure.json', REAL), 'utf8')) }, JSON.parse(fs.readFileSync(new URL('county.json', REAL), 'utf8')));
const map = generateMap(1337, 30000, real());
const byId = new Map(map.buildings.filter((r) => r.real).map((r) => [r.bldg, r]));
const yards = map.boxes.filter((b) => b.type === 'yard');
/** A map box's footprint in a building's own frame. */
const localRect = (r, q) => {
  const [lx, lz] = frameOf(r).L(q.cx ?? (q.minX + q.maxX) / 2, q.cz ?? (q.minZ + q.maxZ) / 2), hw = q.hw ?? (q.maxX - q.minX) / 2, hd = q.hd ?? (q.maxZ - q.minZ) / 2;
  return [lx - hw, lz - hd, lx + hw, lz + hd];
};
/** What stands against a building's walls, as the page hands it to the chunk builder (client/worldview.js yardOf). */
const yardOf = (r) => map.grid.rect(r.minX - 2.5, r.minZ - 2.5, r.maxX + 2.5, r.maxZ + 2.5, [], true).filter((q) => (q.type === 'yard' || q.type === 'ladder') && q.bldg === r.bldg)
  .map((q) => [...localRect(r, q).map((v) => +v.toFixed(2)), +((q.y0 || 0) + q.h).toFixed(2), q.type === 'ladder' ? 'ladder' : q.furn]);
const roadFront = (r) => {
  const cx = (r.minX + r.maxX) / 2, cz = (r.minZ + r.maxZ) / 2;
  let front = null, nd = 60;
  for (const q of map.roadsNear(cx, cz, 60)) {
    const dx = q.x2 - q.x1, dz = q.z2 - q.z1, l2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((cx - q.x1) * dx + (cz - q.z1) * dz) / l2));
    const px = q.x1 + dx * u, pz = q.z1 + dz * u, d = Math.hypot(px - cx, pz - cz);
    if (d < nd) { nd = d; front = { x: px, z: pz }; }
  }
  return front;
};
/** A building's record as the chunk builder gets it. */
const forDrawing = (r) => { const out = { ...r, yard: yardOf(r) }; if (r.type === 'building' && r.top - (r.floor ?? 0) > 2.8) { const front = roadFront(r); if (front) out.front = front; } return out; };
/** How far a point is from the edge of the nearest road (as shared/world.js measures it). */
const roadEdge = (x, z) => {
  let best = Infinity;
  for (const q of map.roadsNear(x, z, 16)) {
    const dx = q.x2 - q.x1, dz = q.z2 - q.z1, l2 = dx * dx + dz * dz || 1, u = Math.max(0, Math.min(1, ((x - q.x1) * dx + (z - q.z1) * dz) / l2));
    best = Math.min(best, Math.hypot(x - q.x1 - dx * u, z - q.z1 - dz * u) - q.width / 2);
  }
  return best;
};
const buffers = () => Object.fromEntries(CHUNK_BUFS.map((k) => [k, newBuf(true)]));
const lum = (c) => c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11;
const bristol = map.towns.find((t) => /bristol/i.test(t.name));
const nearBristol = [...byId.values()].filter((r) => r.rects && r.pad !== undefined && Math.hypot(r.cx - bristol.x, r.cz - bristol.z) < 900);

test('what stands in a yard is against a wall of its own building, on its level, and its state is the building\'s', () => {
  assert.ok(yards.length > 5000, `the county's yards have things in them (${yards.length})`);
  const kinds = new Set();
  for (const b of yards) {
    const r = byId.get(b.bldg);
    assert.ok(r, 'it belongs to a real building');
    kinds.add(b.furn);
    assert.ok(Math.abs(Math.hypot(b.fr[0], b.fr[1]) - 1) < 1e-3 && b.fl > 0.3 && b.fd > 0.3, 'it faces squarely out from the wall, and has a size');
    assert.equal(b.cd, condOf(r), 'as kept, or as far gone, as the place it stands at');
    assert.ok(Math.abs(b.gy - r.pad) <= 0.5 && b.y0 < b.gy && b.y0 + b.h > b.gy + 0.5, 'it stands on the ground at the building\'s level, a little into it');
    const [x0, z0, x1, z1] = localRect(r, b);
    for (const [a, c, d, e] of r.rects) assert.ok(!(x0 < d - 0.01 && x1 > a + 0.01 && z0 < e - 0.01 && z1 > c + 0.01), 'not inside the building');
    const against = wallRuns(r.rects).some((q) => {
      const gap = q.nz ? (q.nz > 0 ? z0 - q.at : q.at - z1) : (q.nx > 0 ? x0 - q.at : q.at - x1), a = q.nz ? x0 : z0, c = q.nz ? x1 : z1;
      return Math.abs(gap - 0.06) < 0.03 && a > q.a && c < q.b;
    });
    assert.ok(against, `a ${b.furn} stands a hand's breadth off a wall, within its length`);
    // The way it faces is out from that wall: its middle is further from the building's middle along `fr` than the wall is.
    const f = frameOf(r), [mx, mz] = f.W((x0 + x1) / 2, (z0 + z1) / 2), [bx, bz] = f.W((x0 + x1) / 2 - (b.fr[0] * f.ca + b.fr[1] * f.sa) * b.fd, (z0 + z1) / 2 - (-b.fr[0] * f.sa + b.fr[1] * f.ca) * b.fd);
    assert.ok(r.rects.some(([a, c, d, e]) => { const [lx, lz] = f.L(bx, bz); return lx > a - 0.2 && lx < d + 0.2 && lz > c - 0.2 && lz < e + 0.2; }), 'behind it is the building');
    assert.ok(Number.isFinite(mx + mz));
  }
  for (const k of ['chair', 'pot', 'acunit', 'cans', 'tank', 'woodpile', 'junk', 'bin', 'dumpster', 'pallets', 'bench', 'trough', 'barrel', 'drums', 'icebox']) assert.ok(kinds.has(k), `somewhere in the county there is a ${k}`);
});

test('nothing in a yard stands in a doorway, on a road, or on anything else', () => {
  let checked = 0;
  for (const b of yards) {
    const r = byId.get(b.bldg), [x0, z0, x1, z1] = localRect(r, b), f = frameOf(r);
    // Out of each doorway: a path a body wide, from the wall to three metres out.
    for (const d of r.doors) {
      const [dx, dz] = f.L(d.x, d.z), ox = d.out[0] * f.ca + d.out[1] * f.sa, oz = -d.out[0] * f.sa + d.out[1] * f.ca;
      const px0 = dx + Math.min(0, ox * 3) - Math.abs(oz) * 0.8, px1 = dx + Math.max(0, ox * 3) + Math.abs(oz) * 0.8, pz0 = dz + Math.min(0, oz * 3) - Math.abs(ox) * 0.8, pz1 = dz + Math.max(0, oz * 3) + Math.abs(ox) * 0.8;
      assert.ok(!(x0 < px1 && x1 > px0 && z0 < pz1 && z1 > pz0), `a ${b.furn} is clear of the way out of a door`);
    }
    assert.ok(roadEdge((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2) > 1.4, `a ${b.furn} is off the road`);
    for (const q of map.grid.rect(b.minX, b.minZ, b.maxX, b.maxZ, [], true)) {
      if (q === b || q.nature || q.type === 'canopy' || q.type === 'caveroof') continue;
      if ((q.shell || q.type === 'furn' || q.lid) && q.bldg === b.bldg) continue;   // its own building's walls (it stands against one), and what is indoors
      const apart = b.maxX <= q.minX + 1e-6 || b.minX >= q.maxX - 1e-6 || b.maxZ <= q.minZ + 1e-6 || b.minZ >= q.maxZ - 1e-6 || (b.y0 || 0) + b.h <= (q.y0 || 0) || (q.y0 || 0) + q.h <= (b.y0 || 0);
      assert.ok(apart, `a ${b.furn} at ${Math.round(b.minX)}, ${Math.round(b.minZ)} is not in a ${q.type}${q.furn ? ' (' + q.furn + ')' : ''}`);
    }
    checked++;
  }
  assert.equal(checked, yards.length);
});

test('every thing in a yard draws: real parts, inside its own box, standing on the ground', () => {
  const seen = new Set();
  for (const b of yards) {
    if (seen.has(b.furn + ':' + b.cd + ':' + (b.fs % 4))) continue;
    seen.add(b.furn + ':' + b.cd + ':' + (b.fs % 4));
    const B = buffers();
    pushYard(B, b);
    const buf = B.yard;
    assert.ok(buf.idx.length >= 36, `a ${b.furn} is more than one box`);
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < buf.pos.length; i += 3) {
      const [x, y, z] = [buf.pos[i], buf.pos[i + 1], buf.pos[i + 2]];
      assert.ok(Number.isFinite(x + y + z));
      assert.ok(x > b.minX - 0.25 && x < b.maxX + 0.25 && z > b.minZ - 0.25 && z < b.maxZ + 0.25, `a ${b.furn}'s parts are where its box is`);
      lo = Math.min(lo, y); hi = Math.max(hi, y);
    }
    assert.ok(lo <= b.gy + 0.01 && lo >= b.gy - 0.3, `a ${b.furn} stands on (a little into) the ground`);
    assert.ok(hi <= (b.y0 || 0) + b.h + 0.5 && hi > b.gy + 0.3, `and is about as tall as the box you bump into (${(hi - b.gy).toFixed(2)} of ${((b.y0 || 0) + b.h - b.gy).toFixed(2)})`);
    for (let i = 0; i < buf.col.length; i++) assert.ok(buf.col[i] >= 0 && buf.col[i] <= 1.25);
    for (let i = 0; i < buf.nor.length; i += 3) assert.ok(Math.abs(Math.hypot(buf.nor[i], buf.nor[i + 1], buf.nor[i + 2]) - 1) < 1e-3);
  }
  assert.ok(seen.size > 60, `many kinds and states were drawn (${seen.size})`);
});

test('a round bar faces outward all the way round, ends and all', () => {
  for (const [a, b] of [[[0, 0, 0], [0, 1, 0]], [[1, 2, 3], [4, 2, 3]], [[0, 0, 0], [1, 1, 1]], [[2, 5, 1], [2, 5, -3]]]) {
    const buf = newBuf(false);
    pushTube(buf, a, b, 0.3, 8, [1, 1, 1], [1, 1, 1]);
    const mid = a.map((v, i) => (v + b[i]) / 2);
    assert.equal(buf.idx.length / 6, 8 + 6, 'eight sides and two ends of three quads each');
    for (let q = 0; q < buf.pos.length / 12; q++) {
      const c = [0, 1, 2].map((k) => (buf.pos[q * 12 + k] + buf.pos[q * 12 + 3 + k] + buf.pos[q * 12 + 6 + k] + buf.pos[q * 12 + 9 + k]) / 4), n = [buf.nor[q * 12], buf.nor[q * 12 + 1], buf.nor[q * 12 + 2]];
      assert.ok((c[0] - mid[0]) * n[0] + (c[1] - mid[1]) * n[1] + (c[2] - mid[2]) * n[2] > 0, 'each face looks away from the middle');
    }
  }
});

test('paint weathers with the place: the same colour from a building\'s record as from its walls, duller the further gone it is', () => {
  const c = [0.8, 0.3, 0.2];
  assert.deepEqual(weathered(c, 0), c, 'a kept place keeps its colour');
  assert.ok(lum(weathered(c, 1)) < lum(c) && lum(weathered(c, 2)) < lum(weathered(c, 1)), 'worn is duller, derelict duller yet');
  const sat = (k) => Math.max(...k) - Math.min(...k);
  assert.ok(sat(weathered(c, 2)) < sat(weathered(c, 1)) && sat(weathered(c, 1)) < sat(c), 'and greyer');
  for (const cd of [0, 1, 2]) for (const v of weathered([1, 1, 1], cd).concat(weathered([0, 0, 0], cd))) assert.ok(v >= 0 && v <= 1);
  let n = 0;
  const seen = [0, 0, 0];
  for (const r of byId.values()) {
    if (!r.rects || n > 1500) continue;
    const walls = map.grid.rect(r.minX, r.minZ, r.maxX, r.maxZ, [], true).filter((b) => b.shell && b.bldg === r.bldg && !b.lid);
    if (!walls.length) continue;
    n++;
    seen[condOf(r)]++;
    for (const w of walls.slice(0, 3)) {
      assert.equal(condOf(w), condOf(r), 'its walls are in the state it is in');
      assert.deepEqual(paint(w)[0], wallColor(r), `${r.type}${r.name ? ' (' + r.name + ')' : ''}: its walls and what is drawn in their colour (gables, trim) match`);
    }
    const roof = roofColor(r);
    assert.ok(roof.every((v) => v > 0.02 && v < 1), 'a roof colour');
  }
  assert.ok(seen[0] > 100 && seen[1] > 100 && seen[2] > 50, `kept, worn and derelict places all exist (${seen})`);
});

test('a chimney stands against a gable end, clear of doors and windows, and rises past the ridge', () => {
  let homes = 0, with_ = 0, hearths = 0;
  for (const r of byId.values()) {
    if (r.type !== 'home' || !r.rects || !r.roof) continue;
    homes++;
    const f = frameOf(r), runs = wallRuns(f.rects), ch = chimneyOf(r, f, runs);
    if (!ch) continue;
    with_++;
    assert.ok(runs.includes(ch.run) && ch.u - ch.w / 2 > ch.run.a + 0.5 && ch.u + ch.w / 2 < ch.run.b - 0.5, 'on one of its outside walls, in from the corners');
    for (const d of r.doors || []) { const [lx, lz] = f.L(d.x, d.z), on = ch.run.nz ? Math.abs(lz - ch.run.at) < 0.5 : Math.abs(lx - ch.run.at) < 0.5; if (on) assert.ok(Math.abs((ch.run.nz ? lx : lz) - ch.u) >= 2.0, 'not across a doorway'); }
    for (const w of windowsOf(r, f, runs)) if (w.run === ch.run) assert.ok(Math.abs(w.u - ch.u) >= 1.75, 'no window behind it');
    assert.ok(ch.top > r.top + 1.2, 'its top is above the eaves by more than the roof rises there');
    if (with_ > 120) continue;
    // Drawn: brick outside the wall up to its top, and (where the room has the space) a hearth behind it indoors.
    const B = buffers();
    pushOutside(B, forDrawing(r), { color: wallColor(r) });
    let top = -Infinity, outside = 0;
    for (let i = 0; i < B.brick.pos.length; i += 3) {
      const [lx, lz] = f.L(B.brick.pos[i], B.brick.pos[i + 2]), out = ch.run.nz ? (lz - ch.run.at) * ch.run.nz : (lx - ch.run.at) * ch.run.nx;
      if (out > -0.01) outside++;
      top = Math.max(top, B.brick.pos[i + 1]);
    }
    assert.ok(outside >= 16 && Math.abs(top - ch.top) < 1e-6, 'a brick stack stands outside the wall');
    const all = buildChunkBuffers({ boxes: [], bldgs: [{ ...forDrawing(r), furn: [] }] });
    let inside = 0;
    for (let i = 0; all.brick && i < all.brick.pos.length; i += 3) { const [lx, lz] = f.L(all.brick.pos[i], all.brick.pos[i + 2]), out = ch.run.nz ? (lz - ch.run.at) * ch.run.nz : (lx - ch.run.at) * ch.run.nx; if (out < -0.3) inside++; }
    if (inside) hearths++;
  }
  assert.ok(with_ / homes > 0.1 && with_ / homes < 0.3, `about two houses in nine have one (${with_} of ${homes})`);
  assert.ok(hearths >= Math.min(with_, 120) * 0.9, `and a fireplace indoors behind it (${hearths})`);
});

test('nothing is stood on the hearth: a house with a fireplace keeps the floor in front of it clear, and the fireplace is there', () => {
  // (the furniture as the page hands it to the room builder: client/worldview.js furnitureOf)
  const furnOf = (r) => map.grid.rect(r.minX, r.minZ, r.maxX, r.maxZ, [], true).filter((q) => q.type === 'furn' && q.bldg === r.bldg).map((q) => [...localRect(r, q).map((v) => +v.toFixed(2)), q.h, q.furn]);
  let with_ = 0, furnished = 0, drawn = 0, tried = 0;
  for (const r of byId.values()) {
    if (r.type !== 'home' || !r.rects || !r.roof) continue;
    const f = frameOf(r), ch = chimneyOf(r, f, wallRuns(f.rects));
    if (!ch) continue;
    with_++;
    // The hearth: from the inside face of the chimney's wall 0.8 m into the room, a metre either side of its middle.
    const n = ch.run.nx || ch.run.nz, a = ch.run.at - n * 0.3, b = ch.run.at - n * 1.1;
    const box = ch.run.nx ? [Math.min(a, b), ch.u - 1, Math.max(a, b), ch.u + 1] : [ch.u - 1, Math.min(a, b), ch.u + 1, Math.max(a, b)];
    const furn = furnOf(r);
    if (furn.length) furnished++;
    for (const [x0, z0, x1, z1, , kind] of furn) assert.ok(!(x0 < box[2] && x1 > box[0] && z0 < box[3] && z1 > box[1]), `a ${kind} stands on the hearth of the house at ${Math.round(r.cx)}, ${Math.round(r.cz)}`);
    if (tried >= 150) continue;
    tried++;
    // Fitted out with its own furniture, the fireplace is drawn: brick on the room side of that wall.
    const all = buildChunkBuffers({ boxes: [], bldgs: [{ ...forDrawing(r), furn }] });
    let inside = 0;
    for (let i = 0; all.brick && i < all.brick.pos.length; i += 3) { const [lx, lz] = f.L(all.brick.pos[i], all.brick.pos[i + 2]), out = ch.run.nz ? (lz - ch.run.at) * ch.run.nz : (lx - ch.run.at) * ch.run.nx; if (out < -0.3) inside++; }
    if (inside) drawn++;
  }
  assert.ok(with_ > 500 && furnished > with_ * 0.8, `houses with a chimney: ${with_}, ${furnished} of them furnished`);
  assert.ok(drawn >= tried * 0.9, `the fireplace is drawn in ${drawn} of ${tried} of them, furniture and all`);
});

test('boarded windows are boarded outside as they are inside: no glass, a sheet of plywood', () => {
  let boarded = 0, glazed = 0;
  for (const r of nearBristol) {
    if (r.type !== 'home') continue;
    const f = frameOf(r), wins = windowsOf(r, f, wallRuns(f.rects));
    if (!wins.length) continue;
    const plain = newBuf(false), glass = newBuf(false);
    pushHouseDetail(plain, glass, r, [0.3, 0.3, 0.3]);
    const panes = glass.idx.length / 6;   // one outward-facing quad per pane
    assert.equal(panes, wins.filter((w) => !w.board).length, 'a pane of glass for every window that is not boarded, and none for one that is');
    boarded += wins.filter((w) => w.board).length; glazed += panes;
    if (condOf(r) === 0) assert.equal(wins.filter((w) => w.board).length, 0, 'a kept house has all its glass');
  }
  assert.ok(boarded > 20 && glazed > boarded, `some windows near Bristol are boarded (${boarded}), most are not (${glazed})`);
});

test('what hangs on a wall is on the wall: clear of doorways, close to the building, nothing brightened by grime', () => {
  const tris = Object.fromEntries([...OUTSIDE_BUFS].map((k) => [k, 0]));
  let lit = 0, dark = 0;
  for (const r of nearBristol) {
    const B = buffers(), rec = forDrawing(r), f = frameOf(r);
    pushOutside(B, rec, { color: wallColor(r) });
    for (const k of INSIDE_BUFS) assert.equal(B[k].idx.length, 0, 'nothing of this is indoors');
    const doors = (r.doors || []).map((d) => [...f.L(d.x, d.z), d.out[0] * f.ca + d.out[1] * f.sa, -d.out[0] * f.sa + d.out[1] * f.ca, d.top ?? r.pad + 2.4]);
    for (const k of OUTSIDE_BUFS) {
      const buf = B[k];
      tris[k] += buf.idx.length / 3;
      for (let i = 0; i < buf.pos.length; i += 3) {
        const [x, y, z] = [buf.pos[i], buf.pos[i + 1], buf.pos[i + 2]];
        assert.ok(Number.isFinite(x + y + z), `${k}: a real point`);
        const [lx, lz] = f.L(x, z);
        const gap = Math.min(...r.rects.map(([a, c, d, e]) => Math.hypot(Math.max(a - lx, 0, lx - d), Math.max(c - lz, 0, lz - e))));
        assert.ok(gap < 1.6, `${k} at a ${r.type}: within reach of its walls (${gap.toFixed(2)} m off)`);
        if (k === 'grime') continue;
        // In a doorway: within the opening, from a hand above the floor to a hand under its head, from inside the wall to just outside it.
        for (const [dx, dz, ox, oz, top] of doors) {
          const along = (lx - dx) * -oz + (lz - dz) * ox, out = (lx - dx) * ox + (lz - dz) * oz;
          assert.ok(!(Math.abs(along) < 0.7 && out > -0.4 && out < 0.5 && y > r.pad + 0.12 && y < top - 0.1), `${k} at a ${r.type} (${Math.round(r.cx)}, ${Math.round(r.cz)}): nothing hangs across the doorway`);
        }
      }
      for (let i = 0; i < buf.col.length; i++) assert.ok(buf.col[i] >= 0 && buf.col[i] <= (k === 'grime' ? 1 : 1.25), `${k}: a colour${k === 'grime' ? ' that only ever darkens what is under it' : ''}`);
    }
    if (B.lamps.idx.length) { lit++; assert.ok(styleOf(r).lit, 'only a place somebody keeps has its outside lamps lit'); } else if (!styleOf(r).lit) dark++;
  }
  assert.ok(lit > 20 && dark > 20, `lamps lit at kept places (${lit}), none at derelict ones (${dark})`);
  for (const k of OUTSIDE_BUFS) assert.ok(tris[k] > 50, `${k}: Bristol's buildings have some (${tris[k]} triangles)`);
  const all = Object.values(tris).reduce((a, b) => a + b, 0);
  assert.ok(all / nearBristol.length < 900, `and it stays light: ${Math.round(all / nearBristol.length)} triangles a building`);
});

test('nothing else is hung where a building\'s name is: its lamps, pipes, doors and notices keep off the boards', () => {
  const places = [];
  for (const [lat, lon, cat, name] of rows('businesses.json')) { const p = project(lat, lon, map.size); if (Math.abs(p.x) <= map.size / 2 && Math.abs(p.z) <= map.size / 2) places.push({ x: p.x, z: p.z, cat, name }); }
  const hung = hangNames(map, places);
  let named = 0, moved = 0, flags = 0;
  for (const [r, marks] of hung) {
    if (r.pad === undefined) continue;
    const f = frameOf(r), runs = wallRuns(f.rects), rec = forDrawing(r);
    // How many triangles of what hangs on its walls reach into a board (from the wall to half a metre out in front of it).
    const across = (B) => {
      let n = 0;
      for (const k of OUTSIDE_BUFS) {
        if (k === 'grime') continue;   // (a stain is on the wall behind the board)
        const buf = B[k];
        for (let i = 0; i < buf.idx.length; i += 3) for (const [w, a, b, y0, y1] of marks) {
          const q = runs[w], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
          for (let j = 0; j < 3; j++) {
            const v = buf.idx[i + j] * 3, [lx, lz] = f.L(buf.pos[v], buf.pos[v + 2]), p = [q.nz ? lx : lz, buf.pos[v + 1], ((q.nz ? lz : lx) - q.at) * (q.nx + q.nz)];
            for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], p[c]); hi[c] = Math.max(hi[c], p[c]); }
          }
          if (lo[0] < b - 0.02 && hi[0] > a + 0.02 && lo[1] < y1 - 0.02 && hi[1] > y0 + 0.02 && lo[2] < 0.5 && hi[2] > -0.05) n++;
        }
      }
      return n;
    };
    const B0 = buffers(), B1 = buffers();
    pushOutside(B0, rec, { color: wallColor(r) });
    pushOutside(B1, { ...rec, boards: marks }, { color: wallColor(r) });
    assert.equal(across(B1), 0, `a ${r.type} at ${Math.round(r.cx)}, ${Math.round(r.cz)}: nothing hangs across its name`);
    named++;
    if (across(B0)) moved++;
    if (r.type === 'civic' && B1.signs.idx.length) flags++;
  }
  assert.ok(named > 150 && moved >= 5, `the boards make a difference: ${moved} of ${named} buildings had something where one now hangs`);
  assert.ok(flags >= 2, `and a public building still flies its flag by the door (${flags})`);
});

test('a flat roof\'s air conditioning stays on the roof', () => {
  for (let look = 1; look <= 400; look++) {
    const r = { minX: 0, minZ: 0, maxX: 30, maxZ: 34, top: 4, look, type: 'building' }, buf = newBuf(false);
    pushFlatRoof(buf, r, [0.5, 0.5, 0.5]);
    for (let i = 0; i < buf.pos.length; i += 3) assert.ok(buf.pos[i] > -0.2 && buf.pos[i] < 30.2 && buf.pos[i + 2] > -0.2 && buf.pos[i + 2] < 34.2, `building ${look}: nothing hangs in the air beside it`);
  }
});
