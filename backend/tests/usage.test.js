'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-usage-'));
process.env.APP_DATA_DIR = root;
delete process.env.JWT_SECRET;

const express = require('express');
const auth = require('../services/auth.service');
const memory = require('../services/memory.service');
const usage = require('../services/usage.service');
const { cleanupOldLogs, localStamp } = require('../utils/logger');

const logsDir = path.join(root, 'logs');
const usageDir = path.join(root, 'data', 'usage');
const dayAgo = (n) => localStamp(new Date(Date.now() - n * 86400000)).slice(0, 10);
const today = dayAgo(0);

function writeLog(day, lines) {
  fs.mkdirSync(logsDir, { recursive: true });
  const file = path.join(logsDir, `requests-${day}.jsonl`);
  fs.writeFileSync(file, lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n') + '\n');
  return file;
}

const readDay = (day) => fs.readFileSync(path.join(usageDir, `${day}.json`), 'utf8');

test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('suma por usuario y función, salta la línea dañada y no copia texto', () => {
  const day = dayAgo(2);
  writeLog(day, [
    { userId: 'ana', ok: true, routerFunction: { fn: 'general' }, tokensIn: 100, tokensOut: 20, totalMs: 5000, queueWaitMs: 1000, question: 'PREGUNTA-SECRETA', response: 'RESPUESTA-SECRETA', chatId: 'chat-secreto', projectId: 'proyecto-secreto' },
    '{"userId":"ana", línea cortada',
    'null',
    { userId: 'ana', ok: true, routerFunction: { fn: 'general' }, tokensIn: 50, tokensOut: 5, durationMs: 700 },
    { userId: 'ana', ok: false, errorMessage: 'PREGUNTA-SECRETA' },
    { userId: 'ana', ok: true, skippedGeneration: true, videoGen: { elapsedMs: 9000 } },
    { userId: 'beto', ok: true, skippedGeneration: true, imageGen: { timings: { generate_ms: 300 } } },
    { userId: 'beto', ok: true, skippedGeneration: true, totalMs: 40 },
    { userId: 'beto', ok: true, mode: 'visual', tokensIn: null, tokensOut: 8, totalMs: 100 },
    { ok: true, tokensIn: 999 }
  ]);
  usage.summarizeClosedDays();
  const text = readDay(day);
  assert.ok(!/SECRETA|secreto/.test(text));
  const data = JSON.parse(text);
  assert.strictEqual(data.version, 1);
  assert.strictEqual(data.day, day);
  const row = (userId, fn) => data.rows.find((r) => r.userId === userId && r.fn === fn);
  assert.deepStrictEqual(row('ana', 'general'), { userId: 'ana', fn: 'general', questions: 2, errors: 0, noModel: 0, tokensIn: 150, tokensOut: 25, noTokens: 0, ms: 4700, noTime: 0 });
  assert.deepStrictEqual(row('ana', 'other'), { userId: 'ana', fn: 'other', questions: 1, errors: 1, noModel: 0, tokensIn: 0, tokensOut: 0, noTokens: 1, ms: 0, noTime: 1 });
  assert.strictEqual(row('ana', 'videoGen').ms, 9000);
  assert.strictEqual(row('beto', 'imageGen').ms, 300);
  assert.strictEqual(row('beto', 'direct').noModel, 1);
  assert.strictEqual(row('beto', 'vision').tokensOut, 8);
  assert.strictEqual(data.rows.length, 6);
});

test('repetir no duplica y hoy no se guarda', () => {
  const day = dayAgo(2);
  const before = readDay(day);
  fs.appendFileSync(path.join(logsDir, `requests-${day}.jsonl`), JSON.stringify({ userId: 'ana', ok: true }) + '\n');
  writeLog(today, [{ userId: 'ana', ok: true, tokensIn: 7, tokensOut: 3, totalMs: 10 }]);
  usage.summarizeClosedDays();
  usage.summarizeClosedDays();
  assert.strictEqual(readDay(day), before);
  assert.ok(!fs.existsSync(path.join(usageDir, `${today}.json`)));
  const { rows } = usage.getUsage(today, today);
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].tokensIn, 7);
  assert.ok(!fs.existsSync(path.join(usageDir, `${today}.json`)));
  assert.strictEqual(usage.getUsage(day, today).rows.filter((r) => r.userId === 'ana' && r.fn === 'general').length, 1);
});

test('el resumen va antes de borrar los logs viejos', () => {
  const day = dayAgo(40);
  const file = writeLog(day, [{ userId: 'ana', ok: true, tokensIn: 1, tokensOut: 1, totalMs: 1 }]);
  const old = new Date(Date.now() - 40 * 86400000);
  fs.utimesSync(file, old, old);
  usage.summarizeClosedDays();
  cleanupOldLogs(30);
  assert.ok(!fs.existsSync(file));
  assert.strictEqual(JSON.parse(readDay(day)).rows.length, 1);
  const server = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(server.indexOf('summarizeClosedDays()') < server.indexOf('cleanupOldLogs(30)'));
});

test('rango de fechas', () => {
  assert.ok(usage.isValidRange('2026-01-01', '2027-01-01'));
  for (const [from, to] of [['2026-01-01', '2027-01-02'], ['2026-02-30', '2026-03-01'], ['2026-03-02', '2026-03-01'], ['ayer', today], [undefined, today], [['2026-01-01'], today]]) {
    assert.ok(!usage.isValidRange(from, to), `${from} ${to}`);
  }
});

test('rutas: 401, 403, fechas no válidas, usuario eliminado y métricas solo admin', async (t) => {
  await auth.createUser('jefa', 'clave-de-prueba', 'admin');
  await auth.createUser('ana', 'clave-de-prueba');
  const headers = {};
  for (const name of ['jefa', 'ana']) headers[name] = { Authorization: `Bearer ${(await auth.login(name, 'clave-de-prueba')).token}` };
  const app = express();
  app.use(require('../routes/metrics.routes'));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async (user, url) => {
    const res = await fetch(base + url, { headers: headers[user] || {} });
    return { status: res.status, body: await res.json() };
  };
  const url = `/usage/summary?from=${dayAgo(2)}&to=${today}`;
  assert.strictEqual((await get(null, url)).status, 401);
  assert.strictEqual((await get('ana', url)).status, 403);
  assert.strictEqual((await get('ana', '/localai/metrics')).status, 403);
  assert.strictEqual((await get('jefa', '/localai/metrics')).status, 200);
  assert.strictEqual((await get('jefa', '/usage/summary')).status, 400);
  assert.strictEqual((await get('jefa', '/usage/summary?from=2026-13-01&to=2026-12-01')).status, 400);
  const { body } = await get('jefa', url);
  assert.strictEqual(body.ok, true);
  assert.strictEqual(body.today, today);
  const past = body.rows.find((r) => r.userId === 'ana' && r.day === dayAgo(2) && r.fn === 'general');
  assert.strictEqual(past.removed, true);
  assert.strictEqual(past.label, 'General');
  assert.strictEqual(body.rows.find((r) => r.userId === 'ana' && r.day === today).removed, false);
  assert.strictEqual(body.rows.find((r) => r.userId === 'beto').removed, true);
});

test('sin permiso no viajan números en historial ni exportaciones; revocar surte efecto', async (t) => {
  await auth.createUser('caro', 'clave-de-prueba');
  require('../services/localai.service').streamToLocalAI = async function* (message, options, meta) {
    meta.promptTokens = 1357;
    meta.completionTokens = 2468;
    yield 'Respuesta de prueba';
  };
  const app = express();
  app.use(express.json());
  app.use(require('../routes/chat.routes'));
  app.use(require('../routes/auth.routes'));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = {};
  for (const name of ['jefa', 'caro']) headers[name] = { Authorization: `Bearer ${(await auth.login(name, 'clave-de-prueba')).token}`, 'Content-Type': 'application/json' };
  const call = async (user, method, url, body) => {
    const res = await fetch(base + url, { method, headers: headers[user], body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };

  const options = { userId: 'caro', projectId: 'proyecto-tokens', chatId: 'chat-tokens' };
  memory.createProject(options.projectId, options);
  memory.createChat(options.chatId, options);
  const stamp = new Date().toISOString();
  memory.addChatHistoryMessage('user', 'hola', options, { timestamp: stamp });
  memory.setMessageUsage(options, 'user', stamp, { tokensIn: 4321 });
  memory.addChatHistoryMessage('assistant', 'qué tal', options, { usage: { tokensOut: 8765, ms: 100 } });
  const history = () => call('caro', 'GET', `/chat/history?projectId=${options.projectId}&chatId=${options.chatId}`);
  const exported = async () => {
    const target = { projectId: options.projectId, chatId: options.chatId };
    assert.strictEqual((await call('caro', 'POST', '/chat/export', target)).status, 200);
    assert.strictEqual((await call('caro', 'POST', '/project/export', { projectId: options.projectId })).status, 200);
    const dir = path.join(root, 'outputs', 'exports', 'caro');
    const files = fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => /\.(md|tempestproj)$/.test(f));
    const text = files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
    assert.ok(text.includes('hola'));
    fs.rmSync(dir, { recursive: true, force: true });
    return text;
  };

  assert.ok(!/usage|4321|8765/.test(JSON.stringify((await history()).body)));
  assert.ok(!/tokensIn|tokensOut/.test(await exported()));
  assert.strictEqual((await call('caro', 'PATCH', '/auth/users/caro/show-tokens', { showTokens: true })).status, 403);
  assert.strictEqual((await call('jefa', 'PATCH', '/auth/users/caro/show-tokens', { showTokens: 'sí' })).status, 400);
  assert.strictEqual((await call('jefa', 'PATCH', '/auth/users/caro/show-tokens', { showTokens: true })).status, 200);
  assert.deepStrictEqual((await history()).body.history.map((m) => m.usage), [{ tokensIn: 4321 }, { tokensOut: 8765, ms: 100 }]);
  assert.ok(/tokensIn/.test(await exported()));
  await call('jefa', 'PATCH', '/auth/users/caro/show-tokens', { showTokens: false });
  assert.ok(!/usage|4321|8765/.test(JSON.stringify((await history()).body)));

  const ask = async (user, chatId) => {
    const target = { userId: user, projectId: 'general', chatId };
    memory.createChat(chatId, target);
    const res = await fetch(`${base}/chat`, { method: 'POST', headers: headers[user], body: JSON.stringify({ message: 'Cuéntame algo sobre los volcanes activos', projectId: 'general', chatId, config: { primaryModel: 'auto' } }) });
    const stream = await res.text();
    const done = JSON.parse(/data: \[DONE\] (.*)/.exec(stream)[1]);
    return { stream, done, saved: memory.getChatHistory(target) };
  };
  const denied = await ask('caro', 'chat-sin');
  assert.ok(!/usage|1357|2468|tokens/i.test(denied.stream), denied.stream);
  assert.strictEqual(denied.saved[0].usage.tokensIn, 1357);
  assert.strictEqual(denied.saved[1].usage.tokensOut, 2468);
  assert.ok(Number.isFinite(denied.saved[1].usage.ms));
  const allowed = await ask('jefa', 'chat-con');
  assert.strictEqual(allowed.done.usage.tokensIn, 1357);
  assert.strictEqual(allowed.done.usage.tokensOut, 2468);
  const logged = fs.readFileSync(path.join(logsDir, `requests-${today}.jsonl`), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).pop();
  assert.ok(Number.isFinite(logged.totalMs));
});

test('texto junto a los botones: solo números válidos', async () => {
  const source = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'modules', 'messageUsage.js'));
  const { usageText } = await import('data:text/javascript;base64,' + source.toString('base64'));
  assert.strictEqual(usageText({ tokensIn: 1620 }, 'user'), '≈1\u00a0620 entrada');
  assert.strictEqual(usageText({ tokensOut: 24, ms: 4200 }, 'assistant'), '≈24 salida · 4 s');
  assert.strictEqual(usageText({ tokensOut: '<img>', ms: -1 }, 'assistant'), '');
  assert.strictEqual(usageText({ tokensIn: { a: 1 } }, 'user'), '');
  for (const value of [null, undefined, 'x', 5]) assert.strictEqual(usageText(value, 'user'), '');
});

test('total del chat: suma lo guardado y avisa lo que falta', async () => {
  const source = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'modules', 'messageUsage.js'));
  const { sumUsage, totalText } = await import('data:text/javascript;base64,' + source.toString('base64'));
  const user = (tokensIn) => ({ role: 'user', usage: { tokensIn } });
  const bot = (tokensOut) => ({ role: 'assistant', usage: { tokensOut, ms: 1 } });
  assert.deepStrictEqual(sumUsage([user(1620), bot(24), user(2000), bot(100)]), { tokensIn: 3620, tokensOut: 124, missing: 0 });
  assert.deepStrictEqual(sumUsage([{ role: 'user' }, bot(80)]), { tokensIn: 0, tokensOut: 80, missing: 1 });
  assert.deepStrictEqual(sumUsage([user(500)]), { tokensIn: 500, tokensOut: 0, missing: 0 });
  assert.deepStrictEqual(sumUsage([user('<b>'), bot(-1), null, 5]), { tokensIn: 0, tokensOut: 0, missing: 1 });
  assert.strictEqual(totalText(sumUsage([{ role: 'user' }, { role: 'assistant' }])), '');
  assert.strictEqual(totalText({ tokensIn: 3620, tokensOut: 124, missing: 2 }), 'Tokens de este chat: ≈3\u00a0620 entrada · ≈124 salida · incompleto: 2 respuestas sin dato');
});
