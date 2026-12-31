'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-focus-'));
process.env.APP_DATA_DIR = root;
delete process.env.JWT_SECRET;

require('../services/chatdocs/doc.embedder').setDeps({ modelPath: () => path.join(root, 'no-existe.gguf') });

const express = require('express');
const auth = require('../services/auth.service');
const memory = require('../services/memory.service');
const context = require('../services/context/context.service');
const { selectFiles } = require('../services/context/file.selector');
const { find } = require('../services/context/doc.finder');

const fill = (n, t) => { let s = ''; for (let i = 0; s.length < n; i++) s += `${t} ${i}. El turno revisa la caldera y firma el registro del día.\n${i % 8 === 7 ? '\n' : ''}`; return s; };
const ficha = (i) => `Expediente: ${100 + i}/2025\nActor: Persona Inventada ${i}\nMarca propia: ZAFIRO-${i}-AJENO\n\n`;
const DATOS = [...Array(30)].map((_, i) => ({ pregunta: `¿Cuál es el valor de la clave ${String.fromCharCode(97 + (i % 26))}ur${i}?`, texto: `La clave ${String.fromCharCode(97 + (i % 26))}ur${i} tiene el valor ${7000 + i}.` }));
const elegido = (chars) => `Expediente: 900/2025\nActor: Titular Elegido\n\n${DATOS.map((d) => `${fill(chars / 30, 'Constancia')}\n${d.texto}\n`).join('\n')}`;

function proyecto(userId, projectId, docs, extra = []) {
  context.initProject(projectId, userId);
  const dir = context.getProjectDataPath(projectId, userId);
  const items = Object.entries(docs).map(([name, content], i) => {
    fs.writeFileSync(path.join(dir, 'context', 'files', `${i}.txt`), content);
    return { id: `f_${String(i + 1).padStart(3, '0')}`, source: 'upload', name, relPath: name, enabled: true, includeWhenMentioned: true, contentRef: `files/${i}.txt`, hash: `h${i}-${content.length}`, charCount: content.length };
  });
  context.saveIndex(projectId, { version: 1, items: [...items, ...extra] }, userId);
  return dir;
}

const DOCS = { 'elegido.txt': elegido(24000), 'corto.txt': 'Expediente: 5/2025\nLa llave está en el cajón azul.', 'otro.txt': ficha(1) + fill(9000, 'Ajena'), 'tercero.txt': ficha(2) + fill(9000, 'Ajena') };

let server;
let base;
const headers = {};
const ids = {};

async function call(user, url, body) {
  const res = await fetch(base + url, {
    method: 'POST',
    headers: { ...(headers[user] || {}), 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* respuesta en SSE */ }
  return { status: res.status, text, json };
}

test.before(async () => {
  const app = express();
  app.use(express.json());
  app.use(require('../routes/chat.routes'));
  app.use(require('../routes/context.routes'));
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  for (const name of ['ana', 'beto']) {
    await auth.createUser(name, 'clave-de-prueba');
    const { token, user } = await auth.login(name, 'clave-de-prueba');
    headers[name] = { Authorization: `Bearer ${token}` };
    ids[name] = user.id;
    memory.createProject(`propio-${name}`, { userId: ids[name] });
  }
  memory.createProject('casos', { userId: ids.ana });
  proyecto(ids.ana, 'casos', DOCS);
});

test.after(() => {
  server.closeAllConnections();
  server.close();
});

test('el buscador solo responde al dueño del proyecto y sin rutas del equipo', async () => {
  const mine = await call('ana', '/project/casos/context/find', { query: 'expediente 101/2025' });
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.json.results.map((r) => r.relPath), ['otro.txt']);
  assert.match(mine.json.results[0].head, /Expediente: 101\/2025/);
  assert.ok(!mine.text.includes(path.basename(root)));

  assert.equal((await call('beto', '/project/casos/context/find', { query: 'expediente 101/2025' })).status, 404);
  memory.createProject('casos', { userId: ids.beto });
  const other = await call('beto', '/project/casos/context/find', { query: 'expediente 101/2025' });
  assert.deepEqual([other.status, other.json.files, other.json.results.length], [200, 0, 0]);
  assert.ok([401, 403].includes((await call('nadie', '/project/casos/context/find', { query: 'x' })).status));
});

test('consulta vacía, identificador raro y general', async () => {
  assert.equal((await call('ana', '/project/casos/context/find', { query: '  ' })).status, 400);
  assert.equal((await call('ana', '/project/casos/context/find', {})).status, 400);
  assert.equal((await call('ana', '/project/..%5Ccasos/context/find', { query: 'x' })).status, 400);
  const general = await call('ana', '/project/general/context/find', { query: 'algo' });
  assert.deepEqual([general.status, general.json.files], [200, 0]);
});

test('un documento elegido que ya no está corta con FOCUS_MISSING y no guarda nada', async () => {
  for (const focusFile of ['borrado.txt', '../../../users/x/elegido.txt', 7, ['elegido.txt']]) {
    const res = await call('ana', '/chat', { message: '¿Qué dice?', projectId: 'casos', chatId: 'default', config: { focusFile } });
    assert.equal(res.status, 409, String(focusFile));
    assert.equal(res.json.error, 'FOCUS_MISSING');
  }
  const ajeno = await call('beto', '/chat', { message: '¿Qué dice?', projectId: 'propio-beto', chatId: 'default', config: { focusFile: 'elegido.txt' } });
  assert.equal(ajeno.status, 409);
  const general = await call('ana', '/chat', { message: '¿Qué dice?', projectId: 'general', chatId: 'default', config: { focusFile: 'elegido.txt' } });
  assert.equal(general.status, 409);
  assert.deepEqual(memory.getChatHistory({ userId: ids.ana, projectId: 'casos', chatId: 'default' }), []);
});

test('solo se acepta un archivo activado, leído y del propio índice', async () => {
  const userId = 'foco';
  const dir = proyecto(userId, 'p', { 'a.txt': 'uno', 'b.txt': '   ', 'c.txt': 'tres' });
  assert.equal((await context.resolveFocus('p', userId, 'a.txt')).itemId, 'f_001');
  assert.equal(await context.resolveFocus('p', userId, 'b.txt'), null);
  assert.equal(await context.resolveFocus('p', userId, 'no.txt'), null);
  assert.equal(await context.resolveFocus('general', userId, 'a.txt'), null);
  const index = context.loadIndex('p', userId);
  index.items[2].enabled = false;
  context.saveIndex('p', index, userId);
  assert.equal(await context.resolveFocus('p', userId, 'c.txt'), null);
  assert.ok(dir);
});

test('con dos archivos del mismo nombre hace falta saber cuál', async () => {
  const userId = 'gemelos';
  proyecto(userId, 'p', { 'a.txt': 'primero', 'b.txt': 'segundo' });
  const index = context.loadIndex('p', userId);
  index.items[1].name = index.items[1].relPath = 'a.txt';
  context.saveIndex('p', index, userId);
  assert.equal((await context.resolveFocus('p', userId, 'a.txt', 'f_002')).itemId, 'f_002');
  assert.equal(await context.resolveFocus('p', userId, 'a.txt'), null);
  assert.equal(await context.resolveFocus('p', userId, 'a.txt', 'f_999'), null);
});

test('30 preguntas sobre el elegido: ningún texto de otros archivos y el dato entregado', async () => {
  const focus = await context.resolveFocus('casos', ids.ana, 'elegido.txt');
  let entregados = 0;
  for (const d of DATOS) {
    const meta = {};
    const text = await context.getProjectContext({ projectId: 'casos', userId: ids.ana, userMessage: d.pregunta, question: d.pregunta, meta, focus, dynamicMaxChars: 14000 });
    assert.deepEqual(meta.contextFiles.used.map((u) => u.name), ['elegido.txt']);
    assert.ok(!/AJENO|Ajena|cajón azul/.test(text), d.pregunta);
    assert.match(text, /Expediente: 900\/2025/);
    if (text.includes(d.texto)) entregados++;
    const hint = await context.projectQuestionHint('casos', ids.ana, d.pregunta, focus);
    assert.ok(!/AJENO|cajón azul/.test(hint.sources));
  }
  assert.ok(entregados >= 27, `entregados ${entregados}/30`);
});

test('salir del modo devuelve lo de antes', async () => {
  const question = '¿dónde está la llave?';
  const ask = async (focus) => {
    const meta = {};
    const text = await context.getProjectContext({ projectId: 'casos', userId: ids.ana, userMessage: question, question, meta, focus, dynamicMaxChars: 14000 });
    return { text, meta };
  };
  const before = await ask(null);
  await ask(await context.resolveFocus('casos', ids.ana, 'elegido.txt'));
  const after = await ask(undefined);
  assert.equal(after.text, before.text);
  assert.match(before.text, /cajón azul/);
});

test('el historial del modo empieza en la elección', () => {
  const history = [
    { role: 'user', content: 'antes' },
    { role: 'user', content: 'de otra elección', focus: 'x1' },
    { role: 'user', content: 'de esta', focus: 'x2' },
    { role: 'assistant', content: 'respuesta', focus: 'x2' },
  ];
  assert.deepEqual(context.sinceChoice(history, { token: 'x2' }).map((m) => m.content), ['de esta', 'respuesta']);
  assert.equal(context.sinceChoice(history, null), history);
});

test('un documento elegido que cabe va entero, también sin palabras en común ni «?»', () => {
  const block = { id: 'a', name: 'a.txt', relPath: 'a.txt', content: DOCS['corto.txt'], includeWhenMentioned: true };
  const r = selectFiles({ blocks: [block], question: 'resumen', maxChars: 9000, focused: true });
  assert.equal(r.blocks[0].content, DOCS['corto.txt']);
  assert.equal(r.report.used[0].completeness, 'full');
});

test('un documento elegido grande manda encabezado y algo aunque nada coincida', () => {
  const block = { id: 'a', name: 'a.txt', relPath: 'a.txt', content: DOCS['elegido.txt'], includeWhenMentioned: true };
  for (const question of ['¿quién pintó la Mona Lisa?', 'resume este documento']) {
    const r = selectFiles({ blocks: [block], question, maxChars: 8000, focused: true });
    assert.match(r.blocks[0].content, /Titular Elegido/, question);
    assert.ok(r.report.sentChars > 4000 && r.report.sentChars <= 8000, `${question} ${r.report.sentChars}`);
    assert.match(r.blocks[0].label, /PARCIAL/);
  }
});

test('analizar un documento elegido largo manda partes de todo el texto y avisa de que es parcial', () => {
  const content = Array.from({ length: 24 }, (_, i) => `Capítulo ${i + 1}\n${fill(2200, 'Crónica')}`).join('\n\n');
  const block = { id: 'a', name: 'a.txt', relPath: 'a.txt', content, includeWhenMentioned: true };
  const r = selectFiles({ blocks: [block], question: 'analiza este documento', maxChars: 10500, focused: true });
  const ranges = r.report.used[0].ranges;
  assert.ok(r.report.sentChars <= 10500 && ranges.length >= 4, `${r.report.sentChars} ${ranges.length}`);
  assert.ok(ranges.some((x) => x.start > content.length * 0.25 && x.end < content.length * 0.85));
  assert.ok(ranges[ranges.length - 1].end > content.length * 0.95);
  assert.equal(r.report.used[0].notice, true);
  assert.doesNotMatch(r.note, /di que no lo encontraste/);
});

test('preguntar por la estructura de un documento elegido lo manda entero, o con su índice si no cabe', () => {
  const make = (n) => Array.from({ length: 12 }, (_, i) => `Capítulo ${i + 1}: tema ${i + 1}\n${fill(n, 'Crónica')}`).join('\n\n');
  const ask = (content) => selectFiles({ blocks: [{ id: 'a', name: 'a.txt', relPath: 'a.txt', content, includeWhenMentioned: true }], question: '¿cuántos capítulos tiene?', maxChars: 10500, focused: true });
  const short = ask(make(600));
  assert.ok(make(600).length > 6000);
  assert.equal(short.report.used[0].completeness, 'full');
  const long = ask(make(4000));
  assert.equal(long.report.mode, 'outline');
  assert.match(long.blocks[0].content, /Capítulo 12: tema 12/);
});

test('un dato sobre un documento elegido largo manda solo lo relacionado y conserva la frase', () => {
  const content = `${fill(12000, 'Registro')}\nEl cobro pendiente asciende a 4821 pesos.\n${fill(12000, 'Bitácora')}`;
  const block = { id: 'a', name: 'a.txt', relPath: 'a.txt', content, includeWhenMentioned: true };
  const r = selectFiles({ blocks: [block], question: '¿a cuánto asciende el cobro pendiente?', maxChars: 16000, focused: true });
  assert.match(r.blocks[0].content, /4821/);
  assert.ok(r.report.sentChars <= 6000, String(r.report.sentChars));
  assert.match(r.note, /di que no lo encontraste/);
});

test('en modo documento el fragmento por significado entra sin que las palabras coincidan', () => {
  const content = `${fill(12000, 'Registro')}\nEl cobro pendiente asciende a 4821 pesos.\n${fill(12000, 'Bitácora')}`;
  const at = content.indexOf('El cobro');
  const block = { id: 'a', name: 'a.txt', relPath: 'a.txt', content, includeWhenMentioned: true };
  const r = selectFiles({ blocks: [block], question: 'cuanto se debe', maxChars: 6000, focused: true, meaning: [{ relPath: 'a.txt', start: at - 100, end: at + 200 }] });
  assert.match(r.blocks[0].content, /4821/);
});

test('la vista previa solo se pide desde el buscador y avisa de un escaneado recortado', async () => {
  const userId = 'vista';
  const dir = proyecto(userId, 'p', { 'escaneo.pdf': '[PDF escaneado: escaneo.pdf | Tamaño: 9 KB | Páginas OCR: 5 (primeras 5)]\n\nExpediente: 77/2025' });
  const { items } = context.loadIndex('p', userId);
  const plain = await find({ projectDataPath: dir, items, query: 'expediente 77/2025', config: { enabled: false } });
  assert.ok(!('head' in plain.results[0]));
  const shown = await find({ projectDataPath: dir, items, query: 'expediente 77/2025', preview: true, config: { enabled: false } });
  assert.match(shown.results[0].head, /77\/2025/);
  assert.equal(shown.results[0].ocrPages, 5);
});
