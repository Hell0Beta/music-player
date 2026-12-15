'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const net = require('net');
const crypto = require('crypto');
const zlib = require('zlib');
const { execFile } = require('child_process');
const { fileURLToPath } = require('url');

const { PALETTE_NAMES } = require('../palettes');
const { CliampEngine, EngineError } = require('./engine');
const { AppStore } = require('./store');
const { ArtResolver } = require('./art');
const { MAX_UPLOAD_BYTES, validateUpload, sniffImage } = require('./images');
const { qrMatrix, renderTerminalQr } = require('./qr-terminal');
const {
  canonicalPath,
  trackId,
  normalizeTrack,
  normalizeState
} = require('./normalize');

const DEFAULT_PORT = 7331;
const JSON_LIMIT = 64 * 1024;
const COVER_ID = /^[a-f0-9]{24}$/;
const AUTH_COOKIE = 'mp_auth';
const TOKEN_MAX_AGE = 30 * 24 * 60 * 60;
const POLL_INTERVAL = 30000;
const GZIP_MIN_BYTES = 8 * 1024;
const STAT_CONCURRENCY = 32;
const MAX_CREATED_CACHE = 60000;
const VALUE_OPTIONS = new Set([
  'port', 'img', 'cover', 'palette', 'shade', 'config-dir', 'cliamp',
  'host', 'allow-host'
]);
const AUDIO_TYPES = {
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.m4b': 'audio/mp4',
  '.mp4': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.wav': 'audio/wav',
  '.webm': 'audio/webm'
};

const USAGE = `music-player web — control a live cliamp queue in the browser

USAGE
  music-player web [folder|file] [options]

OPTIONS
  --port <n>        Port to listen on (default: 7331; falls back if busy)
  --lan             Listen on all interfaces for access from a phone
  --host <addr>     Interface to bind (default: 127.0.0.1)
  --allow-host <h>  Extra Host header value for LAN access; repeatable
  --qr              Print an independent-player phone QR code
  --no-qr           Do not print a terminal QR code
  --no-open         Do not open the browser automatically
  --img <file>      Background image for this session
  --cover <file>    Fallback cover art for tracks without embedded art
  --palette <0..3>  0 brass & mahogany, 1 blue hour,
                    2 emerald lounge, 3 burgundy booth
  --shade <0..1>    Background dimming (default: 0.72)
  --config-dir <dir>  Where appearance settings and uploads live
  --cliamp <path>   cliamp executable (default: cliamp on PATH)
  --no-spawn        Attach to cliamp only; never start a daemon
  -h, --help        Show this help
  -v, --version     Show the music-player version

If cliamp is already running, web mode attaches to its live queue. If it is
not running, web mode starts a headless cliamp daemon. Requires cliamp v2.x.
LAN mode prints a tokenised phone URL and offers the same QR code in the
desktop UI via Connect phone. Open it once; the token is stored in an HttpOnly
cookie. The phone uses this PC's library and audio files, but its transport and
volume are independent. PC playback changes do not affect the phone.

EXAMPLES
  music-player web
  music-player web --lan
  music-player web --lan --allow-host media.lan
  music-player web "C:\\Music" --palette 1 --shade 0.6
  music-player web --img studio.jpg --cover sleeve.jpg --no-open
`;

function fail(message) {
  const err = new Error(message);
  err.userFacing = true;
  throw err;
}

function parseWebArgs(argv) {
  const flags = { open: true, lan: false, port: DEFAULT_PORT, allowHosts: [] };
  const positional = [];
  let endFlags = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (endFlags || !a.startsWith('-') || a === '-') {
      positional.push(a);
      continue;
    }
    if (a === '--') { endFlags = true; continue; }
    if (a === '--help' || a === '-h') { flags.help = true; continue; }
    if (a === '--version' || a === '-v') { flags.version = true; continue; }
    if (a === '--no-open') { flags.open = false; continue; }
    if (a === '--open') { flags.open = true; continue; }
    if (a === '--no-spawn') { flags.noSpawn = true; continue; }
    if (a === '--lan') { flags.lan = true; continue; }
    if (a === '--qr') { flags.qr = true; continue; }
    if (a === '--no-qr') { flags.qr = false; continue; }

    const eq = a.indexOf('=');
    let key;
    let value;
    if (eq !== -1) {
      key = a.slice(2, eq);
      value = a.slice(eq + 1);
    } else {
      key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('-')) {
        fail(VALUE_OPTIONS.has(key)
          ? '--' + key + ' requires a value'
          : 'unknown option "--' + key + '"');
      }
      value = next;
      i++;
    }

    switch (key) {
      case 'port': flags.port = value; break;
      case 'img': flags.img = value; break;
      case 'cover': flags.cover = value; break;
      case 'palette': flags.palette = value; break;
      case 'shade': flags.shade = value; break;
      case 'config-dir': flags.configDir = value; break;
      case 'cliamp': flags.cliamp = value; break;
      case 'host': flags.host = value; break;
      case 'allow-host':
        for (const host of String(value).split(',')) {
          const trimmed = host.trim();
          if (trimmed) flags.allowHosts.push(trimmed);
        }
        break;
      default: fail('unknown option "--' + key + '"');
    }
  }

  if (positional.length > 1) fail('web mode accepts one folder or file');
  if (positional.length === 1) flags.source = positional[0];

  if (flags.lan && flags.host) fail('--lan and --host cannot be combined');
  flags.host = flags.lan ? '0.0.0.0' : (flags.host || '127.0.0.1');

  if (flags.host !== '127.0.0.1') {
    const value = String(flags.host).trim();
    if (!value || /\s/.test(value) || value.includes('/') || value.includes('://')) {
      fail('--host must be an address or hostname without a scheme or path');
    }
    flags.host = value;
  }

  if (flags.port !== DEFAULT_PORT) {
    const port = Number(flags.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      fail('--port must be an integer between 0 and 65535');
    }
    flags.port = port;
  }
  if (flags.palette !== undefined) {
    const palette = Number(flags.palette);
    if (!Number.isInteger(palette) || palette < 0 || palette > 3) {
      fail('--palette must be an integer between 0 and 3');
    }
    flags.palette = palette;
  }
  if (flags.shade !== undefined) {
    const shade = Number(flags.shade);
    if (!isFinite(shade) || shade < 0 || shade > 1) {
      fail('--shade must be a number between 0 and 1');
    }
    flags.shade = shade;
  }
  for (const key of ['img', 'cover']) {
    if (flags[key] && !fs.existsSync(path.resolve(flags[key]))) {
      fail('--' + key + ' file not found: ' + path.resolve(flags[key]));
    }
  }
  if (flags.source) {
    const resolved = path.resolve(flags.source);
    if (!fs.existsSync(resolved)) fail('source not found: ' + resolved);
    flags.source = resolved;
  }
  return flags;
}

function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "img-src 'self' data: https:",
    "media-src 'self'",
    "manifest-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    "script-src 'self'",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'"
  ].join('; '));
}

function sendJson(res, status, data, extraHeaders) {
  if (extraHeaders) {
    for (const key of Object.keys(extraHeaders)) res.setHeader(key, extraHeaders[key]);
  }
  const body = Buffer.from(JSON.stringify(data));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function acceptsGzip(req) {
  return /\bgzip\b/i.test(String((req && req.headers['accept-encoding']) || ''));
}

// Large payloads (a 20k-track queue is several MB of JSON) go out gzipped when
// the client accepts it, which matters most for phones on Wi-Fi.
function sendJsonCompressed(req, res, status, data) {
  const body = Buffer.from(JSON.stringify(data));
  if (body.length < GZIP_MIN_BYTES || !acceptsGzip(req)) {
    sendJson(res, status, data);
    return;
  }
  zlib.gzip(body, { level: 6 }, (err, gz) => {
    if (err) {
      sendJson(res, status, data);
      return;
    }
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Encoding': 'gzip',
      'Content-Length': gz.length,
      'Cache-Control': 'no-store',
      Vary: 'Accept-Encoding'
    });
    res.end(gz);
  });
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

function hostnameOf(host) {
  const value = String(host || '');
  const ipv6 = value.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (ipv6) return ipv6[1];
  return value.replace(/:\d+$/, '').toLowerCase();
}

function isLocalHostname(name) {
  return name === '127.0.0.1' || name === 'localhost' || name === '::1' ||
    name === '::ffff:127.0.0.1';
}

function normalizeHostname(name) {
  const value = String(name || '').trim().toLowerCase();
  const ipv6 = value.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (ipv6) return ipv6[1];
  if (net.isIP(value) === 6) return value;
  return value.replace(/:\d+$/, '');
}

function isWildcardHost(name) {
  return name === '0.0.0.0' || name === '::' || name === '';
}

function buildAllowedHosts(bindHost, extraHosts) {
  const host = normalizeHostname(bindHost || '127.0.0.1');
  const exposed = !isLocalHostname(host) && !isWildcardHost(host);
  const allowed = new Set(['127.0.0.1', 'localhost', '::1', '::ffff:127.0.0.1']);

  if (exposed || isWildcardHost(host)) {
    const machine = normalizeHostname(os.hostname());
    if (machine) {
      allowed.add(machine);
      allowed.add(machine + '.local');
    }
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
      for (const entry of interfaces[name] || []) {
        if (entry && entry.address) allowed.add(normalizeHostname(entry.address));
      }
    }
  }

  if (host && !isWildcardHost(host)) allowed.add(host);
  for (const extra of extraHosts || []) {
    const value = normalizeHostname(extra);
    if (value) allowed.add(value);
  }
  return allowed;
}

function isAllowedHost(host, allowed) {
  return !!host && !!allowed && allowed.has(normalizeHostname(host));
}

function cookieValue(req, name) {
  const raw = String(req.headers.cookie || '');
  for (const part of raw.split(';')) {
    const at = part.indexOf('=');
    if (at === -1) continue;
    if (part.slice(0, at).trim() !== name) continue;
    const value = part.slice(at + 1).trim();
    try { return decodeURIComponent(value); } catch (err) { return value; }
  }
  return '';
}

function secureEqual(a, b) {
  const left = Buffer.from(String(a || ''));
  const right = Buffer.from(String(b || ''));
  return left.length === right.length && left.length > 0 &&
    crypto.timingSafeEqual(left, right);
}

function authCookie(token) {
  return AUTH_COOKIE + '=' + encodeURIComponent(token) +
    '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + TOKEN_MAX_AGE;
}

function authPage(res) {
  const body = Buffer.from(
    '<!doctype html><meta charset="utf-8"><title>music-player · locked</title>' +
    '<style>body{font:16px system-ui;background:#1b140f;color:#f2e9d8;' +
    'display:grid;place-items:center;height:100vh;margin:0;text-align:center}' +
    'code{color:#e6c789}</style><main><h1>music-player</h1>' +
    '<p>Open the tokenised URL printed in the terminal, or run the server again.</p>' +
    '<p><code>music-player web --lan</code></p></main>'
  );
  res.writeHead(401, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function audioMime(file) {
  return AUDIO_TYPES[path.extname(String(file || '')).toLowerCase()] || 'application/octet-stream';
}

function parseByteRange(header, size) {
  if (!header) return null;
  const match = String(header).trim().match(/^bytes=(\d*)-(\d*)$/);
  if (!match) return { invalid: true };
  let start = match[1] === '' ? null : Number(match[1]);
  let end = match[2] === '' ? null : Number(match[2]);
  if (start === null && end === null) return { invalid: true };
  if (start === null) {
    if (end <= 0) return { invalid: true };
    start = Math.max(0, size - end);
    end = size - 1;
  } else {
    if (start >= size) return { invalid: true };
    end = end === null ? size - 1 : Math.min(end, size - 1);
    if (end < start) return { invalid: true };
  }
  return { start, end };
}

function qrSvg(text) {
  const matrix = qrMatrix(text, 'M');
  const quiet = 4;
  const size = matrix.length + quiet * 2;
  let path = '';
  for (let y = 0; y < matrix.length; y++) {
    for (let x = 0; x < matrix.length; x++) {
      if (matrix[y][x]) path += 'M' + x + ' ' + y + 'h1v1h-1z';
    }
  }
  const pixels = size * 8;
  return '<?xml version="1.0" encoding="UTF-8"?>' +
    '<svg xmlns="http://www.w3.org/2000/svg" width="' + pixels + '" height="' +
    pixels + '" viewBox="0 0 ' + size + ' ' + size +
    '" shape-rendering="crispEdges" role="img" aria-label="Phone pairing QR code">' +
    '<rect width="' + size + '" height="' + size + '" fill="#fff"/>' +
    '<g transform="translate(' + quiet + ' ' + quiet + ')" fill="#111">' +
    '<path d="' + path + '"/></g></svg>';
}

function formatUrlHost(host) {
  const value = String(host || '');
  return net.isIP(value) === 6 ? '[' + value + ']' : value;
}

function interfaceRank(name) {
  const value = String(name || '').toLowerCase();
  if (/tailscale|vethernet|hyper-v|virtualbox|vmware|docker|wsl|bluetooth/.test(value)) return 2;
  if (/wi-?fi|wlan|wireless|ethernet|eth\d|en\d/.test(value)) return 0;
  return 1;
}

function networkUrls(port, bindHost, token, mode) {
  const host = normalizeHostname(bindHost);
  const urls = [];
  const seen = new Set();
  const add = value => {
    const key = String(value).toLowerCase();
    if (!value || seen.has(key)) return;
    seen.add(key);
    const base = 'http://' + formatUrlHost(value) + ':' + port;
    if (!token) {
      urls.push(base);
      return;
    }
    let url = base + '/?token=' + encodeURIComponent(token);
    if (mode) url += '&mode=' + encodeURIComponent(mode);
    urls.push(url);
  };

  if (isWildcardHost(host)) {
    const interfaces = os.networkInterfaces();
    const candidates = [];
    for (const name of Object.keys(interfaces)) {
      for (const entry of interfaces[name] || []) {
        if (entry && (entry.family === 'IPv4' || entry.family === 4) &&
          !entry.internal && !entry.address.startsWith('169.254.')) {
          candidates.push({ name, address: entry.address });
        }
      }
    }
    candidates.sort((a, b) => interfaceRank(a.name) - interfaceRank(b.name));
    for (const candidate of candidates) add(candidate.address);
  } else if (!isLocalHostname(host)) {
    add(host);
  }
  return urls;
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let done = false;
    req.on('data', chunk => {
      if (done) return;
      size += chunk.length;
      if (size > limit) {
        done = true;
        const err = new Error('request body is too large');
        err.status = 413;
        reject(err);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!done) resolve(Buffer.concat(chunks));
    });
    req.on('error', err => {
      if (!done) reject(err);
    });
  });
}

async function readJson(req) {
  const body = await readBody(req, JSON_LIMIT);
  if (!body.length) return {};
  try {
    return JSON.parse(body.toString('utf8'));
  } catch (err) {
    const e = new Error('invalid JSON body');
    e.status = 400;
    throw e;
  }
}

function allowedArtRoots() {
  const roots = [];
  const home = os.homedir();
  if (process.env.XDG_DATA_HOME) roots.push(path.join(process.env.XDG_DATA_HOME, 'cliamp'));
  roots.push(path.join(home, '.local', 'share', 'cliamp'));
  if (process.platform === 'win32') {
    if (process.env.LOCALAPPDATA) roots.push(path.join(process.env.LOCALAPPDATA, 'cliamp'));
    if (process.env.APPDATA) roots.push(path.join(process.env.APPDATA, 'cliamp'));
  }
  if (process.platform === 'darwin') {
    roots.push(path.join(home, 'Library', 'Application Support', 'cliamp'));
  }
  return roots.map(root => path.resolve(root));
}

function insideRoot(file, roots) {
  const resolved = path.resolve(file);
  const lower = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  return roots.some(root => {
    const base = process.platform === 'win32' ? root.toLowerCase() : root;
    const rel = path.relative(base, lower);
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
  });
}

function cliampArtFile(url, roots) {
  if (typeof url !== 'string' || !url.startsWith('file:')) return null;
  let file;
  try {
    file = fileURLToPath(url);
  } catch (err) {
    return null;
  }
  return insideRoot(file, roots) ? file : null;
}

function dataArt(url) {
  if (typeof url !== 'string' || !url.startsWith('data:image/')) return null;
  const comma = url.indexOf(',');
  if (comma === -1) return null;
  const meta = url.slice(5, comma);
  if (!/;base64$/i.test(meta)) return null;
  try {
    const buffer = Buffer.from(url.slice(comma + 1), 'base64');
    if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) return null;
    const info = sniffImage(buffer);
    return info ? { buffer, mime: info.mime } : null;
  } catch (err) {
    return null;
  }
}

function openBrowser(url) {
  const cmd = process.platform === 'win32' ? 'cmd.exe'
    : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try { execFile(cmd, args, () => {}); } catch (err) {}
}

function createServer(options) {
  const opts = options || {};
  const engine = opts.engine;
  const store = opts.store;
  const art = opts.art;
  const log = opts.log || (() => {});
  const roots = allowedArtRoots();
  const token = String(opts.token || '');
  const pairingHost = opts.host || '127.0.0.1';
  const fixedAllowedHosts = opts.allowedHosts || null;

  function currentAllowedHosts() {
    const allowed = buildAllowedHosts(pairingHost, opts.allowHosts);
    if (fixedAllowedHosts) {
      for (const host of fixedAllowedHosts) allowed.add(host);
    }
    return allowed;
  }

  function phoneUrls(req) {
    if (!token || !req.socket || !req.socket.localPort) return [];
    return networkUrls(req.socket.localPort, pairingHost, token, 'remote');
  }

  const clients = new Set();
  const trackPaths = new Map();
  let currentSnapshot = null;
  let currentState = null;
  let lastSnapshotKey = '';
  let queueCache = null;
  let queueRevision = -1;
  let queueIndex = 0;
  let pollTimer = null;
  let pollInFlight = false;
  let heartbeat = null;
  let lastStateAt = 0;

  function broadcast(event, data) {
    if (!clients.size) return;
    const payload = 'event: ' + event + '\ndata: ' + JSON.stringify(data) + '\n\n';
    for (const client of clients) {
      try { client.write(payload); } catch (err) { clients.delete(client); }
    }
  }

  function pushInitial(client) {
    client.write('retry: 3000\n\n');
    const status = engine.status ? engine.status() : { mode: 'stub', live: true };
    client.write('event: status\ndata: ' + JSON.stringify(status) + '\n\n');
    client.write('event: appearance\ndata: ' + JSON.stringify(store.publicSettings()) + '\n\n');
    if (currentState) {
      client.write('event: state\ndata: ' + JSON.stringify(currentState) + '\n\n');
    }
    client.write('event: queue-meta\ndata: ' + JSON.stringify({
      playlistRevision: queueRevision,
      index: queueIndex,
      total: currentState ? currentState.total : 0
    }) + '\n\n');
  }

  function ensureHeartbeat() {
    if (heartbeat || !clients.size) return;
    heartbeat = setInterval(() => {
      for (const client of clients) {
        try { client.write(': ping\n\n'); } catch (err) { clients.delete(client); }
      }
      if (!clients.size && heartbeat) {
        clearInterval(heartbeat);
        heartbeat = null;
      }
    }, 20000);
  }

  function updatePolling() {
    const shouldPoll = clients.size > 0;
    if (shouldPoll && !pollTimer) {
      pollTimer = setInterval(async () => {
        if (!clients.size || pollInFlight) return;
        pollInFlight = true;
        try {
          const snapshot = await engine.state();
          handleSnapshot(snapshot);
        } catch (err) {
          broadcast('status', engine.status ? engine.status() : { connection: 'offline' });
        } finally {
          pollInFlight = false;
        }
      }, POLL_INTERVAL);
      if (pollTimer.unref) pollTimer.unref();
    } else if (!shouldPoll && pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  function snapshotKey(state) {
    if (!state) return '';
    return [
      state.connection,
      state.revision,
      state.playlistRevision,
      state.state,
      state.index,
      state.total,
      state.position,
      state.duration,
      state.volumeDb,
      state.shuffle,
      state.repeat
    ].join('|');
  }

  function handleSnapshot(snapshot, options2) {
    const o = options2 || {};
    if (!snapshot) return;
    currentSnapshot = snapshot;
    lastStateAt = Date.now();
    const connection = engine.live === false ? 'reconnecting' : 'live';
    currentState = normalizeState(snapshot, { connection });
    const track = currentState.track;
    if (track && track.id && snapshot.track && snapshot.track.path) {
      trackPaths.set(track.id, snapshot.track.path);
    }
    const key = snapshotKey(currentState);
    if (!o.force && key === lastSnapshotKey) return;
    lastSnapshotKey = key;
    const rev = currentState.playlistRevision;
    if (rev !== queueRevision) {
      queueRevision = rev;
      queueCache = null;
      broadcast('queue', { refresh: true, playlistRevision: rev });
    }
    queueIndex = currentState.index;
    broadcast('state', currentState);
    updatePolling();
    if (o.log) log('state ' + currentState.state + ' "' + currentState.track.title + '"');
  }

  function handleStatus(status) {
    broadcast('status', status);
  }

  const app = {
    engine,
    store,
    art,
    handleSnapshot,
    getState: () => currentState,
    getQueue: () => queueCache
  };

  if (engine.subscribe) {
    try {
      engine.subscribe({
        onState: snapshot => handleSnapshot(snapshot),
        onStatus: status => handleStatus(status),
        onJob: job => {
          if (job && job.snapshot) handleSnapshot(job.snapshot);
        }
      });
    } catch (err) {
      log('could not subscribe to cliamp events: ' + err.message);
    }
  }

  // File creation time per path, used for "sort by date added". Filled with
  // bounded concurrency and kept across queue reloads.
  const createdCache = new Map();

  async function fillCreated(paths) {
    const todo = [];
    const seen = new Set();
    for (const p of paths) {
      if (!p || seen.has(p) || createdCache.has(p) || !path.isAbsolute(p)) continue;
      seen.add(p);
      todo.push(p);
    }
    if (!todo.length) return;
    if (createdCache.size + todo.length > MAX_CREATED_CACHE) createdCache.clear();
    let next = 0;
    const worker = async () => {
      while (next < todo.length) {
        const file = todo[next++];
        try {
          const stat = await fs.promises.stat(file);
          const born = stat.birthtimeMs > 0 ? stat.birthtimeMs : stat.mtimeMs;
          createdCache.set(file, Math.round(born) || 0);
        } catch (err) {
          createdCache.set(file, 0);
        }
      }
    };
    const workers = [];
    for (let i = 0; i < Math.min(STAT_CONCURRENCY, todo.length); i++) workers.push(worker());
    await Promise.all(workers);
  }

  async function normalizeList(rawTracks) {
    const paths = rawTracks.map(raw => (raw && typeof raw.path === 'string' ? canonicalPath(raw.path) : ''));
    await fillCreated(paths);
    const tracks = [];
    for (let i = 0; i < rawTracks.length; i++) {
      const raw = rawTracks[i];
      const file = paths[i];
      const index = Number.isInteger(raw.index) ? raw.index : i;
      const id = file ? trackId(file) : null;
      if (file && id) trackPaths.set(id, file);
      const track = Object.assign({}, raw, { path: file || raw.path });
      tracks.push(normalizeTrack(track, {
        index,
        id: id || undefined,
        added: file ? createdCache.get(file) : 0
      }));
    }
    return tracks;
  }

  let queueLoading = null;
  let controlChain = Promise.resolve();

  function serialControl(task) {
    const next = controlChain.then(task, task);
    controlChain = next.catch(() => {});
    return next;
  }

  // Several SSE clients get the same "queue changed" broadcast at once; share
  // one cliamp listing between them instead of spawning one per request.
  function loadQueue(force) {
    if (!force && queueCache && Date.now() - queueCache.at < 5000) {
      return Promise.resolve(queueCache);
    }
    if (queueLoading) return queueLoading;
    queueLoading = buildQueue().finally(() => { queueLoading = null; });
    return queueLoading;
  }

  async function buildQueue() {
    const result = await engine.listQueue();
    const tracks = await normalizeList(result.tracks);
    queueIndex = Number.isInteger(result.index) && result.index > 0
      ? result.index
      : (currentState ? currentState.index : result.index);
    queueCache = {
      at: Date.now(),
      revision: queueRevision,
      total: result.total || tracks.length,
      index: queueIndex,
      truncated: !!result.truncated,
      tracks
    };
    return queueCache;
  }

  async function currentArtFor(id) {
    const file = store.coverFile(id);
    if (file) {
      const asset = store.readAsset(file);
      if (asset) return asset;
    }

    if (currentSnapshot && currentSnapshot.track) {
      const currentPath = currentSnapshot.track.path;
      if (currentPath && trackId(currentPath) === id) {
        const url = currentSnapshot.track.album_art_url;
        if (url && url.startsWith('http')) return { redirect: url };
        if (url && url.startsWith('data:')) {
          const data = dataArt(url);
          if (data) return data;
        }
        if (url) {
          const artFile = cliampArtFile(url, roots);
          if (artFile) {
            try {
              const buffer = await fs.promises.readFile(artFile);
              const info = sniffImage(buffer);
              if (info) return { buffer, mime: info.mime };
            } catch (err) {}
          }
        }
      }
    }

    const trackPath = trackPaths.get(id);
    if (trackPath) {
      const resolved = await art.getForPath(trackPath);
      if (resolved) return resolved;
    }

    const fallback = store.fallbackCoverFile();
    if (fallback) {
      const asset = store.readAsset(fallback);
      if (asset) return asset;
    }
    return null;
  }

  function serveImage(res, image) {
    if (image.redirect) {
      res.writeHead(302, { Location: image.redirect, 'Cache-Control': 'private, max-age=3600' });
      res.end();
      return;
    }
    const etag = '"' + crypto.createHash('sha1').update(image.buffer).digest('hex').slice(0, 16) + '"';
    res.writeHead(200, {
      'Content-Type': image.mime,
      'Content-Length': image.buffer.length,
      'Cache-Control': 'private, max-age=3600',
      ETag: etag
    });
    res.end(image.buffer);
  }

  async function audioPathForId(id) {
    let file = trackPaths.get(id);
    if (!file && currentSnapshot && currentSnapshot.track && currentSnapshot.track.path &&
      trackId(currentSnapshot.track.path) === id) {
      file = currentSnapshot.track.path;
    }
    if (!file) {
      try {
        await loadQueue(false);
        file = trackPaths.get(id);
      } catch (err) {}
    }
    return file || null;
  }

  async function serveAudio(req, res, id) {
    const file = await audioPathForId(id);
    if (!file) return sendError(res, 404, 'track not in queue');
    let stat;
    try {
      stat = await fs.promises.stat(file);
    } catch (err) {
      return sendError(res, 404, 'audio file not found');
    }
    if (!stat.isFile()) return sendError(res, 404, 'audio file not found');

    const size = stat.size;
    const mime = audioMime(file);
    const etag = '"' + stat.size.toString(16) + '-' + Math.round(stat.mtimeMs).toString(16) + '"';
    const range = parseByteRange(req.headers.range, size);
    if (range && range.invalid) {
      res.writeHead(416, {
        'Content-Range': 'bytes */' + size,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store'
      });
      res.end();
      return;
    }

    const headers = {
      'Content-Type': mime,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=3600',
      'Last-Modified': stat.mtime.toUTCString(),
      ETag: etag
    };

    let start = 0;
    let end = size - 1;
    let status = 200;
    if (range) {
      start = range.start;
      end = range.end;
      status = 206;
      headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size;
    }
    headers['Content-Length'] = size === 0 ? 0 : end - start + 1;
    res.writeHead(status, headers);
    if (req.method === 'HEAD' || size === 0) {
      res.end();
      return;
    }

    const stream = fs.createReadStream(file, { start, end });
    stream.on('error', () => {
      try { res.destroy(); } catch (err) {}
    });
    req.on('close', () => {
      try { stream.destroy(); } catch (err) {}
    });
    stream.pipe(res);
  }

  function requireMutation(req, allowedHosts) {
    const origin = req.headers.origin;
    if (!origin) {
      const e = new Error('missing Origin header');
      e.status = 403;
      throw e;
    }
    let originUrl;
    try {
      originUrl = new URL(origin);
    } catch (err) {
      const e = new Error('invalid Origin header');
      e.status = 403;
      throw e;
    }
    if (!isAllowedHost(originUrl.hostname, allowedHosts) ||
      originUrl.host.toLowerCase() !== String(req.headers.host || '').toLowerCase()) {
      const e = new Error('cross-origin requests are not allowed');
      e.status = 403;
      throw e;
    }
    if (req.headers['x-music-player'] !== '1') {
      const e = new Error('missing X-Music-Player header');
      e.status = 403;
      throw e;
    }
  }

  async function route(req, res, server) {
    securityHeaders(res);
    const allowedHosts = currentAllowedHosts();
    const host = hostnameOf(req.headers.host);
    if (!isAllowedHost(host, allowedHosts)) {
      sendError(res, 403, 'invalid Host header');
      return;
    }

    const url = new URL(req.url, 'http://' + (req.headers.host || '127.0.0.1'));
    const pathname = url.pathname;
    const method = req.method || 'GET';

    if (token) {
      const supplied = url.searchParams.get('token');
      if (supplied !== null) {
        if (!secureEqual(supplied, token)) {
          sendError(res, 403, 'invalid token');
          return;
        }
        res.setHeader('Set-Cookie', authCookie(token));
        if (method === 'GET' || method === 'HEAD') {
          if (pathname !== '/api' && !pathname.startsWith('/api/')) {
            const clean = new URL(url.href);
            clean.searchParams.delete('token');
            res.writeHead(302, {
              Location: clean.pathname + clean.search,
              'Cache-Control': 'no-store'
            });
            res.end();
            return;
          }
        }
      } else if (!secureEqual(cookieValue(req, AUTH_COOKIE), token)) {
        if (pathname.startsWith('/api/')) sendError(res, 401, 'authentication required');
        else authPage(res);
        return;
      }
    }

    if (method !== 'GET' && method !== 'HEAD') requireMutation(req, allowedHosts);

    if (method === 'GET' || method === 'HEAD') {
      if (pathname === '/' || pathname === '/index.html') {
        return serveStatic(res, 'index.html', 'text/html; charset=utf-8');
      }
      if (pathname === '/styles.css') {
        return serveStatic(res, 'styles.css', 'text/css; charset=utf-8');
      }
      if (pathname === '/app.js') {
        return serveStatic(res, 'app.js', 'text/javascript; charset=utf-8');
      }
      if (pathname === '/playback.js') {
        return serveStatic(res, 'playback.js', 'text/javascript; charset=utf-8');
      }
      if (pathname === '/favicon.svg') {
        return serveStatic(res, 'favicon.svg', 'image/svg+xml');
      }
      if (pathname === '/icon-192.png') {
        return serveStatic(res, 'icon-192.png', 'image/png');
      }
      if (pathname === '/icon-512.png') {
        return serveStatic(res, 'icon-512.png', 'image/png');
      }
      if (pathname === '/manifest.webmanifest') {
        return serveStatic(res, 'manifest.webmanifest', 'application/manifest+json');
      }
    }

    if (pathname === '/api/phone' && method === 'GET') {
      const urls = phoneUrls(req);
      if (!urls.length) {
        return sendError(res, 409, 'LAN access is not enabled; start with --lan');
      }
      return sendJson(res, 200, { url: urls[0], urls, qr: '/api/phone/qr.svg' });
    }

    if (pathname === '/api/phone/qr.svg' && method === 'GET') {
      const urls = phoneUrls(req);
      if (!urls.length) {
        return sendError(res, 409, 'LAN access is not enabled; start with --lan');
      }
      const requested = Number(url.searchParams.get('index'));
      const index = Number.isInteger(requested)
        ? Math.max(0, Math.min(urls.length - 1, requested))
        : 0;
      const svg = qrSvg(urls[index]);
      res.writeHead(200, {
        'Content-Type': 'image/svg+xml; charset=utf-8',
        'Content-Length': Buffer.byteLength(svg),
        'Cache-Control': 'no-store'
      });
      res.end(svg);
      return;
    }

    if (pathname === '/api/health' && method === 'GET') {
      const status = engine.status ? engine.status() : { mode: 'stub', live: true };
      return sendJson(res, 200, {
        ok: status.live !== false,
        engine: status,
        paletteNames: PALETTE_NAMES
      });
    }

    if (pathname === '/api/state' && method === 'GET') {
      try {
        const snapshot = await engine.state();
        handleSnapshot(snapshot);
        return sendJson(res, 200, currentState);
      } catch (err) {
        return sendError(res, 503, err.message);
      }
    }

    if (pathname === '/api/queue' && method === 'GET') {
      try {
        const force = url.searchParams.get('refresh') === '1';
        const queue = await loadQueue(force);
        return sendJsonCompressed(req, res, 200, {
          total: queue.total,
          index: currentState ? currentState.index : queue.index,
          playlistRevision: queueRevision,
          truncated: queue.truncated,
          tracks: queue.tracks
        });
      } catch (err) {
        return sendError(res, 503, err.message);
      }
    }

    if (pathname === '/api/events' && method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
      });
      clients.add(res);
      pushInitial(res);
      ensureHeartbeat();
      updatePolling();
      req.on('close', () => {
        clients.delete(res);
        updatePolling();
      });
      return;
    }

    if (pathname === '/api/control' && method === 'POST') {
      try {
        const body = await readJson(req);
        const action = String(body.action || '');
        if (typeof body.expectTrack === 'string' && body.expectTrack) {
          // Conditional jump: only act if that track is still the current
          // one. Every open browser may try to steer an automatic track
          // change into its shown order; the first wins, the rest no-op.
          const outcome = await serialControl(async () => {
            const current = currentState && currentState.track ? currentState.track.id : '';
            if (current !== body.expectTrack) return null;
            const out = await engine.control(action, body);
            if (out.snapshot) handleSnapshot(out.snapshot);
            else {
              try { handleSnapshot(await engine.state()); } catch (err) {}
            }
            return out;
          });
          return sendJson(res, 200, {
            ok: true,
            skipped: !outcome,
            result: outcome ? outcome.result : null,
            state: currentState
          });
        }
        const { result, snapshot } = await engine.control(action, body);
        // Jumping to a queue index does not change the queue itself; a real
        // queue change bumps playlist_revision and handleSnapshot refreshes.
        if (snapshot) handleSnapshot(snapshot);
        if (!snapshot) {
          try {
            const fresh = await engine.state();
            handleSnapshot(fresh);
          } catch (err) {}
        }
        return sendJson(res, 200, { ok: true, result, state: currentState });
      } catch (err) {
        return sendError(res, err.status || 400, err.message);
      }
    }

    if (pathname === '/api/appearance' && method === 'GET') {
      return sendJson(res, 200, store.publicSettings());
    }

    if (pathname === '/api/appearance' && method === 'PUT') {
      try {
        const body = await readJson(req);
        store.setSettings(body);
        const appearance = store.publicSettings();
        broadcast('appearance', appearance);
        return sendJson(res, 200, appearance);
      } catch (err) {
        return sendError(res, 400, err.message);
      }
    }

    if (pathname === '/api/appearance/background' && method === 'GET') {
      const file = store.backgroundFile();
      const asset = store.readAsset(file);
      if (!asset) return sendError(res, 404, 'no background');
      return serveImage(res, asset);
    }

    if (pathname === '/api/appearance/background' && method === 'POST') {
      try {
        const body = await readBody(req, MAX_UPLOAD_BYTES + 1);
        const appearance = store.setBackground(body);
        broadcast('appearance', appearance);
        return sendJson(res, 200, appearance);
      } catch (err) {
        return sendError(res, err.status || 400, err.message);
      }
    }

    if (pathname === '/api/appearance/background' && method === 'DELETE') {
      const appearance = store.clearBackground();
      broadcast('appearance', appearance);
      return sendJson(res, 200, appearance);
    }

    if (pathname === '/api/appearance/cover' && method === 'GET') {
      const fallback = url.searchParams.get('fallback') === '1';
      if (fallback) {
        const asset = store.readAsset(store.fallbackCoverFile());
        if (!asset) return sendError(res, 404, 'no fallback cover');
        return serveImage(res, asset);
      }
      const id = url.searchParams.get('id') || '';
      if (!COVER_ID.test(id)) return sendError(res, 400, 'invalid track id');
      const asset = store.readAsset(store.coverFile(id));
      if (!asset) return sendError(res, 404, 'no cover');
      return serveImage(res, asset);
    }

    if (pathname === '/api/appearance/cover' && method === 'POST') {
      try {
        const track = url.searchParams.get('track') || '';
        const body = await readBody(req, MAX_UPLOAD_BYTES + 1);
        const appearance = track
          ? store.setCover(track, body)
          : store.setFallbackCover(body);
        broadcast('appearance', appearance);
        return sendJson(res, 200, appearance);
      } catch (err) {
        return sendError(res, err.status || 400, err.message);
      }
    }

    if (pathname === '/api/appearance/cover' && method === 'DELETE') {
      const track = url.searchParams.get('track') || '';
      let appearance;
      if (track) {
        if (!COVER_ID.test(track)) return sendError(res, 400, 'invalid track id');
        appearance = store.clearCover(track);
      } else {
        appearance = store.clearFallbackCover();
      }
      broadcast('appearance', appearance);
      return sendJson(res, 200, appearance);
    }

    if (pathname === '/api/playlists' || pathname.startsWith('/api/playlists/')) {
      return routePlaylists(req, res, pathname, method);
    }

    const audioMatch = pathname.match(/^\/api\/audio\/([a-f0-9]{24})$/);
    if (audioMatch && (method === 'GET' || method === 'HEAD')) {
      return serveAudio(req, res, audioMatch[1]);
    }

    const coverMatch = pathname.match(/^\/api\/cover\/([a-f0-9]{24})$/);
    if (coverMatch && method === 'GET') {
      try {
        const image = await currentArtFor(coverMatch[1]);
        if (!image) return sendError(res, 404, 'no cover art');
        return serveImage(res, image);
      } catch (err) {
        return sendError(res, 500, 'could not read cover art');
      }
    }

    sendError(res, 404, 'not found');
  }

  function playlistError(res, err) {
    const status = err.status ||
      (err.code === 'NOT_FOUND' ? 404
        : err.code === 'BAD_REQUEST' ? 400
          : err.code === 'CLIAMP_NOT_FOUND' ? 503
            : 400);
    sendError(res, status, err.message);
  }

  // Track ids from the browser map back to paths the server has already seen
  // in the queue, a playlist, or the current track; arbitrary paths are never
  // accepted.
  function pathsForIds(ids) {
    if (!Array.isArray(ids)) return [];
    const out = [];
    for (const id of ids.slice(0, 20000)) {
      if (typeof id !== 'string' || !COVER_ID.test(id)) continue;
      const file = trackPaths.get(id);
      if (file) out.push(file);
    }
    return out;
  }

  async function routePlaylists(req, res, pathname, method) {
    if (!engine.listPlaylists) return sendError(res, 501, 'playlists are not supported');
    const parts = pathname.split('/').slice(3);
    let name = '';
    if (parts.length && parts[0] !== '') {
      try {
        name = decodeURIComponent(parts[0]);
      } catch (err) {
        return sendError(res, 400, 'invalid playlist name');
      }
    }
    const sub = parts[1] || '';

    try {
      if (!name) {
        if (method === 'GET') {
          return sendJson(res, 200, { playlists: await engine.listPlaylists() });
        }
        if (method === 'POST') {
          const body = await readJson(req);
          const files = pathsForIds(body.ids);
          const result = await engine.createPlaylist(body.name, files);
          broadcast('playlists', { changed: result.name });
          return sendJson(res, 200, { ok: true, name: result.name, count: files.length });
        }
        return sendError(res, 405, 'method not allowed');
      }

      if (!sub && method === 'GET') {
        const raw = await engine.showPlaylist(name);
        const tracks = await normalizeList(raw);
        return sendJsonCompressed(req, res, 200, {
          name,
          readonly: engine.isReadonlyPlaylist ? engine.isReadonlyPlaylist(name) : false,
          tracks
        });
      }
      if (!sub && method === 'DELETE') {
        await engine.deletePlaylist(name);
        broadcast('playlists', { deleted: name });
        return sendJson(res, 200, { ok: true });
      }
      if (sub === 'tracks' && method === 'POST' && parts.length === 2) {
        const body = await readJson(req);
        const files = pathsForIds(body.ids);
        if (!files.length) return sendError(res, 400, 'no known tracks to add');
        const result = await engine.addToPlaylist(name, files);
        broadcast('playlists', { changed: name });
        return sendJson(res, 200, Object.assign({ ok: true }, result));
      }
      if (sub === 'tracks' && method === 'DELETE' && parts.length === 3) {
        const index = Number(parts[2]);
        if (!/^\d+$/.test(parts[2])) return sendError(res, 400, 'invalid track index');
        await engine.removeFromPlaylist(name, index);
        broadcast('playlists', { changed: name });
        return sendJson(res, 200, { ok: true });
      }
      if (sub === 'play' && method === 'POST' && parts.length === 2) {
        const body = await readJson(req);
        await engine.loadPlaylist(name);
        const index = Number(body.index);
        let result = null;
        if (Number.isInteger(index) && index >= 0) {
          const out = await engine.control('playIndex', { index });
          result = out.result;
          if (out.snapshot) handleSnapshot(out.snapshot);
        }
        try { handleSnapshot(await engine.state()); } catch (err) {}
        return sendJson(res, 200, { ok: true, result, state: currentState });
      }
      return sendError(res, 404, 'not found');
    } catch (err) {
      return playlistError(res, err);
    }
  }

  // Static assets are small and fixed for the life of the process: keep them
  // in memory (raw + gzip) and answer revalidations with 304.
  const staticCache = new Map();

  function loadStatic(file) {
    const full = path.join(__dirname, file);
    return fs.promises.stat(full).then(stat => {
      const cached = staticCache.get(file);
      if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) return cached;
      return fs.promises.readFile(full).then(buffer => {
        const entry = {
          mtimeMs: stat.mtimeMs,
          size: stat.size,
          buffer,
          gzip: /\.(js|css|html|svg|webmanifest)$/.test(file) ? zlib.gzipSync(buffer) : null,
          etag: '"' + crypto.createHash('sha1').update(buffer).digest('hex').slice(0, 16) + '"'
        };
        staticCache.set(file, entry);
        return entry;
      });
    });
  }

  function serveStatic(res, file, type) {
    const req = res.req;
    loadStatic(file).then(entry => {
      const headers = {
        'Content-Type': type,
        'Cache-Control': 'no-cache',
        ETag: entry.etag,
        Vary: 'Accept-Encoding'
      };
      if (req && req.headers['if-none-match'] === entry.etag) {
        res.writeHead(304, headers);
        res.end();
        return;
      }
      let body = entry.buffer;
      if (entry.gzip && acceptsGzip(req)) {
        body = entry.gzip;
        headers['Content-Encoding'] = 'gzip';
      }
      headers['Content-Length'] = body.length;
      res.writeHead(200, headers);
      res.end(req && req.method === 'HEAD' ? undefined : body);
    }, () => sendError(res, 404, 'not found'));
  }

  const server = http.createServer((req, res) => {
    route(req, res, server).catch(err => {
      if (!res.headersSent) {
        sendError(res, err.status || 500, err.userFacing ? err.message : 'internal error');
      } else {
        try { res.end(); } catch (e) {}
      }
      if (!err.userFacing && err.status !== 413 && !err.status) {
        log('request error: ' + err.message);
      }
    });
  });

  server.on('close', () => {
    if (pollTimer) clearInterval(pollTimer);
    if (heartbeat) clearInterval(heartbeat);
    for (const client of clients) {
      try { client.end(); } catch (err) {}
    }
    clients.clear();
  });

  server.app = app;
  return server;
}

async function start(opts, log) {
  const store = new AppStore({ configDir: opts.configDir });
  if (opts.palette !== undefined || opts.shade !== undefined || opts.img || opts.cover) {
    store.applyFlags(opts);
  }

  const engine = new CliampEngine({
    bin: opts.cliamp || 'cliamp',
    noSpawn: !!opts.noSpawn,
    source: opts.source || ''
  });
  const art = new ArtResolver({ cacheDir: store.artCacheDir });
  const bindHost = opts.host || '127.0.0.1';
  const bindName = normalizeHostname(bindHost);
  const exposed = !isLocalHostname(bindName) && !isWildcardHost(bindName);
  const token = exposed || isWildcardHost(bindName) || opts.lan ? store.authToken() : '';
  await engine.probe();

  const server = createServer({
    engine,
    store,
    art,
    log,
    host: bindHost,
    token,
    allowHosts: opts.allowHosts
  });
  const port = opts.port;

  await new Promise((resolve, reject) => {
    const onError = err => {
      server.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.removeListener('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(port, bindHost);
  }).catch(async err => {
    if (err.code === 'EADDRINUSE' && port === DEFAULT_PORT) {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, bindHost, resolve);
      });
      return;
    }
    throw err;
  });

  const address = server.address();
  const actualPort = address.port;
  const localUrl = 'http://127.0.0.1:' + actualPort;
  const tokenUrl = token ? localUrl + '/?token=' + encodeURIComponent(token) : localUrl;

  try {
    const snapshot = await engine.state();
    server.app.handleSnapshot(snapshot, { log });
  } catch (err) {
    log('state unavailable: ' + err.message);
  }

  log('music-player web listening at ' + localUrl);
  log('cliamp ' + engine.status().version + ' (' + engine.status().mode + ')');
  if (opts.source) log('source: ' + opts.source);
  if (token) {
    log('LAN access enabled; token stored at ' + store.tokenPath);
    const urls = networkUrls(actualPort, bindHost, token, 'local');
    if (urls.length) {
      for (const url of urls) log('phone: ' + url);
      const showQr = opts.qr === true ||
        (opts.qr !== false && process.stdout.isTTY);
      if (showQr) {
        log('scan with your phone camera:');
        process.stdout.write(renderTerminalQr(urls[0]) + '\n\n');
      }
    } else {
      log('no LAN IPv4 address detected; use --allow-host and your machine address');
    }
    log('open the phone URL once; the phone player is independent of PC playback');
  }
  if (opts.open) openBrowser(tokenUrl);

  const shutdown = () => {
    log('shutting down');
    server.close();
    engine.close();
    setTimeout(() => process.exit(0), 200).unref();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  return { server, engine, store, art, url: localUrl, token };
}

async function main(argv) {
  let opts;
  try {
    opts = parseWebArgs(argv);
  } catch (err) {
    console.error('music-player web: ' + err.message);
    if (/unknown option|requires a value|must be/.test(err.message)) {
      console.error('Run "music-player web --help" for usage.');
    }
    process.exit(1);
  }

  if (opts.help) {
    console.log(USAGE);
    return;
  }
  if (opts.version) {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    console.log('music-player-cli ' + pkg.version);
    return;
  }

  const log = message => console.log('[web] ' + message);
  try {
    await start(opts, log);
  } catch (err) {
    if (err instanceof EngineError) {
      console.error('music-player web: ' + err.message);
      if (err.detail) console.error(err.detail);
    } else {
      console.error('music-player web: ' + err.message);
    }
    process.exit(1);
  }
}

module.exports = {
  main,
  start,
  createServer,
  parseWebArgs,
  hostnameOf,
  isLocalHostname,
  normalizeHostname,
  buildAllowedHosts,
  isAllowedHost,
  secureEqual,
  authCookie,
  qrSvg,
  audioMime,
  parseByteRange,
  interfaceRank,
  networkUrls,
  allowedArtRoots,
  insideRoot,
  cliampArtFile,
  dataArt
};
