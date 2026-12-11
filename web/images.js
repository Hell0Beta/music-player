'use strict';

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const MAX_ART_BYTES = 6 * 1024 * 1024;

const MIME_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp'
};

function hasPrefix(buf, bytes) {
  if (!Buffer.isBuffer(buf) || buf.length < bytes.length) return false;
  for (let i = 0; i < bytes.length; i++) {
    if (buf[i] !== bytes[i]) return false;
  }
  return true;
}

function ascii(buf, start, end) {
  return buf.toString('latin1', start, end);
}

function sniffImage(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', ext: 'jpg' };
  }
  if (hasPrefix(buf, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mime: 'image/png', ext: 'png' };
  }
  if (ascii(buf, 0, 4) === 'GIF8') {
    return { mime: 'image/gif', ext: 'gif' };
  }
  if (ascii(buf, 0, 4) === 'RIFF' && ascii(buf, 8, 12) === 'WEBP') {
    return { mime: 'image/webp', ext: 'webp' };
  }
  return null;
}

function mimeForExt(ext) {
  for (const mime of Object.keys(MIME_EXT)) {
    if (MIME_EXT[mime] === ext) return mime;
  }
  return 'application/octet-stream';
}

function validateUpload(buf) {
  if (!Buffer.isBuffer(buf) || buf.length === 0) {
    return { ok: false, error: 'empty image' };
  }
  if (buf.length > MAX_UPLOAD_BYTES) {
    return { ok: false, error: 'image is larger than 8 MB' };
  }
  const info = sniffImage(buf);
  if (!info) {
    return { ok: false, error: 'image must be JPEG, PNG, GIF, or WebP' };
  }
  return { ok: true, mime: info.mime, ext: info.ext };
}

module.exports = {
  MAX_UPLOAD_BYTES,
  MAX_ART_BYTES,
  sniffImage,
  mimeForExt,
  validateUpload
};
