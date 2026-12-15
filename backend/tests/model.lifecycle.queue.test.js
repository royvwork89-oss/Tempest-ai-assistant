'use strict';

const test = require('node:test');
const assert = require('node:assert');

const events = [];
const loads = [];
let loaded = null;
let gates = [];

const fakeEngine = {
  id: 'fake',
  describe: () => ({ id: 'fake' }),
  getStatus: () => ({ status: loaded ? 'ready' : 'error', progress: 1, error: null }),
  getLoadedModelInfo: () => (loaded ? { path: loaded } : null),
  load: async (path) => { loaded = path; loads.push(path); },
  unload: async () => { loaded = null; },
  generate: async (messages) => { events.push(`generate ${messages}`); return `reply ${messages}`; },
  stream: async function* (messages) {
    events.push(`start ${messages}`);
    await new Promise((resolve) => gates.push(resolve));
    yield messages;
    events.push(`end ${messages}`);
  },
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

const tick = () => new Promise((resolve) => setImmediate(resolve));

async function consume(name, options) {
  const out = [];
  for await (const token of lifecycle.stream(name, options)) out.push(token);
  return out;
}

async function openGate() {
  await tick();
  gates.shift()();
  await tick();
}

function reset() {
  events.length = 0;
  loads.length = 0;
  gates = [];
}

test('dos respuestas sobre el mismo modelo se atienden de una en una y en orden', async () => {
  reset();
  const notices = [];
  const hooks = (n) => ({ modelPath: 'm1', onQueued: () => notices.push(`queued ${n}`), onTurn: () => notices.push(`turn ${n}`) });
  const a = consume('A', hooks('A'));
  const b = consume('B', hooks('B'));
  const c = consume('C', hooks('C'));
  await tick();
  assert.deepStrictEqual(events, ['start A']);
  assert.deepStrictEqual(notices, ['queued B', 'queued C', 'turn A']);
  await openGate();
  await openGate();
  await openGate();
  assert.deepStrictEqual(await Promise.all([a, b, c]), [['A'], ['B'], ['C']]);
  assert.deepStrictEqual(events, ['start A', 'end A', 'start B', 'end B', 'start C', 'end C']);
  assert.strictEqual(lifecycle.getState().activeLeases, 0);
});

test('cancelar en espera no genera, no cambia de modelo ni retiene la cola', async () => {
  reset();
  const abort = new AbortController();
  const a = consume('A', { modelPath: 'm1' });
  const b = consume('B', { modelPath: 'm2', signal: abort.signal });
  const c = consume('C', { modelPath: 'm1' });
  await tick();
  abort.abort();
  assert.deepStrictEqual(await b, []);
  await openGate();
  await openGate();
  await Promise.all([a, c]);
  assert.deepStrictEqual(events, ['start A', 'end A', 'start C', 'end C']);
  assert.ok(!loads.includes('m2'));
});

test('una petición ya cancelada no genera y un fallo libera el turno', async () => {
  reset();
  const abort = new AbortController();
  abort.abort();
  assert.deepStrictEqual(await consume('X', { modelPath: 'm1', signal: abort.signal }), []);
  await assert.rejects(consume('Y', { modelPath: 'm1', onTurn: () => { throw new Error('boom'); } }), /boom/);
  assert.strictEqual(await lifecycle.generate('Z', { modelPath: 'm1' }), 'reply Z');
  assert.deepStrictEqual(events, ['generate Z']);
});

test('las tareas auxiliares sin modelPath no esperan turno', async () => {
  reset();
  const a = consume('A', { modelPath: 'm1' });
  await tick();
  assert.strictEqual(await lifecycle.generate('title'), 'reply title');
  await openGate();
  await a;
});
