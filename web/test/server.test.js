'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { pathToFileURL } = require('url');

const {
  createServer,
  parseWebArgs,
  hostnameOf,
  isLocalHostname,
  normalizeHostname,
  buildAllowedHosts,
  isAllowedHost,
  authCookie,
  qrSvg,
  audioMime,
  parseByteRange,
  interfaceRank,
  networkUrls,
  insideRoot,
  cliampArtFile
} = require('../server');
const { AppStore } = require('../store');
const { trackId } = require('../normalize');

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

const SNAPSHOT = {
  revision: 4,
  playlist_revision: 2,
  state: 'playing',
  track: {
    title: 'Test Tone',
    artist: 'OpenCode',
    album: 'Fixtures',
    path: 'C:\\Music\\Test Tone.mp3'
  },
  position: 4.2,
  duration: 30,
  volume: -12,
  seekable: true,
  shuffle: false,
  repeat: 'Off',
  index: 0,
  total: 2
};

function stubEngine() {
  const engine = {
    live: true,
    calls: [],
    subscribe(handlers) { this.handlers = handlers; },
    status() {
      return { available: true, mode: 'attached', version: 'v2.4.1', live: true };
    },
    async state() { return SNAPSHOT; },
    async listQueue() {
      return {
        total: 2,
        index: 0,
        truncated: false,
        tracks: [
          { title: 'Test Tone', artist: 'OpenCode', album: 'Fixtures', path: SNAPSHOT.track.path, index: 0 },
          { title: 'Second Tone', artist: 'OpenCode', album: 'Fixtures', path: 'C:\\Music\\Second Tone.mp3', index: 1 }
        ]
      };
    },
    async control(action, body) {
      this.calls.push({ action, body });
      return { result: { ok: true }, snapshot: SNAPSHOT };
    },
    close() {}
  };
  return engine;
}

function request(port, method, pathname, options) {
  const opts = options || {};
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port,
      path: pathname,
      method,
      headers: Object.assign({ Connection: 'close' }, opts.headers || {})
    }, res => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('end', () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(chunks)
      }));
    });
    req.on('error', reject);
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

test('parseWebArgs handles defaults and flags', () => {
  const defaults = parseWebArgs([]);
  assert.equal(defaults.port, 7331);
  assert.equal(defaults.open, true);

  const flags = parseWebArgs(['--no-open', '--port=7400', '--palette', '2',
    '--shade', '0.4', '--no-spawn']);
  assert.equal(flags.open, false);
  assert.equal(flags.port, 7400);
  assert.equal(flags.palette, 2);
  assert.equal(flags.shade, 0.4);
  assert.equal(flags.noSpawn, true);

  assert.throws(() => parseWebArgs(['--port', '99999']), /port/);
  assert.throws(() => parseWebArgs(['--palette', '9']), /palette/);
  assert.throws(() => parseWebArgs(['--shade', '2']), /shade/);
  assert.throws(() => parseWebArgs(['--wat']), /unknown option/);

  const lan = parseWebArgs(['--lan', '--allow-host', 'phone.lan,tablet.lan', '--no-qr']);
  assert.equal(lan.host, '0.0.0.0');
  assert.equal(lan.qr, false);
  assert.deepEqual(lan.allowHosts, ['phone.lan', 'tablet.lan']);
  assert.equal(parseWebArgs(['--qr']).qr, true);

  const host = parseWebArgs(['--host', '192.168.1.5']);
  assert.equal(host.host, '192.168.1.5');
  assert.equal(host.lan, false);
  assert.throws(() => parseWebArgs(['--host', 'bad host']), /host/);
});

test('LAN URLs prefer physical adapters over virtual ones', () => {
  assert.ok(interfaceRank('Wi-Fi') < interfaceRank('vEthernet (Default Switch)'));
  assert.ok(interfaceRank('Ethernet') < interfaceRank('Tailscale'));
  assert.ok(interfaceRank('wlan0') < interfaceRank('docker0'));
});

test('LAN URLs carry the phone pairing mode', () => {
  const base = 'http://192.168.1.50:7331/?token=abc';
  assert.deepEqual(networkUrls(7331, '192.168.1.50', 'abc', 'remote'), [base + '&mode=remote']);
  assert.deepEqual(networkUrls(7331, '192.168.1.50', 'abc', 'local'), [base + '&mode=local']);
  assert.deepEqual(networkUrls(7331, '192.168.1.50', 'abc'), [base]);
  assert.deepEqual(networkUrls(7331, '192.168.1.50', ''), ['http://192.168.1.50:7331']);
});

test('hostname and art path helpers are local-only', () => {
  assert.equal(hostnameOf('127.0.0.1:7331'), '127.0.0.1');
  assert.equal(hostnameOf('localhost:3000'), 'localhost');
  assert.equal(hostnameOf('[::1]:7331'), '::1');
  assert.equal(isLocalHostname('127.0.0.1'), true);
  assert.equal(isLocalHostname('::1'), true);
  assert.equal(isLocalHostname('example.com'), false);

  const root = path.join(os.tmpdir(), 'mp-art-root');
  const file = path.join(root, 'album-art', 'a.jpg');
  assert.equal(insideRoot(file, [root]), true);
  assert.equal(insideRoot(path.join(os.tmpdir(), 'elsewhere', 'a.jpg'), [root]), false);
  assert.equal(cliampArtFile(pathToFileURL(file).href, [root]), file);
  assert.equal(cliampArtFile(pathToFileURL(path.join(os.tmpdir(), 'x.jpg')).href, [root]), null);

  assert.equal(normalizeHostname('[::1]:7331'), '::1');
  assert.equal(normalizeHostname('Example.COM:80'), 'example.com');
  assert.equal(audioMime('song.mp3'), 'audio/mpeg');
  assert.equal(audioMime('song.flac'), 'audio/flac');
  assert.deepEqual(parseByteRange('bytes=2-5', 10), { start: 2, end: 5 });
  assert.deepEqual(parseByteRange('bytes=-3', 10), { start: 7, end: 9 });
  assert.deepEqual(parseByteRange('bytes=8-99', 10), { start: 8, end: 9 });
  assert.equal(parseByteRange('bytes=20-30', 10).invalid, true);

  const allowed = buildAllowedHosts('192.168.1.5', ['media.lan']);
  assert.equal(isAllowedHost('192.168.1.5', allowed), true);
  assert.equal(isAllowedHost('media.lan:7331', allowed), true);
  assert.equal(isAllowedHost('evil.example', allowed), false);

  const cookie = authCookie('abc');
  assert.match(cookie, /^mp_auth=abc; Path=\/; HttpOnly; SameSite=Lax/);
});

test('HTTP API serves state, queue, art, controls, and uploads', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-server-'));
  const store = new AppStore({ configDir: dir });
  const engine = stubEngine();
  const art = {
    async getForPath() { return { buffer: PNG, mime: 'image/png', source: 'embedded' }; }
  };
  const server = createServer({ engine, store, art, log: () => {} });
  const port = await listen(server);
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  let res = await request(port, 'GET', '/');
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /text\/html/);
  assert.match(res.body.toString('utf8'), /\/playback\.js/);
  assert.match(res.body.toString('utf8'), /\/app\.js/);
  assert.match(res.headers['content-security-policy'], /default-src 'self'/);

  res = await request(port, 'GET', '/playback.js');
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /text\/javascript/);
  assert.match(res.body.toString('utf8'), /MusicPlayback/);

  res = await request(port, 'GET', '/favicon.svg');
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-type'], 'image/svg+xml');
  assert.match(res.body.toString('utf8'), /<svg/);

  res = await request(port, 'GET', '/manifest.webmanifest');
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /application\/manifest\+json/);
  assert.equal(JSON.parse(res.body).icons.length, 3);

  res = await request(port, 'GET', '/icon-192.png');
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-type'], 'image/png');

  res = await request(port, 'GET', '/api/health');
  assert.equal(res.status, 200);
  assert.equal(JSON.parse(res.body).engine.mode, 'attached');

  res = await request(port, 'GET', '/api/state');
  assert.equal(res.status, 200);
  assert.equal(JSON.parse(res.body).track.title, 'Test Tone');

  res = await request(port, 'GET', '/api/queue');
  assert.equal(res.status, 200);
  const queue = JSON.parse(res.body);
  assert.equal(queue.tracks.length, 2);
  assert.equal(queue.tracks[0].index, 0);

  const coverId = trackId(SNAPSHOT.track.path);
  res = await request(port, 'GET', '/api/cover/' + coverId);
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-type'], 'image/png');
  assert.deepEqual(res.body, PNG);

  const origin = 'http://127.0.0.1:' + port;
  res = await request(port, 'POST', '/api/control', {
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'toggle' })
  });
  assert.equal(res.status, 403);

  res = await request(port, 'POST', '/api/control', {
    headers: {
      Origin: origin,
      'X-Music-Player': '1',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ action: 'volume', value: -20 })
  });
  assert.equal(res.status, 200);
  assert.equal(engine.calls[0].action, 'volume');

  res = await request(port, 'POST', '/api/appearance/background', {
    headers: { Origin: origin, 'X-Music-Player': '1', 'Content-Type': 'image/png' },
    body: PNG
  });
  assert.equal(res.status, 200);
  const appearance = JSON.parse(res.body);
  assert.ok(appearance.background);

  res = await request(port, 'GET', '/api/appearance/background');
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-type'], 'image/png');
  assert.deepEqual(res.body, PNG);

  res = await request(port, 'GET', '/api/health', { headers: { Host: 'evil.example' } });
  assert.equal(res.status, 403);

  res = await request(port, 'POST', '/api/appearance/cover', {
    headers: { Origin: origin, 'X-Music-Player': '1', 'Content-Type': 'image/png' },
    body: PNG
  });
  assert.equal(res.status, 200);
  assert.ok(JSON.parse(res.body).fallbackCover);

  res = await request(port, 'GET', '/api/appearance/cover?fallback=1');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, PNG);

  res = await request(port, 'DELETE', '/api/appearance/background', {
    headers: { Origin: origin, 'X-Music-Player': '1' }
  });
  assert.equal(res.status, 200);
  assert.equal(JSON.parse(res.body).background, null);
});

test('audio endpoint streams local files with byte ranges', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-audio-'));
  const file = path.join(dir, 'tone.mp3');
  const audio = Buffer.alloc(256);
  for (let i = 0; i < audio.length; i++) audio[i] = i;
  fs.writeFileSync(file, audio);

  const snapshot = Object.assign({}, SNAPSHOT, {
    track: Object.assign({}, SNAPSHOT.track, { path: file }),
    total: 1,
    index: 0,
    duration: audio.length
  });
  const engine = {
    subscribe(handlers) { this.handlers = handlers; },
    status() { return { available: true, mode: 'attached', version: 'v2.4.1', live: true }; },
    async state() { return snapshot; },
    async listQueue() {
      return {
        total: 1,
        index: 0,
        truncated: false,
        tracks: [Object.assign({ index: 0 }, snapshot.track)]
      };
    },
    async control() { return { result: { ok: true }, snapshot }; },
    close() {}
  };
  const store = new AppStore({ configDir: dir });
  const art = { async getForPath() { return null; } };
  const server = createServer({ engine, store, art, log: () => {} });
  const port = await listen(server);
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const id = trackId(file);
  let res = await request(port, 'GET', '/api/audio/' + id);
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-type'], 'audio/mpeg');
  assert.equal(res.headers['accept-ranges'], 'bytes');
  assert.equal(Number(res.headers['content-length']), audio.length);
  assert.deepEqual(res.body, audio);

  res = await request(port, 'GET', '/api/audio/' + id, { headers: { Range: 'bytes=10-19' } });
  assert.equal(res.status, 206);
  assert.equal(res.headers['content-range'], 'bytes 10-19/256');
  assert.equal(Number(res.headers['content-length']), 10);
  assert.deepEqual(res.body, audio.slice(10, 20));

  res = await request(port, 'GET', '/api/audio/' + id, { headers: { Range: 'bytes=-4' } });
  assert.equal(res.status, 206);
  assert.deepEqual(res.body, audio.slice(252));

  res = await request(port, 'GET', '/api/audio/' + id, { headers: { Range: 'bytes=999-1000' } });
  assert.equal(res.status, 416);
  assert.equal(res.headers['content-range'], 'bytes */256');

  res = await request(port, 'HEAD', '/api/audio/' + id);
  assert.equal(res.status, 200);
  assert.equal(res.body.length, 0);
  assert.equal(Number(res.headers['content-length']), audio.length);

  res = await request(port, 'GET', '/api/audio/' + '0'.repeat(24));
  assert.equal(res.status, 404);
});

test('phone pairing returns the tokenised URL and QR SVG', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-phone-'));
  const token = 'pairing-token-for-tests';
  const server = createServer({
    engine: stubEngine(),
    store: new AppStore({ configDir: dir }),
    art: { async getForPath() { return null; } },
    host: '192.168.1.50',
    token,
    log: () => {}
  });
  const port = await listen(server);
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  let res = await request(port, 'GET', '/api/phone?token=' + token);
  assert.equal(res.status, 200);
  const pairing = JSON.parse(res.body.toString('utf8'));
  assert.equal(pairing.url, 'http://192.168.1.50:' + port + '/?token=' + token + '&mode=remote');
  assert.deepEqual(pairing.urls, [pairing.url]);
  assert.equal(pairing.qr, '/api/phone/qr.svg');

  res = await request(port, 'GET', '/api/phone/qr.svg?token=' + token);
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-type'], 'image/svg+xml; charset=utf-8');
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(res.body.toString('utf8'), qrSvg(pairing.url));
  assert.match(res.body.toString('utf8'), /<svg[^>]+Phone pairing QR code/);
});

test('phone pairing is unavailable without LAN access', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-nolan-'));
  const server = createServer({
    engine: stubEngine(),
    store: new AppStore({ configDir: dir }),
    art: { async getForPath() { return null; } },
    log: () => {}
  });
  const port = await listen(server);
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const res = await request(port, 'GET', '/api/phone');
  assert.equal(res.status, 409);
});

test('token auth protects LAN API requests and sets a cookie', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-auth-'));
  const store = new AppStore({ configDir: dir });
  const engine = stubEngine();
  const art = { async getForPath() { return null; } };
  const token = 'secret-token-for-tests';
  const server = createServer({
    engine,
    store,
    art,
    log: () => {},
    token,
    allowedHosts: new Set(['127.0.0.1'])
  });
  const port = await listen(server);
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  let res = await request(port, 'GET', '/api/health');
  assert.equal(res.status, 401);

  res = await request(port, 'GET', '/?token=wrong');
  assert.equal(res.status, 403);

  res = await request(port, 'GET', '/?token=' + token);
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, '/');
  assert.match(res.headers['set-cookie'][0], /mp_auth=secret-token-for-tests/);
  const cookie = res.headers['set-cookie'][0].split(';')[0];

  res = await request(port, 'GET', '/?token=' + token + '&mode=remote');
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, '/?mode=remote');

  res = await request(port, 'GET', '/api/health', { headers: { Cookie: cookie } });
  assert.equal(res.status, 200);

  res = await request(port, 'GET', '/api/health?token=' + token);
  assert.equal(res.status, 200);

  res = await request(port, 'GET', '/', { headers: { Cookie: cookie } });
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /text\/html/);

  res = await request(port, 'GET', '/favicon.svg');
  assert.equal(res.status, 401);
});

test('playlist API maps ids to known paths and broadcasts changes', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-playlists-'));
  const store = new AppStore({ configDir: dir });
  const engine = stubEngine();
  const lists = { Mix: [{ title: 'Second Tone', path: 'C:\\Music\\Second Tone.mp3', index: 0 }] };
  Object.assign(engine, {
    isReadonlyPlaylist: name => name === 'Recently Played',
    async listPlaylists() {
      return Object.keys(lists).map(name => ({ name, count: lists[name].length, readonly: false }));
    },
    async showPlaylist(name) {
      if (!lists[name]) {
        const err = new Error('playlist "' + name + '" not found');
        err.code = 'NOT_FOUND';
        throw err;
      }
      return lists[name];
    },
    async createPlaylist(name, paths) {
      lists[name] = paths.map((p, index) => ({ title: p, path: p, index }));
      return { name };
    },
    async addToPlaylist(name, paths) {
      for (const p of paths) lists[name].push({ title: p, path: p, index: lists[name].length });
      return { name, added: paths.length, skipped: 0 };
    },
    async removeFromPlaylist(name, index) {
      lists[name].splice(index, 1);
      return { name };
    },
    async deletePlaylist(name) {
      delete lists[name];
      return { name };
    },
    async loadPlaylist(name) {
      this.calls.push({ action: 'load', body: name });
      return { name };
    }
  });
  const art = { async getForPath() { return null; } };
  const server = createServer({ engine, store, art, log: () => {} });
  const port = await listen(server);
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const mutate = (method, pathname, body) => request(port, method, pathname, {
    headers: {
      Origin: 'http://127.0.0.1:' + port,
      Host: '127.0.0.1:' + port,
      'X-Music-Player': '1',
      'Content-Type': 'application/json'
    },
    body: body ? JSON.stringify(body) : undefined
  });

  let res = await request(port, 'GET', '/api/playlists');
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(res.body).playlists, [{ name: 'Mix', count: 1, readonly: false }]);

  res = await request(port, 'GET', '/api/playlists/Mix');
  assert.equal(res.status, 200);
  let data = JSON.parse(res.body);
  assert.equal(data.tracks[0].title, 'Second Tone');
  assert.equal(data.tracks[0].id, trackId('C:\\Music\\Second Tone.mp3'));
  assert.equal(data.tracks[0].added, 0);
  assert.match(data.tracks[0].audio, /^\/api\/audio\//);

  res = await request(port, 'GET', '/api/playlists/Nope');
  assert.equal(res.status, 404);

  // Mutations need the same-origin header like every other write.
  res = await request(port, 'POST', '/api/playlists', { body: '{}' });
  assert.equal(res.status, 403);

  await request(port, 'GET', '/api/queue');
  const firstId = trackId(SNAPSHOT.track.path);
  res = await mutate('POST', '/api/playlists', {
    name: 'Fresh',
    ids: [firstId, 'ffffffffffffffffffffffff', '../../etc/passwd']
  });
  assert.equal(res.status, 200);
  assert.deepEqual(lists.Fresh.map(t => t.path), [SNAPSHOT.track.path]);

  res = await mutate('POST', '/api/playlists/Fresh/tracks', { ids: ['not-an-id'] });
  assert.equal(res.status, 400);
  res = await mutate('POST', '/api/playlists/Fresh/tracks', { ids: [trackId('C:\\Music\\Second Tone.mp3')] });
  assert.equal(res.status, 200);
  assert.equal(lists.Fresh.length, 2);

  res = await mutate('DELETE', '/api/playlists/Fresh/tracks/0');
  assert.equal(res.status, 200);
  assert.deepEqual(lists.Fresh.map(t => t.path), ['C:\\Music\\Second Tone.mp3']);

  res = await mutate('POST', '/api/playlists/Mix/play', { index: 0 });
  assert.equal(res.status, 200);
  assert.deepEqual(engine.calls.slice(-2).map(c => c.action), ['load', 'playIndex']);

  res = await mutate('DELETE', '/api/playlists/Fresh');
  assert.equal(res.status, 200);
  assert.equal(lists.Fresh, undefined);
});

test('large JSON and static assets are compressed and revalidated', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-gzip-'));
  const store = new AppStore({ configDir: dir });
  const engine = stubEngine();
  const many = Array.from({ length: 400 }, (_, i) => ({
    title: 'Song ' + i, artist: 'Artist', album: 'Album', path: 'C:\\Music\\' + i + '.mp3', index: i
  }));
  let listings = 0;
  engine.listQueue = async () => {
    listings++;
    await new Promise(resolve => setTimeout(resolve, 20));
    return { total: many.length, index: 0, truncated: false, tracks: many };
  };
  const server = createServer({ engine, store, art: { async getForPath() { return null; } }, log: () => {} });
  const port = await listen(server);
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  // Concurrent refreshes share one cliamp listing.
  const both = await Promise.all([
    request(port, 'GET', '/api/queue?refresh=1'),
    request(port, 'GET', '/api/queue?refresh=1', { headers: { 'Accept-Encoding': 'gzip' } })
  ]);
  assert.equal(listings, 1);
  assert.equal(both[0].headers['content-encoding'], undefined);
  assert.equal(JSON.parse(both[0].body).tracks.length, 400);
  assert.equal(both[1].headers['content-encoding'], 'gzip');
  const zlib = require('zlib');
  assert.equal(JSON.parse(zlib.gunzipSync(both[1].body)).tracks.length, 400);

  let res = await request(port, 'GET', '/app.js', { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-encoding'], 'gzip');
  const etag = res.headers.etag;
  assert.ok(etag);
  res = await request(port, 'GET', '/app.js', { headers: { 'If-None-Match': etag } });
  assert.equal(res.status, 304);
  assert.equal(res.body.length, 0);
});

test('conditional control only acts while the expected track is current', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-expect-'));
  const store = new AppStore({ configDir: dir });
  const engine = stubEngine();
  const server = createServer({ engine, store, art: { async getForPath() { return null; } }, log: () => {} });
  const port = await listen(server);
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const post = body => request(port, 'POST', '/api/control', {
    headers: {
      Origin: 'http://127.0.0.1:' + port,
      Host: '127.0.0.1:' + port,
      'X-Music-Player': '1',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  await request(port, 'GET', '/api/state');
  const current = trackId(SNAPSHOT.track.path);

  let res = await post({ action: 'playIndex', index: 1, expectTrack: 'ffffffffffffffffffffffff' });
  assert.equal(res.status, 200);
  assert.equal(JSON.parse(res.body).skipped, true);
  assert.equal(engine.calls.length, 0);

  res = await post({ action: 'playIndex', index: 1, expectTrack: current });
  assert.equal(JSON.parse(res.body).skipped, false);
  assert.deepEqual(engine.calls.map(c => c.action), ['playIndex']);
});
