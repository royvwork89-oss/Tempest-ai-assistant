const test = require('node:test');
const assert = require('node:assert');
const retriever = require('../services/chatdocs/chat-docs.retriever');
const service = require('../services/chatdocs/chat-docs.service');

const chunks = ['el perro ladra', 'la fotosintesis usa luz', 'el gato duerme', 'las plantas fabrican comida', 'cierre del texto']
  .map((text) => ({ text }));
const pick = (query, extra) => retriever.pickFragments(chunks, query, { budgetChars: 5000, ...extra });

test('sin orden externo el resultado no cambia', () => {
  const base = pick('perro');
  assert.deepStrictEqual(pick('perro', { externalOrder: [] }), base);
  assert.deepStrictEqual(pick('perro', { externalOrder: undefined }), base);
  assert.deepStrictEqual(pick('perro', { externalOrder: [99, -1, 1.5] }), base);
});

test('el orden externo manda sobre BM25, sin repetidos ni fuera de rango', () => {
  const r = pick('perro', { externalOrder: [3, 3, 1, 99] });
  assert.strictEqual(r.source, 'semantic');
  assert.deepStrictEqual(r.indexes, [1, 3]);
});

test('el orden externo respeta el presupuesto', () => {
  const r = retriever.pickFragments(chunks, 'perro', { budgetChars: chunks[3].text.length, externalOrder: [3, 1] });
  assert.deepStrictEqual(r.indexes, [3]);
});

test('una pregunta global o sin palabras no usa el orden externo', () => {
  assert.strictEqual(pick('que habla este documento', { externalOrder: [3] }).source, 'none');
  assert.strictEqual(pick('y eso cuando fue', { externalOrder: [3], previousIndexes: [2] }).source, 'previous');
});

test('el bloque para el modelo usa el orden externo y no avisa de palabras ausentes', () => {
  const text = Array.from({ length: 12 }, (_, i) => `Seccion ${i}. ${'relleno '.repeat(150)}`).join('\n\n');
  const total = retriever.splitIntoChunks(text).length;
  const args = {
    selection: { included: [{ id: 'd1', name: 'a.txt' }], excluded: [] },
    readText: () => text,
    countTokens: (s) => Math.ceil(s.length / 4),
    budgetTokens: 900,
    fragmentTokens: 700,
    query: 'fotosintesis',
  };
  const without = service.renderForModel(args);
  assert.deepStrictEqual(service.renderForModel({ ...args, externalOrders: {} }), without);
  const out = service.renderForModel({ ...args, externalOrders: { d1: [total - 1] } });
  assert.strictEqual(out.used[0].source, 'semantic');
  assert.ok(out.used[0].fragmentIndexes.includes(total - 1));
  assert.ok(out.block.includes('tratan de lo que preguntas'));
  assert.ok(!out.block.includes('NO aparecen'));
});
