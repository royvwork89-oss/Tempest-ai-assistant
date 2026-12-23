const test = require('node:test');
const assert = require('node:assert');
const {
  buildTranslateGemmaPrompt, buildMessages, cleanOutput, translateText, translateSegments, shortenText
} = require('../services/dubbing/translator');
const { englishName } = require('../services/dubbing/languages');

test('la plantilla de TranslateGemma lleva idiomas, códigos y texto en su sitio', () => {
  const prompt = buildTranslateGemmaPrompt({ sourceCode: 'en', targetCode: 'es', text: '  Hello   world.  ' });
  assert.match(prompt, /^You are a professional English \(en\) to Spanish \(es\) translator\./);
  assert.match(prompt, /Please translate the following English text into Spanish:\n\n\nHello world\.$/);
});

test('el nombre de un idioma de origen fuera de la voz sale de Intl', () => {
  assert.strictEqual(englishName('ja'), 'Japanese');
  assert.strictEqual(englishName('ES'), 'Spanish');
});

test('el modo General usa instrucción de sistema y el texto como mensaje', () => {
  const messages = buildMessages('general', { sourceCode: 'en', targetCode: 'fr', text: 'Hi' });
  assert.strictEqual(messages[0].role, 'system');
  assert.match(messages[0].content, /English to French/);
  assert.deepStrictEqual(messages[1], { role: 'user', content: 'Hi' });
  assert.strictEqual(buildMessages('translategemma', { sourceCode: 'en', targetCode: 'fr', text: 'Hi' }).length, 1);
});

test('limpia comillas, bloques de código y espacios de la respuesta', () => {
  assert.strictEqual(cleanOutput('  «Hola  mundo»  '), 'Hola mundo');
  assert.strictEqual(cleanOutput('```\nHola\n```'), 'Hola');
  assert.strictEqual(cleanOutput('Dijo "hola" y se fue'), 'Dijo "hola" y se fue');
});

test('traduce un texto y rechaza un traductor desconocido', async () => {
  const seen = [];
  const generate = async (messages, options) => { seen.push(options); return ' Hola. '; };
  const text = await translateText('Hello.', { kind: 'translategemma', sourceCode: 'en', targetCode: 'es', modelPath: 'm.gguf', generate });
  assert.strictEqual(text, 'Hola.');
  assert.strictEqual(seen[0].modelPath, 'm.gguf');
  assert.ok(seen[0].maxTokens >= 64);
  await assert.rejects(translateText('x', { kind: 'otro', sourceCode: 'en', targetCode: 'es', generate }), /desconocido/);
});

test('reintenta un segmento vacío una vez y marca el que sigue fallando', async () => {
  const calls = {};
  const generate = async (messages) => {
    const text = messages[0].content.split('\n').pop();
    calls[text] = (calls[text] || 0) + 1;
    if (text === 'uno') return calls[text] === 1 ? '' : 'one';
    if (text === 'dos') throw new Error('sin memoria');
    return 'tres!';
  };
  const progress = [];
  const result = await translateSegments(
    [{ id: 1, text: 'uno' }, { id: 2, text: 'dos' }, { id: 3, text: 'tres' }],
    { kind: 'translategemma', sourceCode: 'es', targetCode: 'en', modelPath: 'm', generate, onProgress: p => progress.push(p.done) }
  );
  assert.deepStrictEqual(result, [
    { id: 1, text: 'one', status: 'ok' },
    { id: 2, text: '', status: 'failed' },
    { id: 3, text: 'tres!', status: 'ok' }
  ]);
  assert.strictEqual(calls.dos, 2);
  assert.deepStrictEqual(progress, [1, 2, 3]);
});

test('una señal cancelada detiene la traducción sin más llamadas', async () => {
  const controller = new AbortController();
  let calls = 0;
  const generate = async () => { calls++; controller.abort(); return 'x'; };
  const result = await translateSegments(
    [{ id: 1, text: 'a' }, { id: 2, text: 'b' }],
    { kind: 'general', sourceCode: 'es', targetCode: 'en', generate, signal: controller.signal }
  );
  assert.strictEqual(calls, 1);
  assert.strictEqual(result.length, 1);
});

test('acorta una frase pidiendo los segundos disponibles', async () => {
  let prompt = '';
  const generate = async (messages) => { prompt = messages[1].content; return 'Corto.'; };
  const text = await shortenText('Una frase demasiado larga para el hueco.', { targetSeconds: 2.4, targetCode: 'es', generate });
  assert.strictEqual(text, 'Corto.');
  assert.match(prompt, /about 2 seconds/);
});

const { detectTermsWithModel } = require('../services/dubbing/translator');

test('detectTermsWithModel acepta solo términos que están en el texto, con su grafía y límites de palabra', async () => {
  const segments = [{ id: 1, text: 'Then we face Hell in a Cell and the stack marker, with art of parties.' }];
  const generate = async () => '**Hell in a Cell**\n- Stack Marker (item)\nart\nrt of part\nNONE\nHell in a Cell, M9S';
  const terms = await detectTermsWithModel(segments, { sourceCode: 'en', generate });
  assert.deepStrictEqual(terms, ['Hell in a Cell', 'stack marker']);
});

test('detectTermsWithModel deja pasar el error de carga del modelo en vez de ocultarlo', async () => {
  await assert.rejects(detectTermsWithModel([{ id: 1, text: 'Hello Vamp Stomp' }], { sourceCode: 'en', generate: async () => { throw new Error('sin modelo'); } }), /sin modelo/);
});

test('si se pierde una marca con los términos automáticos, reintenta solo con los del usuario', async () => {
  const glossary = require('../services/dubbing/glossary');
  const base = { keep: ['AoE'], translations: [], replacements: [] };
  const protector = glossary.createProtector({ ...base, auto: ['Coffin Maker'] }, 'es');
  const fallbackProtector = glossary.createProtector(base, 'es', { auto: false });
  const seen = [];
  const generate = async (messages) => {
    const user = messages.at(-1).content;
    seen.push(user);
    return /Coffin/.test(user) ? user.replace(/⟦\d+⟧/g, '') : user.replace('Evita', 'Esquiva');
  };
  const out = await translateSegments([{ id: 1, text: 'Evita Coffin Maker y los AoE.' }], { protector, fallbackProtector, kind: 'general', sourceCode: 'en', targetCode: 'es', generate, retries: 0 });
  assert.strictEqual(out[0].status, 'ok');
  assert.ok(!out[0].unprotected);
  assert.match(out[0].text, /AoE/);
});
