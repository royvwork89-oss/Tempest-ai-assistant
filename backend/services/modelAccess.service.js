'use strict';

const auth = require('./auth.service');
const search = require('./search/search.service');

const TYPES = ['profile', 'user'];

function _fail(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function _userProfileId(user) {
  return user.profileId && user.profileId !== 'none' ? user.profileId : null;
}

function getAccess(type, id) {
  if (!TYPES.includes(type)) throw _fail('VALIDATION', 'type debe ser "profile" o "user"');
  if (type === 'profile') {
    const record = search.getProfileRecord(id);
    if (!record) throw _fail('NOT_FOUND', 'Perfil de usuario no encontrado');
    return record.modelProfiles || [];
  }
  const user = auth.findUser(id);
  if (!user) throw _fail('NOT_FOUND', 'Usuario no encontrado');
  return user.modelProfiles || [];
}

function setAccess(type, id, ids) {
  if (!Array.isArray(ids) || !ids.every((value) => typeof value === 'string')) {
    throw _fail('VALIDATION', 'modelProfiles debe ser una lista de ids');
  }
  getAccess(type, id);
  const unique = [...new Set(ids)];
  if (type === 'profile') search.setProfileModelProfiles(id, unique);
  else auth.setUserModelProfiles(id, unique);
  return unique;
}

// Con perfil de usuario manda el perfil; sin él, la lista propia del usuario.
function allowedModelProfiles(username) {
  const user = auth.findUser(username);
  if (!user) return [];
  const profileId = _userProfileId(user);
  if (!profileId) return user.modelProfiles || [];
  const record = search.getProfileRecord(profileId);
  return (record && record.modelProfiles) || [];
}

function canUse(reqUser, modelProfileId) {
  return reqUser.role === 'admin' || allowedModelProfiles(reqUser.username).includes(modelProfileId);
}

module.exports = { getAccess, setAccess, allowedModelProfiles, canUse };
