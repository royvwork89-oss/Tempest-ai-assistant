'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-residency-'));
process.env.APP_DATA_DIR = path.join(TMP, 'appdata');
process.env.MODELS_DIR = path.join(TMP, 'models');
delete process.env.VISION_MODEL;
fs.mkdirSync(process.env.MODELS_DIR, { recursive: true });

const store = require('../services/profiles/profile.store');
const profiles = require('../services/profiles/profile.service');
const residency = require('../services/engine/gpu.residency');
const { estimateFunctions } = require('../services/profiles/profile.estimate');
const vision = require('../services/attachment/vision.service');

const GIB = 1024 ** 3;
const fn = (modelId, engine = 'node-llama-cpp') => ({ enabled: true, engine, model: { modelId, path: null }, mmprojPath: null, params: {} });
const userFunctions = () => ({ general: fn('qwen2.5-3b-q4'), vision: fn('llava-1.6', 'ollama') });

profiles.ensureStore();

function makeProfile(name, extra = {}) {
  return profiles.createProfile({ name, functions: userFunctions(), ...extra });
}

function mocks({ activePath = 'C:/m/chat.gguf', engineId = 'node-llama-cpp', unload, architecture = 'llama', waitMs = 30, slack = 40 } = {}) {
  const events = [];
  const deps = {
    lifecycle: {
      getState: () => ({ activePath, pendingPath: null, engine: { id: engineId } }),
      unload: unload || (async () => { events.push('unload-chat'); })
    },
    profiles: { getActiveProfile: () => deps._profile },
    vision: { getVisionModel: () => 'llava-1.6:latest', OLLAMA_URL: 'http://ollama.test' },
    readArchitecture: async () => architecture,
    fetch: async (url, opts) => {
      events.push(`fetch ${url.replace('http://ollama.test', '')} ${opts && opts.body ? opts.body : ''}`.trim());
      return { ok: true, json: async () => ({ models: [] }) };
    },
    unloadWaitMs: waitMs,
    queueSlackMs: slack,
    _profile: { id: 'p', name: 'p', origin: 'user', parallel: false, functions: userFunctions() }
  };
  return { deps, events };
}

test('esquema: sin parallel se lee como apagado y un booleano se acepta', () => {
  const base = { name: 'x', origin: 'user', hardwareClass: 'laptop', functions: { general: fn('qwen2.5-3b-q4') } };
  assert.deepEqual(store.validateProfile(base), []);
  assert.deepEqual(store.validateProfile({ ...base, parallel: true }), []);
  assert.deepEqual(store.validateProfile({ ...base, parallel: false }), []);
});

test('esquema: parallel no booleano es un error de validación (400)', () => {
  const base = { name: 'x', origin: 'user', hardwareClass: 'laptop', functions: { general: fn('qwen2.5-3b-q4') } };
  for (const bad of ['si', 1, null, {}]) {
    assert.ok(store.validateProfile({ ...base, parallel: bad }).some((e) => e.includes('parallel')), String(bad));
  }
  assert.throws(() => makeProfile('Malo', { parallel: 'si' }), (err) => err.code === 'VALIDATION');
  assert.throws(() => profiles.updateProfile(makeProfile('Otro').id, { parallel: 1 }), (err) => err.code === 'VALIDATION');
});

test('perfiles: createProfile deja false por defecto y updateProfile lo cambia o lo conserva', () => {
  const created = makeProfile('Defecto');
  assert.equal(created.parallel, false);
  const on = profiles.updateProfile(created.id, { parallel: true });
  assert.equal(on.parallel, true);
  const renamed = profiles.updateProfile(created.id, { name: 'Defecto 2' });
  assert.equal(renamed.parallel, true);
  assert.equal(profiles.getProfile(created.id).parallel, true);
});

test('perfiles: los automáticos y los creados desde descargas llevan parallel false', () => {
  assert.equal(profiles.buildAutoProfile('laptop').parallel, false);
  const exists = new Map();
  for (const cls of ['laptop', 'desktop']) {
    for (const f of Object.values(profiles.buildAutoProfile(cls).functions)) exists.set(f.model.modelId, true);
  }
  const auto = profiles.createAutoFromDownloads(exists);
  assert.equal(auto.parallel, false);
});

test('exportar e importar conserva parallel', () => {
  const p = makeProfile('Para exportar', { parallel: true });
  const exported = profiles.exportProfile(p.id);
  assert.equal(exported.parallel, true);
  const imported = profiles.importProfile(exported);
  assert.equal(imported.parallel, true);
  const off = profiles.exportProfile(makeProfile('Sin paralelo').id);
  assert.equal(off.parallel, false);
  const legacy = { ...off };
  delete legacy.parallel;
  assert.equal(profiles.importProfile(legacy).parallel, false);
  assert.throws(() => profiles.importProfile({ ...off, parallel: 'si' }), (err) => err.code === 'VALIDATION');
});

test('buildPool lleva engine y fn por alias', () => {
  const pool = profiles.buildPool({
    functions: {
      general: fn('qwen2.5-3b-q4'),
      code: { ...fn('qwen2.5-coder-3b-q8'), engine: 'ollama' },
      vision: fn('llava-1.6', 'ollama')
    }
  });
  assert.equal(pool['general-fast'].engine, 'node-llama-cpp');
  assert.equal(pool['general-fast'].fn, 'general');
  assert.equal(pool['coder-fast'].engine, 'ollama');
  assert.equal(pool['coder-fast'].fn, 'codeFast');
  assert.equal(pool.visual.fn, 'vision');
  assert.equal(pool.visual.engine, 'node-llama-cpp');
  const noCode = profiles.buildPool({ functions: { general: fn('qwen2.5-3b-q4') } });
  assert.equal(noCode['coder-fast'].fn, 'general');
});

test('modo apagado: descarga el chat antes de la visión y la visión después', async () => {
  const { deps, events } = mocks();
  residency.setDeps(deps);
  residency.setDegraded(false);
  const out = await residency.runVisionTask(async () => { events.push('describe'); return 'ok'; });
  assert.equal(out.ran, true);
  assert.equal(out.result, 'ok');
  assert.equal(out.mode, 'serial');
  assert.equal(events[0], 'unload-chat');
  assert.equal(events[1], 'describe');
  assert.ok(events[2].startsWith('fetch /api/generate'));
  assert.ok(events[2].includes('"keep_alive":0'));
  assert.ok(events[2].includes('llava-1.6:latest'));
  assert.equal(events.length, 3);
});

test('modo apagado: perfil sin parallel (ausente) se trata como apagado', async () => {
  const { deps, events } = mocks();
  delete deps._profile.parallel;
  residency.setDeps(deps);
  await residency.runVisionTask(async () => 1);
  assert.equal(events[0], 'unload-chat');
});

test('modo apagado: si la tarea falla igual se descarga la visión', async () => {
  const { deps, events } = mocks();
  residency.setDeps(deps);
  await assert.rejects(residency.runVisionTask(async () => { throw new Error('boom'); }), /boom/);
  assert.ok(events.some((e) => e.startsWith('fetch /api/generate')));
});

test('tiempo vencido: MODEL_BUSY deja la imagen solo con OCR y avisa', async () => {
  const { deps, events } = mocks({ unload: async () => { const e = new Error('ocupado'); e.code = 'MODEL_BUSY'; throw e; } });
  residency.setDeps(deps);
  let called = false;
  const out = await residency.runVisionTask(async () => { called = true; });
  assert.equal(out.ran, false);
  assert.equal(out.skipped, 'busy');
  assert.ok(out.notice && /OCR/.test(out.notice));
  assert.equal(called, false);
  assert.deepEqual(events, []);
});

test('tiempo vencido: un unload que no responde se corta por tiempo', async () => {
  const { deps } = mocks({ unload: () => new Promise(() => {}), waitMs: 10, slack: 20 });
  residency.setDeps(deps);
  const started = Date.now();
  const out = await residency.runVisionTask(async () => 1);
  assert.equal(out.ran, false);
  assert.equal(out.skipped, 'busy');
  assert.ok(Date.now() - started < 1000);
});

test('nemotron_h no se descarga: la imagen sigue solo con OCR', async () => {
  const { deps, events } = mocks({ architecture: 'nemotron_h' });
  residency.setDeps(deps);
  const out = await residency.runVisionTask(async () => 1);
  assert.equal(out.ran, false);
  assert.equal(out.skipped, 'unsafe');
  assert.ok(out.notice);
  assert.deepEqual(events, []);
});

test('nemotron_h en otro motor sí se puede descargar', async () => {
  const { deps, events } = mocks({ architecture: 'nemotron_h', engineId: 'ollama' });
  residency.setDeps(deps);
  const out = await residency.runVisionTask(async () => 1);
  assert.equal(out.ran, true);
  assert.equal(events[0], 'unload-chat');
});

test('sin modelo de chat cargado no hay nada que descargar', async () => {
  const { deps, events } = mocks({ activePath: null });
  residency.setDeps(deps);
  const out = await residency.runVisionTask(async () => 1);
  assert.equal(out.ran, true);
  assert.ok(!events.includes('unload-chat'));
});

test('modo encendido: no descarga nada', async () => {
  const { deps, events } = mocks();
  deps._profile.parallel = true;
  residency.setDeps(deps);
  residency.setDegraded(false);
  const out = await residency.runVisionTask(async () => 'ok');
  assert.equal(out.ran, true);
  assert.equal(out.mode, 'parallel');
  assert.deepEqual(events, []);
});

test('dos imágenes a la vez: un solo unload de chat y una sola descarga de visión', async () => {
  const { deps, events } = mocks();
  residency.setDeps(deps);
  const slow = () => new Promise((resolve) => setTimeout(() => resolve('x'), 20));
  await Promise.all([residency.runVisionTask(slow), residency.runVisionTask(slow)]);
  assert.equal(events.filter((e) => e === 'unload-chat').length, 1);
  assert.equal(events.filter((e) => e.startsWith('fetch /api/generate')).length, 1);
});

function ggufFile(name, bytes = 16) {
  const file = path.join(process.env.MODELS_DIR, name);
  fs.writeFileSync(file, Buffer.alloc(bytes));
  return file;
}

function estimateEngine({ total, chatBytes, visionBytes }) {
  return {
    detectHardware: async () => ({ gpu: true, vramTotal: total, vramFree: total }),
    getLoadedModelInfo: () => null,
    estimate: async ({ modelPath }) => ({ gpuVramBytes: modelPath.includes('vision') ? visionBytes : chatBytes, totalLayers: 32 })
  };
}

function parallelFunctions() {
  return {
    general: { enabled: true, engine: 'node-llama-cpp', model: { path: ggufFile('chat.gguf') }, params: {} },
    vision: { enabled: true, engine: 'ollama', model: { path: ggufFile('vision.gguf') }, params: {} }
  };
}

test('semáforo en paralelo: suma General + Visión + embeddings contra la VRAM total', async () => {
  const functions = parallelFunctions();
  const green = await estimateFunctions(functions, { engine: estimateEngine({ total: 12 * GIB, chatBytes: 3 * GIB, visionBytes: 5 * GIB }), parallel: true });
  assert.equal(green.parallel, true);
  assert.equal(green.profileLevel, 'green');
  assert.equal(green.confidence, 'approx');
  assert.equal(green.parallelSum.bytes, 8 * GIB + green.parallelSum.embeddingsReserveBytes);

  const yellow = await estimateFunctions(functions, { engine: estimateEngine({ total: 10 * GIB, chatBytes: 3 * GIB, visionBytes: 5 * GIB }), parallel: true });
  assert.equal(yellow.profileLevel, 'yellow');

  const red = await estimateFunctions(functions, { engine: estimateEngine({ total: 6 * GIB, chatBytes: 3 * GIB, visionBytes: 5 * GIB }), parallel: true });
  assert.equal(red.profileLevel, 'red');
  assert.equal(red.perFunction.find((f) => f.fn === 'vision').confidence, 'approx');
});

test('semáforo en serie: cuenta la función mayor y no la suma', async () => {
  const result = await estimateFunctions(parallelFunctions(), { engine: estimateEngine({ total: 6 * GIB, chatBytes: 3 * GIB, visionBytes: 5 * GIB }) });
  assert.equal(result.parallel, false);
  const vis = result.perFunction.find((f) => f.fn === 'vision');
  assert.equal(vis.level, 'unknown');
});

test('degradación: un perfil paralelo con suma en rojo pasa a serie en la sesión', async () => {
  const { deps, events } = mocks();
  deps._profile = { id: 'p', name: 'Paralelo', origin: 'user', parallel: true, functions: parallelFunctions() };
  deps.estimateEngine = estimateEngine({ total: 6 * GIB, chatBytes: 3 * GIB, visionBytes: 5 * GIB });
  residency.setDeps(deps);
  await residency.evaluateParallel(deps._profile);
  assert.equal(residency.isParallel(), false);
  const state = await residency.getResidencyState();
  assert.equal(state.parallel, true);
  assert.equal(state.parallelDegraded, true);
  assert.ok(state.parallelDegradedReason);
  events.length = 0;
  const out = await residency.runVisionTask(async () => 1);
  assert.equal(out.mode, 'serial');
  assert.equal(events[0], 'unload-chat');

  deps.estimateEngine = estimateEngine({ total: 24 * GIB, chatBytes: 3 * GIB, visionBytes: 5 * GIB });
  await residency.evaluateParallel(deps._profile);
  assert.equal(residency.isParallel(), true);
  assert.equal((await residency.getResidencyState()).parallelDegraded, false);
});

test('getVisionModel usa la Visión del perfil activo de usuario', () => {
  const p = makeProfile('Con visión');
  profiles.setActiveProfileId(p.id);
  assert.equal(vision.getVisionModel(), 'llava-1.6:latest');
  const other = profiles.createProfile({ name: 'Visión Qwen', functions: { general: fn('qwen2.5-3b-q4'), vision: fn('qwen2.5-vl-7b-q4', 'ollama') } });
  profiles.setActiveProfileId(other.id);
  assert.equal(vision.getVisionModel(), 'qwen2.5-vl-7b-q4:latest');
  profiles.setActiveProfileId(profiles.AUTO_IDS.laptop);
  assert.equal(vision.getVisionModel(), 'llava-1.6:latest');
});

test.after(() => {
  residency.setDeps(null);
  fs.rmSync(TMP, { recursive: true, force: true });
});
