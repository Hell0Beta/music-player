'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { PlayerLink, parseCommand } = require('../player');

const ID = 'a'.repeat(24);

function link() {
  const sent = [];
  const player = new PlayerLink({
    findTrack: id => (id === ID ? { id, title: 'Song' } : null),
    send: (client, event, data) => sent.push([client, data.action])
  });
  return { player, sent };
}

test('parseCommand cleans input and rejects bad values', () => {
  assert.deepEqual(parseCommand({ action: 'next', extra: 1 }), { action: 'next' });
  assert.deepEqual(parseCommand({ action: 'volume', value: 140 }), { action: 'volume', value: 100 });
  assert.deepEqual(parseCommand({ action: 'playTrack', id: ID, sort: 'x' }),
    { action: 'playTrack', id: ID, source: '', sort: 'queue', dir: 'asc' });
  for (const body of [null, {}, { action: 'report' }, { action: 'seek' }, { action: 'seek', value: null },
    { action: 'repeat', value: 'no' }, { action: 'shuffle', value: 'on' }, { action: 'playTrack', id: '../x' }]) {
    assert.throws(() => parseCommand(body), err => err.status === 400);
  }
});

test('phone remotes can choose a valid mode and keep using boolean shuffle', () => {
  assert.deepEqual(parseCommand({ action: 'shuffleMode', value: 'chill' }),
    { action: 'shuffleMode', value: 'chill' });
  assert.deepEqual(parseCommand({ action: 'shuffle', value: false }),
    { action: 'shuffle', value: false });
  assert.throws(() => parseCommand({ action: 'shuffleMode', value: 'speed' }),
    err => err.status === 400);

  const { player } = link();
  player.connect('one', 'A');
  assert.equal(player.state().shuffleMode, 'classic');
  player.update({ player: 'one', track: ID, shuffle: true, shuffleMode: 'variety', shuffleUnlabeled: 2 });
  assert.equal(player.state().shuffle, true);
  assert.equal(player.state().shuffleMode, 'variety');
  assert.equal(player.state().shuffleUnlabeled, 2);
  player.update({ player: 'one', track: ID, shuffle: true, shuffleMode: { name: 'flow' } });
  assert.equal(player.state().shuffle, true);
  assert.equal(player.state().shuffleMode, 'classic');
  assert.equal(player.state().shuffleUnlabeled, null);
});

test('commands need an open PC tab', () => {
  const { player, sent } = link();
  assert.throws(() => player.command({ action: 'play' }), err => err.status === 409);
  player.connect('one', 'A');
  player.command({ action: 'play' });
  assert.deepEqual(sent, [['A', 'play']]);
});

test('the tab that starts playing takes over and pauses the other', () => {
  const { player, sent } = link();
  player.connect('one', 'A');
  player.connect('two', 'B');
  assert.equal(player.update({ player: 'one', state: 'playing', track: ID, position: 5, duration: 60 }), true);
  assert.equal(player.update({ player: 'two', state: 'paused', track: ID }), false);
  assert.equal(player.update({ player: 'stranger', state: 'playing', track: ID }), false);
  assert.equal(player.state().track.title, 'Song');
  assert.ok(player.state().position >= 5);

  assert.equal(player.update({ player: 'two', state: 'playing', track: ID }), true);
  assert.deepEqual(sent, [['A', 'pause']]);

  // A stale connection closing late must not drop the live one.
  assert.equal(player.disconnect('two', 'old'), false);
  assert.equal(player.disconnect('two', 'B'), true);
  assert.deepEqual(sent.pop(), ['A', 'report']);
  assert.equal(player.disconnect('one', 'A'), true);
  assert.equal(player.open, false);
  assert.equal(player.state().state, 'stopped');
});

test('phone remote controls new shuffle modes and sees validated journey phases', () => {
  const { player } = link();
  player.connect('one', 'A');
  for (const value of ['late-night','melancholy','focus','gym','party','journey','sad','intimate']) {
    assert.equal(parseCommand({ action: 'shuffleMode', value }).value, value);
  }
  player.update({ player: 'one', track: ID, shuffle: true, shuffleMode: 'journey', journeyPhase: 'Peak' });
  assert.equal(player.state().journeyPhase, 'Peak');
  player.update({ player: 'one', track: ID, shuffle: true, shuffleMode: 'journey', journeyPhase: 'junk' });
  assert.equal(player.state().journeyPhase, '');
});
