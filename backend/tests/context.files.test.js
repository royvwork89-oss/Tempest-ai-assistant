const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { selectFiles } = require('../services/context/file.selector');
const { assemble } = require('../services/context/assembler');
const { detect } = require('../services/model.router/task.detector');
const linked = require('../services/context/linked-folder.service');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ctxf-'));
const fill = (n, t) => { let s = ''; for (let i = 0; s.length < n; i++) s += `${t} ${i}. El turno revisa la caldera y firma el registro del día.\n${i % 8 === 7 ? '\n' : ''}`; return s; };
const DATO = 'El filtro de la bomba Kestrel se cambia cada 17 días.';
const long = `${fill(12000, 'Registro')}\n${DATO}\n\n${fill(12000, 'Bitácora')}`;
const Q = '¿Cada cuánto se cambia el filtro de la bomba Kestrel?';
const block = (name, content, extra = {}) => ({ id: name, name, relPath: name, includeWhenMentioned: true, content, source: 'upload', hash: name, ...extra });
const run = (blocks, question, maxChars = 10500) => selectFiles({ blocks, question, maxChars });

test('encuentra el dato del medio y solo envía su archivo', () => {
  const r = run([block('actas.txt', fill(300000, 'Acta')), block('manual.txt', long)], Q);
  assert.deepEqual(r.report.used.map((u) => u.name), ['manual.txt']);
  assert.ok(r.blocks[0].content.includes(DATO));
  assert.ok(r.report.sentChars <= 10500);
});

test('máximo tres fragmentos por archivo y seis en total', () => {
  const many = (t) => fill(40000, `Kestrel ${t}`);
  const r = run(['a.txt', 'b.txt', 'c.txt'].map((n) => block(n, many(n))), 'háblame de la Kestrel');
  assert.ok(r.report.sentChars <= 6 * 2200);
  assert.ok(r.report.used.length >= 2);
  for (const u of r.report.used) assert.ok(u.sentChars <= 3 * 2200);
});

test('los «siempre» no pasan de la mitad y se avisa lo que no cupo', () => {
  const r = run([...Array(20)].map((_, i) => block(`s${i}.txt`, fill(9000, `S${i}`), { alwaysInclude: true })).concat(block('manual.txt', long)), Q);
  assert.ok(r.report.used.filter((u) => u.always).reduce((a, u) => a + u.sentChars, 0) <= 5250);
  assert.ok(r.report.omitted.length > 0);
  assert.ok(r.blocks.some((b) => b.content.includes(DATO)));
});

test('duplicados, pregunta global y pregunta sin coincidencias', () => {
  assert.equal(run([block('a.txt', long, { hash: 'x' }), block('b.txt', long, { hash: 'x' })], Q).blocks.length, 1);
  const g = run([block('a.txt', long), block('b.txt', 'Menú: sopa.')], 'Resume los archivos del proyecto');
  assert.match(g.note, /a\.txt, b\.txt/);
  assert.equal(g.blocks.length, 2);
  const n = run([block('a.txt', long)], '¿Quién pintó la Mona Lisa?');
  assert.equal(n.blocks.length, 0);
  assert.match(n.note, /Ninguna palabra/);
  assert.match(run([block('a.txt', long)], Q, 500).note, /no cupo/);
});

test('escaneo completo, saludo sin contexto y contenido entero en disco', async () => {
  const root = tmp(); const data = tmp();
  fs.writeFileSync(path.join(root, 'manual.txt'), long);
  await linked.generateLinkedFolderIndex(data, root);
  const entry = linked.loadLinkedFolderManifest(data).files['manual.txt'];
  assert.equal(entry.charCount, long.length);
  const items = [{ id: 'f_1', source: 'linked-folder', name: 'manual.txt', relPath: 'manual.txt', enabled: true }];
  const ask = (question) => assemble({ items, projectDataPath: data, settings: {}, userMessage: question, question, dynamicMaxChars: 17000, filesMaxChars: 10500 });
  assert.ok((await ask(Q)).text.includes(DATO));
  assert.deepEqual(await ask('hola, buenas tardes'), { text: '', report: { mode: 'smalltalk' } });
});

test('un proyecto grande ya no cuenta como contexto pesado', () => {
  const { estimateFilesChars } = require('../services/context/context.service');
  const items = [...Array(50)].map(() => ({ source: 'linked-folder', enabled: true, sizeBytes: 9e6, charCount: 400000 }));
  assert.equal(detect({ rawMessage: 'x', mode: 'coder', contextSize: estimateFilesChars(items) }).profile, 'coder-fast');
});

test('matchesFiles: solo cuando las palabras de la pregunta aparecen en los archivos', () => {
  const { matchesFiles } = require('../services/context/file.selector');
  const blocks = [{ name: 'manual.txt', relPath: 'manual.txt', content: 'El filtro de la bomba se cambia cada mes.', includeWhenMentioned: true }];
  require('node:assert').strictEqual(matchesFiles(blocks, 'cada cuánto se cambia el filtro'), true);
  require('node:assert').strictEqual(matchesFiles(blocks, 'quién pintó la Mona Lisa'), false);
});

test('un archivo recortado avisa aunque no aporte fragmentos', () => {
  const { selectFiles } = require('../services/context/file.selector');
  const blocks = [{ name: 'viejo.txt', relPath: 'viejo.txt', source: 'upload', legacy: true, content: 'Bitácora del faro sin ese dato.', includeWhenMentioned: true }];
  const out = selectFiles({ blocks, question: 'quién pintó la Mona Lisa', maxChars: 5000 });
  require('node:assert').strictEqual(out.report.legacy.length, 1);
  require('node:assert').match(out.note, /recortados/);
});

test('carpeta grande: con «buscar en todos» la preselección es preferencia y no filtro', () => {
  const blocks = [block('otro.txt', fill(9000, 'Acta')), block('manual.txt', long)];
  const base = selectFiles({ blocks, question: Q, maxChars: 10500, preferred: ['otro.txt'] });
  const solo = selectFiles({ blocks: [block('otro.txt', fill(9000, 'filtro')), block('manual.txt', long)], question: Q, maxChars: 10500, preferred: ['otro.txt'] });
  const todos = selectFiles({ blocks: [block('otro.txt', fill(9000, 'filtro')), block('manual.txt', long)], question: Q, maxChars: 10500, preferred: ['otro.txt'], allWords: true });
  assert.ok(base.blocks.some((b) => b.content.includes(DATO)));
  assert.ok(!solo.blocks.some((b) => b.content.includes(DATO)));
  assert.ok(todos.blocks.some((b) => b.content.includes(DATO)));
});

test('carpeta grande: varios trozos por significado entran aunque coincidan palabras', () => {
  const blocks = [block('a.txt', fill(9000, 'Kestrel')), block('b.txt', long)];
  const at = long.indexOf(DATO);
  const meaning = [{ relPath: 'b.txt', start: 0, end: 500 }, { relPath: 'b.txt', start: at - 100, end: at + 200 }];
  const args = { blocks, question: 'háblame de la Kestrel', maxChars: 10500, preferred: ['a.txt'], meaning };
  assert.ok(!selectFiles(args).blocks.some((b) => b.content.includes(DATO)));
  const more = selectFiles({ ...args, moreMeaning: true });
  assert.ok(more.blocks.some((b) => b.content.includes(DATO)));
  assert.ok(more.report.sentChars <= 10500);
});

test('carpeta grande: la fusión ordena por relevancia, sin repetir y con el encabezado', () => {
  const titulo = 'Manual de la planta';
  const text = `${titulo}\n\n${long}`;
  const at = text.indexOf(DATO);
  const blocks = [block('a.txt', fill(9000, 'Kestrel')), block('z.txt', text)];
  const meaning = [{ relPath: 'z.txt', start: at - 100, end: at + 200 }];
  const r = selectFiles({ blocks, question: Q, maxChars: 10500, meaning, fusion: true });
  assert.equal(r.report.used[0].name, 'z.txt');
  assert.ok(r.blocks[0].content.startsWith(titulo));
  assert.equal(r.blocks[0].content.split(DATO).length, 2);
  assert.ok(r.report.sentChars <= 10500);
});

test('segunda vuelta: no repite lo ya enviado', () => {
  const blocks = [block('a.txt', fill(30000, 'Kestrel'))];
  const first = selectFiles({ blocks, question: 'háblame de la Kestrel', maxChars: 10500 });
  const skip = first.blocks.map(({ relPath, ranges }) => ({ relPath, ranges }));
  const second = selectFiles({ blocks, question: 'háblame de la Kestrel', maxChars: 10500, skip });
  assert.ok(second.report.sentChars > 0);
  const sent = first.report.used[0].ranges;
  assert.ok(second.report.used[0].ranges.every((r) => sent.every((s) => r.end <= s.start || s.end <= r.start)));
});
