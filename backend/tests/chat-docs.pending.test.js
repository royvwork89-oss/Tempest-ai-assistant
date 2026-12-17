const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const retriever = require('../services/chatdocs/chat-docs.retriever');
const service = require('../services/chatdocs/chat-docs.service');

const long = (word) => `${word} `.repeat(4000);
const gate = (message) => service.checkNoMatchGate({
  selection: { outcome: 'select', included: [{ id: 'a', name: 'a.txt' }] },
  readText: () => long('astronomia'),
  message,
  fragmentTokens: 500,
});

test('un verbo como "fue" no cuenta como palabra buscada', () => {
  assert.deepStrictEqual(retriever.pickFragments([{ text: 'aquello fue ayer' }, { text: 'otra cosa' }], '¿Y eso cuándo fue?', { budgetChars: 5000, previousIndexes: [1] }).source, 'previous');
});

test('pedir que se guarde el documento no activa la compuerta', () => {
  assert.strictEqual(gate('Guarda este documento'), null);
  assert.strictEqual(gate('guárdame el archivo, por favor.'), null);
});

test('una pregunta por algo que no está sigue activando la compuerta', () => {
  assert.ok(gate('¿dónde se guarda la llave?'));
});

test('"analiza estos documentos" es una pregunta global y dos largos pasan juntos', async () => {
  assert.strictEqual(retriever.isGlobalQuestion('Analiza estos documentos'), true);
  const dirInfo = { projectDir: fs.mkdtempSync(path.join(os.tmpdir(), 'chatdocs-')), chatId: 'c1' };
  const prepared = await service.prepareTurn({
    dirInfo,
    message: 'Analiza estos documentos',
    docFiles: ['uno', 'dos'],
    extractFull: async (word) => ({ name: `${word}.txt`, type: 'txt', content: long(word) }),
    provisionalBudgetChars: 12000,
    fragmentTokens: 500,
  });
  assert.strictEqual(prepared.shortCircuit, null);
  assert.strictEqual(prepared.selection.included.length, 2);
});

test('un texto largo sin líneas en blanco se parte sin perder nada', () => {
  const lines = Array.from({ length: 300 }, (_, i) => `Nota ${i + 1} sobre el faro: sin novedades en la sección ${i % 9}.`);
  lines.splice(150, 0, 'El faro fue inaugurado en 1907.');
  const text = lines.join('\n');
  const chunks = retriever.splitIntoChunks(text);
  assert.ok(chunks.length > 1);
  assert.strictEqual(chunks.reduce((sum, c) => sum + c.text.length, 0), text.length);
  assert.ok(chunks.some((c) => c.text.includes('1907')));
});
