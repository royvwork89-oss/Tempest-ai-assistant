'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-vision-usage-'));
process.env.APP_DATA_DIR = root;
delete process.env.JWT_SECRET;

const { readTokens, sumVisionTokens } = require('../services/attachment/vision.tokens');

test.after(() => fs.rmSync(root, { recursive: true, force: true }));

const seen = (input, output) => ({ visionUsed: true, visionTokens: { input, output } });

test('suma las imágenes analizadas y nunca da sumas parciales', () => {
  assert.deepStrictEqual(sumVisionTokens([seen(900, 40), seen(100, 2)]), { input: 1000, output: 42 });
  assert.deepStrictEqual(sumVisionTokens([seen(900, 40), { visionUsed: true, visionTokens: null }]), { input: null, output: null });
  assert.deepStrictEqual(sumVisionTokens([{ type: 'image' }]), { input: 0, output: 0 });
  assert.deepStrictEqual(sumVisionTokens(undefined), { input: 0, output: 0 });
  assert.deepStrictEqual(readTokens(0, '7'), { input: null, output: null });
  assert.deepStrictEqual(readTokens(-1, 1.5), { input: null, output: null });
});

test('con el OCR caído la cifra de visión llega igual', async () => {
  const stub = (rel, exports) => {
    const file = require.resolve(rel);
    const before = require.cache[file];
    require.cache[file] = { id: file, filename: file, loaded: true, exports };
    return () => { if (before) require.cache[file] = before; else delete require.cache[file]; };
  };
  const restore = [
    stub('../services/attachment/ocr/ocr.service', { recognizeImage: async () => { throw new Error('OCR_TIMEOUT'); } }),
    stub('../services/attachment/vision.service', {
      isVisionAvailable: async () => true,
      describeImage: async () => ({ description: 'Un círculo.', model: 'm', tokens: { input: 900, output: 40 } }),
      getVisionModel: () => 'm',
      getMissingVisionRequirement: async () => null
    }),
    stub('../services/engine/gpu.residency', { runVisionTask: async (task) => ({ ran: true, result: await task() }) })
  ];
  const file = path.join(root, 'img.png');
  fs.writeFileSync(file, 'x');
  const extractor = require.resolve('../services/attachment/extractors/image.extractor');
  const out = await require(extractor).extractImage({ path: file, originalname: 'img.png', size: 1 });
  delete require.cache[extractor];
  restore.forEach((undo) => undo());
  assert.deepStrictEqual(out.meta.visionTokens, { input: 900, output: 40 });
});

test('la entrada de la imagen se guarda, se registra y solo viaja con permiso', async (t) => {
  const express = require('express');
  const attachments = require('../services/attachment.service');
  let next = null;
  attachments.buildAttachmentContext = async () => next;
  require('../services/localai.service').streamToLocalAI = async function* (message, options, meta) {
    meta.promptTokens = 1000;
    meta.completionTokens = 50;
    yield 'Respuesta de prueba';
  };
  const auth = require('../services/auth.service');
  const memory = require('../services/memory.service');
  const { localStamp } = require('../utils/logger');
  await auth.createUser('jefa', 'clave-de-prueba', 'admin');
  await auth.createUser('caro', 'clave-de-prueba');

  const app = express();
  app.use(express.json());
  app.use(require('../routes/chat.routes'));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;

  const ask = async (user, chatId, context, meta) => {
    next = { context, meta };
    const target = { userId: user, projectId: 'general', chatId };
    memory.createChat(chatId, target);
    const form = new FormData();
    form.append('message', '¿Qué se ve en esta imagen?');
    form.append('projectId', 'general');
    form.append('chatId', chatId);
    form.append('attachments', new Blob([Buffer.from('x')], { type: 'image/png' }), 'img.png');
    const token = (await auth.login(user, 'clave-de-prueba')).token;
    const res = await fetch(`${base}/chat`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
    const stream = await res.text();
    const done = JSON.parse(/data: \[DONE\] (.*)/.exec(stream)[1]);
    const file = path.join(root, 'logs', `requests-${localStamp().slice(0, 10)}.jsonl`);
    const logged = JSON.parse(fs.readFileSync(file, 'utf8').trim().split('\n').pop());
    return { done, logged, saved: memory.getChatHistory(target).map((m) => m.usage) };
  };

  const direct = '[Imagen adjunta: img.png | Análisis visual: m]\n\nUn círculo.\n\n--- FIN DE ARCHIVOS ---';
  const two = [seen(900, 40), seen(100, 2)];

  const allowed = await ask('jefa', 'chat-directa', direct, two);
  assert.strictEqual(allowed.done.usage.tokensIn, 1000);
  assert.strictEqual(allowed.done.usage.tokensOut, 42);
  assert.strictEqual(allowed.logged.tokensIn, 1000);
  assert.deepStrictEqual(allowed.saved[0], { tokensIn: 1000 });
  assert.strictEqual(allowed.saved[1].tokensOut, 42);

  const denied = await ask('caro', 'chat-sin', direct, two);
  assert.strictEqual(denied.done.usage, undefined);
  assert.deepStrictEqual(denied.saved[0], { tokensIn: 1000 });

  const unknown = await ask('jefa', 'chat-sin-cifra', direct, [{ visionUsed: true }]);
  assert.strictEqual(unknown.done.usage.tokensIn, null);
  assert.strictEqual(unknown.saved[0], undefined);
  assert.strictEqual(unknown.saved[1].tokensOut, Math.round('Un círculo.'.length / 4));

  const second = 'Texto leído de la imagen';
  const both = await ask('jefa', 'chat-doble', second, two);
  assert.strictEqual(both.done.usage.tokensIn, 2000);
  assert.strictEqual(both.done.usage.tokensOut, 92);
  assert.deepStrictEqual(both.saved[0], { tokensIn: 2000 });

  const partial = await ask('jefa', 'chat-parcial', second, [{ visionUsed: true }]);
  assert.strictEqual(partial.done.usage.tokensIn, null);
  assert.strictEqual(partial.saved[0], undefined);

  const ocrOnly = await ask('jefa', 'chat-ocr', second, [{ type: 'image' }]);
  assert.strictEqual(ocrOnly.done.usage.tokensIn, 1000);
});
