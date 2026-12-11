'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  trackId,
  normalizeState,
  normalizeQueuePage,
  normalizeRepeat,
  dbToPercent,
  percentToDb
} = require('../normalize');

test('trackId is a stable 24-char hex id', () => {
  const a = trackId('C:\\Music\\song.mp3');
  const b = trackId('C:\\Music\\song.mp3');
  const c = trackId('C:\\Music\\other.mp3');
  assert.match(a, /^[a-f0-9]{24}$/);
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test('normalizeState handles a stopped snapshot without position or volume', () => {
  const state = normalizeState({
    revision: 4,
    playlist_revision: 2,
    state: 'stopped',
    track: { title: 'Test', artist: 'Artist', album: 'Album', path: 'C:\\a.mp3' },
    total: 3,
    repeat: 'Off'
  });
  assert.equal(state.state, 'stopped');
  assert.equal(state.position, 0);
  assert.equal(state.duration, 0);
  assert.equal(state.volumeDb, 0);
  assert.equal(state.volumePercent, 89);
  assert.equal(state.repeat, 'off');
  assert.equal(state.index, 0);
  assert.equal(state.total, 3);
  assert.equal(state.track.art, '/api/cover/' + trackId('C:\\a.mp3'));
  assert.equal(state.track.audio, '/api/audio/' + trackId('C:\\a.mp3'));
});

test('normalizeState handles a playing snapshot', () => {
  const state = normalizeState({
    revision: 9,
    playlist_revision: 4,
    state: 'playing',
    track: {
      title: 'Second',
      artist: 'OpenCode',
      album: 'Fixtures',
      path: 'C:\\b.mp3',
      album_art_url: 'file:///C:/art.jpg'
    },
    position: 12.5,
    duration: 180,
    volume: -12,
    seekable: true,
    shuffle: true,
    repeat: 'One',
    index: 1,
    total: 2
  });
  assert.equal(state.state, 'playing');
  assert.equal(state.position, 12.5);
  assert.equal(state.duration, 180);
  assert.equal(state.volumeDb, -12);
  assert.equal(state.volumePercent, 68);
  assert.equal(state.repeat, 'one');
  assert.equal(state.shuffle, true);
  assert.equal(state.seekable, true);
  assert.equal(state.index, 1);
});

test('normalizeQueuePage fills in missing zero indexes', () => {
  const page = normalizeQueuePage({
    total: 3,
    tracks: [
      { title: 'A', path: 'C:\\a.mp3' },
      { title: 'B', path: 'C:\\b.mp3', index: 1 },
      { title: 'C', path: 'C:\\c.mp3' }
    ]
  }, 0);
  assert.equal(page.tracks[0].index, 0);
  assert.equal(page.tracks[1].index, 1);
  assert.equal(page.tracks[2].index, 2);
  assert.equal(page.tracks[0].artist, '');
  assert.match(page.tracks[0].cover, /^\/api\/cover\//);
  assert.match(page.tracks[0].audio, /^\/api\/audio\//);
  assert.equal(normalizeQueuePage({ tracks: [{ path: 'relative.mp3' }] }).tracks[0].audio, null);
});

test('repeat and volume helpers are bounded', () => {
  assert.equal(normalizeRepeat('All'), 'all');
  assert.equal(normalizeRepeat('ONE'), 'one');
  assert.equal(normalizeRepeat('bogus'), 'off');
  assert.equal(dbToPercent(-50), 0);
  assert.equal(dbToPercent(6), 100);
  assert.equal(dbToPercent(100), 100);
  assert.equal(percentToDb(0), -50);
  assert.equal(percentToDb(100), 6);
  assert.equal(percentToDb(-20), -50);
});
