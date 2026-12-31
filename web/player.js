'use strict';

const { shuffleModes } = require('./playback');

const REPEATS = ['off', 'all', 'one'];
const SORTS = ['queue', 'title', 'artist', 'added'];

function number(value, min, max) {
  const n = Number(value);
  if (!isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function badRequest(message) {
  const err = new Error(message);
  err.status = 400;
  return err;
}

// Turns a remote's request into a clean command, or throws.
function parseCommand(body) {
  const action = String((body && body.action) || '');
  switch (action) {
    case 'play':
    case 'pause':
    case 'toggle':
    case 'next':
    case 'previous':
      return { action };
    case 'seek':
    case 'volume': {
      const value = body.value === null || body.value === '' ? NaN : Number(body.value);
      if (!isFinite(value)) throw badRequest(action + ' needs a number');
      return { action, value: action === 'volume' ? Math.round(number(value, 0, 100)) : Math.max(0, value) };
    }
    case 'shuffle':
      if (typeof body.value !== 'boolean') throw badRequest('shuffle must be true or false');
      return { action, value: body.value };
    case 'shuffleMode':
      if (!shuffleModes.includes(body.value)) throw badRequest('invalid shuffle mode');
      return { action, value: body.value };
    case 'repeat':
      if (!REPEATS.includes(body.value)) throw badRequest('repeat must be off, all, or one');
      return { action, value: body.value };
    case 'playTrack':
      if (typeof body.id !== 'string' || !/^[a-f0-9]{24}$/.test(body.id)) throw badRequest('invalid track id');
      return {
        action,
        id: body.id,
        source: typeof body.source === 'string' ? body.source : '',
        sort: SORTS.includes(body.sort) ? body.sort : 'queue',
        dir: body.dir === 'desc' ? 'desc' : 'asc'
      };
    default:
      throw badRequest('unknown playback action "' + action + '"');
  }
}

// Audio plays in a browser tab on the PC. This links that tab to phone
// remotes: it keeps the tab's latest report and passes commands to it. With
// several tabs open, the one that started playing last is in charge.
class PlayerLink {
  constructor(options) {
    this.findTrack = options.findTrack;
    this.send = options.send;
    this.tabs = new Map();
    this.active = '';
    this.report = null;
    this.reportedAt = 0;
  }

  get open() {
    return !!this.active;
  }

  connect(id, client) {
    this.tabs.set(id, client);
    if (!this.active) this.active = id;
  }

  // Returns true when the tab in charge went away.
  disconnect(id, client) {
    if (this.tabs.get(id) !== client) return false;
    this.tabs.delete(id);
    if (this.active !== id) return false;
    this.report = null;
    this.active = Array.from(this.tabs.keys()).pop() || '';
    if (this.active) this.command({ action: 'report' });
    return true;
  }

  // Returns true when the report changed what remotes should see.
  update(body) {
    const id = String((body && body.player) || '');
    if (!this.tabs.has(id)) return false;
    if (id !== this.active) {
      if (body.state !== 'playing') return false;
      this.command({ action: 'pause' });
      this.active = id;
    }
    this.report = {
      state: body.state === 'playing' || body.state === 'paused' ? body.state : 'stopped',
      track: this.findTrack(String(body.track || '')),
      position: number(body.position, 0, Infinity),
      duration: number(body.duration, 0, Infinity),
      volumePercent: Math.round(number(body.volume, 0, 100)),
      shuffle: body.shuffle === true,
      shuffleMode: shuffleModes.includes(body.shuffleMode) ? body.shuffleMode : 'classic',
      journeyPhase: body.shuffleMode === 'journey' && ['Opening', 'Build', 'Peak', 'Cooldown'].includes(body.journeyPhase)
        ? body.journeyPhase : '',
      shuffleUnlabeled: Number.isInteger(body.shuffleUnlabeled)
        ? number(body.shuffleUnlabeled, 0, 1e6)
        : null,
      repeat: REPEATS.includes(body.repeat) ? body.repeat : 'off',
      index: Math.trunc(number(body.index, 0, 1e6)),
      total: Math.trunc(number(body.total, 0, 1e6)),
      blocked: body.blocked === true
    };
    this.reportedAt = Date.now();
    return true;
  }

  command(command) {
    const client = this.tabs.get(this.active);
    if (!client) {
      const err = new Error('Open music-player in a browser on the PC first.');
      err.status = 409;
      throw err;
    }
    this.send(client, 'command', command);
  }

  state() {
    const r = this.report;
    if (!r || !r.track) {
      return {
        state: 'stopped', track: null, position: 0, duration: 0, seekable: false,
        volumePercent: r ? r.volumePercent : 100, shuffle: r ? r.shuffle : false,
        shuffleMode: r ? r.shuffleMode : 'classic',
        shuffleUnlabeled: r ? r.shuffleUnlabeled : null, repeat: 'off',
        index: 0, total: 0, blocked: false
      };
    }
    let position = r.position;
    if (r.state === 'playing') position += (Date.now() - this.reportedAt) / 1000;
    if (r.duration) position = Math.min(position, r.duration);
    return Object.assign({}, r, { position, seekable: r.duration > 0 });
  }
}

module.exports = { PlayerLink, parseCommand };
