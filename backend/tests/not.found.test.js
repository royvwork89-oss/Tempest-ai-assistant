const test = require('node:test');
const assert = require('node:assert/strict');
const notFound = require('../services/context/not.found');

test('solo las preguntas de un dato concreto pueden cortarse', () => {
  for (const q of ['¿Cuánto dan de vales de gasolina?', '¿Cada cuándo se checan los apagafuegos?', '¿Quién firma el reporte?', '¿A qué hora abren?', 'y dónde se guarda']) {
    assert.ok(notFound.isFactQuestion(q), q);
  }
  for (const q of ['¿Qué es una API?', 'Escribe una función que sume', 'Explícame cuándo usar let', 'En general: ¿quién pintó la Mona Lisa?', '¿Cuánto dijiste que era?', '¿Cuánto es 12 x 8?', 'Hola']) {
    assert.equal(notFound.isFactQuestion(q), false, q);
  }
});

test('las palabras de apoyo no cuentan y el aviso menciona lo recortado', () => {
  assert.equal(notFound.factWords('¿Cuánto dan de vales de gasolina?'), 'vales gasolina');
  assert.match(notFound.notice({ words: ['vales'], truncated: true }), /quedó fuera/);
  assert.doesNotMatch(notFound.notice({ words: ['vales'], truncated: false }), /quedó fuera/);
});
