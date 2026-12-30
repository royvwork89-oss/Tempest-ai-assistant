const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.APP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-vision-'));
const settingsPath = require.resolve('../services/settings.service');
let profile = 'laptop';
require.cache[settingsPath] = { id: settingsPath, filename: settingsPath, loaded: true, exports: { getHardwareProfile: () => profile } };
const { describeImage } = require('../services/attachment/vision.service');

test('la petición de visión lleva la pregunta y en laptop fija repeat_penalty', async (t) => {
  const file = path.join(os.tmpdir(), `vision-test-${process.pid}.png`);
  fs.writeFileSync(file, 'x');
  t.after(() => fs.rmSync(file, { force: true }));
  const calls = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    calls.push({ url, body: JSON.parse(options.body) });
    const message = { content: 'Un círculo.' };
    const counts = calls.length < 3
      ? { prompt_eval_count: 800, eval_count: 30, usage: { prompt_tokens: 700, completion_tokens: 20 } }
      : {};
    return { ok: true, json: async () => ({ message, choices: [{ message }], ...counts }) };
  });

  const laptop = await describeImage(file, '¿Qué figuras hay?');
  assert.strictEqual(laptop.description, 'Un círculo.');
  assert.match(calls[0].url, /\/api\/chat$/);
  assert.strictEqual(calls[0].body.options.repeat_penalty, 1.1);
  assert.match(calls[0].body.messages[0].content, /¿Qué figuras hay\?/);

  profile = 'desktop';
  const desktop = await describeImage(file);
  assert.strictEqual(desktop.description, 'Un círculo.');
  assert.match(calls[1].url, /\/v1\/chat\/completions$/);
  assert.deepStrictEqual(laptop.tokens, { input: 800, output: 30 });
  assert.deepStrictEqual(desktop.tokens, { input: 700, output: 20 });
  assert.deepStrictEqual((await describeImage(file)).tokens, { input: null, output: null });
});
