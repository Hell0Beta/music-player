'use strict';

const crypto = require('crypto');
const path = require('path');

const VOLUME_MIN = -50;
const VOLUME_MAX = 6;

// cliamp's playlist files store Windows paths with forward slashes while its
// queue uses backslashes; canonicalize so both map to the same track id
// (and to the same stored per-track cover).
function canonicalPath(filePath) {
  const value = String(filePath || '');
  if (process.platform === 'win32' && /^[a-zA-Z]:[\\/]/.test(value)) {
    return path.win32.normalize(value);
  }
  return value;
}

function trackId(filePath) {
  return crypto.createHash('sha256').update(canonicalPath(filePath)).digest('hex').slice(0, 24);
}

function normalizeRepeat(value) {
  const v = String(value || '').toLowerCase();
  if (v === 'all') return 'all';
  if (v === 'one') return 'one';
  return 'off';
}

function clamp(value, min, max) {
  const n = Number(value);
  if (!isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function dbToPercent(db) {
  return Math.round(((clamp(db, VOLUME_MIN, VOLUME_MAX) - VOLUME_MIN) /
    (VOLUME_MAX - VOLUME_MIN)) * 100);
}

function percentToDb(percent) {
  const p = clamp(percent, 0, 100);
  const raw = VOLUME_MIN + (p / 100) * (VOLUME_MAX - VOLUME_MIN);
  return Math.round(raw * 10) / 10;
}

function fileName(filePath) {
  const base = String(filePath || '').split(/[\\/]/).pop() || '';
  return base.replace(/\.[^.]+$/, '');
}

function coverUrl(id) {
  return id ? '/api/cover/' + encodeURIComponent(id) : null;
}

function audioUrl(id, filePath) {
  return id && path.isAbsolute(filePath) ? '/api/audio/' + encodeURIComponent(id) : null;
}

function normalizeTrack(track, options) {
  const opts = options || {};
  const p = track && typeof track.path === 'string' ? track.path : '';
  const id = p ? trackId(p) : (opts.id || null);
  return {
    id,
    title: (track && (track.title || track.name)) || fileName(p) || 'Untitled',
    artist: (track && track.artist) || '',
    album: (track && track.album) || '',
    index: Number.isInteger(track && track.index) ? track.index : (opts.index || 0),
    duration: Number(track && track.duration) || 0,
    added: Number(opts.added) || 0,
    cover: coverUrl(id),
    audio: audioUrl(id, p)
  };
}

function normalizeState(snapshot, options) {
  const s = snapshot || {};
  const opts = options || {};
  const track = s.track || {};
  const p = typeof track.path === 'string' ? track.path : '';
  const id = p ? trackId(p) : null;
  const volumeDb = s.volume == null ? 0 : Number(s.volume);
  const index = Number.isInteger(s.index) ? s.index : (Number.isInteger(track.index) ? track.index : 0);
  const duration = Number(s.duration) || 0;
  return {
    state: s.state === 'playing' || s.state === 'paused' ? s.state : 'stopped',
    track: {
      id,
      title: track.title || 'Nothing playing',
      artist: track.artist || '',
      album: track.album || '',
      duration,
      index,
      art: id ? coverUrl(id) : null,
      audio: audioUrl(id, p)
    },
    position: Number(s.position) || 0,
    duration,
    volumeDb,
    volumePercent: dbToPercent(volumeDb),
    shuffle: !!s.shuffle,
    repeat: normalizeRepeat(s.repeat),
    index,
    total: Number(s.total) || 0,
    playlistRevision: Number(s.playlist_revision) || 0,
    revision: Number(s.revision) || 0,
    seekable: !!s.seekable,
    connection: opts.connection || 'live'
  };
}

function normalizeQueuePage(result, offset) {
  const r = result || {};
  const tracks = Array.isArray(r.tracks) ? r.tracks : [];
  return {
    total: Number(r.total) || tracks.length,
    index: Number.isInteger(r.index) ? r.index : 0,
    tracks: tracks.map((track, i) => normalizeTrack(track, {
      index: Number.isInteger(track && track.index) ? track.index : offset + i
    }))
  };
}

function basename(filePath) {
  return path.basename(String(filePath || ''));
}

module.exports = {
  VOLUME_MIN,
  VOLUME_MAX,
  canonicalPath,
  trackId,
  normalizeRepeat,
  dbToPercent,
  percentToDb,
  coverUrl,
  audioUrl,
  normalizeTrack,
  normalizeState,
  normalizeQueuePage,
  basename
};
