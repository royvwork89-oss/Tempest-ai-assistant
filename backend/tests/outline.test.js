'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const outline = require('../services/context/outline');
const { selectFiles } = require('../services/context/file.selector');

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const manual = `Índice\nCapítulo I. Tema 1\n\n${ROMAN.map((n, i) => `CAPÍTULO ${n}. TEMA ${i + 1}\n\nEl personal revisa la regla ${i + 1}. ${'Cada área lleva un registro semanal. '.repeat(120)}`).join('\n\n')}`;
const block = (content, extra = {}) => ({ content, name: 'manual.txt', relPath: 'manual.txt', source: 'upload', includeWhenMentioned: true, ...extra });
const select = (question, extra = {}) => selectFiles({ blocks: [block(manual)], question, maxChars: 4800, ...extra });
const titles = (result) => new Set(result.blocks[0].content.match(/CAPÍTULO [IVX]+\. TEMA \d+/g));

test('los apartados salen una vez, del cuerpo y no del índice del principio', () => {
  const found = outline.headingsOf(manual);
  assert.equal(found.length, 12);
  assert.ok(found[0].start > 20);
  assert.equal(outline.headingsOf('El capítulo 3 explica con mucho detalle cómo se calculan las vacaciones de cada persona de la empresa según su antigüedad.').length, 0);
});

test('preguntar cuántos capítulos hay o pedir el resumen entrega los doce', () => {
  for (const question of ['¿Cuántos capítulos tiene el manual? Enuméralos con su título.', 'Haz un resumen del manual, capítulo por capítulo']) {
    for (const focused of [false, true]) {
      const result = select(question, { focused });
      assert.equal(result.report.mode, 'outline', question);
      assert.equal(titles(result).size, 12, question);
      assert.equal(result.report.used[0].notice, true);
      assert.ok(result.blocks[0].content.length <= 4800 + 600);
    }
  }
});

test('una pregunta de un dato o de un capítulo concreto no cambia', () => {
  for (const question of ['¿Cada cuánto se entrega el registro?', '¿De qué trata el capítulo XII?']) {
    assert.notEqual(select(question).report.mode, 'outline', question);
  }
  assert.equal(selectFiles({ blocks: [block('CAPÍTULO I. A\ntexto corto')], question: 'Haz un resumen', maxChars: 4800 }).report.used[0].completeness, 'full');
});

test('un documento largo leído a medias se avisa; con varios archivos no', () => {
  assert.equal(select('¿Cada cuánto se entrega el registro?').report.used[0].notice, true);
  const other = block('otra cosa distinta '.repeat(400), { name: 'b.txt', relPath: 'b.txt' });
  const several = selectFiles({ blocks: [block(manual), other], question: '¿Cada cuánto se entrega el registro?', maxChars: 4800 });
  assert.ok(several.report.used.every((u) => !u.notice));
});

const SENTENCES = (n) => `Cada área entrega su registro en la oficina ${100 + n}. Se revisa cada ${2 + n} semanas con el formato 3.5 de la casa. `;
const report = `ÍNDICE\n\n${ROMAN.map((r, i) => `CAPÍTULO ${r}. TEMA ${i + 1}\n\n${SENTENCES(i + 1).repeat(20)}`).join('\n\n')}`;
const pieces = (room) => outline.spread(report, outline.headingsOf(report), room).map((r) => report.slice(r.start, r.end).trimEnd());

test('el reparto por apartados acaba cada trozo en fin de frase y no pasa del espacio', () => {
  const parts = pieces(3000);
  assert.equal(parts.length, 12);
  for (const part of parts) assert.match(part, /\.$/);
  assert.doesNotMatch(parts.join('\n'), /formato 3\.$/m);
  assert.ok(outline.spread(report, outline.headingsOf(report), 3000).reduce((sum, r) => sum + r.end - r.start, 0) <= 3000);
  assert.match(parts[4], /oficina 105\./);
});

test('si no cabe ni una frase, corta en un espacio y no deja el apartado vacío', () => {
  const parts = pieces(600);
  assert.equal(parts.length, 12);
  for (const part of parts) assert.match(part, /CAPÍTULO [IVX]+\. TEMA \d+\s+\S+/);
});
