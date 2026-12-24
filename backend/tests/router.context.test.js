const test = require('node:test');
const assert = require('node:assert/strict');

const { detectBestModel } = require('../services/model.router');
const { isDocumentContext } = require('../services/model.router/task.detector');

const fnOf = (rawMessage, contextFileTypes, extra = {}) =>
  detectBestModel({ rawMessage, contextFileTypes, ...extra }).taskFn;

test('en un proyecto documental un pedido de código en General va a Explicación', () => {
  assert.equal(fnOf('refactoriza el temario', ['pdf', 'docx']), 'explain');
  assert.equal(fnOf('escribe una función que sume', ['pdf', 'docx']), 'explain');
});

test('en un proyecto documental un mensaje normal sigue en General', () => {
  assert.equal(fnOf('hola', ['pdf', 'docx']), 'general');
});

test('con archivos de código, empate o sin archivos no cambia', () => {
  for (const types of [['js', 'ts', 'md'], ['pdf', 'js'], []]) {
    assert.equal(fnOf('refactoriza el temario', types), 'codeHeavy', types.join());
    assert.equal(fnOf('escribe una función que sume', types), 'codeFast', types.join());
  }
});

test('el modo Código y los documentos del chat no cambian', () => {
  assert.equal(fnOf('escribe una función que sume', ['pdf'], { mode: 'coder' }), 'codeFast');
  assert.equal(fnOf('hola', ['pdf'], { hasChatDocs: true }), 'documents');
});

const { detectMode } = require('../services/mode.router');

const asInApp = (rawMessage, contextFileTypes, extra = {}) => {
  const { mode, variant } = detectMode({ rawMessage, documentProject: isDocumentContext(contextFileTypes), ...extra });
  return { mode, fn: fnOf(rawMessage, contextFileTypes, { mode, variant }) };
};

test('en automático un proyecto documental no pasa a modo Código', () => {
  assert.deepEqual(asInApp('refactoriza el temario', ['pdf']), { mode: 'general', fn: 'explain' });
  assert.deepEqual(asInApp('escribe una carta', ['pdf']), { mode: 'general', fn: 'general' });
  assert.equal(asInApp('crea un resumen', ['pdf'], { files: [{ originalname: 'a.pdf' }] }).mode, 'explain');
  assert.equal(asInApp('explica y corrige el temario', ['pdf']).mode, 'explain');
});

test('el modo manual, el snapshot, el código adjunto y los proyectos de código siguen en Código', () => {
  assert.equal(asInApp('refactoriza el temario', ['pdf'], { configMode: 'coder' }).mode, 'coder');
  assert.equal(asInApp('refactoriza el temario', ['pdf'], { hasProjectContext: true }).mode, 'coder');
  assert.equal(asInApp('corrige esto', ['pdf'], { files: [{ originalname: 'a.js' }] }).mode, 'coder');
  assert.equal(asInApp('refactoriza el temario', ['js']).mode, 'coder');
  assert.equal(asInApp('refactoriza el temario', []).mode, 'coder');
});
