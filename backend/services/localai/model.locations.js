'use strict';

const fs = require('fs');
const path = require('path');
const { readModelLocations, isDirectory } = require('../../utils/modelsDirSetting');
const { DATA_DIR } = require('../../config/appPaths');

const APP_ROOT = path.resolve(__dirname, '../../..');
const FIXED_MODELS = new Set(['whisper-large-v3', 'whisper-cli', 'ffmpeg-bin']);
const FREE_MARGIN_BYTES = 1024 * 1024 * 1024;
const ACTIVE_STATUS = new Set(['queued', 'downloading', 'verifying', 'extracting']);

const _catalog = () => require('./models.catalog');
const _fail = (code, message) => Object.assign(new Error(message), { code });

function globalDir() {
  return path.resolve(process.env.MODELS_DIR || path.join(APP_ROOT, 'modelos'));
}

function ownerOf(modelId) {
  const catalog = _catalog();
  return (catalog.getCompanionParent && catalog.getCompanionParent(modelId)) || modelId;
}

function canRelocate(modelId) {
  return !FIXED_MODELS.has(ownerOf(modelId));
}

function customLocation(modelId) {
  const owner = ownerOf(modelId);
  if (FIXED_MODELS.has(owner)) return null;
  return readModelLocations(DATA_DIR)[owner] || null;
}

function getModelBaseDir(modelId) {
  return customLocation(modelId) || globalDir();
}

function getLocationInfo(modelId) {
  const custom = customLocation(modelId);
  const dir = custom || globalDir();
  return { custom: Boolean(custom), path: dir, defaultPath: globalDir(), available: !custom || isDirectory(dir), canRelocate: canRelocate(modelId) };
}

function validateLocation(value) {
  const raw = typeof value === 'string' ? value.trim().replace(/^"|"$/g, '') : '';
  if (/^(\\\\|\/\/)/.test(raw)) throw _fail('VALIDATION', 'No se admiten carpetas de red; elige una carpeta de un disco de este equipo');
  return require('./models.folder').validateFolder(raw);
}

function _existingAncestor(dir) {
  let current = path.resolve(dir);
  while (!isDirectory(current)) {
    const parent = path.dirname(current);
    if (parent === current) return null;
    current = parent;
  }
  return current;
}

function freeBytes(dir) {
  const base = _existingAncestor(dir);
  if (!base) return null;
  try {
    const disk = fs.statfsSync(base);
    return Number(disk.bavail) * Number(disk.bsize);
  } catch {
    return null;
  }
}

function pendingBytes(modelId) {
  const catalog = _catalog();
  const info = catalog.getDownloadInfo(modelId);
  const entry = catalog.getCatalogEntry(modelId);
  if (Array.isArray(info.files)) {
    const folder = path.dirname(entry.path);
    return info.files.reduce((sum, file) => {
      const target = path.join(folder, file.path);
      const complete = fs.existsSync(target) && fs.statSync(target).size === file.sizeBytes;
      return complete ? sum : sum + file.sizeBytes;
    }, 0);
  }
  return fs.existsSync(entry.path) ? 0 : (info.sizeBytes || 0);
}

function checkReadyToDownload(modelId, dirOverride) {
  if (!canRelocate(modelId)) return null;
  const info = getLocationInfo(modelId);
  const dir = dirOverride || info.path;
  if (!dirOverride && !info.available) {
    return { code: 'LOCATION_MISSING', message: 'La ubicación elegida para este modelo no está disponible (¿disco desconectado?). Conéctala o elige otra.' };
  }
  const need = pendingBytes(modelId) + FREE_MARGIN_BYTES;
  const free = freeBytes(dir);
  if (free !== null && free < need) {
    return { code: 'NO_SPACE', message: 'No hay espacio suficiente en esa ubicación.', freeBytes: free, needBytes: need };
  }
  return null;
}

function previewLocation(modelId, value) {
  const dir = validateLocation(value);
  const catalog = _catalog();
  const current = getModelBaseDir(modelId);
  const files = [catalog.resolveCatalogPath(modelId), ...catalog.resolveCatalogExtraPaths(modelId)];
  const exists = files.every((file) => fs.existsSync(path.join(dir, path.relative(current, file))));
  const need = exists ? 0 : pendingBytes(modelId) + FREE_MARGIN_BYTES;
  const free = freeBytes(dir);
  return { dir, exists, freeBytes: free, needBytes: need, enough: free === null || free >= need };
}

function applyLocation(modelId, value) {
  const owner = ownerOf(modelId);
  if (!canRelocate(owner)) throw _fail('FIXED', 'Este modelo no se puede cambiar de ubicación');
  const settings = require('../settings.service');
  if (value === null || value === undefined || value === '') {
    settings.setModelLocation(owner, null);
    return getLocationInfo(modelId);
  }
  const dir = validateLocation(value);
  settings.setModelLocation(owner, dir.toLowerCase() === globalDir().toLowerCase() ? null : dir);
  return getLocationInfo(modelId);
}

function isDownloadActive(state) {
  return Boolean(state) && ACTIVE_STATUS.has(state.status);
}

module.exports = { FIXED_MODELS, FREE_MARGIN_BYTES, globalDir, ownerOf, canRelocate, previewLocation, applyLocation, getModelBaseDir, getLocationInfo, validateLocation, freeBytes, pendingBytes, checkReadyToDownload, isDownloadActive };
