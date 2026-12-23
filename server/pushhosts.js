// Browser push services the game will talk to. Anything else is refused so a client cannot
// point the server at an arbitrary HTTPS URL.
const HOSTS = new Set([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'web.push.apple.com',
]);

const SUFFIXES = [
  '.notify.windows.com',
  '.push.apple.com',
  '.push.services.mozilla.com',
];

export function pushEndpointOk(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > 1000) return false;
  let u;
  try { u = new URL(endpoint); } catch { return false; }
  if (u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase();
  if (process.env.PUSH_ALLOW_LOCAL === '1' && (host === 'localhost' || host === '127.0.0.1')) return true;
  if (HOSTS.has(host)) return true;
  return SUFFIXES.some((s) => host.endsWith(s));
}
