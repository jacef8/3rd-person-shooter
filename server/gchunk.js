// One 160 m chunk of buildings for the Godot client, built by the very code the web client draws them
// with (client/chunkgeo.js buildChunkBuffers): walls, roofs, trim, porches, shop fronts, rooms and all.
// The hub serves it at /gmap/chunk?c=cx,cz, gzipped, as one Godot Variant (bytes_to_var reads it in one
// native call, no per-vertex script): an Array of [name, positions, normals, colours, uvs or null,
// indices] per non-empty buffer. Triangles are turned to Godot's winding (clockwise is the front).
// What goes in mirrors client/worldview.js chunkJob: the chunk's own boxes, its building records with
// their furniture, yard and shop front, and the river shacks' tin roofs.
import { CHUNK, isChunkBox, buildChunkBuffers } from '../client/chunkgeo.js';
import { shopRoad } from '../client/signs.js';

// Buffers the app has no use for yet: signs, pictures and grime are drawn from pictures made in the page.
const SKIP = new Set(['signs', 'art', 'grime']);

/** The chunk index for a map, made once: buildings and shacks by chunk, the traders' shops marked. */
function indexOf(map) {
  if (map._gchunk) return map._gchunk;
  const key = (cx, cz) => `${cx},${cz}`, bIn = new Map(), hIn = new Map();
  for (const r of map.buildings) {
    const k = key(Math.floor((r.minX + r.maxX) / 2 / CHUNK), Math.floor((r.minZ + r.maxZ) / 2 / CHUNK));
    if (!bIn.has(k)) bIn.set(k, []);
    bIn.get(k).push(r);
  }
  const trades = new Map(), fits = new Map();
  for (const sh of map.shops || []) { const r = map.buildings[sh.building]; if (r) { trades.set(r, [sh.kind]); fits.set(r.bldg, sh.kind); } }
  for (const h of map.houses || []) {
    if (h.kind !== 'shack' && h.kind !== 'boathouse') continue;
    const wall = map.grid.rect(h.x - 7, h.z - 7, h.x + 7, h.z + 7, [], true).find((q) => q.houseId === h.id && q.type === 'plankwall');
    if (!wall) continue;
    const k = key(Math.floor(h.x / CHUNK), Math.floor(h.z / CHUNK));
    if (!hIn.has(k)) hIn.set(k, []);
    hIn.get(k).push({ id: h.id, minX: h.x - 6, minZ: h.z - 6, maxX: h.x + 6, maxZ: h.z + 6, top: (wall.y0 || 0) + wall.h, rise: 1.3 });
  }
  return (map._gchunk = { key, bIn, hIn, trades, fits });
}

/** [x0, z0, x1, z1, h-or-top, kind] of what belongs to building `r` near it, in its own frame. */
function inFrame(map, r, pad, want, top) {
  const ca = Math.cos(r.ang), sa = Math.sin(r.ang), out = [];
  for (const q of map.grid.rect(r.minX - pad, r.minZ - pad, r.maxX + pad, r.maxZ + pad, [], true)) {
    if (!want(q) || q.bldg !== r.bldg) continue;
    const wx = q.cx ?? (q.minX + q.maxX) / 2, wz = q.cz ?? (q.minZ + q.maxZ) / 2, hw = q.hw ?? (q.maxX - q.minX) / 2, hd = q.hd ?? (q.maxZ - q.minZ) / 2;
    const dx = wx - r.cx, dz = wz - r.cz, lx = dx * ca + dz * sa, lz = -dx * sa + dz * ca;
    out.push([+(lx - hw).toFixed(2), +(lz - hd).toFixed(2), +(lx + hw).toFixed(2), +(lz + hd).toFixed(2), top(q), q.type === 'ladder' ? 'ladder' : q.furn]);
  }
  return out;
}

/** The buffers of chunk (cx, cz), as buildChunkBuffers gives them. */
export function chunkBuffers(map, cx, cz) {
  const ix = indexOf(map), x0 = cx * CHUNK, z0 = cz * CHUNK;
  const own = (b) => { const mx = (b.minX + b.maxX) / 2, mz = (b.minZ + b.maxZ) / 2; return mx >= x0 && mx < x0 + CHUNK && mz >= z0 && mz < z0 + CHUNK; };
  const boxes = map.grid.rect(x0, z0, x0 + CHUNK, z0 + CHUNK).filter((b) => own(b) && isChunkBox(b) && !b.gone)
    .map((b) => (b.type === 'furn' && ix.fits.has(b.bldg) ? { ...b, fit: ix.fits.get(b.bldg) } : b));
  const bldgs = (ix.bIn.get(ix.key(cx, cz)) || []).map((r0) => {
    let r = ix.trades.has(r0) ? { ...r0, trades: ix.trades.get(r0) } : r0;
    if (r.rects && r.pad !== undefined) r = { ...r, furn: inFrame(map, r, 0, (q) => q.type === 'furn', (q) => q.h), yard: inFrame(map, r, 2.5, (q) => q.type === 'yard' || q.type === 'ladder', (q) => +((q.y0 || 0) + q.h).toFixed(2)) };
    const front = shopRoad(map, r);
    return front ? { ...r, front } : r;
  });
  return buildChunkBuffers({ boxes, bldgs, homes: ix.hIn.get(ix.key(cx, cz)) || [], ownHouse: null });
}

// ---- Godot's binary Variant encoding (core/io/marshalls.cpp): a 4-byte type, then the value.
const T = { NIL: 0, STRING: 4, ARRAY: 28, I32: 30, V2: 35, V3: 36, COLOR: 37 };
function head(type, n) { const b = Buffer.alloc(8); b.writeUInt32LE(type, 0); b.writeUInt32LE(n, 4); return b; }
function str(s) {
  const u = Buffer.from(s, 'utf8'), pad = (4 - (u.length % 4)) % 4;
  return Buffer.concat([head(T.STRING, u.length), u, Buffer.alloc(pad)]);
}
function floats(type, arr) { const f = Float32Array.from(arr); return Buffer.concat([head(type, f.length / (type === T.V2 ? 2 : 3)), Buffer.from(f.buffer)]); }
function colors(col) {
  const n = col.length / 3, f = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { f[i * 4] = col[i * 3]; f[i * 4 + 1] = col[i * 3 + 1]; f[i * 4 + 2] = col[i * 3 + 2]; f[i * 4 + 3] = 1; }
  return Buffer.concat([head(T.COLOR, n), Buffer.from(f.buffer)]);
}
function ints(idx) {
  const a = Int32Array.from(idx);
  for (let i = 0; i + 2 < a.length; i += 3) { const t = a[i + 1]; a[i + 1] = a[i + 2]; a[i + 2] = t; }   // (to Godot's winding)
  return Buffer.concat([head(T.I32, a.length), Buffer.from(a.buffer)]);
}

/** Chunk (cx, cz) packed for the Godot client: one Variant Array, ungzipped. */
export function packChunk(map, cx, cz) {
  const bufs = chunkBuffers(map, cx, cz), parts = [];
  let n = 0;
  for (const [name, b] of Object.entries(bufs)) {
    if (SKIP.has(name) || !b.idx.length) continue;
    parts.push(head(T.ARRAY, 6).subarray(0, 8), str(name), floats(T.V3, b.pos), floats(T.V3, b.nor), colors(b.col), b.uv?.length ? floats(T.V2, b.uv) : Buffer.from([0, 0, 0, 0]), ints(b.idx));
    n++;
  }
  return Buffer.concat([head(T.ARRAY, n), ...parts]);
}
