'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { AppStore, assetVersion } = require('../store');

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mp-store-'));
}

test('store starts with defaults and validates settings', () => {
  const dir = tempDir();
  try {
    const store = new AppStore({ configDir: dir });
    assert.equal(store.settings.palette, 0);
    assert.equal(store.settings.shade, 0.72);
    assert.equal(store.settings.vinylStyle, 'art');
    assert.equal(store.publicSettings().background, null);

    store.setSettings({ palette: 2, shade: 0.5, vinylStyle: 'label' });
    assert.equal(store.settings.palette, 2);
    assert.equal(store.settings.shade, 0.5);
    assert.equal(store.settings.vinylStyle, 'label');
    assert.throws(() => store.setSettings({ palette: 4 }), /palette/);
    assert.throws(() => store.setSettings({ shade: 2 }), /shade/);
    assert.throws(() => store.setSettings({ vinylStyle: 'neon' }), /vinylStyle/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('store persists backgrounds and covers across instances', () => {
  const dir = tempDir();
  try {
    const store = new AppStore({ configDir: dir });
    const appearance = store.setBackground(PNG);
    assert.ok(appearance.background);
    assert.match(appearance.background, /^\/api\/appearance\/background\?v=/);
    assert.ok(store.backgroundFile());
    assert.equal(store.readAsset(store.backgroundFile()).mime, 'image/png');

    const id = 'a'.repeat(24);
    const withCover = store.setCover(id, PNG);
    assert.equal(withCover.covers[id], '/api/appearance/cover?id=' + id + '&v=' + assetVersion(store.settings.covers[id]));
    assert.ok(store.hasCover(id));

    const reloaded = new AppStore({ configDir: dir });
    assert.ok(reloaded.settings.background);
    assert.ok(reloaded.settings.covers[id]);
    assert.equal(reloaded.readAsset(reloaded.coverFile(id)).mime, 'image/png');

    reloaded.clearCover(id);
    assert.equal(reloaded.hasCover(id), false);
    reloaded.clearBackground();
    assert.equal(reloaded.publicSettings().background, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('auth tokens are stable and private', () => {
  const dir = tempDir();
  try {
    const store = new AppStore({ configDir: dir });
    const token = store.authToken();
    assert.match(token, /^[a-f0-9]{64}$/);
    assert.equal(store.authToken(), token);
    assert.equal(fs.readFileSync(store.tokenPath, 'utf8').trim(), token);
    const reloaded = new AppStore({ configDir: dir });
    assert.equal(reloaded.authToken(), token);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('store rejects non-image uploads', () => {
  const dir = tempDir();
  try {
    const store = new AppStore({ configDir: dir });
    assert.throws(() => store.setBackground(Buffer.from('<svg></svg>')), /image/);
    assert.throws(() => store.setCover('not-an-id', PNG), /track id/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('fallback covers can be set and cleared', () => {
  const dir = tempDir();
  try {
    const store = new AppStore({ configDir: dir });
    const appearance = store.setFallbackCover(PNG);
    assert.ok(appearance.fallbackCover);
    assert.ok(store.fallbackCoverFile());
    store.clearFallbackCover();
    assert.equal(store.publicSettings().fallbackCover, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
