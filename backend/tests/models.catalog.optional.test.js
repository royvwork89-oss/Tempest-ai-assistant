'use strict';

const test = require('node:test');
const assert = require('node:assert');
const catalog = require('../services/localai/models.catalog');
const { buildAutoProfile } = require('../services/profiles/profile.service');

const ID = 'mmaudio-large-44k-v2';
const entry = (profile) => catalog.getCatalog(profile).find((m) => m.modelId === ID);

test('MMAudio es opcional en la laptop y recomendado en el escritorio', () => {
  assert.strictEqual(entry('laptop').optional, true);
  assert.strictEqual(entry('desktop').optional, false);
  assert.strictEqual(entry('laptop').required, false);
  assert.strictEqual(entry('desktop').required, false);
});

test('lo opcional no entra en «Descargar todos»', () => {
  assert.strictEqual(catalog.isDownloadAllCandidate(entry('laptop'), 'laptop'), false);
  assert.strictEqual(catalog.isDownloadAllCandidate(entry('desktop'), 'desktop'), true);
});

test('Breeze sigue sin modelo de sonido y lo requerido no cambia', () => {
  assert.ok(!catalog.getRequiredModelIdsForProfile('laptop').includes(ID));
  const auto = buildAutoProfile('laptop');
  assert.ok(!auto.videoSound || !auto.videoSound.model || auto.videoSound.model.modelId === null);
});
