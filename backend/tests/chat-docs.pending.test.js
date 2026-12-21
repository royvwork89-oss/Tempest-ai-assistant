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

test('pedir que lea o revise el documento entero es global y no activa la compuerta', () => {
  for (const q of ['lee el documento y analisalo', 'analisa el documento que te di', 'revisa el archivo y dime lo importante', 'explícame el pdf que te mandé', 'analízalo', 'haz un análisis del documento', 'analiza los documentos y dime que de trata cada uno', 'hazme una lista de los nombres']) {
    assert.strictEqual(retriever.isGlobalQuestion(q), true, q);
    assert.strictEqual(gate(q), null, q);
  }
});

test('una petición con tema concreto no es global', () => {
  for (const q of ['revisa en qué año se inauguró el faro', 'explícame el riego', 'revisa el documento y dime en qué año se inauguró el faro', 'revísalo y dime qué dice del faro', 'analiza el documento, ¿habla de riego?', '¿qué dice la lista de precios?', 'explícame el pdf que te mandé sobre el riego', 'lee el documento y dime quién era Belcher']) {
    assert.strictEqual(retriever.isGlobalQuestion(q), false, q);
  }
  assert.ok(gate('revisa el documento y dime dónde se guarda la llave'));
});

test('"que habla este documento" sin «de» es global; con un tema, no', () => {
  for (const q of ['ahora explícame que habla este documento', 'explícame qué habla', 'dime que trata el archivo']) {
    assert.strictEqual(retriever.isGlobalQuestion(q), true, q);
    assert.strictEqual(gate(q), null, q);
  }
  for (const q of ['¿el documento que habla del faro dice algo de riego?', '¿qué habla el capitán sobre la tormenta?']) {
    assert.strictEqual(retriever.isGlobalQuestion(q), false, q);
  }
});

test('"ahora" no cuenta como palabra buscada', () => {
  assert.strictEqual(gate('¿y ahora qué dice?'), null);
});

test('un documento nuevo tras otro ya usado se marca para enviar sin historial', async () => {
  const dirInfo = { projectDir: fs.mkdtempSync(path.join(os.tmpdir(), 'chatdocs-')), chatId: 'c1' };
  const turn = async (message, docFiles) => {
    const prepared = await service.prepareTurn({
      dirInfo,
      message,
      docFiles,
      extractFull: async (word) => ({ name: `${word}.txt`, type: 'txt', content: long(word) }),
      provisionalBudgetChars: 12000,
      fragmentTokens: 500,
    });
    service.finalizeTurn({ dirInfo, usedIds: prepared.selection.included.map((d) => d.id) });
    return prepared.newDocsThisTurn;
  };
  assert.strictEqual(await turn('resume el documento', ['uno']), false);
  assert.strictEqual(await turn('¿y qué más dice?', []), false);
  assert.strictEqual(await turn('ahora explícame que habla este documento', ['dos']), true);
  assert.strictEqual(await turn('resume el documento', ['dos']), false);
});

test('solo las peticiones de comparar documentos activan la comparación', () => {
  for (const q of ['compáralo con el anterior', 'compáralo con lo anterior', 'compara con el anterior y dime las diferencias', '¿qué diferencias hay con el otro?', 'compara los dos documentos', 'compara lo que dicen de la inflación', '¿en qué se parecen ambos textos?']) {
    assert.strictEqual(retriever.isCompareRequest(q), true, q);
  }
  for (const q of ['¿cuál es la diferencia entre inflación y reheating?', 'compara el precio anterior con el actual', 'compara la inflación con el reheating', 'resume el documento']) {
    assert.strictEqual(retriever.isCompareRequest(q), false, q);
  }
});

test('al comparar entran los dos documentos largos y cada uno recibe su parte', async () => {
  const dirInfo = { projectDir: fs.mkdtempSync(path.join(os.tmpdir(), 'chatdocs-')), chatId: 'c1' };
  const texts = new Map();
  const turn = async (message, docFiles) => {
    const prepared = await service.prepareTurn({
      dirInfo,
      message,
      docFiles,
      extractFull: async (word) => ({ name: `${word}.txt`, type: 'txt', content: long(word) }),
      provisionalBudgetChars: 12000,
      fragmentTokens: 500,
    });
    for (const d of prepared.attachedNow) texts.set(d.id, long(d.name.replace('.txt', '')));
    service.finalizeTurn({ dirInfo, usedIds: prepared.selection.included.map((d) => d.id) });
    return prepared;
  };
  await turn('resume el documento', ['astronomia']);
  const prepared = await turn('compáralo con el anterior', ['botanica']);
  assert.strictEqual(prepared.compareTurn, true);
  const rendered = service.renderForModel({
    selection: prepared.selection,
    readText: (id) => texts.get(id),
    countTokens: (t) => Math.ceil(t.length / 4),
    budgetTokens: 4000,
    query: 'compáralo con el anterior',
    fragmentTokens: 500,
  });
  assert.strictEqual(rendered.used.length, 2);
  assert.ok(rendered.used.every((u) => u.sentChars > 3000));
  assert.ok(rendered.block.includes('pide COMPARAR'));
});

test('una comparación no se corta aunque la palabra no esté en los textos', () => {
  const selection = { outcome: 'select', compare: true, included: [{ id: 'a', name: 'a.txt' }, { id: 'b', name: 'b.txt' }] };
  assert.strictEqual(service.checkNoMatchGate({ selection, readText: () => long('astronomia'), message: 'compara lo que dicen del mantenimiento', fragmentTokens: 500 }), null);
  assert.ok(gate('¿qué dicen del mantenimiento?'));
});

test('comparar resume cada documento por separado y compara los resúmenes', async () => {
  const selection = { compare: true, included: [{ id: 'a', name: 'a.txt' }, { id: 'b', name: 'b.txt' }] };
  const texts = { a: long('astronomia'), b: long('botanica') };
  const seen = [];
  const progress = [];
  const run = (generate) => service.summarizeForCompare({
    selection,
    readText: (id) => texts[id],
    countTokens: (t) => Math.ceil(t.length / 4),
    windowTokens: 16384,
    query: 'compara lo que dicen del mantenimiento',
    generate,
    onProgress: (p) => progress.push(p.index || 0),
  });
  const result = await run(async (messages) => { seen.push(messages[1].content); return `resumen ${seen.length}`; });
  assert.ok(seen[0].includes('astronomia') && !seen[0].includes('botanica'));
  assert.ok(seen[1].includes('botanica') && !seen[1].includes('astronomia'));
  assert.ok(seen[0].includes('mantenimiento'));
  assert.ok(result.block.includes('[Documento 1: a.txt]\nresumen 1') && result.block.includes('[Documento 2: b.txt]\nresumen 2'));
  assert.deepStrictEqual(progress, [1, 2, 0]);
  assert.strictEqual(await run(async () => ''), null);
});

test('comparar entiende la cantidad escrita con número', () => {
  for (const q of ['compara los 3 documentos', 'compara os 3 documentos', 'compara los 3', 'compara los tres']) assert.ok(retriever.isCompareRequest(q), q);
  assert.ok(!retriever.isCompareRequest('compara los 3 lenguajes de programación'));
});
