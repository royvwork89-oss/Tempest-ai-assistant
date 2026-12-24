'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-paths-'));
process.env.APP_DATA_DIR = root;

const { test, after } = require('node:test');
const assert = require('node:assert');
const express = require('express');
const multer = require('multer');

const localPaths = require('../middleware/localPaths.middleware');
const { bounded, uploadLimitBytes } = require('../middleware/uploadLimit.middleware');
const { readModelInput } = require('../services/localai/model.input');
const settings = require('../services/settings.service');

const saved = path.join(root, 'bin', 'local-ai.exe');
settings.setLocalAiExePath(saved);

const app = express();
app.use((req, res, next) => {
  if (req.headers['x-test-remote']) Object.defineProperty(req.socket, 'remoteAddress', { value: '192.168.1.50', configurable: true });
  else Object.defineProperty(req.socket, 'remoteAddress', { value: '127.0.0.1', configurable: true });
  next();
});
app.use(express.json());
const ok = (req, res) => res.json({ ok: true });
app.put('/engine', localPaths.localEnginePath, ok);
app.put('/folder', localPaths.localPathField, ok);
app.put('/profile', localPaths.localProfilePaths, ok);
const small = multer({ dest: path.join(root, 'up'), limits: { fileSize: 1024 } });
app.post('/upload', bounded(small.single('f'), 1024), ok);

const server = app.listen(0, '127.0.0.1');
const base = () => `http://127.0.0.1:${server.address().port}`;
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(root, { recursive: true, force: true }); });

async function send(method, url, body, remote) {
  const headers = { 'content-type': 'application/json', connection: 'close', ...(remote && { 'x-test-remote': '1' }) };
  return (await fetch(base() + url, { method, headers, body: JSON.stringify(body) })).status;
}

test('desde otro equipo solo se aceptan rutas ya guardadas', async () => {
  assert.strictEqual(await send('PUT', '/engine', { exePath: saved, port: 9000 }, true), 200);
  assert.strictEqual(await send('PUT', '/engine', { exePath: path.join(root, 'otro.exe') }, true), 403);
  assert.strictEqual(await send('PUT', '/engine', { exePath: path.join(root, 'otro.exe') }), 200);
  assert.strictEqual(await send('PUT', '/folder', { path: root }, true), 403);
  assert.strictEqual(await send('PUT', '/folder', { path: null }, true), 200);
  assert.strictEqual(await send('PUT', '/profile', { name: 'x', functions: { general: { model: { modelId: 'a' } } } }, true), 200);
  assert.strictEqual(await send('PUT', '/profile', { functions: { vision: { mmprojPath: path.join(root, 'm.gguf') } } }, true), 403);
});

test('las rutas de red no sirven como ejecutable ni se consultan como modelo', (t) => {
  assert.throws(() => settings.setLocalAiExePath('\\\\equipo\\x\\a.exe'));
  assert.throws(() => settings.setNemoSpeechExePath('//equipo/x/a.exe'));
  const touched = [];
  const real = { existsSync: fs.existsSync, statSync: fs.statSync };
  for (const name of Object.keys(real)) t.mock.method(fs, name, (p, ...rest) => { touched.push(String(p)); return real[name](p, ...rest); });
  const { resolveModelPath } = require('../services/localai.service');
  assert.throws(() => resolveModelPath('\\\\equipo\\x\\a.gguf'));
  assert.deepStrictEqual(touched.filter((p) => p.includes('equipo')), []);
});

test('el modelo por petición nunca es una ruta', () => {
  for (const value of ['C:\\x\\a.gguf', '/tmp/a.gguf', '\\\\equipo\\a.gguf', 'C:a.gguf', 5, {}]) {
    assert.strictEqual(readModelInput(value).invalid, true, String(value));
  }
  for (const value of [undefined, '', 'auto', 'hermes-q4', 'hermes-q6']) assert.strictEqual(readModelInput(value).invalid, false);
});

test('una subida que supera el tope responde 413', async () => {
  const form = new FormData();
  form.append('f', new Blob([Buffer.alloc(4096)]), 'a.bin');
  const res = await fetch(base() + '/upload', { method: 'POST', body: form, headers: { connection: 'close' } });
  assert.strictEqual(res.status, 413);
  assert.strictEqual(uploadLimitBytes('TEMPEST_NO_EXISTE', 10), 10 * 1024 * 1024);
});
