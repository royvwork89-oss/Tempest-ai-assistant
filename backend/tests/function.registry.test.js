const test = require('node:test');
const assert = require('node:assert');
const { FUNCTION_KEYS, functionForTask, normalizeFunctions } = require('../services/model.router/function.registry');
const { detect } = require('../services/model.router/task.detector');

test('cada tarea del detector tiene su función', () => {
  assert.strictEqual(functionForTask('coder-patch'), 'patch');
  assert.strictEqual(functionForTask('large-context'), 'documents');
  assert.strictEqual(functionForTask('desconocida'), 'general');
  assert.strictEqual(FUNCTION_KEYS[0], 'general');
});

test('el detector informa qué disparador actuó', () => {
  const res = detect({ rawMessage: 'escribe una función que sume', mode: 'general' });
  assert.strictEqual(res.profile, 'coder-fast');
  assert.strictEqual(res.matchedTrigger, 'función');
});

test('la función única de código pasa a las tres de código', () => {
  const out = normalizeFunctions({ general: { a: 1 }, code: { b: 2 } });
  assert.deepStrictEqual(Object.keys(out).sort(), ['codeFast', 'codeHeavy', 'general', 'patch']);
  assert.notStrictEqual(out.codeFast, out.codeHeavy);
});
