'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-session-'));
process.env.APP_DATA_DIR = root;
delete process.env.JWT_SECRET;

const express = require('express');
const jwt = require('jsonwebtoken');
const auth = require('../services/auth.service');
const settings = require('../services/settings.service');

let server;
let base;
let adminHeaders;
let userHeaders;

async function call(headers, method, url, body) {
  const res = await fetch(base + url, {
    method,
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: res.status, data: await res.json() };
}

test.before(async () => {
  const app = express();
  app.use(express.json());
  app.use(require('../routes/server.routes'));
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  await auth.createUser('jefa', 'clave-de-prueba', 'admin');
  await auth.createUser('beto', 'clave-de-prueba');
  adminHeaders = { Authorization: `Bearer ${(await auth.login('jefa', 'clave-de-prueba')).token}` };
  userHeaders = { Authorization: `Bearer ${(await auth.login('beto', 'clave-de-prueba')).token}` };
});

test.after(() => {
  server.closeAllConnections();
  server.close();
});

test('sin ajuste la sesión dura 2 horas y los valores no válidos vuelven a 2', () => {
  assert.strictEqual(settings.getSessionHours(), 2);
  for (const bad of [-1, 1.5, '3', 721, null]) {
    settings.setSessionHours(bad);
    assert.strictEqual(settings.getSessionHours(), 2);
  }
  settings.setSessionHours(2);
});

test('con 0 la sesión no vence y al volver a 2 se cierran las viejas', async () => {
  const now = Math.floor(Date.now() / 1000);
  const old = { iat: now - 3 * 3600 };
  settings.setSessionHours(0);
  assert.strictEqual(auth.isSessionExpired(old), false);
  const { token } = await auth.login('beto', 'clave-de-prueba');
  assert.strictEqual(jwt.decode(token).exp, undefined);
  settings.setSessionHours(2);
  assert.strictEqual(auth.isSessionExpired(old), true);
  assert.strictEqual(auth.isSessionExpired({ iat: now - 60 }), false);
  const secret = fs.readFileSync(path.join(root, 'data', 'jwt-secret'), 'utf8').trim();
  const stale = jwt.sign({ id: 'beto', username: 'beto', role: 'user', iat: old.iat }, secret);
  const res = await call({ Authorization: `Bearer ${stale}` }, 'GET', '/session-duration');
  assert.strictEqual(res.status, 401);
});

test('las rutas validan las horas y solo las usa un administrador', async () => {
  assert.strictEqual((await call(userHeaders, 'GET', '/session-duration')).status, 403);
  assert.strictEqual((await call(userHeaders, 'PUT', '/session-duration', { hours: 0 })).status, 403);
  for (const hours of [-1, 1.5, '4', 721]) {
    assert.strictEqual((await call(adminHeaders, 'PUT', '/session-duration', { hours })).status, 400);
  }
  const set = await call(adminHeaders, 'PUT', '/session-duration', { hours: 8 });
  assert.deepStrictEqual(set.data, { ok: true, hours: 8 });
  assert.strictEqual((await call(adminHeaders, 'GET', '/session-duration')).data.hours, 8);
  settings.setSessionHours(2);
});

test('el 0 y el modo servidor no pueden estar activos a la vez', async () => {
  settings.setServerMode(true);
  const zero = await call(adminHeaders, 'PUT', '/session-duration', { hours: 0 });
  assert.strictEqual(zero.status, 409);
  assert.strictEqual(settings.getSessionHours(), 2);
  settings.setServerMode(false);
  assert.strictEqual((await call(adminHeaders, 'PUT', '/session-duration', { hours: 0 })).status, 200);
  const open = await call(adminHeaders, 'PUT', '/server-mode', { enabled: true });
  assert.strictEqual(open.status, 409);
  assert.strictEqual(open.data.code, 'SESSION_NEVER_EXPIRES');
  assert.strictEqual(settings.getServerMode(), false);
  settings.setSessionHours(2);
});
