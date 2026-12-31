'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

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
  pickSource
} = require('../server');
const { AppStore } = require('../store');
const { trackId } = require('../normalize');
const { Library } = require('../library');

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

async function setup(t, names, options) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mp-server-'));
  const music = path.join(dir, 'music');
  fs.mkdirSync(music);
  for (const name of names) fs.writeFileSync(path.join(music, name), 'audio');
  const store = new AppStore({ configDir: path.join(dir, 'config') });
  const library = new Library({ source: music, dir: store.dir });
  await library.scan();
  await library.tagsReady;
  const server = createServer(Object.assign({
    library,
    store,
    art: { async getForPath() { return null; } },
    log: () => {}
  }, options));
  const port = await listen(server);
  t.after(async () => {
    const closed = new Promise(resolve => server.close(resolve));
    server.closeAllConnections();
    await closed;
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
  return { library, music, port, mutate, id: name => trackId(path.join(music, name)) };
}

// Opens the event stream; `next(name)` resolves with the next such event.
function events(t, port, query) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/events' + query }, res => {
      const seen = [];
      const waiting = [];
      let buffer = '';
      const settle = () => {
        for (let i = 0; i < waiting.length; i++) {
          const at = seen.findIndex(item => item.event === waiting[i].name);
          if (at === -1) continue;
          waiting.splice(i--, 1)[0].done(seen.splice(at, 1)[0].data);
        }
      };
      res.on('data', chunk => {
        buffer += chunk;
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop();
        for (const block of blocks) {
          const match = block.match(/^event: (.+)\ndata: (.+)$/);
          if (match) seen.push({ event: match[1], data: JSON.parse(match[2]) });
        }
        settle();
      });
      res.on('error', () => {});
      resolve({
        next: name => new Promise(done => { waiting.push({ name, done }); settle(); }),
        close: () => req.destroy()
      });
    });
    req.on('error', reject);
    t.after(() => req.destroy());
  });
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
    '--shade', '0.4']);
  assert.equal(flags.open, false);
  assert.equal(flags.port, 7400);
  assert.equal(flags.palette, 2);
  assert.equal(flags.shade, 0.4);

  assert.throws(() => parseWebArgs(['--port', '99999']), /port/);
  assert.throws(() => parseWebArgs(['--palette', '9']), /palette/);
  assert.throws(() => parseWebArgs(['--shade', '2']), /shade/);
  assert.throws(() => parseWebArgs(['--wat']), /unknown option/);
  assert.throws(() => parseWebArgs(['--no-spawn']), /unknown option/);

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

test('hostname helpers are local-only', () => {
  assert.equal(hostnameOf('127.0.0.1:7331'), '127.0.0.1');
  assert.equal(hostnameOf('localhost:3000'), 'localhost');
  assert.equal(hostnameOf('[::1]:7331'), '::1');
  assert.equal(isLocalHostname('127.0.0.1'), true);
  assert.equal(isLocalHostname('::1'), true);
  assert.equal(isLocalHostname('example.com'), false);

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

test('the last folder is reopened when none is given', () => {
  assert.equal(pickSource('/given', os.tmpdir()), '/given');
  assert.equal(pickSource('', os.tmpdir()), os.tmpdir());
});

test('HTTP API serves the library, art, and uploads', async t => {
  const { port, id } = await setup(t, ['One.mp3', 'Two.mp3'], {
    art: { async getForPath() { return { buffer: PNG, mime: 'image/png', source: 'embedded' }; } }
  });

  let res = await request(port, 'GET', '/');
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /text\/html/);
  assert.match(res.body.toString('utf8'), /\/playback\.js/);
  assert.match(res.body.toString('utf8'), /\/slideshow\.js/);
  assert.match(res.body.toString('utf8'), /\/app\.js/);
  assert.match(res.headers['content-security-policy'], /default-src 'self'/);
  assert.match(res.headers['content-security-policy'], /img-src 'self' data: blob: https:/);

  res = await request(port, 'GET', '/playback.js');
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /text\/javascript/);
  assert.match(res.body.toString('utf8'), /MusicPlayback/);

  res = await request(port, 'GET', '/slideshow.js');
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /text\/javascript/);
  assert.match(res.body.toString('utf8'), /MusicSlideshow/);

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
  assert.equal(JSON.parse(res.body).total, 2);
  assert.equal(JSON.parse(res.body).source, 'music');

  res = await request(port, 'GET', '/api/state');
  assert.equal(res.status, 200);
  assert.equal(JSON.parse(res.body).state, 'stopped');

  res = await request(port, 'GET', '/api/queue');
  assert.equal(res.status, 200);
  const queue = JSON.parse(res.body);
  assert.equal(queue.tracks.length, 2);
  assert.equal(queue.tracks[0].index, 0);

  res = await request(port, 'GET', '/api/cover/' + id('One.mp3'));
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-type'], 'image/png');
  assert.deepEqual(res.body, PNG);

  const origin = 'http://127.0.0.1:' + port;
  res = await request(port, 'POST', '/api/control', {
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'toggle' })
  });
  assert.equal(res.status, 403);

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
  const { library, music, port, id: idOf } = await setup(t, ['tone.mp3']);
  const audio = Buffer.alloc(256);
  for (let i = 0; i < audio.length; i++) audio[i] = i;
  fs.writeFileSync(path.join(music, 'tone.mp3'), audio);
  assert.equal(library.tracks.length, 1);
  const id = idOf('tone.mp3');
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
  const token = 'pairing-token-for-tests';
  const { port } = await setup(t, [], { host: '192.168.1.50', token });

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
  const { port } = await setup(t, []);

  const res = await request(port, 'GET', '/api/phone');
  assert.equal(res.status, 409);
});

test('token auth protects LAN API requests and sets a cookie', async t => {
  const token = 'secret-token-for-tests';
  const { port } = await setup(t, [], { token, allowedHosts: new Set(['127.0.0.1']) });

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
  const { port, mutate, id } = await setup(t, ['One.mp3', 'Two.mp3']);
  const stream = await events(t, port, '');
  const titles = async name => JSON.parse((await request(port, 'GET', '/api/playlists/' + name)).body)
    .tracks.map(track => track.title);

  // Mutations need the same-origin header like every other write.
  let res = await request(port, 'POST', '/api/playlists', { body: '{}' });
  assert.equal(res.status, 403);

  res = await mutate('POST', '/api/playlists', {
    name: 'Mix',
    ids: [id('Two.mp3'), 'f'.repeat(24), '../../etc/passwd']
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await stream.next('playlists'), { changed: 'Mix' });
  assert.deepEqual(await titles('Mix'), ['Two']);

  res = await request(port, 'GET', '/api/playlists');
  assert.deepEqual(JSON.parse(res.body).playlists, [{ name: 'Mix', count: 1 }]);
  assert.equal((await request(port, 'GET', '/api/playlists/Nope')).status, 404);

  res = await mutate('POST', '/api/playlists/Mix/tracks', { ids: ['not-an-id'] });
  assert.equal(res.status, 400);
  res = await mutate('POST', '/api/playlists/Mix/tracks', { ids: [id('One.mp3')] });
  assert.equal(JSON.parse(res.body).added, 1);
  assert.deepEqual(await titles('Mix'), ['Two', 'One']);

  assert.equal((await mutate('DELETE', '/api/playlists/Mix/tracks/0')).status, 200);
  assert.deepEqual(await titles('Mix'), ['One']);
  assert.equal((await mutate('DELETE', '/api/playlists/Mix')).status, 200);
  assert.equal((await request(port, 'GET', '/api/playlists/Mix')).status, 404);
});

test('a remote follows and controls the PC tab', async t => {
  const { port, mutate, id } = await setup(t, ['One.mp3']);
  const next = { action: 'next' };
  assert.equal((await mutate('POST', '/api/control', next)).status, 409);

  const remote = await events(t, port, '');
  assert.equal((await remote.next('status')).playerOpen, false);
  await remote.next('state');

  const tab = await events(t, port, '?player=testtab1');
  assert.equal((await tab.next('status')).reportHere, true);
  assert.equal((await remote.next('status')).playerOpen, true);

  assert.equal((await mutate('POST', '/api/control', next)).status, 200);
  assert.deepEqual(await tab.next('command'), next);
  assert.equal((await mutate('POST', '/api/control', { action: 'format' })).status, 400);

  await mutate('POST', '/api/player', {
    player: 'testtab1', state: 'playing', track: id('One.mp3'), position: 3, duration: 90, volume: 40
  });
  const state = await remote.next('state');
  assert.equal(state.track.title, 'One');
  assert.equal(state.state, 'playing');
  assert.equal(state.volumePercent, 40);
  assert.ok(state.position >= 3);

  tab.close();
  assert.equal((await remote.next('state')).state, 'stopped');
  assert.equal((await remote.next('status')).playerOpen, false);
});

test('new songs are announced to open pages', async t => {
  const { library, music, port } = await setup(t, ['One.mp3']);
  const stream = await events(t, port, '');
  const { playlistRevision } = await stream.next('queue-meta');
  fs.writeFileSync(path.join(music, 'Two.mp3'), 'audio');
  await library.scan();
  assert.deepEqual(await stream.next('queue'), { refresh: true });
  const queue = JSON.parse((await request(port, 'GET', '/api/queue')).body);
  assert.equal(queue.total, 2);
  assert.notEqual(queue.playlistRevision, playlistRevision);
});

test('large JSON and static assets are compressed and revalidated', async t => {
  const names = Array.from({ length: 200 }, (_, i) => 'Song ' + i + '.mp3');
  const { port } = await setup(t, names);
  let res = await request(port, 'GET', '/api/queue');
  assert.equal(res.headers['content-encoding'], undefined);
  assert.equal(JSON.parse(res.body).tracks.length, 200);
  res = await request(port, 'GET', '/api/queue', { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(res.headers['content-encoding'], 'gzip');
  assert.equal(JSON.parse(require('zlib').gunzipSync(res.body)).tracks.length, 200);

  res = await request(port, 'GET', '/app.js', { headers: { 'Accept-Encoding': 'gzip' } });
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-encoding'], 'gzip');
  const etag = res.headers.etag;
  assert.ok(etag);
  res = await request(port, 'GET', '/app.js', { headers: { 'If-None-Match': etag } });
  assert.equal(res.status, 304);
  assert.equal(res.body.length, 0);
});
