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

test('un perfil que baja el contexto no usa la ventana ampliada', () => {
  const { allowsLargeContext, getLargeContextConfig } = require('../services/localai/token.profiles');
  const config = getLargeContextConfig('laptop');
  assert.strictEqual(allowsLargeContext(config, 4096), false);
  assert.strictEqual(allowsLargeContext(config, 8192), true);
  assert.strictEqual(allowsLargeContext(config, undefined), true);
  assert.strictEqual(allowsLargeContext(null, undefined), false);
});
