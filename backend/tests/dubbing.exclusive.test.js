'use strict';

const test = require('node:test');
const assert = require('node:assert');

const events = [];
let loaded = null;

const fakeEngine = {
  id: 'fake',
  describe: () => ({ id: 'fake' }),
  getStatus: () => ({ status: loaded ? 'ready' : 'error', progress: 1, error: null }),
  getLoadedModelInfo: () => (loaded ? { path: loaded } : null),
  load: async (path) => { loaded = path; events.push(`load ${path}`); },
  unload: async () => { loaded = null; events.push('unload-chat'); },
  generate: async (messages) => { events.push(`generate ${messages}`); return `reply ${messages}`; },
  stream: async function* (messages) { events.push(`stream ${messages}`); yield messages; },
  countTokens: () => 0
};

const registryPath = require.resolve('../services/engine/engine.registry');
require.cache[registryPath] = {
  id: registryPath,
  filename: registryPath,
  loaded: true,
  exports: { DEFAULT_ENGINE_ID: 'fake', getEngine: () => fakeEngine, resolveChatEngineId: () => 'fake' }
};

const lifecycle = require('../services/engine/model.lifecycle');
const residency = require('../services/engine/gpu.residency');

const tick = () => new Promise((resolve) => setImmediate(resolve));

function useResidency() {
  residency.setDeps({
    lifecycle,
    profiles: { getActiveProfile: () => null },
    vision: { getVisionModel: () => null, OLLAMA_URL: 'http://x' },
    sidecar: { unload: async () => { events.push('unload-python'); return true; } },
    readArchitecture: async () => 'llama',
    unloadWaitMs: 30
  });
}

test('mientras dura la tarea exclusiva, una respuesta del chat espera su turno', async () => {
  events.length = 0;
  let finish;
  const gate = new Promise((resolve) => { finish = resolve; });

  const running = lifecycle.runExclusive(async () => { events.push('inicio'); await gate; events.push('fin'); return 7; });
  await tick();
  const queued = [];
  const chat = lifecycle.generate('hola', { modelPath: 'chat.gguf', onQueued: () => queued.push(1) });
  await tick();
  assert.deepStrictEqual(events, ['inicio']);

  finish();
  const outcome = await running;
  assert.deepStrictEqual(outcome, { ran: true, cancelled: false, result: 7 });
  assert.strictEqual(await chat, 'reply hola');
  assert.deepStrictEqual(events, ['inicio', 'fin', 'load chat.gguf', 'generate hola']);
});

test('una señal cancelada antes de empezar no ejecuta la tarea', async () => {
  const controller = new AbortController();
  controller.abort();
  const outcome = await lifecycle.runExclusive(async () => { throw new Error('no debía correr'); }, { signal: controller.signal });
  assert.deepStrictEqual(outcome, { ran: false, cancelled: true, result: null });
});

test('si la tarea falla, el turno se libera y el chat sigue funcionando', async () => {
  await assert.rejects(lifecycle.runExclusive(async () => { throw new Error('falló'); }), /falló/);
  assert.strictEqual(await lifecycle.generate('otra', { modelPath: 'chat.gguf' }), 'reply otra');
});

test('la reserva libera el chat, ejecuta la tarea y descarga el motor Python al terminar', async () => {
  useResidency();
  await lifecycle.ensureModel('chat.gguf');
  events.length = 0;

  const outcome = await residency.runExclusiveTask(async () => { events.push('tarea'); return 'listo'; });
  assert.strictEqual(outcome.ran, true);
  assert.strictEqual(outcome.result, 'listo');
  assert.deepStrictEqual(events, ['unload-chat', 'tarea', 'unload-python']);
});

test('visión e imagen no entran mientras hay una reserva y vuelven al terminar', async () => {
  useResidency();
  let finish;
  const gate = new Promise((resolve) => { finish = resolve; });
  const running = residency.runExclusiveTask(async () => { await gate; });
  await tick();

  const vision = await residency.runVisionTask(async () => 'v');
  const image = await residency.runImageTask(async () => 'i');
  assert.strictEqual(vision.ran, false);
  assert.strictEqual(vision.skipped, 'exclusive');
  assert.strictEqual(image.ran, false);
  assert.match(image.notice, /doblaje/);

  finish();
  await running;
  const after = await residency.runImageTask(async () => 'i');
  assert.strictEqual(after.ran, true);
});
