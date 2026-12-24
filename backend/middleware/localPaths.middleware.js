'use strict';

const path = require('path');
const { isLocal, reject } = require('./localOnly.middleware');
const settings = require('../services/settings.service');

const MESSAGE = 'Las carpetas, los ejecutables y los modelos nuevos se eligen desde el equipo donde corre Tempest.';
const PROFILE_PATH_FIELDS = ['mmprojPath', 'textEncoderPath', 'vaePath'];

const key = (value) => path.normalize(String(value).trim()).toLowerCase();

function rejectNewPaths(readRequested, readKnown = () => []) {
  return (req, res, next) => {
    if (isLocal(req)) return next();
    const requested = readRequested(req.body || {}).filter((v) => v !== undefined && v !== null && v !== '');
    if (requested.length === 0) return next();
    const known = new Set(readKnown().filter(Boolean).map(key));
    return requested.every((v) => typeof v === 'string' && known.has(key(v))) ? next() : reject(res, MESSAGE);
  };
}

function functionPaths(functions) {
  return Object.values(functions && typeof functions === 'object' ? functions : {}).flatMap((fn) => [
    fn?.model?.path,
    ...PROFILE_PATH_FIELDS.map((field) => fn?.[field])
  ]);
}

function registeredModelPaths() {
  const profiles = require('../services/profiles/profile.service').getState().profiles;
  return [
    ...require('../services/localai/model.library').listModels().map((model) => model.path),
    ...profiles.flatMap((profile) => functionPaths(profile.functions))
  ];
}

module.exports = {
  localEnginePath: rejectNewPaths((body) => [body.exePath], () => [settings.getLocalAiExePath()]),
  localNemoPaths: rejectNewPaths(
    (body) => [body.nemoSpeechExePath, body.nemoSpeechModelPath],
    () => [settings.getNemoSpeechExePath(), settings.getNemoSpeechModelPath()]
  ),
  localPathField: rejectNewPaths((body) => [body.path]),
  localDirField: rejectNewPaths((body) => [body.dir]),
  localProfilePaths: rejectNewPaths((body) => functionPaths(body.functions), registeredModelPaths),
  localInspectPath: rejectNewPaths((body) => (body.modelId ? [] : [body.path]), registeredModelPaths)
};
