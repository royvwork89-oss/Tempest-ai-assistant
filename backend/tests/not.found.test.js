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

test('las órdenes sobre la forma de la respuesta no se buscan en los archivos', () => {
  assert.equal(notFound.factWords('¿Cuántos capítulos tiene el manual? Enuméralos con su título.'), 'capítulos manual');
  assert.equal(notFound.factWords('¿Qué talleres hay? Lístalos y dime sus horarios.'), notFound.factWords('¿Qué talleres hay? sus horarios'));
  assert.equal(notFound.factWords('¿Cuántas salas hay? Menciónalas con sus nombres.'), 'salas');
  assert.match(notFound.factWords('¿Cuál es el título del contrato?'), /título contrato/);
  assert.match(notFound.factWords('¿Qué dice la lista de precios?'), /lista precios/);
});
