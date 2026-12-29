'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-time-'));
process.env.APP_DATA_DIR = root;

const memory = require('../services/memory.service');

test.after(() => fs.rmSync(root, { recursive: true, force: true }));

const load = () => {
  const source = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'modules', 'messageTime.js'));
  return import('data:text/javascript;base64,' + source.toString('base64'));
};

test('hora: 12 horas con segundos, mediodía y medianoche', async () => {
  const { formatTime } = await load();
  assert.strictEqual(formatTime(new Date(2026, 11, 28, 21, 53, 7)), '9:53:07 p. m.');
  assert.strictEqual(formatTime(new Date(2026, 11, 28, 0, 0, 5)), '12:00:05 a. m.');
  assert.strictEqual(formatTime(new Date(2026, 11, 28, 12, 5, 0)), '12:05:00 p. m.');
});

test('fecha: barra antes del primer mensaje de cada día, también el primero', async () => {
  const { formatDay, dayBarPositions } = await load();
  assert.strictEqual(formatDay(new Date(2026, 11, 28)), '28 de diciembre de 2026');
  const bars = dayBarPositions([
    new Date(2026, 11, 28, 23, 59, 58),
    new Date(2026, 11, 28, 23, 59, 59),
    new Date(2026, 11, 29, 0, 0, 1),
    new Date(2026, 11, 29, 8, 0, 0),
  ]);
  assert.deepStrictEqual(bars, [
    { index: 0, label: '28 de diciembre de 2026' },
    { index: 2, label: '29 de diciembre de 2026' },
  ]);
});

test('mensajes sin timestamp o con uno ilegible: sin hora ni barra', async () => {
  const { parseStamp, dayBarPositions } = await load();
  for (const value of [undefined, null, '', 'ayer']) assert.strictEqual(parseStamp(value), null);
  const day = new Date(2026, 11, 28, 10, 0, 0).toISOString();
  assert.deepStrictEqual(dayBarPositions([undefined, day, null, day]), [{ index: 1, label: '28 de diciembre de 2026' }]);
  assert.deepStrictEqual(dayBarPositions([undefined, null]), []);
});

test('el historial conserva la hora recibida y, sin ella, pone la actual', () => {
  const options = { userId: 'hora', chatId: 'chat-hora' };
  const sent = '2026-12-28T09:00:00.000Z';
  const before = Date.now();
  memory.addChatHistoryMessage('user', 'uno', options, { timestamp: sent });
  memory.addChatHistoryMessage('assistant', 'dos', options);
  const [first, second] = memory.getChatHistory(options);
  assert.strictEqual(first.timestamp, sent);
  assert.ok(Date.parse(second.timestamp) >= before);
});
