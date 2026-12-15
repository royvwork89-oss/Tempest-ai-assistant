'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { isAllowedOrigin } = require('../services/network.service');

test('solo la interfaz propia puede llamar al backend desde un navegador', () => {
  for (const origin of [undefined, 'null', 'file://', 'http://localhost:3005', 'http://127.0.0.1:3005']) {
    assert.strictEqual(isAllowedOrigin(origin, 'localhost:3005'), true, String(origin));
  }
  assert.strictEqual(isAllowedOrigin('http://192.168.1.10:3005', '192.168.1.10:3005'), true);
  assert.strictEqual(isAllowedOrigin('https://example.com', '192.168.1.10:3005'), false);
  assert.strictEqual(isAllowedOrigin('basura', 'localhost:3005'), false);
});
