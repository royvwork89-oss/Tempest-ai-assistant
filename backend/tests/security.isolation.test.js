'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-iso-'));
process.env.APP_DATA_DIR = root;

const { localOnly } = require('../middleware/localOnly.middleware');
const { isSafeSegment, isValidNewName } = require('../utils/pathSegment');
const { validateIds } = require('../middleware/validateIds.middleware');
const { sanitizeProjectFiles } = require('../middleware/projectImport.middleware');
const owners = require('../services/fileOwner.service');

test.after(() => fs.rmSync(root, { recursive: true, force: true }));

function run(middleware, req) {
  const result = { passed: false, status: null };
  const res = {
    status(code) { result.status = code; return this; },
    json() { return this; }
  };
  middleware(req, res, () => { result.passed = true; });
  return result;
}

function write(relative, content) {
  const file = path.join(root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
}

test('solo el mismo equipo pasa localOnly', () => {
  for (const remoteAddress of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) {
    assert.ok(run(localOnly, { socket: { remoteAddress } }).passed);
  }
  const remote = run(localOnly, {
    socket: { remoteAddress: '::ffff:192.168.1.20' },
    headers: { 'x-forwarded-for': '127.0.0.1' }
  });
  assert.strictEqual(remote.status, 403);
});

test('identificadores: admite nombres existentes y rechaza rutas', () => {
  for (const ok of ['demo', 'Diseño año 2026', 'chat (2)', 'v1.2']) assert.ok(isSafeSegment(ok), ok);
  for (const bad of ['..', '.', '. .', '../x', 'a\\b', 'c:', 'a\0b', ['demo'], 5]) {
    assert.ok(!isSafeSegment(bad), String(bad));
  }
  assert.ok(!isValidNewName('CON'));
  assert.ok(!isValidNewName('nombre.'));
  assert.ok(!isValidNewName('a*b'));
});

test('validateIds revisa cuerpo y consulta, y borra los temporales', () => {
  assert.ok(run(validateIds, { body: { projectId: 'demo' }, query: {} }).passed);
  assert.strictEqual(run(validateIds, { body: {}, query: { projectId: '../../beto/projects/demo' } }).status, 400);
  assert.strictEqual(run(validateIds, { body: {}, query: { projectId: ['a', 'b'] } }).status, 400);
  const temp = write('tmp/subida.txt', 'x');
  run(validateIds, { body: { chatId: '..' }, query: {}, files: [{ path: temp }] });
  assert.ok(!fs.existsSync(temp));
});

test('importación: rechaza rutas y referencias manipuladas', () => {
  const entry = (value) => ({ enc: 'utf8', data: JSON.stringify(value) });
  for (const rel of ['../x', 'a//b', 'a\\b', 'PROJEC~1.JSO', 'projectContext.json.']) {
    assert.throws(() => sanitizeProjectFiles({ [rel]: entry({}) }, { remote: false }), rel);
  }
  assert.throws(() => sanitizeProjectFiles({
    'context/index.json': entry({ items: [{ contentRef: '../../../users.json' }] })
  }, { remote: false }));
  assert.throws(() => sanitizeProjectFiles({
    'context/linkedFolder.json': entry({ files: { a: { contentId: '../x' } } })
  }, { remote: false }));
});

test('importación remota quita carpetas y snapshot; la local los conserva', () => {
  const entry = (value) => ({ enc: 'utf8', data: JSON.stringify(value) });
  const files = {
    'projectContext.json': entry({ snapshotRoot: 'C:/x' }),
    'projectSettings.json': entry({ linkedFolder: { path: 'C:/x', enabled: true } }),
    'context/index.json': entry({ items: [
      { source: 'upload', contentRef: 'files/f_001.txt', metaRef: 'files/f_001.meta.json' },
      { source: 'snapshot', contentRef: null }
    ] })
  };
  const remote = sanitizeProjectFiles(files, { remote: true });
  assert.ok(!remote['projectContext.json']);
  assert.strictEqual(JSON.parse(remote['projectSettings.json'].data).linkedFolders.length, 0);
  assert.strictEqual(JSON.parse(remote['context/index.json'].data).items.length, 1);
  const local = sanitizeProjectFiles(files, { remote: false });
  assert.ok(local['projectContext.json']);
  assert.strictEqual(JSON.parse(local['context/index.json'].data).items.length, 2);
});

test('dueño de archivos: propio, ajeno, administrador y antiguos', () => {
  const ana = { id: 'ana', role: 'user' };
  const beto = { id: 'beto', role: 'user' };
  const admin = { id: 'admin', role: 'admin' };

  const mine = write('outputs/transcriptions/Canción (demo)-transcript.txt', 'x');
  write('outputs/documents/viejo.pdf', 'x');
  write('outputs/images/c1/compartida.png', 'x');
  write('outputs/images/c1/huerfana.png', 'x');
  const chat = (content) => JSON.stringify({ chatHistory: [{ role: 'assistant', content }] });
  write('data/users/ana/projects/demo/chats/a.json', chat(
    '[Ver documento](http://localhost:3005/documents/viejo.pdf) ![i](/outputs/images/c1/compartida.png)'
  ));
  write('data/users/beto/projects/demo/chats/b.json', chat('![i](/outputs/images/c1/compartida.png)'));

  owners.ensureReady();
  assert.ok(owners.canRead(ana, '/documents/viejo.pdf'));
  assert.ok(owners.canRead(ana, '/documents/download/VIEJO.pdf'));
  assert.ok(owners.canRead(ana, '/outputs/documents/viejo.pdf'));
  assert.ok(!owners.canRead(beto, '/documents/viejo.pdf'));
  assert.ok(!owners.canRead(ana, '/outputs/images/c1/compartida.png'));
  assert.ok(!owners.canRead(ana, '/outputs/images/c1/huerfana.png'));
  assert.ok(owners.canRead(admin, '/outputs/images/c1/huerfana.png'));

  owners.claim(mine, 'beto');
  assert.ok(owners.canRead(beto, '/outputs/transcriptions/Canción (demo)-transcript.txt'));
  assert.ok(!owners.canRead(ana, '/outputs/transcriptions/Canción (demo)-transcript.txt'));
  assert.ok(!owners.canRead(admin, '/outputs/../data/file-owners.json'));
});

test('un registro de dueños ilegible no se sobrescribe', () => {
  const registry = path.join(root, 'data', 'file-owners.json');
  const good = fs.readFileSync(registry, 'utf8');
  const file = write('outputs/transcriptions/nueva.txt', 'x');
  const ana = { id: 'ana', role: 'user' };

  for (const bad of [good.slice(0, -2), '', 'null', '{}']) {
    fs.writeFileSync(registry, bad);
    assert.strictEqual(owners.claim(file, 'ana'), false, bad);
    assert.throws(() => owners.ensureReady(), bad);
    assert.strictEqual(owners.canRead(ana, '/documents/viejo.pdf'), false);
    assert.strictEqual(fs.readFileSync(registry, 'utf8'), bad);
  }
  fs.writeFileSync(registry, good);
  assert.ok(owners.canRead(ana, '/documents/viejo.pdf'));
});
