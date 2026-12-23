const test = require('node:test');
const assert = require('node:assert');
const {
  mergeSegments, assignSlots, estimateSeconds, classifyFit, tempoFor, dropNoise
} = require('../services/dubbing/segments');
const { VOICE_LANGUAGES, isVoiceLanguage, normalizeTargets, getLanguage } = require('../services/dubbing/languages');

test('une fragmentos hasta cerrar la frase', () => {
  const merged = mergeSegments([
    { start: 0, end: 1.2, text: 'So today I want' },
    { start: 1.2, end: 2.6, text: 'to explain the cache.' },
    { start: 3, end: 5.5, text: 'It stores data.' }
  ]);
  assert.strictEqual(merged.length, 2);
  assert.deepStrictEqual(merged[0], { id: 1, start: 0, end: 2.6, text: 'So today I want to explain the cache.' });
  assert.strictEqual(merged[1].id, 2);
});

test('corta cuando hay un silencio largo o se pasa del máximo', () => {
  const silence = mergeSegments([
    { start: 0, end: 1, text: 'one' },
    { start: 4, end: 5, text: 'two' }
  ]);
  assert.strictEqual(silence.length, 2);

  const long = mergeSegments([
    { start: 0, end: 8, text: 'uno dos tres' },
    { start: 8, end: 14, text: 'cuatro cinco seis.' }
  ]);
  assert.strictEqual(long.length, 2);
});

test('descarta ruido, vacíos y repeticiones inventadas', () => {
  const kept = dropNoise([
    { start: 0, end: 1, text: '[BLANK_AUDIO]' },
    { start: 1, end: 2, text: '   ' },
    { start: 2, end: 3, text: '(música)' },
    { start: 3, end: 4, text: 'Gracias.' },
    { start: 4, end: 5, text: 'Gracias.' },
    { start: 5, end: 6, text: 'Gracias.' },
    { start: 6, end: 7, text: 'Gracias.' },
    { start: 8, end: 7, text: 'fin de tiempo inválido' }
  ]);
  assert.deepStrictEqual(kept.map(item => item.text), ['Gracias.', 'Gracias.']);
});

test('el hueco disponible llega hasta la frase siguiente y no pasa del archivo', () => {
  const slots = assignSlots([
    { id: 1, start: 0, end: 2, text: 'a' },
    { id: 2, start: 5, end: 6, text: 'b' }
  ], 6.5);
  assert.ok(Math.abs(slots[0].slotEnd - 4.85) < 1e-9);
  assert.strictEqual(slots[1].slotEnd, 6.5);
});

test('estima duración por idioma y clasifica el ajuste', () => {
  assert.strictEqual(estimateSeconds('x'.repeat(30), 'es'), 2);
  assert.strictEqual(estimateSeconds('x'.repeat(28), 'zz'), 2);
  assert.strictEqual(classifyFit(2, 2.5), 'ok');
  assert.strictEqual(classifyFit(3, 2.5), 'tight');
  assert.strictEqual(classifyFit(5, 2.5), 'long');
  assert.strictEqual(classifyFit(1, 0), 'long');
});

test('el tempo nunca ralentiza y se limita al máximo', () => {
  assert.deepStrictEqual(tempoFor(2, 3), { tempo: 1, fits: true, needsReview: false });
  assert.deepStrictEqual(tempoFor(3.3, 3), { tempo: 1.1, fits: true, needsReview: false });
  assert.deepStrictEqual(tempoFor(3.6, 3), { tempo: 1.2, fits: true, needsReview: true });
  const over = tempoFor(6, 3);
  assert.strictEqual(over.tempo, 1.3);
  assert.strictEqual(over.fits, false);
  assert.strictEqual(over.needsReview, true);
});

test('la lista de idiomas es la de la voz y se normaliza sin repetir', () => {
  assert.strictEqual(VOICE_LANGUAGES.length, 19);
  assert.ok(isVoiceLanguage('ES'));
  assert.ok(!isVoiceLanguage('ja'));
  assert.deepStrictEqual(normalizeTargets(['es', 'ES', 'fr', 'zh', '', null]), ['es', 'fr']);
  assert.deepStrictEqual(normalizeTargets('es'), []);
  assert.strictEqual(getLanguage('fr').english, 'French');
});
