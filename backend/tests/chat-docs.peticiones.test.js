const test = require('node:test');
const assert = require('node:assert/strict');
const retriever = require('../services/chatdocs/chat-docs.retriever');

test('las peticiones de cortesía y otros verbos sobre el documento entero son globales', () => {
  for (const q of [
    'analiza la transcripción', 'lee la transcripción y analízala', 'revisa la presentación',
    'quiero que analices este documento', 'necesito que revises este documento', 'podrías revisar el documento?',
    'me gustaría que leas el archivo', 'analiza bien este documento', 'describe el documento',
    'interpreta este documento', 'sintetiza el documento', '¿de qué se trata este documento?',
    '¿qué contiene el documento?', '¿cuál es la idea principal del documento?',
  ]) assert.equal(retriever.isGlobalQuestion(q), true, q);
});

test('con un tema concreto siguen buscando por fragmentos', () => {
  for (const q of [
    'explica la presentación de Newton', 'analiza la transcripción y dime qué dice Newton',
    '¿qué contiene el agua pesada?', 'describe el faro', 'describe el documento de Newton',
    '¿de qué se trata la relatividad?', '¿cuál es la idea principal de Newton?',
    'necesito que revises si aparece Newton en el documento', '¿qué dice la lista de precios?',
  ]) assert.equal(retriever.isGlobalQuestion(q), false, q);
});

test('«transcripción», «pdf» y «adjunto» no son palabras buscadas', () => {
  assert.deepEqual(retriever.queryWords('¿qué dice la transcripción?'), []);
  assert.deepEqual(retriever.queryWords('¿qué dice el pdf sobre Newton?').map((w) => w.word), ['newton']);
});
