// Pack the Godot map on a worker thread so a /gmap request cannot stall the world tick.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { parentPort, workerData } from 'node:worker_threads';
import { packMap } from './gmap.js';
import { loadWorldMap } from './loadmap.js';

try {
  const { dir, seed, worldSize, dataFile, mapSum } = workerData;
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(path.join(dir, 'meta.json.gz'))) {
    const t0 = Date.now();
    const { map } = loadWorldMap({ seed, worldSize, dataFile });
    const pk = packMap(map, { seed, sum: String(mapSum) });
    fs.writeFileSync(path.join(dir, 'heights.d16.gz'), pk.heights);
    fs.writeFileSync(path.join(dir, 'colors.rgb.gz'), pk.colors);
    fs.writeFileSync(path.join(dir, 'meta.json.gz'), zlib.gzipSync(JSON.stringify(pk.meta), { level: 9 }));
    parentPort.postMessage({ ok: true, dir, ms: Date.now() - t0 });
  } else {
    parentPort.postMessage({ ok: true, dir, ms: 0 });
  }
} catch (e) {
  parentPort.postMessage({ ok: false, error: String(e?.stack || e) });
}
