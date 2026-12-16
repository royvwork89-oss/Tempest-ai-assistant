'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { resolveInstalled } = require('../services/model.router/installed.fallback');

const only = (...ids) => (id) => ids.includes(id);

test('usa el modelo pedido si está descargado', () => {
  const res = resolveInstalled('explain-deep', 'laptop', only('llama-3.2-3b-q8', 'qwen2.5-3b-q4'));
  assert.strictEqual(res.modelId, 'llama-3.2-3b-q8');
  assert.strictEqual(res.replaced, undefined);
});

test('con solo el modelo recomendado, todas las funciones de texto lo usan', () => {
  for (const alias of ['general-standard', 'explain-deep', 'doc-read', 'large-context', 'coder-heavy']) {
    const res = resolveInstalled(alias, 'laptop', only('qwen2.5-3b-q4'));
    assert.strictEqual(res.modelId, 'qwen2.5-3b-q4', alias);
    assert.strictEqual(res.alias, alias);
  }
});

test('código prefiere el modelo de código instalado', () => {
  const res = resolveInstalled('coder-patch', 'laptop', only('qwen2.5-coder-3b-q8', 'qwen2.5-3b-q4'));
  assert.strictEqual(res.modelId, 'qwen2.5-coder-3b-q8');
});

test('sin ningún modelo conserva el original para avisar la descarga', () => {
  const res = resolveInstalled('explain-deep', 'laptop', only());
  assert.strictEqual(res.modelId, 'llama-3.2-3b-q8');
});

test('visión no se sustituye por un modelo de texto', () => {
  const res = resolveInstalled('visual', 'laptop', only('qwen2.5-3b-q4'));
  assert.strictEqual(res.modelId, 'llava-1.6');
});
