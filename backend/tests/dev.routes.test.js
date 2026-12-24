'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-dev-'));
process.env.APP_DATA_DIR = root;
delete process.env.JWT_SECRET;
delete process.env.ADMIN_MODE;

const express = require('express');
const auth = require('../services/auth.service');

let server;
let base;
const headers = {};

async function toggle(user) {
  const res = await fetch(`${base}/debug/toggle`, {
    method: 'POST',
    headers: { ...headers[user], 'Content-Type': 'application/json' },
    body: JSON.stringify({ enabled: true })
  });
  return { status: res.status, data: await res.json() };
}

test.before(async () => {
  const app = express();
  app.use(express.json());
  app.use(require('../routes/dev.routes'));
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  for (const [name, role] of [['jefa', 'admin'], ['beto', 'user']]) {
    await auth.createUser(name, 'clave-de-prueba', role);
    const { token } = await auth.login(name, 'clave-de-prueba');
    headers[name] = { Authorization: `Bearer ${token}` };
  }
});

test.after(() => {
  server.closeAllConnections();
  server.close();
  fs.rmSync(root, { recursive: true, force: true });
});

test('dev mode: sin ADMIN_MODE el aviso dice qué falta', async () => {
  const res = await toggle('jefa');
  assert.strictEqual(res.status, 403);
  assert.strictEqual(res.data.ok, false);
  assert.match(res.data.error, /ADMIN_MODE/);
});

test('dev mode: un usuario sin rol admin sigue sin acceso', async () => {
  assert.strictEqual((await toggle('beto')).status, 403);
});
