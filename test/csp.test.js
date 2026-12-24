// Three.js loads embedded .glb textures by fetching blob: (and sometimes data:) URLs.
// connect-src and img-src must allow those schemes or meshes render solid white.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CSP, SECURITY_HEADERS } from '../server/http.js';

function sources(directive) {
  const part = CSP.split(';').map((s) => s.trim()).find((s) => s === directive || s.startsWith(`${directive} `));
  assert.ok(part, `CSP is missing ${directive}`);
  return part.slice(directive.length).trim().split(/\s+/).filter(Boolean);
}

test('CSP allows blob: and data: in connect-src and img-src for GLB textures', () => {
  for (const dir of ['connect-src', 'img-src']) {
    const src = sources(dir);
    assert.ok(src.includes('blob:'), `${dir} must allow blob:`);
    assert.ok(src.includes('data:'), `${dir} must allow data:`);
  }
  assert.equal(SECURITY_HEADERS['Content-Security-Policy'], CSP);
  assert.ok(sources('object-src').includes("'none'"), 'object-src stays locked down');
  assert.ok(sources('default-src').includes("'self'"), 'default-src stays same-origin');
});
