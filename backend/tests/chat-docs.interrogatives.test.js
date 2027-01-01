'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { findMissingWords, tokenize } = require('../services/chatdocs/chat-docs.retriever');

const text = 'A la ceremonia de inauguración asistieron 240 personas.';

test('«cuántos» no cuenta como palabra ausente del documento', () => {
  assert.deepStrictEqual(findMissingWords(text, '¿Y cuántos eran?').missing, []);
  assert.deepStrictEqual(findMissingWords(text, '¿Cuántas personas asistieron?').missing, []);
  assert.deepStrictEqual(tokenize('cuánto cuánta cuántos cuántas'), []);
});

test('una palabra de tema ausente se sigue avisando', () => {
  assert.deepStrictEqual(findMissingWords(text, '¿Cuántos barcos llegaron?').missing.map((w) => w.word), ['barcos', 'llegaron']);
});
