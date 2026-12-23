// Save-file loading that never treats a corrupt file as a blank slate and then overwrites it.
// Known-good copies rotate beside the live file; a file that will not parse is renamed aside.
import fs from 'node:fs';
import path from 'node:path';

const BACKUPS = 3;

export function backupPaths(file) {
  return [ `${file}.bak`, ...Array.from({ length: BACKUPS - 1 }, (_, i) => `${file}.bak.${i + 1}`) ];
}

function readJson(file) {
  const raw = fs.readFileSync(file, 'utf8');
  return JSON.parse(raw);
}

function looksLikeJsonObject(v) {
  return v && typeof v === 'object' && !Array.isArray(v);
}

/** Copy the current file through a short backup chain, but only if it still parses. */
export function rotateBackups(file) {
  if (!fs.existsSync(file)) return;
  try { readJson(file); } catch { return; }
  const chain = backupPaths(file);
  try {
    for (let i = chain.length - 1; i > 0; i--) {
      if (fs.existsSync(chain[i - 1])) fs.copyFileSync(chain[i - 1], chain[i]);
    }
    fs.copyFileSync(file, chain[0]);
  } catch { /* read-only disk: keep going with the live save */ }
}

export function quarantine(file) {
  const dest = `${file}.corrupt-${Date.now()}`;
  try { fs.renameSync(file, dest); return dest; } catch { return null; }
}

/**
 * Load JSON from `file`. Missing file -> `{ missing: true }`.
 * Parse failure -> quarantine, then the newest backup that parses.
 * `validate(db)` can reject a parsed object (wrong version, etc.) without quarantining.
 */
export function loadSave(file, { validate } = {}) {
  if (!fs.existsSync(file)) return { missing: true, db: null };
  try {
    const db = readJson(file);
    if (!looksLikeJsonObject(db)) throw new Error('not an object');
    if (validate && !validate(db)) return { incompatible: true, db };
    return { db };
  } catch (err) {
    const quarantined = quarantine(file);
    for (const bak of backupPaths(file)) {
      if (!fs.existsSync(bak)) continue;
      try {
        const db = readJson(bak);
        if (!looksLikeJsonObject(db)) continue;
        if (validate && !validate(db)) continue;
        try { fs.copyFileSync(bak, file); } catch { /* recovered in memory even if we cannot restore the live path */ }
        console.error(`Save ${path.basename(file)} was corrupt${quarantined ? ` (kept as ${path.basename(quarantined)})` : ''}; recovered from ${path.basename(bak)}`);
        return { db, recovered: bak, quarantined };
      } catch { /* try the next backup */ }
    }
    console.error(`Save ${path.basename(file)} was corrupt${quarantined ? ` (kept as ${path.basename(quarantined)})` : ''} and no backup could be read; starting empty without touching the quarantined file`);
    return { corrupt: true, db: null, quarantined, error: err };
  }
}

export function writeSaveSync(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, typeof data === 'string' ? data : JSON.stringify(data));
  fs.renameSync(tmp, file);
  rotateBackups(file);
}

export async function writeSaveAsync(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  const body = typeof data === 'string' ? data : JSON.stringify(data);
  await fs.promises.writeFile(tmp, body);
  await fs.promises.rename(tmp, file);
  rotateBackups(file);
}
