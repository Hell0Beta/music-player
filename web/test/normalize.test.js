'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { canonicalPath, trackId, normalizeTrack } = require('../normalize');

test('trackId is a stable 24-char hex id', () => {
  const a = trackId('C:\\Music\\song.mp3');
  assert.match(a, /^[a-f0-9]{24}$/);
  assert.equal(a, trackId('C:\\Music\\song.mp3'));
  assert.notEqual(a, trackId('C:\\Music\\other.mp3'));
});

test('path spellings of one file share an id', { skip: process.platform !== 'win32' }, () => {
  assert.equal(canonicalPath('C:/Music/song.mp3'), 'C:\\Music\\song.mp3');
  assert.equal(trackId('C:/Music/song.mp3'), trackId('C:\\Music\\song.mp3'));
});

test('normalizeTrack adds links and falls back to the file name', () => {
  const file = path.resolve('music', 'song.mp3');
  const id = trackId(file);
  assert.deepEqual(normalizeTrack({ path: file, index: 3 }, { added: 5 }), {
    id,
    title: 'song',
    artist: '',
    album: '',
    index: 3,
    added: 5,
    cover: '/api/cover/' + id,
    audio: '/api/audio/' + id
  });
});
