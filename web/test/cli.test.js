'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const CLI = path.join(__dirname, '..', '..', 'cli.js');

function run(args, cwd) {
  return spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', timeout: 20000 });
}

function mediaFolder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'music-player-cli-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'my_song.mp3'), 'audio');
  fs.writeFileSync(path.join(dir, 'art.png'), 'image');
  return dir;
}

test('paths and web flags go to web mode without a command', t => {
  const dir = mediaFolder(t);
  // A bad port stops web mode after argument parsing, before any server starts.
  for (const args of [['.'], [], ['web', '.']]) {
    const result = run([...args, '--port', '99999'], dir);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--port must be an integer/);
  }
  assert.match(run(['./missing'], dir).stderr, /source not found/);
});

test('build and auto generate an HTML player', t => {
  const dir = mediaFolder(t);
  const out = path.join(dir, 'out.html');
  const built = run(['build', '--name', 'Song', '--audio', 'my_song.mp3', '--out', out], dir);
  assert.equal(built.status, 0, built.stderr);
  assert.ok(fs.existsSync(out));

  assert.equal(run(['auto'], dir).status, 0);
  assert.ok(fs.existsSync(path.join(dir, 'my-song.html')));
  assert.match(run(['build', '-c', 'auto'], dir).stdout, /Cover art: art\.png/);
});

test('build flags without a command point at build', t => {
  const dir = mediaFolder(t);
  for (const args of [['--name', 'Song'], ['-c', 'auto'], ['--cover', 'auto'], ['--img=auto']]) {
    const result = run(args, dir);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /music-player build/);
  }
});

test('help covers every command', () => {
  const help = run(['--help']).stdout;
  assert.match(help, /music-player \[folder\|file\]/);
  assert.match(help, /music-player build/);
  assert.match(run(['build', '--help']).stdout, /music-player build/);
  assert.match(run(['web', '--help']).stdout, /--config-dir/);
  assert.match(run(['--version']).stdout, /\d+\.\d+\.\d+/);
});
