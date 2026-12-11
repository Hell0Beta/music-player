'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { sniffImage, validateUpload, mimeForExt } = require('../images');

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

test('sniffImage identifies browser-safe raster images', () => {
  assert.equal(sniffImage(PNG).mime, 'image/png');
  assert.equal(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])).mime, 'image/jpeg');
  assert.equal(sniffImage(Buffer.from('GIF89a' + 'x'.repeat(20))).mime, 'image/gif');
  assert.equal(sniffImage(Buffer.from('RIFF' + '\0\0\0\0' + 'WEBPVP8 ' + 'x'.repeat(8))).mime, 'image/webp');
});

test('sniffImage rejects SVG and text', () => {
  assert.equal(sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(sniffImage(Buffer.from('not an image at all')), null);
});

test('validateUpload enforces type and size limits', () => {
  assert.equal(validateUpload(PNG).ok, true);
  assert.equal(validateUpload(Buffer.alloc(0)).ok, false);
  assert.equal(validateUpload(Buffer.concat([PNG, Buffer.alloc(9 * 1024 * 1024)])).ok, false);
  assert.equal(validateUpload(Buffer.from('<svg></svg>')).ok, false);
});

test('mimeForExt maps stored filenames', () => {
  assert.equal(mimeForExt('jpg'), 'image/jpeg');
  assert.equal(mimeForExt('png'), 'image/png');
  assert.equal(mimeForExt('webp'), 'image/webp');
  assert.equal(mimeForExt('unknown'), 'application/octet-stream');
});
