const test = require('node:test');
const assert = require('node:assert');
const { isVramError, VRAM_ERROR_MESSAGE } = require('../utils/vramError');

test('reconoce los errores de falta de memoria de video', () => {
  const byName = new Error('x');
  byName.name = 'InsufficientMemoryError';
  assert.strictEqual(isVramError(byName), true);
  assert.strictEqual(isVramError(new Error('A context size of 512 is too large for the available VRAM')), true);
  assert.strictEqual(isVramError(new Error('Not enough VRAM to fit the model with the specified settings')), true);
  assert.strictEqual(isVramError(new Error('Failed to create context')), true);
});

test('no confunde otros errores con falta de memoria', () => {
  assert.strictEqual(isVramError(new Error('ENOENT')), false);
  assert.strictEqual(isVramError(undefined), false);
  assert.match(VRAM_ERROR_MESSAGE, /memoria de video/);
});
