const test = require('node:test');
const assert = require('node:assert');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const {
  parseVocabulary,
  buildPrompt,
  compileVocabulary,
  createVocabularyProvider
} = require('../services/transcription/vocabulary.provider');
const { converters } = require('../services/transcription/whisper.argument');

test('lee secciones con BOM, CRLF y comentarios', () => {
  const parsed = parseVocabulary('\uFEFF# nota\r\n[vocabulario]\r\nZorbalí\r\n\r\n[Reemplazos]\r\nsorbali => Zorbalí\r\nsin flecha\r\n');

  assert.deepStrictEqual(parsed.terms, ['Zorbalí']);
  assert.deepStrictEqual(parsed.replacements, [{ from: 'sorbali', to: 'Zorbalí' }]);
});

test('una línea entre corchetes no corta la lista', () => {
  const parsed = parseVocabulary('[vocabulario]\nZorbalí\n[inaudible]\nQuendra\n');

  assert.deepStrictEqual(parsed.terms, ['Zorbalí', '[inaudible]', 'Quendra']);
});

test('recorta el prompt conservando los primeros términos', () => {
  const terms = Array.from({ length: 200 }, (_, index) => `termino${index}`);
  const { prompt, used } = buildPrompt(terms);

  assert.ok(used > 0 && used < 200);
  assert.ok(prompt.startsWith('termino0, termino1'));
  assert.ok(Buffer.byteLength(prompt) <= 360);
});

test('reemplaza por palabra completa, el más largo primero y en una pasada', () => {
  const { apply } = compileVocabulary('[reemplazos]\nrio => Río\nrio bravo => Río Bravo\nrío => mar\n');

  assert.strictEqual(apply('El rio bravo y el rio. Mario no.'), 'El Río Bravo y el Río. Mario no.');
});

test('trata igual los apóstrofos y respeta la mayúscula inicial', () => {
  const { apply } = compileVocabulary("[reemplazos]\nd'arlo => darlo\n");

  assert.strictEqual(apply('D’arlo vino. Voy a d‘arlo.'), 'Darlo vino. Voy a darlo.');
});

test('sin términos ni reemplazos no cambia nada', () => {
  const vocabulary = compileVocabulary('# vacío\n');

  assert.strictEqual(vocabulary.prompt, '');
  assert.strictEqual(vocabulary.apply('igual'), 'igual');
});

test('convierte el argumento a los bytes que espera whisper', () => {
  assert.strictEqual(Buffer.from(converters.cp1252('ñá'), 'latin1').toString('utf8'), 'ñá');
  assert.strictEqual(converters.plain('Quiñónez'), 'Quinonez');
});

test('guarda un vocabulario por usuario sin salir de su carpeta', async () => {
  const directory = await fsp.mkdtemp(path.join(os.tmpdir(), 'vocab-'));

  try {
    const provider = createVocabularyProvider({ directory });

    assert.strictEqual(await provider.load('u1'), null);
    await provider.write('u1', '[vocabulario]\nZorbalí\n');
    assert.strictEqual((await provider.load('u1')).prompt, 'Zorbalí.');
    assert.strictEqual(await provider.load('u2'), null);
    await provider.write('../María', '[vocabulario]\nOtro\n');
    assert.strictEqual((await fsp.readdir(directory)).length, 2);
    await assert.rejects(provider.read(''));
    await provider.remove('u1');
    assert.strictEqual(await provider.load('u1'), null);
  } finally {
    await fsp.rm(directory, { recursive: true, force: true });
  }
});
