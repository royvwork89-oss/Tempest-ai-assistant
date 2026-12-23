const test = require('node:test');
const assert = require('node:assert');
const { parseSegmentsJson } = require('../services/transcription/provider.whisper');

const sample = JSON.stringify({
  result: { language: 'es' },
  transcription: [
    { offsets: { from: 0, to: 3780 }, text: ' Hoy quiero explicarte.' },
    { offsets: { from: 3780, to: 5000 }, text: '   ' },
    { offsets: { from: 5000, to: 7250 }, text: ' La caché.' }
  ]
});

test('convierte milisegundos a segundos y detecta el idioma', () => {
  const result = parseSegmentsJson(sample);
  assert.strictEqual(result.language, 'es');
  assert.deepStrictEqual(result.segments, [
    { start: 0, end: 3.78, text: 'Hoy quiero explicarte.' },
    { start: 5, end: 7.25, text: 'La caché.' }
  ]);
});

test('suma el desplazamiento del trozo para que los tiempos sean del archivo completo', () => {
  const result = parseSegmentsJson(sample, 90);
  assert.strictEqual(result.segments[0].start, 90);
  assert.strictEqual(result.segments[1].end, 97.25);
});

test('sin resultado de idioma devuelve null y sin segmentos una lista vacía', () => {
  assert.deepStrictEqual(parseSegmentsJson('{}'), { language: null, segments: [] });
});
