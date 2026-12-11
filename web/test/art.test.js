'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ArtResolver, parseId3, parseFlac, parseMp4 } = require('../art');

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

function u32(value) {
  const buf = Buffer.alloc(4);
  buf.writeUInt32BE(value, 0);
  return buf;
}

function syncsafe(value) {
  return Buffer.from([
    (value >> 21) & 0x7f,
    (value >> 14) & 0x7f,
    (value >> 7) & 0x7f,
    value & 0x7f
  ]);
}

function id3WithArt() {
  const payload = Buffer.concat([
    Buffer.from([0]),
    Buffer.from('image/png\0', 'latin1'),
    Buffer.from([3]),
    Buffer.from([0]),
    PNG
  ]);
  const frame = Buffer.concat([
    Buffer.from('APIC', 'latin1'),
    u32(payload.length),
    Buffer.from([0, 0]),
    payload
  ]);
  return Buffer.concat([
    Buffer.from('ID3', 'latin1'),
    Buffer.from([3, 0, 0]),
    syncsafe(frame.length),
    frame
  ]);
}

function flacWithArt() {
  const picture = Buffer.concat([
    u32(3),
    u32(9),
    Buffer.from('image/png', 'latin1'),
    u32(0),
    u32(1),
    u32(1),
    u32(24),
    u32(0),
    u32(PNG.length),
    PNG
  ]);
  const header = Buffer.from([
    0x86,
    (picture.length >> 16) & 0xff,
    (picture.length >> 8) & 0xff,
    picture.length & 0xff
  ]);
  return Buffer.concat([Buffer.from('fLaC', 'latin1'), header, picture]);
}

function atom(type, payload) {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(8 + payload.length, 0);
  header.write(type, 4, 'latin1');
  return Buffer.concat([header, payload]);
}

function mp4WithArt() {
  const data = atom('data', Buffer.concat([u32(13), u32(0), PNG]));
  const covr = atom('covr', data);
  const ilst = atom('ilst', covr);
  const meta = atom('meta', Buffer.concat([u32(0), ilst]));
  const udta = atom('udta', meta);
  const moov = atom('moov', udta);
  const ftyp = atom('ftyp', Buffer.from('M4A ', 'latin1'));
  return Buffer.concat([ftyp, moov]);
}

test('parseId3 finds an APIC frame', () => {
  const art = parseId3(id3WithArt());
  assert.ok(art);
  assert.equal(art.mime, 'image/png');
  assert.deepEqual(art.buffer, PNG);
});

test('parseFlac finds a PICTURE block', () => {
  const art = parseFlac(flacWithArt());
  assert.ok(art);
  assert.equal(art.mime, 'image/png');
  assert.deepEqual(art.buffer, PNG);
});

test('parseMp4 finds a covr atom', () => {
  const art = parseMp4(mp4WithArt());
  assert.ok(art);
  assert.equal(art.mime, 'image/png');
  assert.deepEqual(art.buffer, PNG);
});

test('ArtResolver prefers embedded art and falls back to folder art', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-art-'));
  try {
    const cache = path.join(dir, 'cache');
    fs.mkdirSync(cache);
    const embeddedFile = path.join(dir, 'embedded.mp3');
    fs.writeFileSync(embeddedFile, id3WithArt());
    const folderFile = path.join(dir, 'folder.mp3');
    fs.writeFileSync(folderFile, Buffer.from('not really an mp3'));
    fs.writeFileSync(path.join(dir, 'cover.png'), PNG);

    const resolver = new ArtResolver({ cacheDir: cache });
    const embedded = await resolver.getForPath(embeddedFile);
    assert.equal(embedded.source, 'embedded');
    assert.deepEqual(embedded.buffer, PNG);

    const folder = await resolver.getForPath(folderFile);
    assert.equal(folder.source, 'folder');
    assert.deepEqual(folder.buffer, PNG);

    const again = await resolver.getForPath(embeddedFile);
    assert.equal(again.source, 'embedded');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('ArtResolver returns null for missing files', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-art-missing-'));
  try {
    const resolver = new ArtResolver({ cacheDir: path.join(dir, 'cache') });
    assert.equal(await resolver.getForPath(path.join(dir, 'nope.mp3')), null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
