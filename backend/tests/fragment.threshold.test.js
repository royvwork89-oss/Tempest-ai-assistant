const test = require('node:test');
const assert = require('node:assert');
const { getDocFragmentTokens } = require('../services/localai/token.profiles');

test('el umbral de fragmentos no pasa de la mitad del contexto', () => {
  assert.strictEqual(getDocFragmentTokens('laptop', 8192), 3000);
  assert.strictEqual(getDocFragmentTokens('laptop', 4096), 2048);
  assert.strictEqual(getDocFragmentTokens('desktop', 2048), 1024);
  assert.strictEqual(getDocFragmentTokens('laptop'), 3000);
  assert.strictEqual(getDocFragmentTokens('otro', 4096), null);
});
