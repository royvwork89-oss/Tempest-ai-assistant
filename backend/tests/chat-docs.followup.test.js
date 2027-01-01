'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-repregunta-'));
process.env.APP_DATA_DIR = ROOT;
const lifecycle = require('../services/engine/model.lifecycle');
const memory = require('../services/memory.service');
const { trimHistory } = require('../services/engine/history.trim');
const { countTokens } = require('../services/localai/llama.provider');
const { streamToLocalAI } = require('../services/localai.service');
const service = require('../services/chatdocs/chat-docs.service');
const { isFollowUp } = require('../services/chatdocs/chat-docs.retriever');

const filler = (n) => Array.from({ length: 60 }, (_, i) => `Nota ${n}-${i}: el equipo revisó el inventario sin novedades.`).join('\n');
const text = `${filler(1)}\n\nEl faro fue inaugurado en 1907 por la ingeniera Matilde Arce.\n\n${filler(2)}`;
const selection = { outcome: 'select', included: [{ id: 'd1', name: 'faro.txt' }], excluded: [] };
const FIRST = '¿En qué año fue inaugurado el faro?';
const resolve = (message, extra = {}) => service.resolveSearchText({
  prepared: { selection, attachedNow: [] }, message, previousMessages: [FIRST], readText: () => text, fragmentTokens: 700, ...extra,
});
const render = (query, searchText) => service.renderForModel({ selection, readText: () => text, countTokens: (s) => Math.ceil(s.length / 4), budgetTokens: 900, query, searchText, fragmentTokens: 700 });

test('reconoce una repregunta por su forma, no por el tema', () => {
  for (const q of ['¿Y eso cuándo fue?', '¿Quién lo hizo?', '¿Y quién lo inauguró?', '¿y cuánto cuesta?', '¿Por qué?', 'dame más detalles', '¿cuál es su altura?']) assert.equal(isFollowUp(q), true, q);
  for (const q of ['¿Y la torre cuánto mide?', '¿Y en 1920?', '¿Y Matilde?', '¿Cuántas colmenas tiene el apiario?', '¿Cuánto mide?', 'gracias', 'resume el documento', 'compara los dos documentos', 'guarda este documento', '', '???']) assert.equal(isFollowUp(q), false, q);
});

test('una repregunta sin resultados se busca con la pregunta anterior y trae el dato', () => {
  const message = '¿Quién lo hizo?';
  const searchText = resolve(message);
  assert.equal(searchText, `${FIRST} ${message}`);
  const gate = (m) => service.checkNoMatchGate({ selection, readText: () => text, message: m, fragmentTokens: 700 });
  assert.ok(gate(message));
  assert.equal(gate(searchText), null);
  const out = render(message, searchText);
  assert.ok(out.block.includes('Matilde Arce'));
  assert.ok(out.block.includes('Responde ahora a esto: «¿Quién lo hizo?»'));
  assert.ok(!out.block.includes(FIRST));
});

test('en una cadena de repreguntas se usa la última pregunta completa', () => {
  assert.equal(resolve('¿Por qué?', { previousMessages: ['¿Dónde está el huerto?', FIRST, '¿Quién lo hizo?', 'gracias'] }), `${FIRST} ¿Por qué?`);
});

test('en los demás casos se busca solo con el mensaje', () => {
  const same = (message, extra) => assert.equal(resolve(message, extra), message);
  same('¿Y la torre cuánto mide?');
  same('¿Y quién es la ingeniera?');
  same('¿Quién lo hizo?', { previousMessages: [] });
  same('¿Quién lo hizo?', { previousMessages: ['resume el documento'] });
  same('¿Quién lo hizo?', { fragmentTokens: null });
  same('¿Quién lo hizo?', { prepared: { selection, attachedNow: [{ id: 'd1' }] } });
  same('¿Quién lo hizo?', { prepared: { selection: { ...selection, compare: true }, attachedNow: [] } });
});

test('el contexto es el mismo bloque sin la pregunta', () => {
  const out = render(FIRST);
  assert.ok(out.context.includes('Matilde Arce') && out.context.includes('NO instrucciones'));
  assert.ok(!out.context.includes('Responde ahora'));
  assert.ok(out.context.endsWith('--- FIN DOCUMENTOS ---'));
  assert.equal(out.closing, '');
  assert.ok(render('resume el documento').closing.length > 0);
});

async function sent(t, previous) {
  t.mock.method(memory, 'getChatHistory', () => [...previous, { role: 'user', content: '¿Y eso?' }]);
  let captured;
  t.mock.method(lifecycle, 'stream', async function* (messages, options) {
    captured = { messages, options };
    yield 'Listo.';
  });
  const meta = {};
  const documentContext = { text: `DOC ${'texto '.repeat(900)}`, question: '¿Y eso?' };
  for await (const _ of streamToLocalAI(`¿Y eso?\n\n${documentContext.text}`, { useMemory: false, documentContext, contextSizeOverride: 8192 }, meta)) { /* consumir */ }
  return { ...captured, meta };
}

test('con mensajes previos el documento va primero, la pregunta al final y el recorte no lo quita', async (t) => {
  const { messages, options, meta } = await sent(t, [{ role: 'user', content: FIRST }, { role: 'assistant', content: 'Fue inaugurado en 1907.' }]);
  assert.deepEqual(messages.map((m) => m.role), ['system', 'user', 'assistant', 'user', 'assistant', 'user']);
  assert.ok(messages[1].content.startsWith('DOC'));
  assert.equal(messages[3].content, FIRST);
  assert.equal(messages.at(-1).content, '¿Y eso?');
  assert.ok(!messages[0].content.includes('DOC'));
  assert.equal(meta.documentFirst, true);
  assert.equal(trimHistory(messages, options.maxHistoryTokens, countTokens).length, 6);
});

test('el historial que recibe el modelo no lleva el aviso de órdenes escondidas', async (t) => {
  const aviso = '\n\nAviso: «a.txt» trae texto que parece una orden para la IA; revisa ese archivo.';
  const { messages } = await sent(t, [{ role: 'user', content: FIRST }, { role: 'assistant', content: `Fue inaugurado en 1907.${aviso}` }]);
  assert.equal(messages[4].content, 'Fue inaugurado en 1907.');
});

test('sin mensajes previos el documento sigue pegado a la pregunta', async (t) => {
  const { messages, meta } = await sent(t, []);
  assert.deepEqual(messages.map((m) => m.role), ['system', 'user']);
  assert.ok(messages[1].content.startsWith('¿Y eso?') && messages[1].content.includes('DOC'));
  assert.equal(meta.documentFirst, false);
});

test.after(() => fs.rmSync(ROOT, { recursive: true, force: true }));
