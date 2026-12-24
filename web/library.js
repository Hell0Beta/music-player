'use strict';

const fs = require('fs');
const path = require('path');
const { canonicalPath, trackId, normalizeTrack } = require('./normalize');
const { readTags, tagsFromName } = require('./tags');

const MAX_TRACKS = 20000;
const IO_CONCURRENCY = 16;
const RESCAN_DELAY = 1500;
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

class LibraryError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'LibraryError';
    this.status = status || 400;
  }
}

function isAudio(file) {
  return Object.prototype.hasOwnProperty.call(AUDIO_TYPES, path.extname(file).toLowerCase());
}

function validPlaylistName(name) {
  const value = String(name || '').trim();
  if (!value || value.length > 80 || /[\\/:*?"<>|\u0000-\u001f]/.test(value) || /^[.-]/.test(value)) {
    throw new LibraryError('playlist names must be 1-80 characters without / \\ : * ? " < > |');
  }
  return value;
}

async function eachLimit(items, limit, task) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await task(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

function readJsonFile(file, fallback) {
  try {
    const value = JSON.parse(fs.readFileSync(file, 'utf8'));
    return value && typeof value === 'object' ? value : fallback;
  } catch (err) {
    return fallback;
  }
}

function writeJsonFile(file, value) {
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}

// A folder of audio files plus the saved playlists. Songs are listed first,
// named after their files; tags fill in afterwards and are cached on disk, so
// a restart only reads files that are new or changed.
class Library {
  constructor(options) {
    this.source = options.source;
    this.cachePath = path.join(options.dir, 'library-cache.json');
    this.playlistsPath = path.join(options.dir, 'playlists.json');
    this.onChange = null;
    // Starts from the clock so a revision is never reused after a restart.
    this.revision = Date.now();
    this.order = [];
    this.tracks = [];
    this.truncated = false;
    this.files = new Map();
    this.byId = new Map();
    this.tags = new Map(Object.entries(readJsonFile(this.cachePath, {})));
    this.playlists = new Map();
    for (const [name, paths] of Object.entries(this.readPlaylists())) {
      if (Array.isArray(paths)) {
        this.playlists.set(name, paths.filter(p => typeof p === 'string').map(canonicalPath));
      }
    }
    for (const paths of this.playlists.values()) for (const file of paths) this.remember(file);
    this.watcher = null;
    this.rescanTimer = null;
    this.scanning = null;
    this.tagsReady = Promise.resolve();
    this.closed = false;
  }

  // An unreadable playlist file must stop startup: carrying on with an empty
  // list would overwrite it at the next edit.
  readPlaylists() {
    let raw;
    try {
      raw = fs.readFileSync(this.playlistsPath, 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') return {};
      throw err;
    }
    try {
      return JSON.parse(raw) || {};
    } catch (err) {
      throw new LibraryError('could not read ' + this.playlistsPath + ': ' + err.message);
    }
  }

  remember(file) {
    const id = trackId(file);
    this.byId.set(id, file);
    return id;
  }

  pathFor(id) {
    return this.byId.get(id) || null;
  }

  async listFiles() {
    const root = await fs.promises.stat(this.source);
    if (root.isFile()) {
      if (!isAudio(this.source)) throw new LibraryError('not a playable audio file: ' + this.source);
      return [canonicalPath(this.source)];
    }
    const files = [];
    const walk = async dir => {
      let entries;
      try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true });
      } catch (err) {
        return;
      }
      for (const entry of entries) {
        if (entry.name.startsWith('.') || entry.name === '$RECYCLE.BIN') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) await walk(full);
        // A .mp4 found by browsing is almost always a video, not a song.
        else if (entry.isFile() && isAudio(entry.name) && !/\.mp4$/i.test(entry.name)) {
          files.push(canonicalPath(full));
        }
      }
    };
    await walk(this.source);
    const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    return files.sort(collator.compare);
  }

  async statFiles(files) {
    await eachLimit(files, IO_CONCURRENCY, async file => {
      try {
        const stat = await fs.promises.stat(file);
        this.files.set(file, {
          size: stat.size,
          mtime: Math.round(stat.mtimeMs),
          added: Math.round(stat.birthtimeMs > 0 ? stat.birthtimeMs : stat.mtimeMs) || 0
        });
      } catch (err) {
        this.files.delete(file);
      }
    });
  }

  cachedTags(file) {
    const info = this.files.get(file);
    const entry = this.tags.get(file);
    return info && entry && entry.size === info.size && entry.mtime === info.mtime ? entry : null;
  }

  // Resolves once every song is listed; `tagsReady` resolves when tags are in.
  scan() {
    if (this.scanning) return this.scanning;
    this.scanning = this.scanOnce().finally(() => { this.scanning = null; });
    return this.scanning;
  }

  async scanOnce() {
    const all = await this.listFiles();
    this.truncated = all.length > MAX_TRACKS;
    const files = all.slice(0, MAX_TRACKS);
    await this.statFiles(files);
    this.order = files;
    this.rebuild();
    this.tagsReady = this.fillTags(files);
  }

  async fillTags(files) {
    const missing = files.filter(file => this.files.has(file) && !this.cachedTags(file));
    if (!missing.length) return;
    await eachLimit(missing, IO_CONCURRENCY, async file => {
      const info = this.files.get(file);
      if (this.closed || !info) return;
      const tags = await readTags(file, info.size);
      this.tags.set(file, Object.assign({ size: info.size, mtime: info.mtime }, tags));
    });
    if (this.closed) return;
    // Forget files that are in neither the folder nor a playlist.
    const keep = new Set(this.order);
    for (const paths of this.playlists.values()) for (const file of paths) keep.add(file);
    for (const file of this.tags.keys()) if (!keep.has(file)) this.tags.delete(file);
    try { writeJsonFile(this.cachePath, Object.fromEntries(this.tags)); } catch (err) {}
    this.rebuild();
  }

  toTrack(file, index) {
    const info = this.files.get(file);
    return normalizeTrack(Object.assign({ path: file, index }, this.cachedTags(file) || tagsFromName(file)),
      { added: info ? info.added : 0 });
  }

  rebuild() {
    const tracks = this.order.map((file, index) => {
      this.remember(file);
      return this.toTrack(file, index);
    });
    if (JSON.stringify(tracks) === JSON.stringify(this.tracks)) return;
    this.tracks = tracks;
    this.revision++;
    if (this.onChange) this.onChange();
  }

  queue() {
    return {
      total: this.tracks.length,
      revision: this.revision,
      truncated: this.truncated,
      tracks: this.tracks
    };
  }

  track(id) {
    const file = this.pathFor(id);
    return file ? this.toTrack(file, 0) : null;
  }

  watch() {
    const rescan = () => {
      clearTimeout(this.rescanTimer);
      this.rescanTimer = setTimeout(() => {
        if (!this.closed) this.scan().catch(() => {});
      }, RESCAN_DELAY);
    };
    try {
      this.watcher = fs.watch(this.source, { recursive: true }, (event, name) => {
        // Folders have no extension; ignore every other kind of file.
        if (!name || isAudio(String(name)) || !path.extname(String(name))) rescan();
      });
      this.watcher.on('error', () => this.watcher.close());
    } catch (err) {
      // No recursive watching here: new songs show up after a restart.
    }
  }

  playlistKey(name) {
    const value = validPlaylistName(name);
    for (const key of this.playlists.keys()) {
      if (key.toLowerCase() === value.toLowerCase()) return key;
    }
    throw new LibraryError('playlist "' + value + '" not found', 404);
  }

  savePlaylists() {
    writeJsonFile(this.playlistsPath, Object.fromEntries(this.playlists));
  }

  // Runs an edit and puts the old playlists back if they cannot be saved.
  editPlaylists(edit) {
    const before = new Map(this.playlists);
    const result = edit();
    try {
      this.savePlaylists();
    } catch (err) {
      this.playlists = before;
      throw err;
    }
    return result;
  }

  listPlaylists() {
    return Array.from(this.playlists, ([name, paths]) => ({ name, count: paths.length }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async showPlaylist(name) {
    const paths = this.playlists.get(this.playlistKey(name));
    const outside = paths.filter(file => !this.files.has(file));
    if (outside.length) {
      await this.statFiles(outside);
      await this.fillTags(outside);
    }
    return paths.map((file, index) => this.toTrack(file, index));
  }

  createPlaylist(name, paths) {
    const value = validPlaylistName(name);
    for (const key of this.playlists.keys()) {
      if (key.toLowerCase() === value.toLowerCase()) {
        throw new LibraryError('playlist "' + key + '" already exists', 409);
      }
    }
    return this.editPlaylists(() => {
      this.playlists.set(value, Array.from(new Set(paths)));
      return { name: value };
    });
  }

  addToPlaylist(name, paths) {
    const key = this.playlistKey(name);
    const current = this.playlists.get(key);
    const next = Array.from(new Set(current.concat(paths)));
    const added = next.length - current.length;
    if (added) this.editPlaylists(() => this.playlists.set(key, next));
    return { name: key, added, skipped: paths.length - added };
  }

  removeFromPlaylist(name, index) {
    const key = this.playlistKey(name);
    const current = this.playlists.get(key);
    if (!Number.isInteger(index) || index < 0 || index >= current.length) {
      throw new LibraryError('that song is no longer in the playlist', 404);
    }
    this.editPlaylists(() => this.playlists.set(key, current.filter((file, i) => i !== index)));
    return { name: key };
  }

  deletePlaylist(name) {
    const key = this.playlistKey(name);
    this.editPlaylists(() => this.playlists.delete(key));
    return { name: key };
  }

  close() {
    this.closed = true;
    clearTimeout(this.rescanTimer);
    if (this.watcher) this.watcher.close();
  }
}

module.exports = { Library, LibraryError, AUDIO_TYPES, isAudio };
