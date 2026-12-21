'use strict';

const fs = require('fs');
const path = require('path');

const SETTINGS_FILE = 'app-settings.json';

function readModelsDirSettings(dataDir) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(dataDir, SETTINGS_FILE), 'utf8'));
    const text = (value) => (typeof value === 'string' && path.isAbsolute(value) ? path.resolve(value) : null);
    return { modelsDir: text(data.modelsDir), modelsDirPrevious: text(data.modelsDirPrevious) };
  } catch {
    return { modelsDir: null, modelsDirPrevious: null };
  }
}

function readModelLocations(dataDir) {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(dataDir, SETTINGS_FILE), 'utf8'));
    const raw = data && typeof data.modelLocations === 'object' && data.modelLocations ? data.modelLocations : {};
    return Object.fromEntries(Object.entries(raw).filter(([, dir]) => typeof dir === 'string' && path.isAbsolute(dir)).map(([id, dir]) => [id, path.resolve(dir)]));
  } catch {
    return {};
  }
}

function isDirectory(dir) {
  try { return fs.statSync(dir).isDirectory(); } catch { return false; }
}

// Configuración → variable MODELS_DIR → carpeta de fábrica.
function resolveModelsDir({ envDir, defaultDir, dataDir }) {
  const { modelsDir, modelsDirPrevious } = readModelsDirSettings(dataDir);
  const fallback = path.resolve(defaultDir);
  const fromEnv = envDir && path.resolve(envDir) !== fallback ? path.resolve(envDir) : null;
  const dir = modelsDir || fromEnv || fallback;
  const origin = modelsDir ? 'user' : fromEnv ? 'env' : 'default';
  return { dir, origin, envDir: fromEnv, defaultDir: fallback, previous: modelsDirPrevious, available: origin !== 'user' || isDirectory(dir) };
}

module.exports = { readModelsDirSettings, readModelLocations, resolveModelsDir, isDirectory };
