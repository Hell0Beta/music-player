'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Library } = require('../library');
const { readTags } = require('../tags');
const { trackId } = require('../normalize');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-library-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function u32(value) {
  const buf = Buffer.alloc(4);
  buf.writeUInt32BE(value);
  return buf;
}

function le32(value) {
  const buf = Buffer.alloc(4);
  buf.writeUInt32LE(value);
  return buf;
}

function id3(fields) {
  const frames = Object.entries(fields).map(([id, payload]) => {
    const body = Buffer.isBuffer(payload)
      ? payload
      : Buffer.concat([Buffer.from([1, 0xff, 0xfe]), Buffer.from(payload, 'utf16le')]);
    return Buffer.concat([Buffer.from(id), u32(body.length), Buffer.alloc(2), body]);
  });
  const data = Buffer.concat(frames);
  const size = data.length;
  return Buffer.concat([
    Buffer.from('ID3'), Buffer.from([3, 0, 0]),
    Buffer.from([(size >> 21) & 127, (size >> 14) & 127, (size >> 7) & 127, size & 127]),
    data, Buffer.alloc(64, 0xff)
  ]);
}

function comments(list) {
  const parts = [le32(4), Buffer.from('test'), le32(list.length)];
  for (const text of list) parts.push(le32(Buffer.byteLength(text)), Buffer.from(text));
  return Buffer.concat(parts);
}

function atom(type, ...parts) {
  const body = Buffer.concat(parts);
  return Buffer.concat([u32(body.length + 8), Buffer.from(type, 'latin1'), body]);
}

function tagsOf(dir, name, buf) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, buf);
  return readTags(file, buf.length);
}

test('readTags reads ID3, FLAC, Ogg, and MP4 text', async t => {
  const dir = tempDir(t);
  const want = { title: 'Ébène', artist: 'Someone', album: 'Record' };

  assert.deepEqual(await tagsOf(dir, 'a.mp3',
    id3({ TIT2: want.title, TPE1: 'Someone\u0000Someone', TALB: want.album })), want);

  // Text behind artwork larger than the first read is still found.
  assert.deepEqual(await tagsOf(dir, 'big.mp3',
    id3({ APIC: Buffer.alloc(300000, 1), TIT2: want.title, TPE1: want.artist, TALB: want.album })), want);

  const list = ['TITLE=' + want.title, 'artist=' + want.artist, 'Album=' + want.album];
  const block = comments(list);
  assert.deepEqual(await tagsOf(dir, 'a.flac', Buffer.concat([
    Buffer.from('fLaC'), Buffer.from([0x84, 0, 0, block.length]), block, Buffer.alloc(50)
  ])), want);

  const packet = Buffer.concat([Buffer.from('OpusTags'), block]);
  assert.deepEqual(await tagsOf(dir, 'a.opus', Buffer.concat([
    Buffer.from('OggS'), Buffer.alloc(22), Buffer.from([1, packet.length]), packet
  ])), want);

  const item = (type, text) => atom(type, atom('data', u32(1), u32(0), Buffer.from(text)));
  assert.deepEqual(await tagsOf(dir, 'a.m4a', Buffer.concat([
    atom('ftyp', Buffer.from('M4A ')),
    atom('mdat', Buffer.alloc(500)),
    atom('moov', atom('udta', atom('meta', u32(0), atom('ilst',
      item('\u00a9nam', want.title), item('\u00a9ART', want.artist), item('\u00a9alb', want.album)))))
  ])), want);
});

test('untagged and broken files fall back to the file name', async t => {
  const dir = tempDir(t);
  assert.deepEqual(await tagsOf(dir, '004. Teddy Swims - Lose Control.mp3', Buffer.alloc(300)),
    { title: 'Lose Control', artist: 'Teddy Swims', album: '' });
  assert.deepEqual(await tagsOf(dir, '1999.mp3', Buffer.from('ID3')),
    { title: '1999', artist: '', album: '' });
  assert.equal((await tagsOf(dir, 'cut.m4a', atom('moov', u32(4000), Buffer.from('udta')))).title, 'cut');
});

test('a scan lists songs in natural order, reads tags, and caches them', async t => {
  const music = tempDir(t);
  const dir = tempDir(t);
  fs.mkdirSync(path.join(music, 'sub'));
  for (const name of ['10.mp3', '2.mp3', 'film.mp4', 'notes.txt', '.hidden.mp3']) {
    fs.writeFileSync(path.join(music, name), 'x');
  }
  fs.writeFileSync(path.join(music, 'sub', 'b.mp3'), id3({ TIT2: 'Tagged' }));

  const library = new Library({ source: music, dir });
  await library.scan();
  assert.deepEqual(library.tracks.map(track => track.title), ['2', '10', 'b']);
  const before = library.revision;
  await library.tagsReady;
  assert.deepEqual(library.tracks.map(track => track.title), ['2', '10', 'Tagged']);
  assert.ok(library.revision > before);
  assert.deepEqual(library.tracks.map(track => track.index), [0, 1, 2]);
  assert.ok(library.tracks[0].added > 0);

  const again = new Library({ source: music, dir });
  await again.scan();
  assert.equal(again.tracks[2].title, 'Tagged');

  // Nothing changed, so clients are not told to reload.
  const revision = again.revision;
  await again.scan();
  assert.equal(again.revision, revision);
});

test('a non-audio file is rejected as a source', async t => {
  const dir = tempDir(t);
  const file = path.join(dir, 'notes.txt');
  fs.writeFileSync(file, 'x');
  await assert.rejects(new Library({ source: file, dir }).scan(), /not a playable audio file/);
});

test('playlists are saved, deduplicated, and survive a restart', async t => {
  const music = tempDir(t);
  const dir = tempDir(t);
  const a = path.join(music, 'a.mp3');
  const b = path.join(music, 'b.mp3');
  fs.writeFileSync(a, id3({ TIT2: 'Alpha' }));
  fs.writeFileSync(b, 'x');
  const library = new Library({ source: b, dir });
  await library.scan();

  library.createPlaylist('Mix', [a, a]);
  assert.throws(() => library.createPlaylist('mix', []), /already exists/);
  assert.throws(() => library.createPlaylist('../x', []), /playlist names/);
  assert.deepEqual(library.addToPlaylist('MIX', [a, b]), { name: 'Mix', added: 1, skipped: 1 });

  const again = new Library({ source: b, dir });
  await again.scan();
  assert.deepEqual(again.listPlaylists(), [{ name: 'Mix', count: 2 }]);
  // A song outside the open folder keeps its tags and can still be streamed.
  assert.deepEqual((await again.showPlaylist('Mix')).map(track => track.title), ['Alpha', 'b']);
  assert.equal(again.pathFor(trackId(a)), a);

  again.removeFromPlaylist('Mix', 0);
  assert.throws(() => again.removeFromPlaylist('Mix', 5), /no longer/);
  assert.deepEqual((await again.showPlaylist('Mix')).map(track => track.title), ['b']);
  again.deletePlaylist('Mix');
  await assert.rejects(again.showPlaylist('Mix'), /not found/);
});

test('a damaged playlist file is reported, not overwritten', t => {
  const dir = tempDir(t);
  fs.writeFileSync(path.join(dir, 'playlists.json'), '{broken');
  assert.throws(() => new Library({ source: dir, dir }), /could not read/);
  assert.equal(fs.readFileSync(path.join(dir, 'playlists.json'), 'utf8'), '{broken');
});
