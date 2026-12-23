'use strict';

const test = require('node:test');
const assert = require('node:assert');
const catalog = require('../services/localai/models.catalog');
const store = require('../services/profiles/profile.store');
const { buildAutoProfile } = require('../services/profiles/profile.service');
const { FUNCTIONS } = require('../services/model.router/function.registry');

const VOICE = 'chatterbox-mtl-v3';
const TRANSLATOR = 'translategemma-4b-q4';
const entry = (id, profile) => catalog.getCatalog(profile).find((m) => m.modelId === id);

test('la función «dubbing» está registrada una sola vez, con motor Python y apagada avisa', () => {
  const defs = FUNCTIONS.filter((f) => f.key === 'dubbing');
  assert.strictEqual(defs.length, 1);
  assert.deepStrictEqual(defs[0].engines, ['python']);
  assert.strictEqual(defs[0].whenOff, 'notice');
  assert.ok(!defs[0].forceable);
});

test('Breeze y Storm traen el modelo de voz asignado y la función apagada', () => {
  for (const hw of ['laptop', 'desktop']) {
    const fn = buildAutoProfile(hw).functions.dubbing;
    assert.strictEqual(fn.enabled, false);
    assert.strictEqual(fn.engine, 'python');
    assert.strictEqual(fn.model.modelId, VOICE);
    assert.strictEqual(fn.translator.source, 'translategemma');
    assert.strictEqual(fn.params.maxTempo.value, 1.5);
  }
});

test('un perfil recomendado con doblaje pasa la validación del almacén', () => {
  const profile = buildAutoProfile('laptop');
  assert.deepStrictEqual(store.validateProfile(profile).filter((e) => e.includes('dubbing')), []);
});

test('el almacén rechaza motor, modelo, traductor y parámetros inválidos', () => {
  const profile = buildAutoProfile('laptop');
  profile.functions.dubbing = { ...profile.functions.dubbing, engine: 'ollama', model: { modelId: 'otro', path: null }, translator: { source: 'nube' }, params: { maxTempo: { value: 9, origin: 'edited' }, raro: { value: 1, origin: 'edited' } } };
  const errors = store.validateProfile(profile).join('\n');
  assert.match(errors, /dubbing: solo funciona con el motor Python/);
  assert.match(errors, /dubbing: modelo desconocido/);
  assert.match(errors, /traductor no válido/);
  assert.match(errors, /dubbing\.maxTempo: valor fuera de rango/);
  assert.match(errors, /parámetro no válido para esta función "raro"/);
});

test('encendida sin modelo, el almacén lo rechaza', () => {
  const profile = buildAutoProfile('laptop');
  profile.functions.dubbing = { ...profile.functions.dubbing, enabled: true, model: { modelId: null, path: null } };
  assert.match(store.validateProfile(profile).join('\n'), /dubbing: falta el modelo/);
});

test('voz y traductor son descargas opcionales: visibles en los dos equipos y fuera de «Descargar todos»', () => {
  for (const hw of ['laptop', 'desktop']) {
    for (const id of [VOICE, TRANSLATOR]) {
      const e = entry(id, hw);
      assert.strictEqual(e.optional, true);
      assert.strictEqual(e.required, false);
      assert.strictEqual(catalog.isDownloadAllCandidate(e, hw), false);
      assert.ok(e.hasSource);
    }
    assert.ok(!catalog.getRequiredModelIdsForProfile(hw).includes(VOICE));
  }
});

test('la voz es un conjunto de 8 archivos con sha256 y el traductor un archivo con sha256', () => {
  const voice = catalog.getDownloadInfo(VOICE);
  assert.strictEqual(voice.type, 'file-set');
  assert.strictEqual(voice.files.length, 8);
  for (const file of voice.files) assert.match(file.sha256, /^[0-9a-f]{64}$/);
  assert.strictEqual(voice.sizeBytes, voice.files.reduce((sum, f) => sum + f.sizeBytes, 0));
  assert.match(catalog.getDownloadInfo(TRANSLATOR).sha256, /^[0-9a-f]{64}$/);
  assert.ok(catalog.resolveVoicePieces(VOICE).t3.endsWith('t3_mtl23ls_v3.safetensors'));
});
