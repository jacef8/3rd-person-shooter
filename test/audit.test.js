// Security and reliability fixes from the audit: malformed URLs, the testing kit, hub-vouched
// names, corrupt saves, link-code guessing, push hosts, and the hub healthcheck.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import WebSocket from 'ws';
import { pushEndpointOk } from '../server/pushhosts.js';
import { loadSave, writeSaveSync } from '../server/saves.js';
import { safeUrlPath } from '../server/http.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const v = fn(); if (v) return v; await sleep(25); }
  throw new Error('timed out');
}
const fetchText = (url) => new Promise((resolve, reject) => {
  http.get(url, (res) => { const chunks = []; res.on('data', (c) => chunks.push(c)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() })); }).on('error', reject);
});

test('safeUrlPath rejects malformed percent-encoding', () => {
  assert.equal(safeUrlPath('/ok'), '/ok');
  assert.equal(safeUrlPath('/%E0%A4%A'), null);
});

test('push endpoints are limited to known browser push services', () => {
  assert.equal(pushEndpointOk('https://fcm.googleapis.com/fcm/send/abc'), true);
  assert.equal(pushEndpointOk('https://updates.push.services.mozilla.com/wpush/v2/x'), true);
  assert.equal(pushEndpointOk('https://web.push.apple.com/x'), true);
  assert.equal(pushEndpointOk('https://wns2-bl2p.notify.windows.com/w/?token=x'), true);
  assert.equal(pushEndpointOk('https://evil.example/steal'), false);
  assert.equal(pushEndpointOk('http://fcm.googleapis.com/x'), false);
  assert.equal(pushEndpointOk('https://localhost:9/push'), false);
});

test('a corrupt save is quarantined and the latest backup is restored', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dzsaveq-'));
  const file = path.join(dir, 'world.json');
  writeSaveSync(file, { seed: 1, version: 13, n: 1 });
  writeSaveSync(file, { seed: 1, version: 13, n: 2 });
  fs.writeFileSync(file, '{not json');
  const loaded = loadSave(file);
  assert.equal(loaded.db.n, 2, 'recovered from the latest good copy');
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('world.json.corrupt-')));
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).n, 2);
});

test('malformed URLs return 400 and the world keeps running; kit is off by default', async (t) => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dzaud-')), 'w.json');
  const port = 30100 + Math.floor(Math.random() * 200);
  const env = { ...process.env, PORT: port, DATA_FILE: file, BOTS: '0', REAL_DATA: '0', ALLOW_DEV: '1' };
  delete env.DEV_KIT;
  delete env.DEV_KIT_TOKEN;
  const proc = spawn(process.execPath, ['server/index.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(() => proc.kill('SIGKILL'));
  let exited = false;
  proc.on('exit', () => { exited = true; });
  await new Promise((r) => proc.stdout.on('data', (d) => { if (String(d).includes('Deadzone server')) r(); }));
  const bad = await fetchText(`http://127.0.0.1:${port}/%E0%A4%A`);
  assert.equal(bad.status, 400);
  const health = await fetchText(`http://127.0.0.1:${port}/health`);
  assert.equal(health.status, 200);
  assert.equal(JSON.parse(health.body).ok, true);
  const icon = await fetchText(`http://127.0.0.1:${port}/favicon.ico`);
  assert.equal(icon.status, 200);
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  let welcome = null;
  ws.on('message', (raw) => { const m = JSON.parse(raw); if (m.t === 'welcome') welcome = m; });
  await new Promise((r) => ws.on('open', r));
  ws.send(JSON.stringify({ t: 'join', name: 'jaceisabadman' }));
  await until(() => welcome);
  assert.equal(welcome.devKit, false, 'DEV_KIT is off unless opted in with a token');
  ws.close();
  await sleep(100);
  assert.equal(exited, false);
});

test('pushSubscribe refuses unknown HTTPS hosts', async (t) => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dzpushh-')), 'w.json');
  const port = 30300 + Math.floor(Math.random() * 200);
  const proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: port, DATA_FILE: file, BOTS: '0', REAL_DATA: '0', SAVE_EVERY_MS: '200' }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => proc.kill('SIGKILL'));
  await new Promise((r) => proc.stdout.on('data', (d) => { if (String(d).includes('Deadzone server')) r(); }));
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  const tok = 'cd'.repeat(16);
  let welcome = null, toast = null;
  ws.on('message', (raw) => { const m = JSON.parse(raw); if (m.t === 'welcome') welcome = m; if (m.t === 'toast') toast = m; });
  await new Promise((r) => ws.on('open', r));
  ws.send(JSON.stringify({ t: 'join', name: 'Pat', token: tok }));
  await until(() => welcome);
  ws.send(JSON.stringify({ t: 'pushSub', sub: { endpoint: 'https://evil.example/push', keys: { p256dh: 'a'.repeat(80), auth: 'b'.repeat(20) } }, fresh: 1 }));
  await sleep(250);
  assert.ok(!toast || !/Base alerts are on/.test(toast.text));
  ws.send(JSON.stringify({ t: 'pushSub', sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh: 'a'.repeat(80), auth: 'b'.repeat(20) } }, fresh: 1 }));
  await until(() => toast && /Base alerts are on/.test(toast.text));
  ws.close();
  await sleep(400);
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  const eps = (saved.pushSubs?.[tok] || []).map((s) => s.endpoint);
  assert.ok(eps.every((e) => e.startsWith('https://fcm.googleapis.com/')));
  assert.ok(!eps.some((e) => e.includes('evil.example')));
});

test('a corrupt world save is set aside and play continues from backup', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dzcorr-'));
  const file = path.join(dir, 'w.json');
  const A = '11'.repeat(16);
  const good = { seed: 1337, version: 13, size: 30000, houses: {}, bags: [], structures: [], characters: { [A]: { name: 'Veteran', x: 0, z: 0, yaw: 0, hp: 100, armor: 0, inv: { primary: null, secondary: null, armor: null, pack: [] }, ammo: 90, mags: {}, active: 'secondary', dead: true, needsDeploy: true, kills: 4, xp: 0, cash: 50, comms: 0, food: 90, field: [], discovered: [], contracts: [] } } };
  writeSaveSync(file, good);
  writeSaveSync(file, good);
  fs.writeFileSync(file, '{broken');
  const port = 30500 + Math.floor(Math.random() * 200);
  const proc = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: port, DATA_FILE: file, BOTS: '0', REAL_DATA: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => proc.kill('SIGKILL'));
  await new Promise((r) => proc.stdout.on('data', (d) => { if (String(d).includes('Deadzone server')) r(); }));
  assert.ok(fs.readdirSync(dir).some((f) => f.includes('.corrupt-')));
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  let you = null;
  ws.on('message', (raw) => { const m = JSON.parse(raw); if (m.t === 'you') you = m; });
  await new Promise((r) => ws.on('open', r));
  ws.send(JSON.stringify({ t: 'join', name: 'Veteran', token: A }));
  await until(() => you);
  assert.equal(you.kills, 4, 'the backup character came back');
  ws.close();
});

test('hub health, malformed URL, impersonation blocked, link-code rate limit', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dzhub-'));
  const PORT = 30700 + Math.floor(Math.random() * 200);
  const proc = spawn(process.execPath, ['server/hub.js'], {
    env: { ...process.env, PORT, WORLDS: '1', WORLD_PORT_BASE: String(PORT + 50), DATA_FILE: path.join(dir, 'world.json'), BOTS: '0', REAL_DATA: '0', LINK_TRIES_PER_IP: '5' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(() => proc.kill('SIGTERM'));
  let out = '';
  proc.stdout.on('data', (d) => { out += d; });
  await until(() => out.includes('Deadzone hub') && out.includes('Deadzone server'), 25000);

  const health = await fetchText(`http://127.0.0.1:${PORT}/health`);
  assert.equal(health.status, 200);
  const hj = JSON.parse(health.body);
  assert.equal(hj.ok, true);
  assert.equal(hj.hub, true);
  assert.ok(Array.isArray(hj.worlds) && hj.worlds.length === 1);

  const bad = await fetchText(`http://127.0.0.1:${PORT}/%E0%A4%A`);
  assert.equal(bad.status, 400);
  const still = await fetchText(`http://127.0.0.1:${PORT}/health`);
  assert.equal(still.status, 200);

  const hubConn = (token) => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}/hub`);
    const c = { ws, msgs: [] };
    ws.on('message', (raw) => { const m = JSON.parse(raw); c.msgs.push(m); if (m.t === 'account') c.account = m; if (m.t === 'linkCode') c.link = m; });
    c.send = (m) => ws.send(JSON.stringify(m));
    c.got = (fn, ms) => until(() => c.msgs.find(fn), ms);
    return new Promise((r) => ws.on('open', () => { c.send({ t: 'hello', token }); r(c); }));
  };

  const a = await hubConn(null);
  await a.got((m) => m.t === 'needName');
  a.send({ t: 'register', name: 'Ava' });
  await until(() => a.account?.name === 'Ava');

  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/world/1`);
  let welcome = null;
  ws.on('message', (raw) => { const m = JSON.parse(raw); if (m.t === 'welcome') welcome = m; });
  await new Promise((r) => ws.on('open', r));
  ws.send(JSON.stringify({ t: 'join', name: 'Impostor', token: a.account.token }));
  await until(() => welcome);
  const st = await fetchText(`http://127.0.0.1:${PORT + 51}/status`);
  const names = JSON.parse(st.body).names;
  assert.ok(names.includes('Ava'));
  assert.ok(!names.includes('Impostor'));
  ws.close();

  a.send({ t: 'linkCode' });
  await until(() => a.link);
  assert.equal(a.link.code.length, 8);

  for (let i = 0; i < 6; i++) {
    const g = await hubConn(null);
    await g.got((m) => m.t === 'needName');
    g.send({ t: 'link', name: 'Ava', code: 'WRONGCOD' });
    const err = await g.got((m) => m.t === 'error');
    if (i >= 5) assert.match(err.text, /Too many tries/);
    g.ws.close();
  }
});
