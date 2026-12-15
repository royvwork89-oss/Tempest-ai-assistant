'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-access-'));
process.env.APP_DATA_DIR = root;

const { DATA_DIR } = require('../config/appPaths');
const auth = require('../services/auth.service');
const search = require('../services/search/search.service');
const access = require('../services/modelAccess.service');

test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('permisos de perfiles de modelo por usuario y por perfil de usuario', async () => {
  assert.ok(DATA_DIR.startsWith(root));
  await auth.createUser('ana', 'x', 'user');
  const user = { username: 'ana', role: 'user' };

  assert.strictEqual(access.canUse(user, 'm1'), false);
  assert.strictEqual(access.canUse({ username: 'jefe', role: 'admin' }, 'm1'), true);

  access.setAccess('user', 'ana', ['m1', 'm1']);
  assert.deepStrictEqual(access.allowedModelProfiles('ana'), ['m1']);

  const profile = search.createProfile('Equipo');
  access.setAccess('profile', profile.id, ['m2']);
  auth.setUserProfile('ana', profile.id);
  assert.deepStrictEqual(access.allowedModelProfiles('ana'), ['m2']);

  search.saveRecord({ type: 'profile', id: profile.id, globalEnabled: true });
  assert.deepStrictEqual(access.getAccess('profile', profile.id), ['m2']);

  search.deleteProfile(profile.id);
  assert.deepStrictEqual(access.allowedModelProfiles('ana'), ['m1']);

  assert.throws(() => access.setAccess('user', 'nadie', []), { code: 'NOT_FOUND' });
  assert.throws(() => access.setAccess('user', 'ana', 'm1'), { code: 'VALIDATION' });
});
