// Build the same world map the game server runs on. Used at start-up and by the Godot pack worker
// so packing can happen off the 20 Hz game loop.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { withCounty } from '../shared/county.js';
import { withEdits } from '../shared/edits.js';
import { generateMap, DEFAULT_WORLD_SIZE } from '../shared/world.js';
import { parseElevation, parseLandcover } from '../shared/terrain.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function loadWorldMap({
  seed = Number(process.env.SEED || 1337),
  worldSize = Number(process.env.WORLD_SIZE || DEFAULT_WORLD_SIZE),
  dataFile = process.env.DATA_FILE || path.join(ROOT, 'data', 'world.json'),
} = {}) {
  const REAL_DIR = process.env.REAL_DATA_DIR || path.join(ROOT, 'data', 'real');
  const readReal = (name) => { try { return JSON.parse(fs.readFileSync(path.join(REAL_DIR, name), 'utf8')); } catch { return null; } };
  const readElevation = () => { try { return parseElevation(zlib.gunzipSync(fs.readFileSync(path.join(REAL_DIR, 'elevation.bin.gz')))); } catch { return null; } };
  const readLandcover = () => { try { return parseLandcover(zlib.gunzipSync(fs.readFileSync(path.join(REAL_DIR, 'landcover.bin.gz')))); } catch { return null; } };
  const realFiles = process.env.REAL_DATA === '0' ? {} : { structures: readReal('structures.json'), roads: readReal('roads.json'), elevation: readElevation(), landcover: readLandcover(), infrastructure: readReal('infrastructure.json') };
  const COUNTY = process.env.REAL_DATA === '0' || process.env.COUNTY_DATA === '0' ? null : readReal('county.json');
  const MERGED = withCounty({ structures: realFiles.structures?.rows, roads: realFiles.roads?.rows, elevation: realFiles.elevation, landcover: realFiles.landcover, infrastructure: realFiles.infrastructure }, COUNTY);
  const EDITS_FILE = process.env.MAP_EDITS_FILE || path.join(path.dirname(dataFile), 'map-edits.json');
  const EDITS = (() => { if (process.env.REAL_DATA === '0') return null; try { const e = JSON.parse(fs.readFileSync(EDITS_FILE, 'utf8')); return e?.b && Object.keys(e.b).length ? e : null; } catch { return null; } })();
  const map = generateMap(seed, worldSize, withEdits(MERGED, EDITS));
  const REAL_INFO = (realFiles.structures || realFiles.roads || realFiles.elevation) ? { ...(EDITS ? { edits: EDITS } : {}), county: !!COUNTY, structures: !!realFiles.structures, roads: !!realFiles.roads, elevation: !!realFiles.elevation, landcover: !!realFiles.landcover, infrastructure: !!realFiles.infrastructure } : null;
  return { map, REAL_DIR, realFiles, COUNTY, MERGED, EDITS, EDITS_FILE, REAL_INFO };
}
