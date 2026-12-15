const test = require('node:test');
const assert = require('node:assert');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const {
  sanitizeBaseName,
  buildFileName,
  suggestFileName,
  reserveOutputPath
} = require('../services/transcription/output.naming');

test('conserva acentos, espacios y paréntesis', () => {
  assert.strictEqual(buildFileName('Canción de río (demo).mp3', 'txt'), 'Canción de río (demo)-transcript.txt');
});

test('quita caracteres no válidos en Windows', () => {
  assert.strictEqual(sanitizeBaseName('a<b>c:d"e|f?g*h.m4a'), 'abcdefgh');
});

test('nombre vacío o reservado', () => {
  assert.strictEqual(sanitizeBaseName('???'), 'audio');
  assert.strictEqual(sanitizeBaseName('CON.wav'), '_CON');
});

test('recorta nombres largos', () => {
  assert.strictEqual(sanitizeBaseName(`${'x'.repeat(300)}.mp3`).length, 120);
});

test('no sobrescribe: agrega -2 y -3', async () => {
  const directory = await fsp.mkdtemp(path.join(os.tmpdir(), 'naming-'));

  try {
    const names = [];
    for (let i = 0; i < 3; i++) {
      names.push(path.basename(await reserveOutputPath(directory, 'Muestra.mp3', 'txt')));
    }

    assert.deepStrictEqual(names, ['Muestra-transcript.txt', 'Muestra-transcript-2.txt', 'Muestra-transcript-3.txt']);
    assert.strictEqual(suggestFileName(directory, 'Muestra.mp3', 'txt'), 'Muestra-transcript-4.txt');
  } finally {
    await fsp.rm(directory, { recursive: true, force: true });
  }
});
