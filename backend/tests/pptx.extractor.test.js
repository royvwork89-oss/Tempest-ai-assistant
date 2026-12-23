const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const JSZip = require('jszip');
const { extractText } = require('../services/attachment.service');

async function extract(files, originalname = 'a.pptx') {
  const zip = new JSZip();
  for (const [name, xml] of Object.entries(files)) zip.file(name, xml);
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pptx-')), 'a.pptx');
  fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer' }));
  return extractText({ path: file, originalname, size: 1 }, 9999);
}
const p = (...runs) => `<a:p>${runs.map((r) => `<a:r><a:rPr lang="es"/><a:t>${r}</a:t></a:r>`).join('')}</a:p>`;
const cell = (t) => `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${p(t)}</a:txBody><a:tcPr/></a:tc>`;
const row = (...cells) => `<a:tr h="370840">${cells.map(cell).join('')}</a:tr>`;

test('las tablas de una presentación conservan sus filas', async () => {
  const table = `<a:tbl><a:tblPr firstRow="1"/><a:tblGrid><a:gridCol w="1"/></a:tblGrid>${row('Mes', 'Ventas')}${row('Enero', '4821')}</a:tbl>`;
  const out = await extract({ 'ppt/slides/slide1.xml': `<p:sld>${table}</p:sld>` });
  assert.equal(out.error, undefined);
  assert.match(out.content, /\| Mes \| Ventas \|\n\| Enero \| 4821 \|/);
});

test('las palabras partidas se unen, los párrafos se separan y las entidades se leen', async () => {
  const out = await extract({ 'ppt/slides/slide1.xml': `<p:sld>${p('Ven', 'tas I&amp;D')}${p('Segundo')}</p:sld>` });
  assert.match(out.content, /Ventas I&D\nSegundo/);
});

test('las diapositivas siguen el orden de la presentación y cada nota va con la suya', async () => {
  const rel = (id, target) => `<Relationship Id="${id}" Target="${target}"/>`;
  const out = await extract({
    'ppt/presentation.xml': '<p:sldIdLst><p:sldId id="256" r:id="rId3"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst>',
    'ppt/_rels/presentation.xml.rels': rel('rId2', 'slides/slide1.xml') + rel('rId3', 'slides/slide2.xml'),
    'ppt/slides/slide1.xml': p('Cierre'),
    'ppt/slides/slide2.xml': p('Portada'),
    'ppt/slides/_rels/slide1.xml.rels': rel('r1', '../notesSlides/notesSlide2.xml'),
    'ppt/slides/_rels/slide2.xml.rels': rel('r1', '../notesSlides/notesSlide1.xml'),
    'ppt/notesSlides/notesSlide1.xml': p('nota de portada'),
    'ppt/notesSlides/notesSlide2.xml': p('nota de cierre'),
  });
  assert.match(out.content, /Diapositiva 1\nPortada\n#### Notas\nnota de portada\n\n### Diapositiva 2\nCierre\n#### Notas\nnota de cierre/);
});

test('sin relaciones se conserva el orden y la nota por número', async () => {
  const out = await extract({
    'ppt/slides/slide1.xml': p('Uno'), 'ppt/slides/slide2.xml': p('Dos'), 'ppt/notesSlides/notesSlide2.xml': p('nota dos'),
  });
  assert.match(out.content, /Diapositiva 1\nUno\n\n### Diapositiva 2\nDos\n#### Notas\nnota dos/);
});

test('el nombre con acentos del formulario se guarda legible', async () => {
  const out = await extract({ 'ppt/slides/slide1.xml': p('x') }, Buffer.from('Presentación.pptx').toString('latin1'));
  assert.equal(out.name, 'Presentación.pptx');
});
