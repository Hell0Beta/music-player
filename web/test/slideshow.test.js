'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  INTERVAL_MIN,
  INTERVAL_MAX,
  INTERVAL_DEFAULT,
  clampInterval,
  isImageFile,
  imageFilesFrom,
  folderNameFrom,
  isAbortError
} = require('../slideshow');

test('slide intervals default and clamp to the supported range', () => {
  assert.equal(clampInterval(null), INTERVAL_DEFAULT);
  assert.equal(clampInterval(undefined), INTERVAL_DEFAULT);
  assert.equal(clampInterval(''), INTERVAL_DEFAULT);
  assert.equal(clampInterval('not a number'), INTERVAL_DEFAULT);
  assert.equal(clampInterval(Infinity), INTERVAL_DEFAULT);
  assert.equal(clampInterval(1), INTERVAL_MIN);
  assert.equal(clampInterval(999), INTERVAL_MAX);
  assert.equal(clampInterval('12'), 12);
  assert.equal(clampInterval(7.6), 8);
});

test('image detection uses MIME types with a filename fallback', () => {
  assert.equal(isImageFile(null), false);
  assert.equal(isImageFile({ name: 'cover.jpg', type: 'image/jpeg' }), true);
  assert.equal(isImageFile({ name: 'cover.PNG', type: '' }), true);
  assert.equal(isImageFile({ name: 'cover.avif' }), true);
  assert.equal(isImageFile({ name: 'cover.svg', type: 'image/svg+xml' }), false);
  assert.equal(isImageFile({ name: 'track.mp3', type: 'audio/mpeg' }), false);
  assert.equal(isImageFile({ name: 'notes.txt', type: '' }), false);
});

test('image files are filtered and sorted naturally by relative path', () => {
  const files = [
    { name: '10.jpg', type: 'image/jpeg', webkitRelativePath: 'Covers/10.jpg' },
    { name: '2.jpg', type: 'image/jpeg', webkitRelativePath: 'Covers/2.jpg' },
    { name: 'notes.txt', type: 'text/plain', webkitRelativePath: 'Covers/notes.txt' },
    { name: '1.png', type: 'image/png', webkitRelativePath: 'Covers/1.png' }
  ];
  assert.deepEqual(imageFilesFrom(files).map(file => file.name), ['1.png', '2.jpg', '10.jpg']);
  assert.deepEqual(imageFilesFrom(null), []);
  assert.deepEqual(imageFilesFrom([]), []);
});

test('folder names come from the top-level relative path', () => {
  assert.equal(folderNameFrom([
    { name: 'a.jpg', webkitRelativePath: 'Holiday/set/a.jpg' }
  ]), 'Holiday');
  assert.equal(folderNameFrom([{ name: 'a.jpg' }]), '');
  assert.equal(folderNameFrom(null), '');
});

test('aborts are recognised by name or legacy code', () => {
  assert.equal(isAbortError({ name: 'AbortError' }), true);
  assert.equal(isAbortError({ code: 20 }), true);
  assert.equal(isAbortError(new Error('nope')), false);
  assert.equal(isAbortError(null), false);
});
