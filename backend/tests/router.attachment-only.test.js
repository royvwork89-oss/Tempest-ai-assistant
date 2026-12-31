const test = require('node:test');
const assert = require('node:assert');
const { isAttachmentOnly } = require('../services/mode.router');

test('un envío sin texto o con la frase por defecto es solo adjunto', () => {
    for (const m of ['', '   ', undefined, 'Analiza los archivos adjuntos.', 'analiza los archivos adjuntos.',
        'ANALIZA LOS ARCHIVOS ADJUNTOS.', '  Analiza los archivos adjuntos.  ']) {
        assert.strictEqual(isAttachmentOnly(m), true, String(m));
    }
});

test('una pregunta real no es solo adjunto', () => {
    for (const m of ['¿qué dice esta imagen?', 'Analiza los archivos adjuntos y dime el total']) {
        assert.strictEqual(isAttachmentOnly(m), false, m);
    }
});
