'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { documentSource } = require('../services/documentSource');

const history = [
  { role: 'user', content: 'dame una receta' },
  { role: 'assistant', content: '## Receta\n**Huevos** y leche' },
  { role: 'assistant', content: '📄 Documento generado\nReceta · PDF' },
];

test('«hazlo en un documento» usa la última respuesta del chat', () => {
  assert.deepStrictEqual(documentSource('hazlo en un documento word', history), { text: 'Receta\nHuevos y leche', transform: false });
  assert.strictEqual(documentSource('resume eso en un pdf', history).transform, true);
});

test('un pedido con tema propio o sin historial se redacta como antes', () => {
  for (const prompt of ['genera un pdf sobre la fotosíntesis', 'pon esto en un pdf: hola', 'explícame eso y genera un pdf',
    'genera un pdf sobre Marte y hazlo formal', 'un documento acerca de Marte, eso en word']) {
    assert.strictEqual(documentSource(prompt, history), null, prompt);
  }
  assert.strictEqual(documentSource('hazlo en un documento word', []), null);
});
