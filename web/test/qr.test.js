'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { qrMatrix, renderTerminalQr } = require('../qr-terminal');

const URL = 'http://192.168.1.5:7331/?token=' + 'a'.repeat(64);

test('qrMatrix encodes a tokenised phone URL', () => {
  const matrix = qrMatrix(URL, 'M');
  assert.ok(matrix.length >= 21);
  assert.ok(matrix.length <= 177);
  assert.equal(matrix.length % 4, 1);
  assert.ok(matrix.every(row => row.length === matrix.length));
  assert.ok(matrix.some(row => row.some(Boolean)));
  assert.ok(matrix.some(row => row.some(value => !value)));
});

test('renderTerminalQr adds a quiet zone and packs two rows per line', () => {
  const matrix = qrMatrix(URL, 'M');
  const output = renderTerminalQr(URL, { matrix });
  const lines = output.split('\n');
  assert.equal(lines.length, Math.ceil((matrix.length + 8) / 2));
  assert.ok(lines.every(line => line.includes('▀')));
  assert.ok(lines.every(line => line.endsWith('\x1b[0m')));
  assert.equal(renderTerminalQr(URL, { matrix, quiet: 0 }).split('\n').length,
    Math.ceil(matrix.length / 2));
});
