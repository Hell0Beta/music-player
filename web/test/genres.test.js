'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { GenreIndex, UNSURE } = require('../genres');

// Stands in for classify.py: answers from the filename, fails on "bad".
const WORKER = `
require('readline').createInterface({ input: process.stdin }).on('line', line => {
  const path = JSON.parse(line);
  const result = /bad/.test(path) ? { error: 'broken' }
    : { genre: 'Rock', style: 'Indie Rock', score: /quiet/.test(path) ? 0.01 : 0.5, styles: [] };
  console.log(JSON.stringify(Object.assign({ path }, result)));
});
`;

test('genres are identified once, kept, and redone when a file changes', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'music-player-genre-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const command = [process.execPath, ['-e', WORKER]];
  const info = new Map(['loud.mp3', 'quiet.mp3', 'bad.mp3'].map(name => [name, { size: 1, mtime: 2 }]));
  const infoFor = file => info.get(file);
  const files = Array.from(info.keys());

  const index = new GenreIndex({ home, command });
  const state = await index.scan(index.pending(files, infoFor), infoFor);
  assert.deepEqual([state.done, state.failed, state.running, state.error], [3, 1, false, '']);

  const reopened = new GenreIndex({ home, command });
  assert.deepEqual(reopened.pending(files, infoFor), []);
  assert.deepEqual(reopened.pending(files, infoFor, true), ['bad.mp3']);
  assert.equal(reopened.get('loud.mp3', infoFor('loud.mp3')).genre, 'Rock');
  assert.equal(reopened.get('quiet.mp3', infoFor('quiet.mp3')).genre, UNSURE);
  assert.equal(reopened.get('bad.mp3', infoFor('bad.mp3')), null);

  info.set('loud.mp3', { size: 9, mtime: 2 });
  assert.deepEqual(reopened.pending(files, infoFor), ['loud.mp3']);
  assert.equal(reopened.get('loud.mp3', infoFor('loud.mp3')), null);
});

test('saved genres follow a unique folder move but not ambiguous or changed files', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-move-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const info = { size: 1000, mtime: 100 };
  const label = { ...info, genre: 'Pop', style: 'Dance-pop', score: 0.6 };
  const cache = {
    'old/track.mp3': label,
    'also-old/track.mp3': label,
    'one/mixed.mp3': label,
    'two/mixed.mp3': { ...label, genre: 'Rock' },
    'old/bad.mp3': { ...info, error: 'failed' },
    'old/changed.mp3': label,
    'new/changed.mp3': { ...label, size: 99 }
  };
  fs.writeFileSync(path.join(home, 'genres.json'), JSON.stringify(cache));
  const index = new GenreIndex({ home });
  const missing = ['new/mixed.mp3', 'new/bad.mp3', 'new/changed.mp3', 'new/renamed.mp3'];
  assert.deepEqual(index.pending(['new/track.mp3', ...missing], () => info), missing);
  assert.equal(index.get('new/track.mp3', info).genre, 'Pop');
  assert.equal(index.get('two/mixed.mp3', info).genre, 'Rock');
  for (const file of missing) assert.equal(index.get(file, info), null);
  assert.equal(index.get('new/track.mp3', { ...info, size: 999 }), null);
  assert.equal(index.get('new/track.mp3', { ...info, mtime: 200 }), null);
});

test('genre transitions receive only credible distinct alternatives', () => {
  const { shuffleGenreLabel } = require('../server');
  const data = { genre: 'Pop', style: 'Dance-pop', score: 0.5, styles: [
    { genre: 'Pop', score: 0.5 }, { genre: 'Electronic', score: 0.42 },
    { genre: 'Electronic', score: 0.36 }, { genre: 'Jazz', score: 0.2 },
    { genre: 'Funk', score: 0.19 }, { genre: 'Rock', score: 0.09 }
  ] };
  assert.deepEqual(shuffleGenreLabel(data), { genre: 'Pop', style: 'Dance-pop', related: ['Electronic', 'Jazz'] });
  assert.equal(shuffleGenreLabel({ ...data, genre: 'Unsure' }).related, undefined);
  assert.equal(shuffleGenreLabel({ ...data, styles: data.styles.slice(-1) }).related, undefined);
});

test('legacy labels receive measurements once, survive a move and invalidate on edits', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-upgrade-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const label = { size: 42, mtime: 70, genre: 'Pop', style: 'Ballad', score: 0.85 };
  const features = { bpm: null, key: null, loudness: null, energy: 0, valence: 0.5 };
  const infoFor = () => ({ size: 42, mtime: 70 });
  fs.writeFileSync(path.join(home, 'genres.json'), JSON.stringify({ 'old/x.mp3': label }));
  const worker = `
    require('readline').createInterface({input: process.stdin}).on('line', line => {
      const r = JSON.parse(line);
      const result = r.featuresOnly ? { path: r.path, features: ${JSON.stringify(features)} }
        : { path: r, genre: 'Rock', style: 'Punk', score: 1, features: ${JSON.stringify(features)} };
      console.log(JSON.stringify(result));
    });
  `;
  const create = () => new GenreIndex({ home, command: [process.execPath, ['-e', worker]] });
  const first = create();
  const files = ['new/x.mp3', 'new/y.mp3'];
  assert.deepEqual(first.analysisPlan(files, infoFor), { files, featurePending: 1, unclassified: 1 });
  assert.equal((await first.scan(files, infoFor)).failed, 0);
  const reopened = create();
  assert.deepEqual(reopened.analysisPlan(files, infoFor).files, []);
  assert.equal(reopened.get(files[0], infoFor()).genre, 'Pop');
  assert.equal(reopened.get(files[1], infoFor()).genre, 'Rock');
  assert.deepEqual(reopened.get('third/x.mp3', infoFor()).features, features);
  assert.equal(reopened.analysisPlan(files, () => ({size: 42, mtime: 71})).unclassified, 2);
  const { shuffleGenreLabel } = require('../server');
  assert.deepEqual(shuffleGenreLabel(reopened.get(files[0], infoFor())).features, features);
  await reopened.scan([files[0]], infoFor, true);
  assert.equal(reopened.get(files[0], infoFor()).genre, 'Rock');
});

test('a failed measurement is retryable and leaves saved labels untouched', async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-retry-'));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const info = { size: 20, mtime: 50, genre: 'Jazz', style: 'Swing', score: 0.95 };
  fs.writeFileSync(path.join(home, 'genres.json'), JSON.stringify({ x: info }));
  const worker = "process.stdin.on('data', () => console.log(JSON.stringify({path:'x',featureError:'failure'})))";
  const index = new GenreIndex({home, command: [process.execPath, ['-e', worker]]});
  const result = await index.scan(['x'], () => info);
  assert.equal(result.failed, 1);
  assert.equal(index.get('x', info).genre, 'Jazz');
  assert.equal(index.analysisPlan(['x'], () => info).featurePending, 1);
});
