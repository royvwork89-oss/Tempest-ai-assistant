const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { EventEmitter } = require('events');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-vision-python-'));
process.env.APP_DATA_DIR = path.join(TMP, 'appdata');
process.env.TEMPEST_PYTHON_DIR = path.join(TMP, 'python');

const store = require('../services/profiles/profile.store');
const sidecar = require('../services/engine/python.sidecar');
const runtime = require('../services/engine/python.runtime');

test.after(() => fs.rmSync(TMP, { recursive: true, force: true }));

const profile = (vision) => ({
  name: 'Prueba',
  origin: 'user',
  hardwareClass: 'laptop',
  functions: {
    general: { enabled: true, engine: 'node-llama-cpp', model: { modelId: 'x' } },
    vision
  }
});
const pythonVision = (params) => ({ enabled: true, engine: 'python', model: { modelId: null, path: null }, mmprojPath: null, params });
const edited = (value) => ({ value, origin: 'edited' });
const errorsOf = (p) => store.validateProfile(p, { knownModelIds: ['x'] }).join(' | ');

test('Visión con Python acepta tokens máximos, temperatura y penalización sin modelo', () => {
  assert.strictEqual(errorsOf(profile(pythonVision({ maxNewTokens: edited(300), temperature: edited(0.4), repeatPenalty: edited(1.1) }))), '');
});

test('Visión con Python rechaza los parámetros de llama.cpp y Ollama', () => {
  for (const name of ['gpuLayers', 'contextSize', 'flashAttention', 'kvCacheType']) {
    assert.match(errorsOf(profile(pythonVision({ [name]: edited(1) }))), new RegExp(name));
  }
});

test('Visión con Python valida los rangos', () => {
  assert.match(errorsOf(profile(pythonVision({ maxNewTokens: edited(5000) }))), /maxNewTokens.*fuera de rango/);
  assert.match(errorsOf(profile(pythonVision({ temperature: edited(3) }))), /temperature.*fuera de rango/);
});

test('maxNewTokens solo vale en Visión con Python', () => {
  const ollama = { enabled: true, engine: 'ollama', model: { modelId: null, path: null }, mmprojPath: null, params: { maxNewTokens: edited(300) } };
  assert.match(errorsOf(profile(ollama)), /maxNewTokens/);
});

test('describe manda temperatura y penalización solo si se indican', async (t) => {
  const bodies = [];
  const proc = new EventEmitter();
  Object.assign(proc, { pid: 7, exitCode: null, signalCode: null, stdout: new EventEmitter(), stderr: new EventEmitter() });
  const json = (status, body) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body) });
  sidecar.setDeps({
    pidFile: path.join(TMP, 'python-sidecar.pid'),
    runtime: { ...runtime, isReady: () => true },
    killTree: () => { proc.exitCode = 1; proc.emit('exit', 1); },
    spawn: () => proc,
    fetch: async (url, opts) => {
      if (url.endsWith('/v1/health')) return json(200, { ok: true, service: 'tempest-python-sidecar', python: '3.14.11', loaded: false, model: 'm' });
      if (url.endsWith('/v1/vision/describe')) { bodies.push(JSON.parse(opts.body)); return json(200, { ok: true, description: 'x', truncated: false }); }
      return json(404, {});
    }
  });
  t.after(async () => { await sidecar.stop(); sidecar.setDeps(null); });
  await sidecar.describe({ imagePath: 'a.png', maxNewTokens: 100 });
  await sidecar.describe({ imagePath: 'a.png', maxNewTokens: 100, temperature: 0.5, repetitionPenalty: 1.2 });
  assert.deepStrictEqual(Object.keys(bodies[0]).sort(), ['image_path', 'language', 'max_new_tokens', 'question']);
  assert.strictEqual(bodies[1].temperature, 0.5);
  assert.strictEqual(bodies[1].repetition_penalty, 1.2);
});
