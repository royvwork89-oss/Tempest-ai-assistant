'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { isBareTopic, isContinueRequest } = require('../utils/short.topic');

test('pedir que continúe no se reescribe como tema nuevo', () => {
  for (const text of ['continúa', 'Continua', 'sigue', 'sigue por favor', 'continuar', 'prosigue']) {
    assert.equal(isBareTopic(text), false, text);
  }
  for (const text of ['continúa', 'Continue.', 'sigue por favor', 'termina la respuesta']) assert.equal(isContinueRequest(text), true, text);
  for (const text of ['sigue vigente el contrato', 'continúa el juicio 25', 'Roma']) assert.equal(isContinueRequest(text), false, text);
});

test('Ollama informa si la respuesta se cortó por el tope de tokens', async (t) => {
  let doneReason = 'length';
  let finalNewline = true;
  const server = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      if (req.url === '/api/chat') {
        const last = JSON.stringify({ done: true, done_reason: doneReason });
        return res.end(`${JSON.stringify({ message: { content: 'hola' } })}\n${last}${finalNewline ? '\n' : ''}`);
      }
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ models: [], version: '0', status: 'success' }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  process.env.OLLAMA_URL = `http://127.0.0.1:${server.address().port}`;

  const file = path.join(os.tmpdir(), `tempest-finish-${process.pid}.gguf`);
  fs.writeFileSync(file, 'x');
  const engine = require('../services/engine/ollama.engine');
  t.after(async () => {
    await engine.unload().catch(() => {});
    server.closeAllConnections();
    server.close();
    fs.rmSync(file, { force: true });
  });

  server.prependListener('request', (req) => { if (req.url === '/api/create') req.resume(); });
  await engine.load(file);

  for (const [sent, expected, newline] of [['length', 'length', true], ['stop', 'stop', true], ['length', 'length', false]]) {
    doneReason = sent;
    finalNewline = newline;
    const reasons = [];
    const tokens = [];
    for await (const token of engine.stream([{ role: 'user', content: 'x' }], { onFinish: ({ reason }) => reasons.push(reason) })) tokens.push(token);
    assert.deepEqual(tokens, ['hola']);
    assert.deepEqual(reasons, [expected]);
  }
});
