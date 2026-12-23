'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.APP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-tempo-'));
fs.mkdirSync(require('../config/appPaths').DATA_DIR, { recursive: true });
const profiles = require('../services/profiles/profile.service');
const store = require('../services/profiles/profile.store');

const tempoOf = (id) => profiles.getProfile(id).functions.dubbing.params.maxTempo;

test('el perfil recomendado guardado con aceleración 1,3 sugerida pasa a 1,5 y conserva su encendido', () => {
  profiles.getProfile('auto-breeze');
  store.mutate((d) => {
    const dubbing = d.profiles.find((p) => p.id === 'auto-breeze').functions.dubbing;
    dubbing.enabled = true;
    dubbing.params.maxTempo = { value: 1.3, origin: 'suggested', suggested: 1.3 };
  });
  assert.strictEqual(tempoOf('auto-breeze').value, 1.5);
  assert.strictEqual(profiles.getProfile('auto-breeze').functions.dubbing.enabled, true);
});

test('un perfil de usuario con aceleración 1,3 no se toca', () => {
  profiles.getProfile('auto-breeze');
  store.mutate((d) => {
    const copy = JSON.parse(JSON.stringify(d.profiles.find((p) => p.id === 'auto-breeze')));
    copy.id = 'user-tempo';
    copy.name = 'Copia de prueba';
    copy.origin = 'user';
    copy.functions.dubbing.params.maxTempo = { value: 1.3, origin: 'edited', suggested: 1.5 };
    d.profiles.push(copy);
  });
  assert.strictEqual(tempoOf('user-tempo').value, 1.3);
});
