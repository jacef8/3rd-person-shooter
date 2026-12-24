// Shared HTTP helpers for the hub and the world servers: safe URL decoding, security headers,
// client addresses (for rate limits), and a small sliding-window counter.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' 'unsafe-eval' blob:",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // Three.js GLTFLoader turns embedded .glb images into blob: URLs and ImageBitmapLoader
  // fetches them. connect-src governs fetch(), so blob: and data: must be allowed here
  // or characters, guns, vehicles and animals render untextured white.
  "connect-src 'self' blob: data: ws: wss: https:",
  "worker-src 'self' blob:",
  "media-src 'self' blob:",
  "child-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': CSP,
  'Cross-Origin-Opener-Policy': 'same-origin',
};

/** Decode a request path. Null if the percent-encoding is malformed. */
export function safeUrlPath(reqUrl) {
  try { return decodeURIComponent(String(reqUrl || '/').split('?')[0] || '/'); }
  catch { return null; }
}

export function applySecurityHeaders(res) {
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    if (!res.headersSent) res.setHeader(k, v);
  }
}

export function sendStatus(res, code, body, type = 'text/plain; charset=utf-8') {
  applySecurityHeaders(res);
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
}

/** Client IP: trust X-Forwarded-For only when the TCP peer is local (the hub proxy). */
export function clientIp(req) {
  const peer = req.socket?.remoteAddress || '';
  const local = peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
  if (local) {
    const xf = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (xf) return xf;
  }
  return peer.replace(/^::ffff:/, '') || 'unknown';
}

export function makeLimiter({ windowMs, max }) {
  const hits = new Map();
  const prune = (now) => {
    if (hits.size < 4000) return;
    for (const [k, v] of hits) if (now - v.start > windowMs) hits.delete(k);
  };
  return {
    /** True if this key is still under the cap (and records the hit). */
    allow(key) {
      const now = Date.now();
      prune(now);
      const k = String(key || 'unknown');
      let v = hits.get(k);
      if (!v || now - v.start > windowMs) { v = { start: now, n: 0 }; hits.set(k, v); }
      v.n += 1;
      return v.n <= max;
    },
    count(key) {
      const v = hits.get(String(key || 'unknown'));
      if (!v || Date.now() - v.start > windowMs) return 0;
      return v.n;
    },
  };
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAVICON_SVG = path.join(ROOT, 'client', 'icon.svg');
const FAVICON_PNG = path.join(ROOT, 'client', 'icons', 'icon-192.png');

/** Browsers ask for /favicon.ico even when the page already points at an SVG icon. */
export function serveFavicon(req, res, url) {
  if (url !== '/favicon.ico' && url !== '/favicon.svg') return false;
  applySecurityHeaders(res);
  const png = url === '/favicon.ico' && fs.existsSync(FAVICON_PNG);
  const file = png ? FAVICON_PNG : FAVICON_SVG;
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(204); return res.end(); }
    res.writeHead(200, { 'Content-Type': png ? 'image/png' : 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' });
    res.end(buf);
  });
  return true;
}
