'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const store = require('../services/context/fragment.store');
const indexer = require('../services/context/folder.indexer');
const folderIndex = require('../services/context/folder.index');

const config = { enabled: true, model: { modelId: 'm' } };
const vector = (text) => Float32Array.from([/taller/.test(text) ? 1 : 0, /bodega/.test(text) ? 1 : 0, 0.1]);

function fakeEmbedder(calls) {
  return {
    isAvailable: () => true,
    describeModel: () => 'modelo:1',
    indexTexts: async ({ texts }) => { calls.push(texts.length); return texts.map(vector); },
    embedQuery: async ({ text }) => Array.from(vector(text)),
  };
}

const block = (relPath, lines, filler = 'relleno') => ({
  relPath,
  content: Array.from({ length: lines }, (_, i) => `Renglón ${i} de ${filler} ${relPath} con texto suficiente para ocupar lugar.`).join('\n'),
});

const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fragmentos-'));
  fs.mkdirSync(path.join(dir, 'context'));
  return dir;
};

test('los fragmentos son cortos y cubren el archivo entero', () => {
  const source = block('a.txt', 40);
  const fragments = folderIndex.fragmentsOf([source]);
  assert.ok(fragments.length > 5);
  assert.ok(fragments.every((f) => f.text.length <= 400));
  assert.equal(fragments.map((f) => f.text).join(''), source.content);
  assert.equal(folderIndex.fragmentsOf([{ relPath: 'b', content: 'x'.repeat(1000) }]).length, 3);
});

test('el almacén conserva los vectores entre aperturas y borra lo que sobra', () => {
  const dir = tempDir();
  store.add(dir, 'modelo:1', [['uno', Float32Array.from([1, 0])]]);
  store.add(dir, 'modelo:1', [['dos', Float32Array.from([0, 1])]]);
  store.reset();
  assert.deepEqual([...store.load(dir, 'modelo:1').keys()], ['uno', 'dos']);
  assert.equal(store.load(dir, 'otro').size, 0);
  store.prune(dir, new Set(['dos']));
  store.reset();
  assert.deepEqual(Array.from(store.load(dir, 'modelo:1').get('dos')), [0, 1]);
  assert.equal(store.load(dir, 'modelo:1').size, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('con muchos fragmentos se indexa aparte y con pocos al preguntar', async () => {
  indexer.setTiming({ pause: 1 });
  const dir = tempDir();
  const calls = [];
  const embedder = fakeEmbedder(calls);
  const small = [block('taller.txt', 10, 'taller'), block('otro.txt', 10)];
  const found = await folderIndex.rankFragments({ projectDataPath: dir, blocks: small, question: '¿Dónde está el taller?', config, embedder });
  assert.equal(found[0].relPath, 'taller.txt');
  assert.equal(calls.length, 1);

  const big = [...small, block('bodega.txt', 900, 'bodega')];
  const job = folderIndex.prepare({ projectDataPath: dir, blocks: big, config, embedder, busy: () => false });
  assert.equal(indexer.status(dir).state, 'running');
  await job;
  const { state, done, total } = indexer.status(dir);
  assert.deepEqual([state, done === total], ['done', true]);
  const after = await folderIndex.rankFragments({ projectDataPath: dir, blocks: big, question: '¿Qué hay en la bodega?', config, embedder });
  assert.equal(after[0].relPath, 'bodega.txt');

  folderIndex.prepare({ projectDataPath: dir, blocks: small, config, embedder });
  const kept = store.load(dir, 'modelo:1').size;
  assert.ok(kept >= folderIndex.fragmentsOf(small).length && kept < total);
  indexer.cancel(dir);
  indexer.setTiming();
  fs.rmSync(dir, { recursive: true, force: true });
});

test('el número de trozos por significado se puede pedir', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'frag-n-'));
  const blocks = Array.from({ length: 12 }, (_, i) => block(`t${i}.txt`, 10, 'taller'));
  const embedder = fakeEmbedder([]);
  const args = { projectDataPath: dir, blocks, question: '¿Dónde está el taller?', config, embedder };
  assert.equal((await folderIndex.rankFragments(args)).length, 4);
  assert.equal((await folderIndex.rankFragments({ ...args, limit: 8 })).length, 8);
  fs.rmSync(dir, { recursive: true, force: true });
});
