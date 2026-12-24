'use strict';

const fs = require('fs');
const path = require('path');

// Text tags sit near the start of a file; artwork behind them can be megabytes.
// Read this much first and only fetch the whole tag when the title is missing.
const TEXT_PREFIX = 128 * 1024;
const MAX_METADATA = 32 * 1024 * 1024;
const MP4_EXTS = new Set(['.m4a', '.m4b', '.mp4', '.aac']);

function syncsafe(buf, offset) {
  return ((buf[offset] & 0x7f) << 21) | ((buf[offset + 1] & 0x7f) << 14) |
    ((buf[offset + 2] & 0x7f) << 7) | (buf[offset + 3] & 0x7f);
}

function clean(text) {
  const parts = String(text || '').split('\u0000').map(part => part.trim()).filter(Boolean);
  return Array.from(new Set(parts)).join(', ');
}

function utf16be(buf) {
  const even = Buffer.from(buf.subarray(0, buf.length & ~1));
  return even.swap16().toString('utf16le');
}

function decodeId3Text(frame) {
  if (frame.length < 2) return '';
  const body = frame.subarray(1);
  let text;
  if (frame[0] === 1) {
    text = body[0] === 0xfe && body[1] === 0xff ? utf16be(body) : body.toString('utf16le');
  } else if (frame[0] === 2) {
    text = utf16be(body);
  } else {
    text = body.toString(frame[0] === 3 ? 'utf8' : 'latin1');
  }
  return clean(text.replace(/[\ufeff\ufffe]/g, ''));
}

const ID3_FIELDS = {
  TIT2: 'title', TPE1: 'artist', TALB: 'album',
  TT2: 'title', TP1: 'artist', TAL: 'album'
};

function id3Text(buf) {
  const out = {};
  if (buf.length < 10 || buf.toString('latin1', 0, 3) !== 'ID3') return out;
  const major = buf[3];
  const end = Math.min(buf.length, 10 + syncsafe(buf, 6));
  const idSize = major === 2 ? 3 : 4;
  const headerSize = major === 2 ? 6 : 10;
  let pos = 10;
  if (major > 2 && buf[5] & 0x40 && pos + 4 <= end) {
    pos += major === 3 ? 4 + buf.readUInt32BE(pos) : syncsafe(buf, pos);
  }
  while (pos + headerSize <= end) {
    const id = buf.toString('latin1', pos, pos + idSize);
    if (!/^[A-Z0-9]+$/.test(id)) break;
    const size = major === 2 ? buf.readUIntBE(pos + 3, 3)
      : major === 4 ? syncsafe(buf, pos + 4) : buf.readUInt32BE(pos + 4);
    const start = pos + headerSize;
    if (size <= 0 || start + size > end) break;
    const field = ID3_FIELDS[id];
    if (field && !out[field]) out[field] = decodeId3Text(buf.subarray(start, start + size));
    pos = start + size;
  }
  return out;
}

function id3v1Text(buf) {
  if (buf.length !== 128 || buf.toString('latin1', 0, 3) !== 'TAG') return {};
  const field = (start, end) => clean(buf.toString('latin1', start, end));
  return { title: field(3, 33), artist: field(33, 63), album: field(63, 93) };
}

function vorbisText(buf, start) {
  const found = { title: [], artist: [], album: [] };
  let pos = start || 0;
  if (pos + 4 > buf.length) return {};
  pos += 4 + buf.readUInt32LE(pos);
  if (pos + 4 > buf.length) return {};
  const count = buf.readUInt32LE(pos);
  pos += 4;
  for (let i = 0; i < count && pos + 4 <= buf.length; i++) {
    const size = buf.readUInt32LE(pos);
    pos += 4;
    if (pos + size > buf.length) break;
    // Embedded pictures are comments too; their key is all that is needed.
    const eq = buf.indexOf(0x3d, pos);
    if (eq > pos && eq < pos + size) {
      const key = buf.toString('latin1', pos, eq).toLowerCase();
      if (found[key]) found[key].push(buf.toString('utf8', eq + 1, pos + size));
    }
    pos += size;
  }
  return {
    title: clean(found.title.join('\u0000')),
    artist: clean(found.artist.join('\u0000')),
    album: clean(found.album.join('\u0000'))
  };
}

function flacText(buf) {
  let pos = 4;
  while (pos + 4 <= buf.length) {
    const size = buf.readUIntBE(pos + 1, 3);
    if ((buf[pos] & 0x7f) === 4) return vorbisText(buf.subarray(pos + 4, pos + 4 + size));
    if (buf[pos] & 0x80) break;
    pos += 4 + size;
  }
  return {};
}

// Strips the Ogg page headers so a comment packet spanning pages is contiguous.
function oggText(buf) {
  const parts = [];
  let pos = 0;
  while (pos + 27 <= buf.length && buf.toString('latin1', pos, pos + 4) === 'OggS') {
    const segments = buf[pos + 26];
    const start = pos + 27 + segments;
    let size = 0;
    for (let i = pos + 27; i < start && i < buf.length; i++) size += buf[i];
    parts.push(buf.subarray(start, start + size));
    pos = start + size;
  }
  const data = Buffer.concat(parts);
  const opus = data.indexOf('OpusTags', 0, 'latin1');
  if (opus !== -1) return vorbisText(data, opus + 8);
  const vorbis = data.indexOf('\u0003vorbis', 0, 'latin1');
  return vorbis === -1 ? {} : vorbisText(data, vorbis + 7);
}

const MP4_FIELDS = { '\u00a9nam': 'title', '\u00a9ART': 'artist', '\u00a9alb': 'album' };

function mp4Text(buf) {
  const out = {};
  const walk = (start, end) => {
    let pos = start;
    while (pos + 8 <= end) {
      const size = buf.readUInt32BE(pos);
      const type = buf.toString('latin1', pos + 4, pos + 8);
      if (size < 8 || pos + size > end) return;
      if (type === 'moov' || type === 'udta' || type === 'ilst') walk(pos + 8, pos + size);
      else if (type === 'meta') walk(pos + 12, pos + size);
      else if (MP4_FIELDS[type] && size > 24) {
        const dataSize = buf.readUInt32BE(pos + 8);
        out[MP4_FIELDS[type]] = clean(buf.toString('utf8', pos + 24, Math.min(pos + size, pos + 8 + dataSize)));
      }
      pos += size;
    }
  };
  walk(0, buf.length);
  return out;
}

async function readAt(handle, position, length) {
  const buf = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buf, 0, length, position);
  return bytesRead === length ? buf : buf.subarray(0, bytesRead);
}

// Returns only the metadata part of an audio file (never the audio itself).
// `limit` caps ID3 and FLAC reads for callers that only want the text tags.
async function readMetadata(handle, size, ext, limit) {
  const max = Math.min(limit || MAX_METADATA, MAX_METADATA);
  const head = await readAt(handle, 0, 16);
  const magic = head.toString('latin1', 0, 4);

  if (magic.startsWith('ID3')) {
    return readAt(handle, 0, Math.min(size, max, 10 + syncsafe(head, 6)));
  }
  if (magic === 'fLaC') {
    let pos = 4;
    while (pos + 4 <= size && pos < max) {
      const header = await readAt(handle, pos, 4);
      if (header.length < 4) break;
      pos += 4 + header.readUIntBE(1, 3);
      if (header[0] & 0x80) break;
    }
    return readAt(handle, 0, Math.min(size, max, pos));
  }
  if (magic === 'OggS') return readAt(handle, 0, Math.min(size, max, TEXT_PREFIX));
  if (MP4_EXTS.has(ext) || head.toString('latin1', 4, 8) === 'ftyp') {
    let pos = 0;
    while (pos + 8 <= size) {
      const header = await readAt(handle, pos, 16);
      if (header.length < 8) break;
      let length = header.readUInt32BE(0);
      if (length === 1 && header.length === 16) {
        length = header.readUInt32BE(8) * 4294967296 + header.readUInt32BE(12);
      } else if (length === 0) {
        length = size - pos;
      }
      if (length < 8) break;
      if (header.toString('latin1', 4, 8) === 'moov') {
        return length <= MAX_METADATA ? readAt(handle, pos, length) : null;
      }
      pos += length;
    }
  }
  return null;
}

async function withFile(file, task) {
  const handle = await fs.promises.open(file, 'r');
  try {
    return await task(handle);
  } finally {
    await handle.close();
  }
}

function readArtMetadata(file, size) {
  return withFile(file, handle => readMetadata(handle, size, path.extname(file).toLowerCase()));
}

function parseText(buf) {
  if (!buf || buf.length < 8) return {};
  const magic = buf.toString('latin1', 0, 4);
  if (magic.startsWith('ID3')) return id3Text(buf);
  if (magic === 'fLaC') return flacText(buf);
  if (magic === 'OggS') return oggText(buf);
  return mp4Text(buf);
}

// "Artist - Title.mp3" is the usual shape of an untagged download.
function tagsFromName(file) {
  const base = path.basename(file, path.extname(file))
    .replace(/^\d{1,4}[.)]?\s+(?=\S)/, '')
    .trim() || path.basename(file);
  const split = base.match(/^(.+?)\s+-\s+(.+)$/);
  return split ? { title: split[2], artist: split[1], album: '' } : { title: base, artist: '', album: '' };
}

async function readTags(file, size) {
  const ext = path.extname(file).toLowerCase();
  let tags = {};
  try {
    tags = await withFile(file, async handle => {
      const buf = await readMetadata(handle, size, ext, TEXT_PREFIX);
      let found = parseText(buf);
      if (!found.title && buf && buf.length === TEXT_PREFIX) {
        found = parseText(await readMetadata(handle, size, ext));
      }
      if (!found.title && ext === '.mp3' && size > 128) {
        found = Object.assign(id3v1Text(await readAt(handle, size - 128, 128)),
          found.artist ? { artist: found.artist } : {});
      }
      return found;
    });
  } catch (err) {}
  const named = tagsFromName(file);
  return {
    title: tags.title || named.title,
    artist: tags.artist || (tags.title ? '' : named.artist),
    album: tags.album || ''
  };
}

module.exports = { readTags, readArtMetadata, tagsFromName };
