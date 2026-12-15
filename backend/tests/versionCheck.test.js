'use strict';

const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const { API_VERSION } = require('../config/apiVersion');
const { checkServerVersion } = require('../../shell/versionCheck');

async function serve(status, body, run) {
  const server = http.createServer((req, res) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(body));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

test('el cliente solo acepta un servidor con el mismo contrato', async () => {
  await serve(200, { app: '9.0.0', api: API_VERSION }, async (url) => {
    assert.strictEqual((await checkServerVersion(url)).compatible, true);
  });
  await serve(200, { app: '9.0.0', api: API_VERSION + 1 }, async (url) => {
    assert.strictEqual((await checkServerVersion(url)).compatible, false);
  });
  await serve(404, {}, async (url) => {
    assert.strictEqual((await checkServerVersion(url)).compatible, false);
  });
});
