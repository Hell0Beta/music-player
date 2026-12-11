'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  CliampEngine,
  EngineError,
  parseJson,
  looksLikeMissingRemote,
  looksLikeNotRunning
} = require('../engine');

function engineWithStub() {
  const engine = new CliampEngine({ bin: 'cliamp' });
  engine.calls = [];
  engine.callOperation = async (operation, params) => {
    engine.calls.push({ operation, params });
    return { result: { ok: true }, snapshot: null };
  };
  return engine;
}

test('control maps transport actions to cliamp operations', async () => {
  const engine = engineWithStub();
  await engine.control('toggle');
  await engine.control('previous');
  await engine.control('seek', { value: 12.5 });
  await engine.control('volume', { value: -12 });
  await engine.control('shuffle', { value: true });
  await engine.control('repeat', { name: 'one' });
  await engine.control('playIndex', { index: 3, ifRevision: 7 });

  assert.deepEqual(engine.calls, [
    { operation: 'toggle', params: {} },
    { operation: 'prev', params: {} },
    { operation: 'seek.absolute', params: { value: 12.5 } },
    { operation: 'volume', params: { value: -12 } },
    { operation: 'shuffle', params: { name: 'on' } },
    { operation: 'repeat', params: { name: 'one' } },
    { operation: 'queue.play', params: { index: 3, if_revision: 7 } }
  ]);
});

test('control clamps volume and rejects invalid input', async () => {
  const engine = engineWithStub();
  await engine.control('volume', { value: 100 });
  await engine.control('volume', { value: -100 });
  assert.equal(engine.calls[0].params.value, 6);
  assert.equal(engine.calls[1].params.value, -50);

  await assert.rejects(() => engine.control('seek', { value: -1 }), EngineError);
  await assert.rejects(() => engine.control('repeat', { name: 'sometimes' }), /repeat/);
  await assert.rejects(() => engine.control('playIndex', { index: -2 }), /index/);
  await assert.rejects(() => engine.control('explode'), /unknown/);
});

test('parseJson reports useful errors', () => {
  assert.deepEqual(parseJson('{"ok":true}', 'test'), { ok: true });
  assert.throws(() => parseJson('', 'test'), /no output/);
  assert.throws(() => parseJson('{oops', 'test'), /invalid JSON/);
});

test('cliamp error sniffing distinguishes old and stopped instances', () => {
  assert.equal(looksLikeMissingRemote('No help topic for \'remote\''), true);
  assert.equal(looksLikeMissingRemote('cliamp is not running'), false);
  assert.equal(looksLikeNotRunning('cliamp is not running (no socket at ...)'), true);
  assert.equal(looksLikeNotRunning('dial unix: connect: connection refused'), true);
  assert.equal(looksLikeNotRunning('unknown command'), false);
});

test('playlist helpers parse, validate, and chunk', () => {
  const { parsePlaylistList, validPlaylistName, chunkPaths } = require('../engine');
  const list = parsePlaylistList('  Favorites        0 tracks\n  Recently Played  200 tracks\n  Road  Trip       1 track\n\n');
  assert.deepEqual(list, [
    { name: 'Favorites', count: 0, readonly: true },
    { name: 'Recently Played', count: 200, readonly: true },
    { name: 'Road  Trip', count: 1, readonly: false }
  ]);

  assert.equal(validPlaylistName('  Night Drive '), 'Night Drive');
  for (const bad of ['', '-rf', '.hidden', '../x', 'a/b', 'a\\b', 'C:x', 'x'.repeat(81), 'tab\there']) {
    assert.equal(validPlaylistName(bad), '', bad);
  }

  const paths = Array.from({ length: 1000 }, (_, i) => 'D:\\Music\\' + 'x'.repeat(80) + i + '.mp3');
  const chunks = chunkPaths(paths);
  assert.ok(chunks.length > 1);
  assert.deepEqual([].concat(...chunks), paths);
  for (const chunk of chunks) assert.ok(chunk.join('   ').length <= 24000);
});

test('playlist commands use cliamp argv without a shell and reject bad names', async () => {
  const engine = new CliampEngine({ bin: 'cliamp' });
  const runs = [];
  engine.run = async args => {
    runs.push(args);
    if (args[1] === 'show') return '[{"path":"D:/m/a.mp3","title":"A"}]';
    if (args[1] === 'add') return 'Added 1 tracks to "Mix" (0 duplicates skipped).';
    return '';
  };
  const tracks = await engine.showPlaylist('Mix');
  assert.deepEqual(tracks, [{ title: 'A', artist: undefined, album: undefined, path: 'D:/m/a.mp3', index: 0 }]);
  await engine.createPlaylist('Mix', ['D:\\m\\a.mp3']);
  const added = await engine.addToPlaylist('Mix', ['D:\\m\\b.mp3']);
  assert.equal(added.added, 1);
  await engine.removeFromPlaylist('Mix', 0);
  await engine.deletePlaylist('Mix');
  await engine.loadPlaylist('Mix');
  assert.deepEqual(runs, [
    ['playlist', 'show', '--json', 'Mix'],
    ['playlist', 'create', 'Mix', 'D:\\m\\a.mp3'],
    ['playlist', 'add', 'Mix', 'D:\\m\\b.mp3'],
    ['playlist', 'remove', '--index', '1', 'Mix'],
    ['playlist', 'delete', 'Mix'],
    ['load', 'Mix']
  ]);
  assert.throws(() => engine.createPlaylist('--help', []), /playlist names/);
  assert.throws(() => engine.deletePlaylist('Recently Played'), /managed by cliamp/);
  assert.throws(() => engine.removeFromPlaylist('Mix', -1), /index/);
});
