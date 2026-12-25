const test = require('node:test');
const assert = require('node:assert');
const service = require('../services/chatdocs/chat-docs.service');

const text = Array.from({ length: 8 }, (_, i) => `Seccion ${i}. ${'relleno '.repeat(150)}`).join('\n\n');
const selection = { outcome: 'select', included: [{ id: 'd1', name: 'a.txt' }], excluded: [] };
const config = { enabled: true, model: { modelId: 'bge-m3' }, params: { threshold: { value: 0.45 } } };
const message = '¿Qué dice sobre el descanso?';
const found = (top) => async () => ({ order: [5, 1], top, lexical: false, indexed: false });
const run = (extra) => service.searchDocuments({ config, selection, readText: () => text, message, fragmentTokens: 700, search: found(0.6), ...extra });
const gate = (externalOrders) => service.checkNoMatchGate({ selection, readText: () => text, message, fragmentTokens: 700, externalOrders });

test('apagada, sin documentos largos o en una pregunta global no busca', async () => {
  assert.deepStrictEqual((await run({ config: { ...config, enabled: false } })).orders, {});
  assert.deepStrictEqual((await run({ config: undefined })).orders, {});
  assert.deepStrictEqual((await run({ fragmentTokens: 100000 })).orders, {});
  assert.deepStrictEqual((await run({ message: 'que habla este documento' })).orders, {});
  assert.deepStrictEqual((await run({ selection: { ...selection, compare: true } })).orders, {});
});

test('sobre el corte usa el orden y evita «no encontré»; bajo el corte no', async () => {
  const above = await run();
  assert.deepStrictEqual(above.orders, { d1: [5, 1] });
  assert.strictEqual(gate(above.orders), null);
  const below = await run({ search: found(0.3) });
  assert.deepStrictEqual(below.orders, {});
  assert.ok(gate(below.orders));
});

test('el bloque avisa de que puede estar dicho con otras palabras', () => {
  const out = service.renderForModel({ selection, readText: () => text, countTokens: (s) => Math.ceil(s.length / 4), budgetTokens: 900, query: message, fragmentTokens: 700, externalOrders: { d1: [5] } });
  assert.strictEqual(out.used[0].source, 'semantic');
  assert.ok(out.block.includes('Puede estar dicho con otras palabras'));
});
