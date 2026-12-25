'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-routes-'));
process.env.APP_DATA_DIR = root;
delete process.env.JWT_SECRET;

const express = require('express');
const auth = require('../services/auth.service');
const owners = require('../services/fileOwner.service');
const { fileAccess } = require('../middleware/fileAccess.middleware');

let server;
let base;
const headers = {};

function write(relative, content) {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}

async function call(user, url, body) {
  const res = await fetch(base + url, {
    method: body ? 'POST' : 'GET',
    headers: { ...headers[user], 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: res.status, text: await res.text() };
}

test.before(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    Object.defineProperty(req.socket, 'remoteAddress', { value: req.headers['x-test-remote'] || '127.0.0.1', configurable: true });
    next();
  });
  app.use('/outputs', fileAccess, express.static(path.join(root, 'outputs')));
  app.use(require('../routes/chat.routes'));
  app.use(require('../routes/auth.routes'));
  app.use(require('../routes/context.routes'));
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}`;
  for (const name of ['ana', 'beto']) {
    await auth.createUser(name, 'clave-de-prueba');
    const { token } = await auth.login(name, 'clave-de-prueba');
    headers[name] = { Authorization: `Bearer ${token}` };
  }
});

test.after(() => {
  server.closeAllConnections();
  server.close();
  fs.rmSync(root, { recursive: true, force: true });
});

test('antes 3: no se listan los chats de otro usuario', async () => {
  await call('beto', '/project/create', { projectId: 'demo' });
  const res = await call('ana', '/chats?projectId=../../beto/projects/demo');
  assert.strictEqual(res.status, 400);
  assert.strictEqual((await call('beto', '/chats?projectId=demo')).status, 200);
});

test('antes 4: un archivo de otro usuario no se abre ni se firma', async () => {
  const file = write('outputs/transcriptions/de-beto.txt', 'texto de beto');
  owners.claim(file, 'beto');
  assert.strictEqual((await call('ana', '/outputs/transcriptions/de-beto.txt')).status, 404);
  assert.strictEqual((await call('ana', '/auth/file-ticket', { path: '/outputs/transcriptions/de-beto.txt' })).status, 404);
  assert.strictEqual((await call('beto', '/outputs/transcriptions/de-beto.txt')).text, 'texto de beto');
  const { ticket } = JSON.parse((await call('beto', '/auth/file-ticket', { path: '/outputs/transcriptions/de-beto.txt' })).text);
  assert.strictEqual((await call('nadie', `/outputs/transcriptions/de-beto.txt?t=${ticket}`)).status, 200);
});

test('antes 5: borrar un chat solo borra transcripciones propias', async () => {
  const canary = write('canario.txt', 'x');
  const own = write('outputs/transcriptions/Canción de ana.txt', 'x');
  const foreign = write('outputs/transcriptions/ajena.txt', 'x');
  owners.claim(own, 'ana');
  owners.claim(foreign, 'beto');
  const chat = { projectId: 'demo', chatId: 'chat-canario' };
  await call('ana', '/project/create', { projectId: 'demo' });
  await call('ana', '/chat/create', chat);
  for (const link of ['/outputs/../canario.txt', '/outputs/transcriptions/Canci%C3%B3n%20de%20ana.txt', '/outputs/transcriptions/ajena.txt']) {
    await call('ana', '/chat/message/save', { ...chat, role: 'assistant', content: `[Ver documento](http://localhost:3005${link})` });
  }
  assert.strictEqual((await call('ana', '/chat/delete', chat)).status, 200);
  assert.ok(fs.existsSync(canary));
  assert.ok(fs.existsSync(foreign));
  assert.ok(!fs.existsSync(own));
});

function remote(user, method, url, body) {
  return fetch(base + url, {
    method,
    headers: { ...headers[user], 'Content-Type': 'application/json', 'x-test-remote': '192.168.1.20' },
    body: JSON.stringify(body || {})
  });
}

test('antes 1 y 2: desde otro equipo no se tocan carpetas ni se aplican parches', async () => {
  for (const url of ['context/linked-folder/refresh', 'context/snapshot', 'patch/apply']) {
    assert.strictEqual((await remote('ana', 'POST', `/project/demo/${url}`, { path: root })).status, 403, url);
  }
  assert.strictEqual((await remote('ana', 'DELETE', '/project/demo/context/linked-folder/abc')).status, 403);
  assert.strictEqual((await remote('ana', 'PATCH', '/project/demo/settings', { preferences: { defaultMode: 'auto' } })).status, 200);
  const local = await call('ana', '/project/demo/context/linked-folder/refresh', { path: path.join(root, 'no-existe') });
  assert.strictEqual(local.status, 400);
});

test('importar desde otro equipo no trae carpetas ni snapshot', async () => {
  const entry = (value) => ({ enc: 'utf8', data: JSON.stringify(value) });
  const data = JSON.stringify({ v: 1, projectId: 'importado', files: {
    'projectContext.json': entry({ snapshotRoot: 'C:/x' }),
    'projectSettings.json': entry({ linkedFolders: [{ id: 'a', path: 'C:/x', label: 'x' }] }),
    'context/index.json': entry({ items: [{ source: 'linked-folder', relPath: 'x/a.txt' }] }),
    'context/linkedFolder.json': entry({ files: {} }),
    'context/linked-folder-files/0123456789abcdef0123456789abcdef.txt': entry('dato'),
    'chats/a.json': entry({ chatHistory: [] })
  } });
  assert.strictEqual((await remote('ana', 'POST', '/project/import', { data })).status, 200);
  const dir = path.join(root, 'data', 'users', 'ana', 'projects', 'importado');
  assert.ok(fs.existsSync(path.join(dir, 'chats', 'a.json')));
  assert.ok(!fs.existsSync(path.join(dir, 'projectContext.json')));
  assert.ok(!fs.existsSync(path.join(dir, 'context', 'linkedFolder.json')));
  assert.ok(!fs.existsSync(path.join(dir, 'context', 'linked-folder-files')));
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(path.join(dir, 'context', 'index.json'), 'utf8')).items, []);
});

test('crear o importar en otras mayúsculas no pisa nada', async () => {
  const chat = { projectId: 'Caso', chatId: 'chat-1' };
  await call('ana', '/project/create', { projectId: 'Caso' });
  await call('ana', '/chat/create', chat);
  await call('ana', '/chat/message/save', { ...chat, role: 'user', content: 'ORIGINAL' });
  const dir = path.join(root, 'data', 'users', 'ana', 'projects', 'Caso');
  const original = fs.readFileSync(path.join(dir, 'chats', 'chat-1.json'), 'utf8');

  for (const projectId of ['Caso', 'caso']) {
    assert.strictEqual((await call('ana', '/project/create', { projectId })).status, 409);
  }
  assert.strictEqual((await call('ana', '/chat/create', { projectId: 'Caso', chatId: 'CHAT-1' })).status, 409);
  const data = JSON.stringify({ v: 1, projectId: 'caso', files: { 'chats/chat-1.json': { enc: 'utf8', data: '{}' } } });
  assert.strictEqual(JSON.parse((await call('ana', '/project/import', { data })).text).projectId, 'caso-2');
  assert.strictEqual(fs.readFileSync(path.join(dir, 'chats', 'chat-1.json'), 'utf8'), original);
});

test('renombrar: solo mayúsculas sí, sobre otro proyecto no', async () => {
  await call('ana', '/project/create', { projectId: 'Otro' });
  assert.strictEqual((await call('ana', '/project/rename', { oldProjectId: 'Otro', newProjectId: 'otro' })).status, 200);
  assert.ok(fs.readdirSync(path.join(root, 'data', 'users', 'ana', 'projects')).includes('otro'));
  assert.strictEqual((await call('ana', '/project/rename', { oldProjectId: 'otro', newProjectId: 'CASO' })).status, 409);
});

test('un chat dañado no se sobrescribe y se puede borrar', async () => {
  const chat = { projectId: 'Danado', chatId: 'chat-1' };
  await call('ana', '/project/create', { projectId: 'Danado' });
  await call('ana', '/chat/create', chat);
  await call('ana', '/chat/create', { ...chat, chatId: 'sano' });
  await call('ana', '/chat/message/save', { ...chat, role: 'user', content: 'ORIGINAL' });
  await call('ana', '/chat/message/save', { ...chat, chatId: 'sano', role: 'user', content: 'x' });
  const file = path.join(root, 'data', 'users', 'ana', 'projects', 'Danado', 'chats', 'chat-1.json');
  const good = fs.readFileSync(file, 'utf8');

  for (const bad of [good.slice(0, -3), '', 'null', '[]']) {
    fs.writeFileSync(file, bad);
    assert.strictEqual((await call('ana', '/chat/message/save', { ...chat, role: 'user', content: 'NUEVO' })).status, 409, bad);
    assert.strictEqual((await call('ana', '/chat/history?projectId=Danado&chatId=chat-1')).status, 409, bad);
    const sent = await call('ana', '/chat', { ...chat, message: 'NUEVO' });
    assert.strictEqual(sent.status, 409, bad);
    assert.strictEqual(JSON.parse(sent.text).code, 'CHAT_DAMAGED');
    assert.strictEqual((await call('ana', '/chat/rename', { ...chat, newTitle: 'otro' })).status, 409, bad);
    assert.strictEqual((await call('ana', '/chat/export', chat)).status, 409, bad);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), bad);
  }
  const list = await call('ana', '/chats?projectId=Danado');
  assert.strictEqual(list.status, 200);
  assert.match(list.text, /"damaged":true/);
  assert.match(list.text, /sano/);
  assert.strictEqual((await call('ana', '/project/export', { projectId: 'Danado' })).status, 200);
  assert.strictEqual((await call('ana', '/chat/delete', chat)).status, 200);
  assert.ok(!fs.existsSync(file));
  assert.deepStrictEqual(fs.readdirSync(path.dirname(file)).filter((f) => f.endsWith('.tmp')), []);
});

test('un perfil dañado se aparta sin perder sus bytes', () => {
  const memory = require('../services/memory.service');
  const dir = path.join(root, 'data', 'users', 'ana');
  fs.writeFileSync(path.join(dir, 'profile.json'), '{roto');
  assert.strictEqual(memory.loadProfile({ userId: 'ana' }).name, '');
  const aside = fs.readdirSync(dir).find((f) => f.startsWith('profile.json.danado-'));
  assert.strictEqual(fs.readFileSync(path.join(dir, aside), 'utf8'), '{roto');
});

test('General está reservado y los chats generales quedan intactos', async () => {
  await call('ana', '/chat/create', { projectId: 'general', chatId: 'chat-g' });
  await call('ana', '/chat/message/save', { projectId: 'general', chatId: 'chat-g', role: 'user', content: 'ORIGINAL' });
  const file = path.join(root, 'data', 'users', 'ana', 'projects', 'general', 'chats', 'chat-g.json');
  const original = fs.readFileSync(file, 'utf8');
  for (const projectId of ['General', 'GENERAL', 'general']) {
    assert.strictEqual((await call('ana', '/project/create', { projectId })).status, 409, projectId);
    assert.strictEqual((await call('ana', '/project/delete', { projectId })).status, 409, projectId);
    assert.strictEqual((await call('ana', '/project/rename', { oldProjectId: projectId, newProjectId: 'x1' })).status, 409, projectId);
    assert.strictEqual((await call('ana', '/project/rename', { oldProjectId: 'Caso', newProjectId: projectId })).status, 409, projectId);
  }
  const data = JSON.stringify({ v: 1, projectId: 'General', files: { 'chats/a.json': { enc: 'utf8', data: '{}' } } });
  assert.strictEqual(JSON.parse((await call('ana', '/project/import', { data })).text).projectId, 'General-2');
  assert.strictEqual(fs.readFileSync(file, 'utf8'), original);
});

test('dos usuarios no se pisan la exportación y el proyecto no aparece en local-user', async () => {
  for (const user of ['ana', 'beto']) {
    await call(user, '/project/create', { projectId: 'Trabajo' });
    await call(user, '/chat/message/save', { projectId: 'Trabajo', chatId: 'default', role: 'user', content: `texto de ${user}` });
    assert.strictEqual((await call(user, '/project/export', { projectId: 'Trabajo' })).status, 200);
  }
  for (const user of ['ana', 'beto']) {
    const dir = path.join(root, 'outputs', 'exports', user, 'projects', 'Trabajo', 'chats');
    const text = fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('');
    assert.match(text, new RegExp(`texto de ${user}`));
  }
  assert.ok(!fs.existsSync(path.join(root, 'data', 'users', 'local-user', 'projects', 'Trabajo')));
});

test('desde otro equipo no se reactiva el snapshot con valores que no son false', async () => {
  const { saveIndex } = require('../services/context/context.service');
  await call('ana', '/project/create', { projectId: 'Reactivar' });
  saveIndex('Reactivar', { version: 1, items: [{ id: 'i1', source: 'snapshot', enabled: false }] }, 'ana');
  const url = '/project/Reactivar/context/item/i1';
  for (const value of [true, 1, 'true', 'false']) {
    assert.strictEqual((await remote('ana', 'PATCH', url, { enabled: value })).status, 403, String(value));
    assert.strictEqual((await remote('ana', 'PATCH', url, { alwaysInclude: value })).status, 403, String(value));
  }
  assert.strictEqual((await remote('ana', 'PATCH', url, { enabled: false })).status, 200);
});

test('el chat no acepta una ruta como modelo', async () => {
  const res = await call('ana', '/chat', { message: 'hola', config: { primaryModel: 'C:\\x\\a.gguf' } });
  assert.strictEqual(res.status, 400);
});

test('nombres de usuario: sin rutas ni duplicados por mayúsculas', async () => {
  await assert.rejects(auth.createUser('..', 'x'));
  await assert.rejects(auth.createUser('a/b', 'x'));
  await assert.rejects(auth.createUser('ANA', 'x'));
});

test('un chat o proyecto borrado no se vuelve a crear', async () => {
  const chat = { projectId: 'Borrado', chatId: 'chat-1' };
  await call('ana', '/project/create', { projectId: 'Borrado' });
  await call('ana', '/chat/create', chat);
  await call('ana', '/chat/delete', chat);
  const dir = path.join(root, 'data', 'users', 'ana', 'projects', 'Borrado');
  const missing = async () => {
    for (const [url, body] of [
      ['/chat', { ...chat, message: 'x' }],
      ['/chat/message/save', { ...chat, role: 'user', content: 'x' }],
      ['/chat/history?projectId=Borrado&chatId=chat-1'],
      ['/chat/rename', { ...chat, newTitle: 'x' }],
      ['/chat/export', chat]
    ]) {
      const res = await call('ana', url, body);
      assert.strictEqual(res.status, 404, url);
      assert.match(res.text, /chat_missing/);
    }
    assert.ok(!fs.existsSync(path.join(dir, 'chats', 'chat-1.json')));
  };
  await missing();
  await call('ana', '/project/delete', { projectId: 'Borrado' });
  await missing();
  assert.strictEqual((await call('ana', '/chat/create', chat)).status, 404);
  assert.ok(!fs.existsSync(dir));
});

test('los guardados posteriores al borrado no recrean el chat ni el proyecto', async () => {
  const memory = require('../services/memory.service');
  const chat = { projectId: 'Fugaz', chatId: 'chat-1' };
  await call('ana', '/project/create', { projectId: 'Fugaz' });
  await call('ana', '/chat/create', chat);
  const options = { userId: 'ana', ...chat, mustExist: true };
  const dir = path.join(root, 'data', 'users', 'ana', 'projects', 'Fugaz');
  await call('ana', '/project/delete', { projectId: 'Fugaz' });
  memory.addChatHistoryMessage('user', 'me llamo x', options);
  memory.addMessage('user', 'me gusta x', options);
  memory.getFullMemory(options);
  assert.ok(!fs.existsSync(dir));
  assert.strictEqual((await call('ana', '/chat/documents?projectId=Fugaz&chatId=chat-1')).status, 404);
});

test('las rutas de contexto no recrean un proyecto borrado', async () => {
  await call('ana', '/project/create', { projectId: 'Ctx' });
  await call('ana', '/project/delete', { projectId: 'Ctx' });
  const res = await call('ana', '/project/Ctx/context/items');
  assert.strictEqual(res.status, 404);
  assert.match(res.text, /chat_missing/);
  const { saveIndex } = require('../services/context/context.service');
  saveIndex('Ctx', { version: 1, items: [] }, 'ana');
  assert.ok(!fs.existsSync(path.join(root, 'data', 'users', 'ana', 'projects', 'Ctx')));
});

test('un usuario nuevo puede leer General sin carpeta previa', async () => {
  assert.strictEqual((await call('beto', '/chat/history?projectId=general&chatId=default')).status, 200);
});
