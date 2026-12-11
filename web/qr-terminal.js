'use strict';

const qrcode = require('./qr');

const RESET = '\x1b[0m';
const WHITE_FG = '\x1b[97m';
const BLACK_FG = '\x1b[30m';
const WHITE_BG = '\x1b[107m';
const BLACK_BG = '\x1b[40m';
const QUIET = 4;

function qrMatrix(text, errorCorrectionLevel) {
  const code = qrcode(0, errorCorrectionLevel || 'M');
  code.addData(String(text));
  code.make();
  const count = code.getModuleCount();
  const matrix = [];
  for (let y = 0; y < count; y++) {
    const row = [];
    for (let x = 0; x < count; x++) row.push(code.isDark(y, x));
    matrix.push(row);
  }
  return matrix;
}

function renderTerminalQr(text, options) {
  const opts = options || {};
  const matrix = opts.matrix || qrMatrix(text, opts.errorCorrectionLevel);
  const quiet = opts.quiet === undefined ? QUIET : Math.max(0, Number(opts.quiet) || 0);
  const size = matrix.length + quiet * 2;
  const isLight = (x, y) => {
    if (x < quiet || y < quiet || x >= size - quiet || y >= size - quiet) return true;
    return !matrix[y - quiet][x - quiet];
  };
  const lines = [];
  for (let y = 0; y < size; y += 2) {
    let line = '';
    for (let x = 0; x < size; x++) {
      const topLight = isLight(x, y);
      const bottomLight = y + 1 >= size ? true : isLight(x, y + 1);
      line += (topLight ? WHITE_FG : BLACK_FG) +
        (bottomLight ? WHITE_BG : BLACK_BG) + '▀';
    }
    lines.push(line + RESET);
  }
  return lines.join('\n');
}

module.exports = { qrMatrix, renderTerminalQr };
