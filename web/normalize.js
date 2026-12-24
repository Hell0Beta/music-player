'use strict';

const crypto = require('crypto');
const path = require('path');

// The same file must always map to the same track id (and stored cover), however
// its Windows path is spelled.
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
  const id = p ? trackId(p) : null;
  return {
    id,
    title: (track && (track.title || track.name)) || fileName(p) || 'Untitled',
    artist: (track && track.artist) || '',
    album: (track && track.album) || '',
    index: Number.isInteger(track && track.index) ? track.index : 0,
    added: Number(opts.added) || 0,
    cover: coverUrl(id),
    audio: audioUrl(id, p)
  };
}

module.exports = {
  canonicalPath,
  trackId,
  normalizeTrack
};
