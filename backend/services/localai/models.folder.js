'use strict';

const fs = require('fs');
const path = require('path');
const settings = require('../settings.service');
const { readModelsDirSettings, isDirectory } = require('../../utils/modelsDirSetting');
const { getCatalog, resolveCatalogPath, resolveCatalogExtraPaths } = require('./models.catalog');
const { getAllDownloadStates } = require('./model.downloader.service');
const { DATA_DIR } = require('../../config/appPaths');

const APP_ROOT = path.resolve(__dirname, '../../..');

function _fail(code, message) {
  return Object.assign(new Error(message), { code });
}

const _currentDir = () => path.resolve(process.env.MODELS_DIR || path.join(APP_ROOT, 'modelos'));
const _defaultDir = () => path.resolve(process.env.MODELS_DIR_DEFAULT || path.join(APP_ROOT, 'modelos'));
const _same = (a, b) => a.toLowerCase() === b.toLowerCase();
const _inside = (child, parent) => child.toLowerCase().startsWith(parent.toLowerCase() + path.sep);

function getFolder() {
  const current = _currentDir();
  const saved = readModelsDirSettings(DATA_DIR).modelsDir;
  const next = saved || (process.env.MODELS_DIR_ENV ? path.resolve(process.env.MODELS_DIR_ENV) : _defaultDir());
  return {
    path: current,
    origin: process.env.MODELS_DIR_ORIGIN || 'default',
    defaultPath: _defaultDir(),
    available: isDirectory(current),
    pendingPath: _same(next, current) ? null : next
  };
}

function validateFolder(value) {
  const raw = typeof value === 'string' ? value.trim().replace(/^"|"$/g, '') : '';
  if (!raw || !path.isAbsolute(raw)) throw _fail('VALIDATION', 'Escribe la ruta completa de la carpeta');
  const dir = path.resolve(raw);
  if (!isDirectory(dir)) throw _fail('VALIDATION', 'Esa carpeta no existe');
  if (!_same(dir, _defaultDir()) && (_same(dir, APP_ROOT) || _inside(dir, APP_ROOT))) {
    throw _fail('VALIDATION', 'Elige una carpeta fuera de la instalación de Tempest');
  }
  const probe = path.join(dir, `.tempest-escritura-${process.pid}`);
  try {
    fs.writeFileSync(probe, '');
    fs.unlinkSync(probe);
  } catch {
    throw _fail('VALIDATION', 'Tempest no puede escribir en esa carpeta');
  }
  return dir;
}

function previewFolder(value) {
  const dir = validateFolder(value);
  const current = _currentDir();
  const hardware = settings.getHardwareProfile();
  const found = [];
  const missing = [];
  for (const entry of getCatalog(hardware)) {
    if (entry.profile !== hardware && entry.profile !== 'both') continue;
    if (entry.modelId === 'whisper-large-v3') continue;
    const files = [resolveCatalogPath(entry.modelId), ...resolveCatalogExtraPaths(entry.modelId)];
    const relative = files.map((file) => path.relative(current, file));
    if (relative.some((rel) => rel.startsWith('..') || path.isAbsolute(rel))) continue;
    const item = { modelId: entry.modelId, label: entry.label || entry.modelId, required: Boolean(entry.required) };
    (relative.every((rel) => fs.existsSync(path.join(dir, rel))) ? found : missing).push(item);
  }
  const loose = fs.readdirSync(dir).filter((file) => /\.(gguf|safetensors)$/i.test(file)).length;
  return { path: dir, found, missing, looseFiles: loose };
}

function setFolder(value) {
  const busy = Object.values(getAllDownloadStates()).some((state) => !['done', 'error'].includes(state.status));
  if (busy) throw _fail('BUSY', 'Hay una descarga en curso. Espera a que termine para cambiar la carpeta');
  const current = _currentDir();
  const reset = value === null || value === undefined || value === '';
  const dir = reset ? null : validateFolder(value);
  const chosen = dir && !_same(dir, _defaultDir()) ? dir : null;
  settings.setModelsDirSetting(chosen, current);
  return getFolder();
}

module.exports = { getFolder, previewFolder, setFolder, validateFolder };
