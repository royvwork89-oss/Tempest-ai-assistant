const test = require('node:test');
const assert = require('node:assert');
const { resolveResponseLanguage, languageInstruction } = require('../config/language');
const { buildPrompt } = require('../config/prompts/loaders/prompt.builder');

test('el proyecto gana sobre el usuario y por defecto es español', () => {
  assert.deepStrictEqual(resolveResponseLanguage({}), { language: 'es', fromProject: false });
  assert.strictEqual(resolveResponseLanguage({ userLanguage: 'en' }).language, 'en');
  assert.deepStrictEqual(resolveResponseLanguage({ userLanguage: 'es', projectLanguage: 'en' }), { language: 'en', fromProject: true });
  assert.strictEqual(resolveResponseLanguage({ userLanguage: 'en', projectLanguage: 'inherit' }).language, 'en');
  assert.strictEqual(resolveResponseLanguage({ userLanguage: 'fr' }).language, 'es');
});

test('el prompt del proyecto va después del modo y el idioma al final', () => {
  const chosen = { language: 'es', fromProject: false };
  const prompt = buildPrompt({ globalPrompt: 'G', modePrompt: 'M', projectPrompt: 'P', languagePrompt: languageInstruction(chosen, true) });
  assert.ok(prompt.indexOf('M') < prompt.indexOf('prioridad'));
  assert.ok(prompt.endsWith('pidan otro idioma.'));
  assert.doesNotMatch(languageInstruction({ language: 'en', fromProject: true }, true), /unless/);
});
