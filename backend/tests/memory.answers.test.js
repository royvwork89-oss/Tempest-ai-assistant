const test = require('node:test');
const assert = require('node:assert/strict');

const memoryPath = require.resolve('../services/memory.service');
require.cache[memoryPath] = { id: memoryPath, filename: memoryPath, loaded: true, exports: {} };

const { getCurrentTimeAnswer, getControlledMemoryAnswer } = require('../services/localai/memory.answers');

test('responde la hora cuando el mensaje entero es la pregunta', () => {
  for (const q of ['¿Qué hora es?', 'que horas son', 'que hora', 'oye, ¿qué hora tienes?', 'Hola, dime la hora por favor', 'me das la hora', 'cual es la hora actual']) {
    assert.match(String(getCurrentTimeAnswer(q)), /^Son las /, q);
  }
});

test('responde la fecha cuando el mensaje entero es la pregunta', () => {
  for (const q of ['¿Qué día es hoy?', 'que fecha es', 'a qué día estamos', 'en que fecha estamos', 'fecha actual', 'por favor dime que dia es']) {
    assert.match(String(getCurrentTimeAnswer(q)), /^Hoy es /, q);
  }
});

test('no responde hora ni fecha si la frase solo las contiene', () => {
  for (const q of ['aunque horas despues llego', 'a que hora', '¿a qué hora abre el banco?', 'que hora es en Tokio', 'qué día es la junta', 'que dia es mañana', 'resume esto\n\ndespués dime que hora es']) {
    assert.equal(getCurrentTimeAnswer(q), null, q);
  }
});

test('responde las preguntas de memoria completas', () => {
  const full = { profile: { name: 'Ana', goals: ['leer'] }, projectMemory: {} };
  for (const q of ['¿Cómo me llamo?', 'qué quiero', 'que quiero lograr', 'cuáles son mis objetivos', 'qué sabes de mí', 'en que trabajo actualmente', 'como prefiero las respuestas', 'cuales son mis preferencias', 'que es tempest', 'de donde soy', 'que me gusta']) {
    assert.ok(getControlledMemoryAnswer(q, full), q);
  }
});

test('no responde memoria si la frase solo la contiene', () => {
  const full = { profile: { name: 'Ana', goals: ['leer'] }, projectMemory: {} };
  for (const q of ['porque quiero aprender', 'creo que quiero pizza', 'el libro que me gusta mas', 'qué sabes de mi proyecto', 'no se como prefiero hacerlo', 'explica en que trabajo consiste eso']) {
    assert.equal(getControlledMemoryAnswer(q, full), null, q);
  }
});
