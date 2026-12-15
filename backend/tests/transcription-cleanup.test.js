const test = require('node:test');
const assert = require('node:assert');
const { cleanTranscriptText } = require('../services/transcription/text.cleanup');

test('no separa los signos de apertura de su palabra', () => {
  assert.strictEqual(cleanTranscriptText('Listo. ¿Sabías esto? ¡ Claro!'), 'Listo.\n\n¿Sabías esto?\n\n¡Claro!');
});

test('no parte abreviaturas, decimales, millares ni direcciones', () => {
  const text = 'Del año 900 al 1200 d. C. según el Sr. Zorbal, mide 3.5 o 1,000 en sitio.com y ya.';

  assert.strictEqual(cleanTranscriptText(text), text);
});

test('agrega el espacio que falta y separa oraciones', () => {
  assert.strictEqual(cleanTranscriptText('Hola,mundo.Adiós\n  amigos.'), 'Hola, mundo.\n\nAdiós amigos.');
});

test('mantiene unidos los puntos suspensivos', () => {
  assert.strictEqual(cleanTranscriptText('Aquí... Vamos'), 'Aquí...\n\nVamos');
});
