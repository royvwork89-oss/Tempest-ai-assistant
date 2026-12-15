'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { resolveServerUrl, DEFAULT_URL } = require('../../shell/serverUrl');

test('dirección del servidor: entorno, archivo y valor por defecto', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-url-'));
  try {
    assert.strictEqual(resolveServerUrl(dir, {}), DEFAULT_URL);
    fs.writeFileSync(path.join(dir, 'client.json'), JSON.stringify({ serverUrl: 'http://192.168.1.10:3005/ruta' }));
    assert.strictEqual(resolveServerUrl(dir, {}), 'http://192.168.1.10:3005');
    assert.strictEqual(resolveServerUrl(dir, { TEMPEST_SERVER_URL: 'http://otro:3005' }), 'http://otro:3005');
    assert.strictEqual(resolveServerUrl(dir, { TEMPEST_SERVER_URL: 'file:///c:/x' }), DEFAULT_URL);
    assert.strictEqual(resolveServerUrl(dir, { TEMPEST_SERVER_URL: '192.168.1.10' }), 'http://192.168.1.10:3005');
    assert.strictEqual(resolveServerUrl(dir, { TEMPEST_SERVER_URL: 'http://equipo' }), 'http://equipo:3005');
    assert.strictEqual(resolveServerUrl(dir, { TEMPEST_SERVER_URL: 'equipo:4000' }), 'http://equipo:4000');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
