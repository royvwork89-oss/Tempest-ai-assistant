'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { TRIGGERS } = require('../services/model.router/function.registry');
const service = require('../services/video.generation.service');

test('dispara video con las frases de crear y no con las de imagen o conversación', () => {
  for (const text of ['crea un video de un zorro', 'hazme un clip de olas', 'genera una animación de una fogata', 'anímame un gato saltando', 'crea un video de una imagen antigua']) {
    assert.ok(TRIGGERS.videoGen.test(text), text);
  }
  for (const text of ['cómo edito un video', 'cómo hacer un video', 'genera una imagen de un zorro', 'eso me anima mucho', 'resume este video']) {
    assert.ok(!TRIGGERS.videoGen.test(text), text);
  }
  assert.equal(service.extractPrompt('crea un video de un zorro en la nieve'), 'un zorro en la nieve');
});

test('con la función apagada o sin modelo avisa y no arranca nada', async () => {
  const fn = (patch) => ({ getActiveProfile: () => ({ name: 'P', functions: { videoGen: { enabled: true, model: { modelId: 'wan21-t2v-1.3b' }, params: {}, ...patch } } }) });
  service.setDeps({ profiles: fn({ enabled: false }) });
  assert.match((await service.generateFromMessage({ message: 'crea un video de x' })).notice, /desactivada/);
  service.setDeps({ profiles: fn({}), fileExists: () => false });
  assert.equal((await service.generateFromMessage({ message: 'crea un video de x' })).state, 'model-missing');
  service.setDeps({ profiles: fn({ model: {} }), fileExists: () => false });
  assert.equal((await service.generateFromMessage({ message: 'crea un video de x' })).state, 'no-model');
  service.setDeps(null);
});
