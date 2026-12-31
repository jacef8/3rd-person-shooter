// Both maps and the roster use the same position. The world decides which
// friends may be seen. A nearby snapshot can refine a pin, never create one.
export function teamPins(state, now) {
  const result = [], seen = new Set();
  function add(m, icon) {
    if (!m.id || m.id === state.id || seen.has(m.id)) return;
    const live = state.players.get(m.id)?.data;
    if (icon === 'friend' && (live?.camo || live?.dead)) return;
    const { x, z } = live || m;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return;
    seen.add(m.id);
    result.push({ id: m.id, name: m.name, x, z, icon, distance: Math.hypot(x - state.x, z - state.z) });
  }
  for (const m of state.squad.members) if (m.online) add(m, 'crew');
  if (now < state.friendPinsUntil) for (const f of state.friendPins) add(f, 'friend');
  return result;
}
