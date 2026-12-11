'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  clampIndex,
  resolveIndexById,
  randomIndex,
  nextIndex,
  previousIndex
} = require('../playback');

const TRACKS = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

test('clampIndex keeps indexes inside the queue', () => {
  assert.equal(clampIndex(-3, 4), 0);
  assert.equal(clampIndex(2, 4), 2);
  assert.equal(clampIndex(9, 4), 3);
  assert.equal(clampIndex(1, 0), -1);
});

test('resolveIndexById follows a track through queue refreshes', () => {
  assert.equal(resolveIndexById(TRACKS, 'b', 0), 1);
  assert.equal(resolveIndexById(TRACKS, 'missing', 2), 2);
  assert.equal(resolveIndexById([], 'a', 0), -1);
});

test('nextIndex wraps for repeat all and stops for repeat off', () => {
  assert.equal(nextIndex(1, 3, { repeat: 'all' }), 2);
  assert.equal(nextIndex(2, 3, { repeat: 'all' }), 0);
  assert.equal(nextIndex(2, 3, { repeat: 'off' }), -1);
});

test('nextIndex can choose a different shuffled track deterministically', () => {
  assert.equal(nextIndex(0, 3, { shuffle: true, random: () => 0 }), 1);
  assert.equal(nextIndex(1, 3, { shuffle: true, random: () => 0.99 }), 2);
  assert.equal(nextIndex(1, 3, { shuffle: true, random: () => 0 }), 0);
  assert.equal(randomIndex(0, 1, () => 0.5), 0);
});

test('previousIndex uses shuffle history and wraps at the start', () => {
  assert.equal(previousIndex(0, 3, {}), 2);
  assert.equal(previousIndex(2, 3, {}), 1);
  assert.equal(previousIndex(1, 3, { shuffle: true, history: [2, 0] }), 0);
  assert.equal(previousIndex(1, 3, { shuffle: true, history: [] }), 0);
});

test('sortTracks orders by title, artist, and date added', () => {
  const { sortTracks } = require('../playback');
  const tracks = [
    { id: 'a', title: 'beta', artist: 'Zed', album: 'Two', added: 300, index: 0 },
    { id: 'b', title: 'Alpha', artist: '', album: '', added: 0, index: 1 },
    { id: 'c', title: 'track 10', artist: 'amy', album: 'One', added: 100, index: 2 },
    { id: 'd', title: 'track 2', artist: 'Amy', album: 'One', added: 200, index: 3 }
  ];
  const ids = list => list.map(t => t.id).join('');

  assert.equal(sortTracks(tracks, 'queue', 'asc'), tracks);
  assert.equal(ids(sortTracks(tracks, 'queue', 'desc')), 'dcba');
  assert.equal(ids(sortTracks(tracks, 'title', 'asc')), 'badc');
  assert.equal(ids(sortTracks(tracks, 'title', 'desc')), 'cdab');
  // Case-insensitive artist, then album, then numeric-aware title; no artist last.
  assert.equal(ids(sortTracks(tracks, 'artist', 'asc')), 'dcab');
  assert.equal(ids(sortTracks(tracks, 'artist', 'desc')), 'acdb');
  // Unknown dates stay last in both directions.
  assert.equal(ids(sortTracks(tracks, 'added', 'asc')), 'cdab');
  assert.equal(ids(sortTracks(tracks, 'added', 'desc')), 'adcb');
  // Input is never mutated.
  assert.equal(ids(tracks), 'abcd');
});
