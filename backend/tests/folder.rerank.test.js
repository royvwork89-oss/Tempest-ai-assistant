const test = require('node:test');
const assert = require('node:assert/strict');
const folderRerank = require('../services/context/folder.rerank');
const { selectFiles } = require('../services/context/file.selector');

const textOf = (x) => x;

test('reordena por puntaje y deja igual lo que pasa del límite de candidatos', async () => {
  folderRerank.setDeps({ open: async () => ({ context: { rankAll: async (_q, docs) => docs.map((d) => (d === 'b' ? 1 : 0)) }, close: async () => {} }) });
  assert.deepEqual(await folderRerank.rerank({ question: 'q', items: ['a', 'b', 'c'], textOf }), ['b', 'a', 'c']);
  const many = Array.from({ length: folderRerank.CANDIDATES + 2 }, (_, i) => `x${i}`);
  assert.deepEqual(await folderRerank.rerank({ question: 'q', items: many, textOf }), many);
  folderRerank.setDeps();
});

test('sin modelo devuelve el orden recibido', async () => {
  folderRerank.setDeps({ modelPath: () => 'no-existe.gguf' });
  assert.deepEqual(await folderRerank.rerank({ question: 'q', items: ['a', 'b'], textOf }), ['a', 'b']);
  folderRerank.setDeps();
});

test('la fusión respeta el orden que se le pide', () => {
  const block = (name) => ({ name, relPath: name, content: 'El turno revisa la caldera y firma. '.repeat(400), hash: name, includeWhenMentioned: true });
  const blocks = [block('a.txt'), block('b.txt')];
  const meaning = [{ relPath: 'a.txt', start: 0, end: 500 }, { relPath: 'b.txt', start: 0, end: 500 }];
  const r = selectFiles({ blocks, question: '¿Qué pasa con la tubería?', maxChars: 10500, meaning, fusion: true, reorder: (items) => items.slice().reverse() });
  assert.equal(r.report.used[0].name, 'b.txt');
});
