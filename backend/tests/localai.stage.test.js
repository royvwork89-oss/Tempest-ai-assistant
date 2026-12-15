'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-stage-'));
process.env.APP_DATA_DIR = ROOT;
const { _stageModel } = require('../services/engine/localai.engine');

test('sin enlace duro copia sin bloquear y no deja archivos a medias', async (t) => {
  const source = path.join(ROOT, 'propio.gguf');
  fs.writeFileSync(source, Buffer.alloc(64 * 1024 * 1024, 1));
  t.mock.method(fs, 'linkSync', () => { throw Object.assign(new Error('EXDEV'), { code: 'EXDEV' }); });
  t.mock.method(fs, 'copyFileSync', () => { throw new Error('copia bloqueante'); });

  let ticked = false;
  setImmediate(() => { ticked = true; });
  const staged = await _stageModel(source);

  assert.equal(ticked, true);
  assert.equal(fs.statSync(path.join(staged.dir, 'propio.gguf')).size, 64 * 1024 * 1024);
  assert.equal(fs.existsSync(path.join(staged.dir, 'propio.gguf.part')), false);
});

test.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));
