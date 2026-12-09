'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const retriever = require('../services/chatdocs/chat-docs.retriever');
const { checkNoMatchGate } = require('../services/chatdocs/chat-docs.service');

const TEXT = [
  'Un receptor GPS calcula su posición comparando las señales horarias que envían varios satélites en órbita.',
  'Newton imaginaba un tiempo absoluto, igual para cualquier observador sin importar dónde estuviera.',
  'Un muon creado en la alta atmósfera alcanza el suelo porque, visto desde la Tierra, su reloj interno va lento.',
  'Junto a una masa enorme el tiempo avanza con menos prisa, un efecto que los relojes atómicos ya detectaron.',
].join('\n\n');

const gate = (message) => checkNoMatchGate({
  selection: { outcome: 'select', included: [{ id: 'doc1', name: 'relatividad.txt' }] },
  readText: () => TEXT,
  message,
  fragmentTokens: 20,
});

test('isSmallTalk reconoce saludos y no preguntas', () => {
  assert.equal(retriever.isSmallTalk('hola'), true);
  assert.equal(retriever.isSmallTalk('gracias'), true);
  assert.equal(retriever.isSmallTalk('hola, ¿quién era Newton?'), false);
  assert.equal(retriever.isSmallTalk('hola quién era Newton'), false);
});

test('BM25 pone primero el fragmento que menciona a Newton', () => {
  const chunks = retriever.splitIntoChunks(TEXT, 100);
  assert.equal(chunks.length, 4);
  const { ranked } = retriever.rankChunks(chunks, '¿quién era Newton?');
  assert.match(chunks[ranked[0].index].text, /Newton/);
});

test('la compuerta actúa si ninguna palabra de la pregunta está en el documento', () => {
  assert.deepEqual(gate('¿Qué dice sobre las Islas Belcher?'), {
    words: ['islas', 'belcher'],
    names: ['relatividad.txt'],
  });
});

test('coincidencia parcial: solo se marca ausente la palabra que falta', () => {
  const message = '¿Qué dice sobre los muones y los volcanes?';
  const { missing } = retriever.findMissingWords(TEXT, message);
  assert.deepEqual(missing.map((w) => w.word), ['volcanes']);
  assert.equal(gate(message), null);
});
