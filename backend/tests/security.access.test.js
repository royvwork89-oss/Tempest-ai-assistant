'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-sec-'));
process.env.APP_DATA_DIR = root;
delete process.env.JWT_SECRET;

const auth = require('../services/auth.service');
const { normalizeFilePath } = require('../middleware/fileAccess.middleware');

test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('la clave de sesión es propia de la instalación', () => {
  const secret = fs.readFileSync(path.join(root, 'data', 'jwt-secret'), 'utf8');
  assert.match(secret, /^[0-9a-f]{96}$/);
});

test('el permiso de archivo vale solo para ese archivo', () => {
  const file = normalizeFilePath('/documents/uno%20dos.txt?t=x');
  const ticket = auth.createFileTicket(file);
  assert.strictEqual(file, '/documents/uno dos.txt');
  assert.strictEqual(auth.verifyFileTicket(ticket, file), true);
  assert.strictEqual(auth.verifyFileTicket(ticket, '/documents/otro.txt'), false);
  assert.strictEqual(auth.verifyFileTicket('nada', file), false);
});
