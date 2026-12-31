'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-finish-'));
process.env.APP_DATA_DIR = ROOT;
const lifecycle = require('../services/engine/model.lifecycle');
const { streamToLocalAI } = require('../services/localai.service');

async function finishOf(t, reason) {
  t.mock.method(lifecycle, 'stream', async function* (_messages, options) {
    yield 'Hola, esto es una respuesta.';
    if (reason) options.onFinish?.({ reason });
  });
  const meta = {};
  for await (const _ of streamToLocalAI('cuéntame algo sobre los faros', { useMemory: false }, meta)) { /* consumir */ }
  return meta.finishReason;
}

test('una respuesta cortada por el tope de tokens se distingue de una que terminó sola', async (t) => {
  assert.equal(await finishOf(t, 'length'), 'length');
  assert.equal(await finishOf(t, null), 'stop');
});

test.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));
