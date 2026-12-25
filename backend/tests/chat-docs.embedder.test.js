const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const store = require('../services/chatdocs/chat-docs.store');
const embedder = require('../services/chatdocs/doc.embedder');
const residency = require('../services/engine/gpu.residency');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-vec-'));
const modelPath = path.join(dir, 'modelo.gguf');
fs.writeFileSync(modelPath, 'x');

const dirInfo = { projectDir: dir, chatId: 'chat-1' };
const text = ['gato', 'perro', 'pez', 'loro'].map((animal) => `Sobre el ${animal}. ${'relleno '.repeat(160)}`).join('\n\n');
const saved = store.saveDocument(dirInfo, { name: 'animales.txt', type: 'text/plain', content: text });
const docId = saved.entry.id;

const vectorOf = (value) => ['gato', 'perro', 'pez', 'loro'].map((animal) => (value.includes(animal) ? 1 : 0.01));
const loads = [];
const llama = {
  gpu: 'cuda',
  loadModel: async (options) => {
    loads.push(options.gpuLayers === 0 ? 'cpu' : 'gpu');
    return {
      createEmbeddingContext: async () => ({ getEmbeddingFor: async (value) => ({ vector: vectorOf(value) }), dispose: async () => {} }),
      dispose: async () => {}
    };
  }
};
const fake = (extra = {}) => embedder.setDeps({
  llama: async () => llama,
  modelPath: () => modelPath,
  residency: { runEmbedTask: async (task) => ({ ran: true, result: await task() }) },
  ...extra
});
const search = (extra = {}) => embedder.search({ dirInfo, docId, text, query: 'háblame del pez', modelId: 'bge-m3', ...extra });

test.after(async () => {
  await embedder.release();
  embedder.setDeps(null);
  residency.setDeps(null);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('indexa la primera vez y después reutiliza el índice', async () => {
  fake();
  const first = await search();
  assert.strictEqual(first.indexed, true);
  assert.strictEqual(first.order[0], 2);
  assert.ok(first.top > 0.99);
  assert.deepStrictEqual(loads, ['gpu', 'cpu']);
  const second = await search();
  assert.strictEqual(second.indexed, false);
  assert.deepStrictEqual(loads, ['gpu', 'cpu']);
});

test('si el texto cambia se vuelve a indexar', async () => {
  fake();
  const result = await search({ text: `${text}\n\nSobre nada más.` });
  assert.strictEqual(result.indexed, true);
});

test('sin modelo, sin GPU libre o con error devuelve null', async () => {
  fake({ modelPath: () => path.join(dir, 'no-existe.gguf') });
  assert.strictEqual(await search(), null);
  fake({ residency: { runEmbedTask: async () => ({ ran: false, result: null }) } });
  assert.strictEqual(await search({ text: `${text}\n\nOtra versión.` }), null);
  await embedder.release();
  fake({ llama: async () => { throw new Error('sin motor'); } });
  assert.strictEqual(await search(), null);
});

test('alterna las dos listas sin repetir', () => {
  assert.deepStrictEqual(embedder.interleave([3, 1, 2], [1, 4]), [3, 1, 4, 2]);
  assert.deepStrictEqual(embedder.interleave([], [5]), [5]);
});

test('indexar libera el chat dentro de su turno y lo respeta si no se puede', async () => {
  const calls = [];
  const lifecycle = {
    runExclusive: async (task) => ({ ran: true, result: await task() }),
    getState: () => ({ activePath: 'm.gguf', engine: { id: 'ollama' } }),
    unload: async () => { calls.push('unload'); }
  };
  residency.setDeps({ lifecycle });
  const done = await residency.runEmbedTask(async () => { calls.push('task'); return 7; });
  assert.deepStrictEqual([done.ran, done.result, calls], [true, 7, ['unload', 'task']]);
  residency.setDeps({ lifecycle: { ...lifecycle, unload: async () => { throw Object.assign(new Error('x'), { code: 'MODEL_BUSY' }); } } });
  assert.strictEqual((await residency.runEmbedTask(async () => 1)).ran, false);
});
