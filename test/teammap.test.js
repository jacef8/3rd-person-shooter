import test from 'node:test';
import assert from 'node:assert/strict';
import { teamPins } from '../client/teammap.js';

const agent = (id, x = 3, z = 4) => ({ id, name: id, x, z });
function scene() {
  return {
    id: 'me', x: 0, z: 0, players: new Map(),
    squad: { members: [] }, friendPins: [], friendPinsUntil: 100,
  };
}

test('both maps prefer online crew over duplicate friends and omit self and offline players', () => {
  const s = scene();
  s.squad.members = [
    { ...agent('me'), online: true }, { ...agent('away'), online: false },
    { ...agent('crew'), online: true },
  ];
  s.friendPins = [agent('crew', 40, 50), agent('me'), agent('unknown', null), agent('invalid', 1, NaN)];
  const expected = [{ ...agent('crew'), icon: 'crew', distance: 5 }];
  assert.deepEqual(teamPins(s, 50), expected);
  assert.deepEqual(teamPins(s, 100), expected);
});

test('local sightings refine only authorized fresh pins and distant friends use the world update', () => {
  const s = scene();
  s.players.set('other', { data: agent('other') });
  s.players.set('friend', { data: agent('friend', 6, 8) });
  s.friendPins = [agent('friend'), agent('far', 0, 16000)];
  assert.deepEqual(teamPins(s, 99), [
    { ...agent('friend', 6, 8), icon: 'friend', distance: 10 },
    { ...agent('far', 0, 16000), icon: 'friend', distance: 16000 },
  ]);
  assert.deepEqual(teamPins(s, 100), []);
});

test('dead and camouflaged friends disappear even between world updates', () => {
  const s = scene();
  s.friendPins = [agent('dead'), agent('hidden')];
  s.players.set('dead', { data: { ...agent('dead'), dead: true } });
  s.players.set('hidden', { data: { ...agent('hidden'), camo: true } });
  assert.deepEqual(teamPins(s, 50), []);
});
