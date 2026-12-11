'use strict';

const { execFile, spawn } = require('child_process');
const readline = require('readline');

const DEFAULT_TIMEOUT = 15000;
// Each page is a separate cliamp process, so larger pages mean far fewer
// spawns for big queues. The loop below copes with cliamp returning less.
const QUEUE_PAGE_SIZE = 2000;
const MAX_QUEUE_TRACKS = 20000;
// Windows caps a command line near 32 KB; stay well under it per call.
const MAX_ARGS_CHARS = 24000;
const MAX_PLAYLIST_NAME = 80;
const READONLY_PLAYLISTS = new Set(['recently played', 'favorites']);

function validPlaylistName(name) {
  const value = typeof name === 'string' ? name.trim() : '';
  if (!value || value.length > MAX_PLAYLIST_NAME) return '';
  if (value.startsWith('-') || value.startsWith('.')) return '';
  // cliamp stores playlists as <name>.toml, so refuse anything path-like.
  if (/[\\/:*?"<>|\u0000-\u001f\u007f]/.test(value)) return '';
  return value;
}

function isReadonlyPlaylist(name) {
  return READONLY_PLAYLISTS.has(String(name || '').trim().toLowerCase());
}

function parsePlaylistList(text) {
  const out = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const match = line.match(/^\s*(.*\S)\s{2,}(\d+) tracks?\s*$/);
    if (!match) continue;
    out.push({ name: match[1], count: Number(match[2]), readonly: isReadonlyPlaylist(match[1]) });
  }
  return out;
}

function chunkPaths(paths) {
  const chunks = [];
  let current = [];
  let size = 0;
  for (const p of paths) {
    const len = String(p).length + 3;
    if (current.length && size + len > MAX_ARGS_CHARS) {
      chunks.push(current);
      current = [];
      size = 0;
    }
    current.push(p);
    size += len;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

class EngineError extends Error {
  constructor(message, code, detail) {
    super(message);
    this.name = 'EngineError';
    this.code = code || 'ENGINE_ERROR';
    this.detail = detail || '';
  }
}

function parseJson(text, context) {
  const trimmed = String(text || '').trim();
  if (!trimmed) throw new EngineError('cliamp returned no output for ' + context, 'EMPTY_OUTPUT');
  try {
    return JSON.parse(trimmed);
  } catch (err) {
    throw new EngineError('cliamp returned invalid JSON for ' + context, 'BAD_JSON', trimmed.slice(0, 500));
  }
}

function looksLikeMissingRemote(message) {
  const m = String(message || '').toLowerCase();
  return m.includes("no help topic for 'remote'") ||
    m.includes('unknown command') ||
    m.includes('command not found');
}

function looksLikeNotRunning(message) {
  const m = String(message || '').toLowerCase();
  return m.includes('not running') ||
    m.includes('no socket') ||
    m.includes('connection refused') ||
    m.includes('econnrefused') ||
    m.includes('cannot find the file specified') ||
    m.includes('connectex');
}

class CliampEngine {
  constructor(options) {
    const opts = options || {};
    this.bin = opts.bin || 'cliamp';
    this.noSpawn = !!opts.noSpawn;
    this.source = opts.source || '';
    this.ownedChild = null;
    this.eventChild = null;
    this.eventRl = null;
    this.eventRestart = null;
    this.eventBackoff = 500;
    this.closed = false;
    this.mode = 'unknown';
    this.version = '';
    this.capabilities = new Set();
    this.live = false;
    this.lastError = '';
    this.onState = null;
    this.onJob = null;
    this.onStatus = null;
  }

  run(args, timeout) {
    return new Promise((resolve, reject) => {
      execFile(this.bin, args, {
        windowsHide: true,
        timeout: timeout || DEFAULT_TIMEOUT,
        maxBuffer: 32 * 1024 * 1024,
        encoding: 'utf8'
      }, (err, stdout, stderr) => {
        if (err) {
          if (err.code === 'ENOENT') {
            reject(new EngineError(
              'cliamp was not found on PATH. Install cliamp v2.x and try again.',
              'CLIAMP_NOT_FOUND'
            ));
            return;
          }
          const detail = String(stderr || stdout || err.message || '').trim();
          reject(new EngineError(detail || 'cliamp command failed', 'CLIAMP_FAILED', detail));
          return;
        }
        resolve(String(stdout || ''));
      });
    });
  }

  async versionInfo() {
    const out = await this.run(['--version'], 5000);
    const match = out.match(/v?(\d+)\.(\d+)\.(\d+)/);
    if (!match) return { raw: out.trim(), major: 0, minor: 0, patch: 0, version: out.trim() };
    return {
      raw: out.trim(),
      major: Number(match[1]),
      minor: Number(match[2]),
      patch: Number(match[3]),
      version: 'v' + match[1] + '.' + match[2] + '.' + match[3]
    };
  }

  async probe() {
    let info;
    try {
      info = await this.versionInfo();
    } catch (err) {
      throw err;
    }
    this.version = info.version;
    if (info.major < 2) {
      throw new EngineError(
        'cliamp ' + info.version + ' is too old. music-player web needs cliamp v2.x. Run: cliamp upgrade',
        'CLIAMP_TOO_OLD',
        info.raw
      );
    }

    try {
      await this.rawState();
      this.mode = 'attached';
    } catch (err) {
      if (looksLikeMissingRemote(err.message + ' ' + err.detail)) {
        throw new EngineError(
          'cliamp is too old for the v2 IPC API. Run: cliamp upgrade',
          'CLIAMP_TOO_OLD',
          err.message
        );
      }
      if (!looksLikeNotRunning(err.message + ' ' + err.detail)) throw err;
      if (this.noSpawn) {
        throw new EngineError(
          'cliamp is not running and --no-spawn was given. Start cliamp first, or drop --no-spawn.',
          'CLIAMP_NOT_RUNNING',
          err.message
        );
      }
      await this.spawnDaemon();
      this.mode = 'spawned';
    }

    this.live = true;
    await this.loadCapabilities();
    return this.status();
  }

  async loadCapabilities() {
    try {
      const out = await this.run(['remote', 'capabilities'], 8000);
      const parsed = parseJson(out, 'capabilities');
      const list = Array.isArray(parsed.result) ? parsed.result : (parsed.operations || []);
      this.capabilities = new Set(list.map(item => item && item.name).filter(Boolean));
    } catch (err) {
      this.capabilities = new Set();
    }
  }

  spawnDaemon() {
    return new Promise((resolve, reject) => {
      const args = ['--daemon', '--no-auto-play'];
      if (this.source) args.push(this.source);
      let stderr = '';
      let child;
      try {
        child = spawn(this.bin, args, {
          windowsHide: true,
          stdio: ['ignore', 'ignore', 'pipe']
        });
      } catch (err) {
        reject(new EngineError('could not start cliamp: ' + err.message, 'SPAWN_FAILED'));
        return;
      }
      this.ownedChild = child;
      child.stderr.on('data', chunk => {
        stderr = (stderr + chunk.toString()).slice(-4000);
      });
      child.on('error', err => {
        if (err.code === 'ENOENT') {
          reject(new EngineError('cliamp was not found on PATH.', 'CLIAMP_NOT_FOUND'));
        } else {
          reject(new EngineError('could not start cliamp: ' + err.message, 'SPAWN_FAILED'));
        }
      });
      child.on('exit', code => {
        if (this.ownedChild === child) this.ownedChild = null;
        if (!this.live && code !== 0) {
          this.lastError = stderr.trim();
        }
      });

      const started = Date.now();
      const poll = async () => {
        if (this.closed) return reject(new EngineError('server is shutting down', 'CLOSED'));
        try {
          await this.rawState();
          resolve();
        } catch (err) {
          if (Date.now() - started > 12000) {
            reject(new EngineError(
              'cliamp did not become ready. ' + (stderr.trim() || err.message),
              'SPAWN_TIMEOUT'
            ));
            return;
          }
          setTimeout(poll, 300);
        }
      };
      setTimeout(poll, 400);
    });
  }

  async rawState() {
    const out = await this.run(['remote', 'state']);
    const parsed = parseJson(out, 'state');
    if (parsed.ok === false) {
      throw new EngineError(parsed.error || 'cliamp could not read state', 'STATE_FAILED');
    }
    if (!parsed.snapshot) {
      throw new EngineError('cliamp state response has no snapshot', 'STATE_FAILED');
    }
    return parsed.snapshot;
  }

  async state() {
    try {
      const snapshot = await this.rawState();
      this.live = true;
      return snapshot;
    } catch (err) {
      if (looksLikeNotRunning(err.message + ' ' + err.detail)) {
        this.live = false;
        if (!this.noSpawn && !this.closed) {
          try {
            await this.spawnDaemon();
            const snapshot = await this.rawState();
            this.live = true;
            return snapshot;
          } catch (retryErr) {
            throw retryErr;
          }
        }
        throw new EngineError(
          'cliamp is not running. Start it, then retry.',
          'CLIAMP_NOT_RUNNING',
          err.message
        );
      }
      throw err;
    }
  }

  async callOperation(operation, params) {
    const args = ['remote', 'call', operation, '--params', JSON.stringify(params || {}), '--wait'];
    const out = await this.run(args, 20000);
    const parsed = parseJson(out, operation);
    if (parsed.ok === false) {
      throw new EngineError(parsed.error || 'cliamp rejected the request', 'OPERATION_FAILED');
    }
    const job = parsed.job || {};
    if (job.state && job.state !== 'succeeded') {
      const detail = job.error || job.message || job.state;
      throw new EngineError(operation + ' failed: ' + detail, 'OPERATION_FAILED');
    }
    const result = job.result || parsed.result || {};
    if (result && result.ok === false) {
      throw new EngineError(result.error || operation + ' failed', 'OPERATION_FAILED');
    }
    return { result, snapshot: job.snapshot || parsed.snapshot || null };
  }

  async listQueue() {
    const tracks = [];
    let total = 0;
    let index = 0;
    let offset = 0;
    let truncated = false;

    while (offset < MAX_QUEUE_TRACKS) {
      const { result } = await this.callOperation('queue.list', {
        offset,
        limit: QUEUE_PAGE_SIZE
      });
      const page = result || {};
      total = Number(page.total) || tracks.length;
      if (Number.isInteger(page.index)) index = page.index;
      const pageTracks = Array.isArray(page.tracks) ? page.tracks : [];
      for (let i = 0; i < pageTracks.length; i++) {
        const track = pageTracks[i];
        tracks.push({
          title: track.title,
          artist: track.artist,
          album: track.album,
          path: track.path,
          index: Number.isInteger(track.index) ? track.index : offset + i
        });
        if (tracks.length >= MAX_QUEUE_TRACKS) {
          truncated = true;
          break;
        }
      }
      if (truncated || pageTracks.length === 0 || tracks.length >= total) break;
      offset += pageTracks.length;
    }

    return { tracks, total, index, truncated };
  }

  // Playlist edits go through cliamp's own TOML files; run them one at a time.
  serialPlaylist(task) {
    const next = (this.playlistChain || Promise.resolve()).then(task, task);
    this.playlistChain = next.catch(() => {});
    return next;
  }

  requirePlaylistName(name) {
    const value = validPlaylistName(name);
    if (!value) {
      throw new EngineError('playlist names must be 1-80 characters without / \\ : * ? " < > |', 'BAD_REQUEST');
    }
    return value;
  }

  requireEditable(name) {
    const value = this.requirePlaylistName(name);
    if (isReadonlyPlaylist(value)) {
      throw new EngineError('"' + value + '" is managed by cliamp and cannot be edited here', 'BAD_REQUEST');
    }
    return value;
  }

  isReadonlyPlaylist(name) {
    return isReadonlyPlaylist(name);
  }

  async listPlaylists() {
    const out = await this.run(['playlist', 'list'], 10000);
    return parsePlaylistList(out);
  }

  async showPlaylist(name) {
    const value = this.requirePlaylistName(name);
    let out;
    try {
      out = await this.run(['playlist', 'show', '--json', value], 10000);
    } catch (err) {
      if (/not found|cannot find/i.test(err.message)) {
        throw new EngineError('playlist "' + value + '" not found', 'NOT_FOUND');
      }
      throw err;
    }
    if (/^\s*playlist ".*" not found/i.test(out)) {
      throw new EngineError('playlist "' + value + '" not found', 'NOT_FOUND');
    }
    const parsed = parseJson(out, 'playlist show');
    const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.tracks) ? parsed.tracks : []);
    return list.map((track, index) => ({
      title: track && track.title,
      artist: track && track.artist,
      album: track && track.album,
      path: track && track.path,
      index
    }));
  }

  createPlaylist(name, paths) {
    const value = this.requireEditable(name);
    const files = Array.isArray(paths) ? paths : [];
    return this.serialPlaylist(async () => {
      const chunks = chunkPaths(files);
      await this.run(['playlist', 'create', value].concat(chunks[0] || []), 30000);
      for (let i = 1; i < chunks.length; i++) {
        await this.run(['playlist', 'add', value].concat(chunks[i]), 30000);
      }
      return { name: value };
    });
  }

  addToPlaylist(name, paths) {
    const value = this.requireEditable(name);
    const files = Array.isArray(paths) ? paths : [];
    if (!files.length) throw new EngineError('no tracks to add', 'BAD_REQUEST');
    return this.serialPlaylist(async () => {
      let added = 0;
      for (const chunk of chunkPaths(files)) {
        const out = await this.run(['playlist', 'add', value].concat(chunk), 30000);
        const match = out.match(/Added (\d+)/i);
        added += match ? Number(match[1]) : chunk.length;
      }
      return { name: value, added, skipped: files.length - added };
    });
  }

  removeFromPlaylist(name, index) {
    const value = this.requireEditable(name);
    const idx = Number(index);
    if (!Number.isInteger(idx) || idx < 0) {
      throw new EngineError('remove needs a non-negative track index', 'BAD_REQUEST');
    }
    return this.serialPlaylist(() =>
      this.run(['playlist', 'remove', '--index', String(idx + 1), value], 10000)
        .then(() => ({ name: value })));
  }

  deletePlaylist(name) {
    const value = this.requireEditable(name);
    return this.serialPlaylist(() =>
      this.run(['playlist', 'delete', value], 10000).then(() => ({ name: value })));
  }

  async loadPlaylist(name) {
    const value = this.requirePlaylistName(name);
    await this.run(['load', value], 20000);
    return { name: value };
  }

  async control(action, payload) {
    const p = payload || {};
    let operation;
    let params = {};

    switch (action) {
      case 'toggle': operation = 'toggle'; break;
      case 'play': operation = 'play'; break;
      case 'pause': operation = 'pause'; break;
      case 'next': operation = 'next'; break;
      case 'previous': operation = 'prev'; break;
      case 'stop': operation = 'stop'; break;
      case 'seek': {
        operation = 'seek.absolute';
        const value = Number(p.value == null ? p.position : p.value);
        if (!isFinite(value) || value < 0) {
          throw new EngineError('seek needs a non-negative position in seconds', 'BAD_REQUEST');
        }
        params = { value };
        break;
      }
      case 'volume': {
        operation = 'volume';
        const value = Number(p.value);
        if (!isFinite(value)) throw new EngineError('volume needs a dB value', 'BAD_REQUEST');
        params = { value: Math.max(-50, Math.min(6, value)) };
        break;
      }
      case 'shuffle': {
        operation = 'shuffle';
        const on = typeof p.value === 'boolean' ? p.value : String(p.value) === 'on';
        params = { name: on ? 'on' : 'off' };
        break;
      }
      case 'repeat': {
        operation = 'repeat';
        const name = String(p.name || p.value || 'off').toLowerCase();
        if (!['off', 'all', 'one'].includes(name)) {
          throw new EngineError('repeat must be off, all, or one', 'BAD_REQUEST');
        }
        params = { name };
        break;
      }
      case 'playIndex': {
        operation = 'queue.play';
        const idx = Number(p.index);
        if (!Number.isInteger(idx) || idx < 0) {
          throw new EngineError('playIndex needs a non-negative queue index', 'BAD_REQUEST');
        }
        params = { index: idx };
        if (Number.isInteger(p.ifRevision)) params.if_revision = p.ifRevision;
        break;
      }
      default:
        throw new EngineError('unknown playback action "' + action + '"', 'BAD_REQUEST');
    }

    return this.callOperation(operation, params);
  }

  subscribe(handlers) {
    this.onState = handlers.onState || null;
    this.onJob = handlers.onJob || null;
    this.onStatus = handlers.onStatus || null;
    this.startEvents();
  }

  setStatus(connection, error) {
    if (this.onStatus) {
      this.onStatus({
        connection,
        mode: this.mode,
        version: this.version,
        error: error || ''
      });
    }
  }

  startEvents() {
    if (this.closed) return;
    this.stopEvents();
    const args = ['remote', 'events', 'runtime.state', 'runtime.playback',
      'runtime.playlist', 'runtime.settings', 'runtime.job'];
    let child;
    try {
      child = spawn(this.bin, args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      });
    } catch (err) {
      this.scheduleRestart(err.message);
      return;
    }
    this.eventChild = child;
    this.setStatus('connecting');

    const rl = readline.createInterface({ input: child.stdout });
    this.eventRl = rl;

    rl.on('line', line => {
      if (!line.trim()) return;
      let event;
      try {
        event = JSON.parse(line);
      } catch (err) {
        return;
      }
      this.eventBackoff = 500;
      this.live = true;
      this.setStatus('live');
      if ((event.event === 'runtime.state' || event.event === 'runtime.playback' ||
        event.event === 'runtime.playlist' || event.event === 'runtime.settings') &&
        this.onState && event.data && event.data.track) {
        this.onState(event.data, event);
      } else if (event.event === 'runtime.job' && this.onJob) {
        this.onJob(event.data, event);
      }
    });

    child.stderr.on('data', () => {});
    child.on('error', err => {
      if (this.eventChild !== child) return;
      this.live = false;
      this.setStatus('reconnecting', err.message);
      this.scheduleRestart();
    });
    child.on('exit', () => {
      if (this.closed || this.eventChild !== child) return;
      this.live = false;
      this.setStatus('reconnecting');
      this.scheduleRestart();
    });
  }

  scheduleRestart(error) {
    if (this.closed || this.eventRestart) return;
    const delay = this.eventBackoff;
    this.eventBackoff = Math.min(5000, Math.round(this.eventBackoff * 1.7));
    this.eventRestart = setTimeout(async () => {
      this.eventRestart = null;
      if (this.closed) return;
      try {
        await this.state();
      } catch (err) {
        this.setStatus('offline', error || err.message);
        this.scheduleRestart();
        return;
      }
      this.startEvents();
    }, delay);
  }

  stopEvents() {
    if (this.eventRl) {
      try { this.eventRl.close(); } catch (err) {}
      this.eventRl = null;
    }
    if (this.eventChild) {
      const child = this.eventChild;
      this.eventChild = null;
      try { child.kill(); } catch (err) {}
    }
  }

  status() {
    return {
      available: true,
      mode: this.mode,
      version: this.version,
      live: this.live,
      source: this.source || null,
      socket: process.platform === 'win32'
        ? (process.env.APPDATA ? process.env.APPDATA + '\\cliamp\\cliamp.sock' : null)
        : null
    };
  }

  close() {
    this.closed = true;
    if (this.eventRestart) {
      clearTimeout(this.eventRestart);
      this.eventRestart = null;
    }
    this.stopEvents();
    if (this.ownedChild) {
      const child = this.ownedChild;
      this.ownedChild = null;
      try { child.kill(); } catch (err) {}
    }
  }
}

module.exports = {
  CliampEngine,
  EngineError,
  looksLikeMissingRemote,
  looksLikeNotRunning,
  parseJson,
  parsePlaylistList,
  validPlaylistName,
  isReadonlyPlaylist,
  chunkPaths
};
