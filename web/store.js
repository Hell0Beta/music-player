'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { validateUpload, sniffImage } = require('./images');

const COVER_ID = /^[a-f0-9]{24}$/;
const MAX_COVERS = 800;

function defaultSettings() {
  return {
    palette: 0,
    shade: 0.72,
    vinylStyle: 'art',
    background: null,
    fallbackCover: null,
    covers: {},
    source: ''
  };
}

function configDir(explicit) {
  if (explicit) return path.resolve(explicit);
  if (process.env.MUSIC_PLAYER_CONFIG_DIR) {
    return path.resolve(process.env.MUSIC_PLAYER_CONFIG_DIR);
  }
  if (process.platform === 'win32' && process.env.APPDATA) {
    return path.join(process.env.APPDATA, 'music-player', 'web');
  }
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  return path.join(base, 'music-player', 'web');
}

function randomName(prefix, ext) {
  return prefix + '-' + Date.now().toString(36) + '-' +
    crypto.randomBytes(5).toString('hex') + '.' + ext;
}

function assetVersion(file) {
  return crypto.createHash('sha1').update(String(file)).digest('hex').slice(0, 10);
}

function validFilename(name) {
  return typeof name === 'string' && name &&
    name === path.basename(name) &&
    !name.startsWith('.') &&
    /^[a-zA-Z0-9._-]+$/.test(name);
}

class AppStore {
  constructor(options) {
    const opts = options || {};
    this.dir = configDir(opts.configDir);
    this.assetsDir = path.join(this.dir, 'assets');
    this.artCacheDir = path.join(this.dir, 'art-cache');
    this.settingsPath = path.join(this.dir, 'settings.json');
    this.tokenPath = path.join(this.dir, 'token');
    fs.mkdirSync(this.assetsDir, { recursive: true });
    fs.mkdirSync(this.artCacheDir, { recursive: true });
    this.settings = this.load();
  }

  authToken() {
    try {
      const token = fs.readFileSync(this.tokenPath, 'utf8').trim();
      if (/^[a-f0-9]{64}$/.test(token)) return token;
    } catch (err) {}
    const token = crypto.randomBytes(32).toString('hex');
    const tmp = this.tokenPath + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, token + '\n', { mode: 0o600 });
    fs.renameSync(tmp, this.tokenPath);
    return token;
  }

  load() {
    const defaults = defaultSettings();
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(this.settingsPath, 'utf8'));
    } catch (err) {
      return defaults;
    }
    const out = defaults;
    if (Number.isInteger(raw.palette) && raw.palette >= 0 && raw.palette <= 3) {
      out.palette = raw.palette;
    }
    if (typeof raw.shade === 'number' && isFinite(raw.shade) && raw.shade >= 0 && raw.shade <= 1) {
      out.shade = raw.shade;
    }
    if (raw.vinylStyle === 'art' || raw.vinylStyle === 'label') {
      out.vinylStyle = raw.vinylStyle;
    }
    if (typeof raw.source === 'string') out.source = raw.source;
    if (validFilename(raw.background) && this.assetExists(raw.background)) {
      out.background = raw.background;
    }
    if (validFilename(raw.fallbackCover) && this.assetExists(raw.fallbackCover)) {
      out.fallbackCover = raw.fallbackCover;
    }
    if (raw.covers && typeof raw.covers === 'object') {
      for (const id of Object.keys(raw.covers)) {
        const file = raw.covers[id];
        if (COVER_ID.test(id) && validFilename(file) && this.assetExists(file)) {
          out.covers[id] = file;
        }
      }
    }
    return out;
  }

  assetExists(file) {
    try {
      return fs.statSync(path.join(this.assetsDir, file)).isFile();
    } catch (err) {
      return false;
    }
  }

  save() {
    const tmp = this.settingsPath + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.settings, null, 2));
    fs.renameSync(tmp, this.settingsPath);
  }

  setSettings(patch) {
    const p = patch || {};
    let changed = false;
    if (p.palette !== undefined) {
      const palette = Number(p.palette);
      if (!Number.isInteger(palette) || palette < 0 || palette > 3) {
        throw new Error('palette must be an integer between 0 and 3');
      }
      this.settings.palette = palette;
      changed = true;
    }
    if (p.shade !== undefined) {
      const shade = Number(p.shade);
      if (!isFinite(shade) || shade < 0 || shade > 1) {
        throw new Error('shade must be a number between 0 and 1');
      }
      this.settings.shade = shade;
      changed = true;
    }
    if (p.vinylStyle !== undefined) {
      if (p.vinylStyle !== 'art' && p.vinylStyle !== 'label') {
        throw new Error('vinylStyle must be art or label');
      }
      this.settings.vinylStyle = p.vinylStyle;
      changed = true;
    }
    if (changed) this.save();
    return this.settings;
  }

  // The music folder to reopen when none is given.
  setSource(source) {
    if (this.settings.source === source) return;
    this.settings.source = source;
    this.save();
  }

  writeAsset(prefix, buffer, ext) {
    const name = randomName(prefix, ext);
    fs.writeFileSync(path.join(this.assetsDir, name), buffer);
    return name;
  }

  removeAsset(file) {
    if (!validFilename(file)) return;
    try { fs.unlinkSync(path.join(this.assetsDir, file)); } catch (err) {}
  }

  setBackground(buffer) {
    const check = validateUpload(buffer);
    if (!check.ok) throw new Error(check.error);
    const old = this.settings.background;
    this.settings.background = this.writeAsset('background', buffer, check.ext);
    this.save();
    if (old) this.removeAsset(old);
    return this.publicSettings();
  }

  clearBackground() {
    const old = this.settings.background;
    this.settings.background = null;
    this.save();
    if (old) this.removeAsset(old);
    return this.publicSettings();
  }

  setCover(id, buffer) {
    if (!COVER_ID.test(String(id || ''))) throw new Error('invalid track id');
    const check = validateUpload(buffer);
    if (!check.ok) throw new Error(check.error);
    const old = this.settings.covers[id];
    this.settings.covers[id] = this.writeAsset('cover', buffer, check.ext);
    const keys = Object.keys(this.settings.covers);
    if (keys.length > MAX_COVERS) {
      for (const key of keys.slice(0, keys.length - MAX_COVERS)) {
        const file = this.settings.covers[key];
        delete this.settings.covers[key];
        this.removeAsset(file);
      }
    }
    this.save();
    if (old) this.removeAsset(old);
    return this.publicSettings();
  }

  clearCover(id) {
    const old = this.settings.covers[id];
    if (!old) return this.publicSettings();
    delete this.settings.covers[id];
    this.save();
    this.removeAsset(old);
    return this.publicSettings();
  }

  setFallbackCover(buffer) {
    const check = validateUpload(buffer);
    if (!check.ok) throw new Error(check.error);
    const old = this.settings.fallbackCover;
    this.settings.fallbackCover = this.writeAsset('cover-fallback', buffer, check.ext);
    this.save();
    if (old) this.removeAsset(old);
    return this.publicSettings();
  }

  clearFallbackCover() {
    const old = this.settings.fallbackCover;
    if (!old) return this.publicSettings();
    this.settings.fallbackCover = null;
    this.save();
    this.removeAsset(old);
    return this.publicSettings();
  }

  hasCover(id) {
    return !!(id && this.settings.covers[id]);
  }

  coverFile(id) {
    return id && this.settings.covers[id]
      ? path.join(this.assetsDir, this.settings.covers[id])
      : null;
  }

  backgroundFile() {
    return this.settings.background
      ? path.join(this.assetsDir, this.settings.background)
      : null;
  }

  fallbackCoverFile() {
    return this.settings.fallbackCover
      ? path.join(this.assetsDir, this.settings.fallbackCover)
      : null;
  }

  readAsset(file) {
    if (!file) return null;
    try {
      const buffer = fs.readFileSync(file);
      const info = sniffImage(buffer);
      if (!info) return null;
      return { buffer, mime: info.mime };
    } catch (err) {
      return null;
    }
  }

  publicSettings() {
    const backgroundUrl = this.settings.background
      ? '/api/appearance/background?v=' + assetVersion(this.settings.background)
      : null;
    const fallbackUrl = this.settings.fallbackCover
      ? '/api/appearance/cover?fallback=1&v=' + assetVersion(this.settings.fallbackCover)
      : null;
    const covers = {};
    for (const id of Object.keys(this.settings.covers)) {
      covers[id] = '/api/appearance/cover?id=' + encodeURIComponent(id) +
        '&v=' + assetVersion(this.settings.covers[id]);
    }
    return {
      palette: this.settings.palette,
      shade: this.settings.shade,
      vinylStyle: this.settings.vinylStyle,
      background: backgroundUrl,
      fallbackCover: fallbackUrl,
      covers
    };
  }

  applyFlags(flags) {
    const f = flags || {};
    if (f.palette !== undefined) this.settings.palette = f.palette;
    if (f.shade !== undefined) this.settings.shade = f.shade;
    if (f.img) {
      const buf = fs.readFileSync(path.resolve(f.img));
      this.setBackground(buf);
    }
    if (f.cover) {
      const buf = fs.readFileSync(path.resolve(f.cover));
      this.setFallbackCover(buf);
    }
    this.save();
    return this.publicSettings();
  }
}

module.exports = {
  AppStore,
  configDir,
  defaultSettings,
  assetVersion
};
