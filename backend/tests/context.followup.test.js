'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-repregunta-contexto-'));
process.env.APP_DATA_DIR = root;
delete process.env.JWT_SECRET;

require('../services/chatdocs/doc.embedder').setDeps({ modelPath: () => path.join(root, 'no-existe.gguf') });

const express = require('express');
const auth = require('../services/auth.service');
const memory = require('../services/memory.service');
const lifecycle = require('../services/engine/model.lifecycle');
const context = require('../services/context/context.service');

const FIRST = '¿En qué año fue inaugurado el faro?';
const user = (content, extra = {}) => ({ role: 'user', content, ...extra });
const search = (question, previous = [FIRST], focus = null) => context.projectSearchText({ question, history: previous.map((m) => (typeof m === 'string' ? user(m) : m)), focus });
const fill = (n, t) => { let s = ''; for (let i = 0; s.length < n; i++) s += `${t} ${i}. El turno revisa la caldera y firma el registro del día.\n${i % 8 === 7 ? '\n' : ''}`; return s; };
const DOCS = {
  'faro.txt': `${fill(7000, 'Constancia')}\nEl faro fue inaugurado en 1907 por la ingeniera Matilde Arce.\n\n${fill(7000, 'Nota')}`,
  'huerto.txt': `${fill(7000, 'Riego')}\nEl huerto tiene 48 colmenas.\n\n${fill(3000, 'Poda')}`,
};

let server;
let base;
let headers;
let userId;
let chats = 0;

test.before(async () => {
  const app = express();
  app.use(express.json());
  app.use(require('../routes/chat.routes'));
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  await auth.createUser('ana', 'clave-de-prueba');
  const session = await auth.login('ana', 'clave-de-prueba');
  headers = { Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/json' };
  userId = session.user.id;
  memory.createProject('costa', { userId });
  context.initProject('costa', userId);
  const dir = context.getProjectDataPath('costa', userId);
  const items = Object.entries(DOCS).map(([name, content], i) => {
    fs.writeFileSync(path.join(dir, 'context', 'files', `${i}.txt`), content);
    return { id: `f_00${i + 1}`, source: 'upload', name, relPath: name, enabled: true, includeWhenMentioned: true, contentRef: `files/${i}.txt`, hash: `h${i}`, charCount: content.length };
  });
  context.saveIndex('costa', { version: 1, items }, userId);
});

test.after(() => {
  server.closeAllConnections();
  server.close();
});

async function ask(t, previous, message, config = {}) {
  const chatId = memory.createChat(`chat-${chats += 1}`, { projectId: 'costa', userId });
  const options = { projectId: 'costa', userId, chatId };
  const tag = config.focusToken ? { focus: config.focusToken } : {};
  for (const q of previous) {
    memory.addChatHistoryMessage('user', q, options, tag);
    memory.addChatHistoryMessage('assistant', 'Claro.', options, tag);
  }
  let messages = null;
  t.mock.method(lifecycle, 'stream', async function* (sent) { messages ??= sent; yield 'Listo.'; });
  const res = await fetch(`${base}/chat`, { method: 'POST', headers, body: JSON.stringify({ message, projectId: 'costa', chatId, config }) });
  const reply = await res.text();
  return { reply, system: messages?.[0].content || '', last: messages?.at(-1).content || '', called: !!messages };
}

test('la repregunta se busca siempre con la pregunta anterior del usuario', () => {
  assert.equal(search('¿Quién lo hizo?'), `${FIRST} ¿Quién lo hizo?`);
  assert.equal(search('¿Por qué?', ['¿Dónde está el huerto?', FIRST, '¿Quién lo hizo?', 'gracias']), `${FIRST} ¿Por qué?`);
  assert.equal(search('¿Quién lo hizo?', [{ role: 'assistant', content: FIRST }]), '¿Quién lo hizo?');
});

test('no se une lo que no es una repregunta ni con preguntas globales o listados', () => {
  for (const q of ['¿Cuántas colmenas tiene el apiario?', '¿Y la torre cuánto mide?', 'gracias', '¿Y qué archivos hay?', '¿y cuántos apartados tiene?']) assert.equal(search(q), q, q);
  for (const p of ['resume el documento', '¿Qué archivos hay?', '¿Cuántos apartados tiene el documento?', 'hola']) assert.equal(search('¿Quién lo hizo?', [p]), '¿Quién lo hizo?', p);
  assert.equal(search('¿Quién lo hizo?', []), '¿Quién lo hizo?');
});

test('al cambiar de documento elegido no se usa la pregunta del anterior', () => {
  const previous = [user('¿Cuántas colmenas hay en el huerto?'), user(FIRST, { focus: 'a' })];
  assert.equal(search('¿Quién lo hizo?', previous, { token: 'b' }), '¿Quién lo hizo?');
  assert.equal(search('¿Quién lo hizo?', previous, { token: 'a' }), `${FIRST} ¿Quién lo hizo?`);
});

test('en la carpeta y en el documento elegido llega el párrafo; la pregunta anterior no se pega al mensaje', async (t) => {
  for (const config of [{}, { focusFile: 'faro.txt', focusToken: 'a' }]) {
    const out = await ask(t, [FIRST], '¿Quién lo hizo?', config);
    assert.ok(out.system.includes('Matilde Arce'), JSON.stringify(config));
    assert.ok(out.last.includes('¿Quién lo hizo?'));
    assert.ok(!out.last.includes(FIRST));
  }
});

test('sin pregunta anterior una pregunta ajena se corta, y con ella se contesta', async (t) => {
  const alone = await ask(t, [], '¿Y cuánto costó?');
  assert.equal(alone.called, false);
  const joined = await ask(t, [FIRST], '¿Y cuánto costó?');
  assert.equal(joined.called, true);
  assert.ok(joined.system.includes('Matilde Arce'));
});
