'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-profile-'));
process.env.APP_DATA_DIR = root;

const memory = require('../services/memory.service');
const { resolveSearchQuery } = require('../services/search/query.rewriter');
const { pickDistinctSites } = require('../services/search/search.service');

test.after(() => fs.rmSync(root, { recursive: true, force: true }));

let userCount = 0;
function newUser() {
  userCount += 1;
  return { userId: `perfil-${userCount}` };
}

function say(options, ...messages) {
  for (const message of messages) memory.detectUserData(message, options);
  return memory.loadProfile(options);
}

test('perfil: mayúsculas, acentos, punto y artículo cuentan como el mismo gusto', () => {
  const profile = say(newUser(), 'me gusta el café', 'Me gusta el cafe.', 'me gusta café');
  assert.deepStrictEqual(profile.likes, ['el café']);
});

test('perfil: no une términos distintos', () => {
  const profile = say(newUser(), 'me gusta C', 'me gusta C++', 'me gusta C#', 'me gusta java', 'me gusta javascript');
  assert.deepStrictEqual(profile.likes, ['C', 'C++', 'C#', 'java', 'javascript']);
  assert.notStrictEqual(memory.profileKey('año'), memory.profileKey('ano'));
});

test('perfil: negar un gusto lo borra aunque se guardó con artículo', () => {
  const profile = say(newUser(), 'me gusta el café', 'me gusta el café por la mañana', 'no me gusta el café');
  assert.deepStrictEqual(profile.likes, ['el café por la mañana']);
});

test('perfil: una preferencia de respuesta no entra además como gusto', () => {
  const profile = say(newUser(), 'me gusta que respondas breve');
  assert.deepStrictEqual(profile.likes || [], []);
  assert.deepStrictEqual(profile.preferences, ['breve']);
});

test('perfil: los duplicados ya guardados no se borran', () => {
  const options = newUser();
  const seeded = memory.loadProfile(options);
  seeded.likes = ['té', 'Te.'];
  memory.saveProfile(seeded, options);
  const profile = say(options, 'me gusta el pan');
  assert.deepStrictEqual(profile.likes, ['té', 'Te.', 'el pan']);
});

test('búsqueda web: el aviso de consulta descartada no repite la consulta', async () => {
  const seen = [];
  const original = console.warn;
  console.warn = (...args) => seen.push(args.join(' '));
  try {
    await resolveSearchQuery({
      message: 'y cuánto cuesta',
      previousUserMessages: ['precio del telescopio refractor'],
      provider: {
        getStatus: () => ({ status: 'ready' }),
        getActiveModel: () => 'llama-3.1-8b-q5',
        generate: async () => 'zzqx marcador secreto'
      }
    });
  } finally {
    console.warn = original;
  }
  assert.ok(seen.some(line => line.includes('consulta del modelo descartada')));
  assert.ok(!seen.join(' ').includes('marcador secreto'));
});

test('perfil: los nombres con acento se capitalizan bien', () => {
  const profile = say(newUser(), 'me llamo josé');
  assert.strictEqual(profile.name, 'José');
});

test('perfil: «no me gustan» no se guarda como gusto y borra el que había', () => {
  const options = newUser();
  assert.deepStrictEqual(say(options, 'no me gustan los perros').likes || [], []);
  assert.deepStrictEqual(say(options, 'me gustan los gatos', 'ya no me gustan los gatos').likes, []);
});

test('búsqueda web: los subdominios cuentan como el mismo sitio', () => {
  const picked = pickDistinctSites([
    'https://abc.es/a', 'https://deportes.abc.es/b', 'https://a.gob.mx/c', 'https://b.gob.mx/d',
    'https://news.bbc.co.uk/e', 'https://bbc.co.uk/f'
  ].map(url => ({ url })), 10);
  assert.deepStrictEqual(picked.map(r => r.url), [
    'https://abc.es/a', 'https://a.gob.mx/c', 'https://b.gob.mx/d', 'https://news.bbc.co.uk/e'
  ]);
});
