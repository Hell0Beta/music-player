'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { MAX_ART_BYTES, sniffImage } = require('./images');

const MAX_METADATA_BYTES = 48 * 1024 * 1024;
const MAX_EXTRACT_CONCURRENCY = 2;
const FOLDER_NAMES = ['cover', 'folder', 'front', 'album', 'artwork', 'art', 'thumb'];
const IMAGE_EXTS = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];

function syncsafe(buf, offset, length) {
  let value = 0;
  for (let i = 0; i < length; i++) value = (value << 7) | (buf[offset + i] & 0x7f);
  return value;
}

function u32(buf, offset) {
  return buf.readUInt32BE(offset);
}

function findImage(buf, start, end) {
  const limit = Math.min(end == null ? buf.length : end, buf.length);
  for (let i = Math.max(0, start || 0); i < limit - 12; i++) {
    if (buf[i] === 0xff && buf[i + 1] === 0xd8 && buf[i + 2] === 0xff) {
      return { start: i, end: limit, mime: 'image/jpeg' };
    }
    if (buf[i] === 0x89 && buf[i + 1] === 0x50 && buf[i + 2] === 0x4e && buf[i + 3] === 0x47) {
      return { start: i, end: limit, mime: 'image/png' };
    }
    if (buf[i] === 0x47 && buf[i + 1] === 0x49 && buf[i + 2] === 0x46 && buf[i + 3] === 0x38) {
      return { start: i, end: limit, mime: 'image/gif' };
    }
    if (buf[i] === 0x52 && buf[i + 1] === 0x49 && buf[i + 2] === 0x46 && buf[i + 3] === 0x46 &&
      buf[i + 8] === 0x57 && buf[i + 9] === 0x45 && buf[i + 10] === 0x42 && buf[i + 11] === 0x50) {
      return { start: i, end: limit, mime: 'image/webp' };
    }
  }
  return null;
}

function sliceImage(buf, start, end) {
  const found = findImage(buf, start, end);
  if (!found) return null;
  return { buffer: buf.slice(found.start, found.end), mime: found.mime };
}

function parseId3(buf) {
  if (buf.length < 10 || buf.toString('latin1', 0, 3) !== 'ID3') return null;
  const major = buf[3];
  const flags = buf[5];
  const tagSize = syncsafe(buf, 6, 4);
  let pos = 10;
  const end = Math.min(buf.length, 10 + tagSize);

  if (flags & 0x40 && pos + 4 <= end) {
    if (major === 3) {
      const extSize = u32(buf, pos);
      pos += 4 + extSize;
    } else if (major === 4) {
      pos += syncsafe(buf, pos, 4);
    } else {
      pos += 4;
    }
  }

  while (pos < end) {
    if (major === 2) {
      if (pos + 6 > end) break;
      const id = buf.toString('latin1', pos, pos + 3);
      if (id === '\u0000\u0000\u0000') break;
      const size = (buf[pos + 3] << 16) | (buf[pos + 4] << 8) | buf[pos + 5];
      if (size <= 0 || pos + 6 + size > end) break;
      if (id === 'PIC') {
        const dataStart = pos + 6;
        const frame = buf.slice(dataStart, dataStart + size);
        const image = findImage(frame, 6);
        if (image) return { buffer: frame.slice(image.start, image.end), mime: image.mime };
      }
      pos += 6 + size;
      continue;
    }

    if (pos + 10 > end) break;
    const id = buf.toString('latin1', pos, pos + 4);
    if (id === '\u0000\u0000\u0000\u0000') break;
    const size = major === 4
      ? syncsafe(buf, pos + 4, 4)
      : u32(buf, pos + 4);
    if (size <= 0 || pos + 10 + size > end) break;
    if (id === 'APIC') {
      const frameStart = pos + 10;
      const frameEnd = frameStart + size;
      const image = sliceImage(buf, frameStart, frameEnd);
      if (image) return image;
    }
    pos += 10 + size;
  }
  return null;
}

function parseFlac(buf) {
  if (buf.length < 8 || buf.toString('latin1', 0, 4) !== 'fLaC') return null;
  let pos = 4;
  while (pos + 4 <= buf.length) {
    const header = buf[pos];
    const last = (header & 0x80) !== 0;
    const type = header & 0x7f;
    const size = (buf[pos + 1] << 16) | (buf[pos + 2] << 8) | buf[pos + 3];
    const start = pos + 4;
    const end = start + size;
    if (end > buf.length) break;
    if (type === 6 && size > 32) {
      const p = start;
      if (p + 8 > end) break;
      const mimeLen = u32(buf, p + 4);
      let q = p + 8 + mimeLen;
      if (q + 4 > end) break;
      const descLen = u32(buf, q);
      q += 4 + descLen;
      q += 16;
      if (q + 4 > end) break;
      const dataLen = u32(buf, q);
      q += 4;
      if (q + dataLen <= end) {
        const image = sliceImage(buf, q, q + dataLen);
        if (image) return image;
      }
    }
    if (last) break;
    pos = end;
  }
  return null;
}

function atomHeader(buf, pos, end) {
  if (pos + 8 > end) return null;
  let size = u32(buf, pos);
  const type = buf.toString('latin1', pos + 4, pos + 8);
  let header = 8;
  if (size === 1) {
    if (pos + 16 > end) return null;
    const high = u32(buf, pos + 8);
    const low = u32(buf, pos + 12);
    size = high * 4294967296 + low;
    header = 16;
  } else if (size === 0) {
    size = end - pos;
  }
  if (size < header) return null;
  return { size, type, header, start: pos, payload: pos + header, end: Math.min(end, pos + size) };
}

const MP4_CONTAINERS = new Set([
  'moov', 'trak', 'mdia', 'minf', 'stbl', 'udta', 'meta', 'ilst', 'edts', 'dinf'
]);

function parseMp4(buf) {
  function walk(start, end, depth) {
    if (depth > 12) return null;
    let pos = start;
    while (pos + 8 <= end) {
      const atom = atomHeader(buf, pos, end);
      if (!atom) return null;
      if (atom.type === 'covr') {
        let p = atom.payload;
        while (p + 8 <= atom.end) {
          const inner = atomHeader(buf, p, atom.end);
          if (!inner) break;
          if (inner.type === 'data' && inner.end - inner.payload > 8) {
            const img = sliceImage(buf, inner.payload + 8, inner.end);
            if (img) return img;
          }
          if (inner.size < inner.header) break;
          p += inner.size;
        }
        const img = sliceImage(buf, atom.payload, atom.end);
        if (img) return img;
      }
      if (MP4_CONTAINERS.has(atom.type) && atom.type !== 'ilst') {
        const childStart = atom.type === 'meta' ? atom.payload + 4 : atom.payload;
        const found = walk(childStart, atom.end, depth + 1);
        if (found) return found;
      } else if (atom.type === 'ilst') {
        const found = walk(atom.payload, atom.end, depth + 1);
        if (found) return found;
      }
      if (atom.size <= 0) break;
      pos += atom.size;
    }
    return null;
  }
  return walk(0, buf.length, 0);
}

function parseEmbedded(buf, ext) {
  const lower = String(ext || '').toLowerCase();
  if (lower === '.mp3' || buf.toString('latin1', 0, 3) === 'ID3') return parseId3(buf);
  if (lower === '.flac' || buf.toString('latin1', 0, 4) === 'fLaC') return parseFlac(buf);
  if (['.m4a', '.mp4', '.m4b', '.aac'].includes(lower) ||
    (buf.length > 12 && buf.toString('latin1', 4, 8) === 'ftyp')) {
    return parseMp4(buf);
  }
  return null;
}

function hashCacheKey(file, stat) {
  return crypto.createHash('sha256')
    .update(file + '|' + stat.size + '|' + stat.mtimeMs)
    .digest('hex');
}

class ArtResolver {
  constructor(options) {
    const opts = options || {};
    this.cacheDir = opts.cacheDir || '';
    this.mem = new Map();
    this.pending = new Map();
    this.folderCache = new Map();
    this.maxMem = 320;
    this.maxConcurrent = Math.max(1, Number(opts.maxConcurrent) || MAX_EXTRACT_CONCURRENCY);
    this.activeExtracts = 0;
    this.peakExtracts = 0;
    this.extractWaiters = [];
    if (this.cacheDir) {
      try { fs.mkdirSync(this.cacheDir, { recursive: true }); } catch (err) {}
    }
  }

  withExtractSlot(task) {
    return new Promise((resolve, reject) => {
      const run = () => {
        this.activeExtracts++;
        if (this.activeExtracts > this.peakExtracts) this.peakExtracts = this.activeExtracts;
        Promise.resolve()
          .then(task)
          .then(resolve, reject)
          .finally(() => {
            this.activeExtracts--;
            const next = this.extractWaiters.shift();
            if (next) next();
          });
      };
      if (this.activeExtracts < this.maxConcurrent) run();
      else this.extractWaiters.push(run);
    });
  }

  remember(key, value) {
    if (this.mem.size >= this.maxMem) {
      const first = this.mem.keys().next();
      if (!first.done) this.mem.delete(first.value);
    }
    this.mem.set(key, value);
  }

  cachePath(key, mime) {
    if (!this.cacheDir) return '';
    const ext = mime === 'image/png' ? 'png'
      : mime === 'image/webp' ? 'webp'
        : mime === 'image/gif' ? 'gif' : 'jpg';
    return path.join(this.cacheDir, key + '.' + ext);
  }

  async readCached(key) {
    if (!this.cacheDir) return null;
    for (const ext of ['jpg', 'png', 'webp', 'gif']) {
      const file = path.join(this.cacheDir, key + '.' + ext);
      try {
        const buf = await fs.promises.readFile(file);
        const info = sniffImage(buf);
        if (info) return { buffer: buf, mime: info.mime, source: 'cache' };
      } catch (err) {}
    }
    return null;
  }

  async writeCached(key, value) {
    const file = this.cachePath(key, value.mime);
    if (!file) return;
    try {
      const tmp = file + '.' + process.pid + '.tmp';
      await fs.promises.writeFile(tmp, value.buffer);
      await fs.promises.rename(tmp, file);
    } catch (err) {}
  }

  async folderArt(dir) {
    const now = Date.now();
    const cached = this.folderCache.get(dir);
    if (cached && now - cached.time < 60000) return cached.value;

    let value = null;
    try {
      const entries = await fs.promises.readdir(dir, { withFileTypes: true });
      const images = entries
        .filter(entry => entry.isFile() && IMAGE_EXTS.includes(path.extname(entry.name).toLowerCase()))
        .map(entry => entry.name);

      let chosen = null;
      for (const wanted of FOLDER_NAMES) {
        chosen = images.find(name => path.basename(name, path.extname(name)).toLowerCase() === wanted);
        if (chosen) break;
      }
      if (!chosen) {
        const covers = images.filter(name => /^cover[_-]/i.test(name));
        if (covers.length === 1) chosen = covers[0];
      }
      if (chosen) {
        const file = path.join(dir, chosen);
        const stat = await fs.promises.stat(file);
        if (stat.size <= MAX_ART_BYTES) {
          const buf = await fs.promises.readFile(file);
          const info = sniffImage(buf);
          if (info) value = { buffer: buf, mime: info.mime, source: 'folder' };
        }
      }
    } catch (err) {
      value = null;
    }

    this.folderCache.set(dir, { time: now, value });
    return value;
  }

  async getForPath(filePath) {
    if (typeof filePath !== 'string' || !filePath) return null;
    let stat;
    try {
      stat = await fs.promises.stat(filePath);
    } catch (err) {
      return null;
    }
    if (!stat.isFile()) return null;

    const key = hashCacheKey(filePath, stat);
    if (this.mem.has(key)) return this.mem.get(key);
    if (this.pending.has(key)) return this.pending.get(key);

    const task = (async () => {
      let value = await this.readCached(key);
      if (value) {
        this.remember(key, value);
        return value;
      }

      value = await this.withExtractSlot(async () => {
        let embedded = null;
        if (stat.size <= MAX_METADATA_BYTES) {
          try {
            const buf = await fs.promises.readFile(filePath);
            embedded = parseEmbedded(buf, path.extname(filePath));
          } catch (err) {
            embedded = null;
          }
        }
        if (embedded) {
          return { buffer: embedded.buffer, mime: embedded.mime, source: 'embedded' };
        }
        return this.folderArt(path.dirname(filePath));
      });

      if (value) {
        this.remember(key, value);
        if (value.source === 'embedded') await this.writeCached(key, value);
        return value;
      }

      this.remember(key, null);
      return null;
    })();

    this.pending.set(key, task);
    try {
      return await task;
    } finally {
      this.pending.delete(key);
    }
  }
}

module.exports = {
  ArtResolver,
  parseId3,
  parseFlac,
  parseMp4,
  findImage
};
