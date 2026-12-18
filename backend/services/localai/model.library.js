'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../../config/appPaths');
const { validateModelFile } = require('./model.paths');
const { getCatalog, resolveCatalogPath } = require('./models.catalog');

const LIBRARY_PATH = path.join(DATA_DIR, 'model-library.json');
const NAME_MAX = 60;

function _fail(code, message) {
  const err = new Error(message);
  err.code = code;
  return err;
}

function _modelsDir() {
  return process.env.MODELS_DIR
    ? path.resolve(process.env.MODELS_DIR)
    : path.join(__dirname, '../../../modelos');
}

function _read() {
  try {
    const data = JSON.parse(fs.readFileSync(LIBRARY_PATH, 'utf8'));
    return { schemaVersion: 1, models: data.models || [], hidden: data.hidden || [] };
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn(`[model.library] No se pudo leer la lista: ${err.message}`);
    return { schemaVersion: 1, models: [], hidden: [] };
  }
}

function _write(data) {
  fs.mkdirSync(path.dirname(LIBRARY_PATH), { recursive: true });
  const temp = `${LIBRARY_PATH}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(data, null, 2));
  fs.renameSync(temp, LIBRARY_PATH);
}

const _key = (filePath) => path.normalize(filePath).toLowerCase();

function _hasMagic(filePath) {
  const buffer = Buffer.alloc(4);
  const fd = fs.openSync(filePath, 'r');
  try { fs.readSync(fd, buffer, 0, 4, 0); } finally { fs.closeSync(fd); }
  return buffer.toString('latin1') === 'GGUF';
}

async function _checkFile(filePath) {
  const reason = validateModelFile(filePath);
  if (reason) throw _fail('VALIDATION', reason);
  if (validateModelFile(fs.realpathSync(filePath))) throw _fail('VALIDATION', 'El archivo real al que apunta la ruta no es válido');
  if (!_hasMagic(filePath)) throw _fail('VALIDATION', 'El archivo no es un GGUF');
  try {
    const { readGgufFileInfo } = await import('node-llama-cpp');
    const info = await readGgufFileInfo(filePath, { readTensorInfo: false, logWarnings: false });
    const architecture = info.metadata?.general?.architecture || null;
    return architecture === 'clip' ? 'mmproj' : 'chat';
  } catch (err) {
    throw _fail('VALIDATION', `No se pudo leer el GGUF: ${err.message}`);
  }
}

function _cleanName(name, filePath) {
  const clean = String(name || '').trim() || path.basename(filePath, '.gguf');
  return clean.slice(0, NAME_MAX);
}

function _size(filePath) {
  try { return fs.statSync(filePath).size; } catch { return null; }
}

function _catalogNames() {
  const names = new Map();
  for (const hardwareClass of ['laptop', 'desktop']) {
    for (const entry of getCatalog(hardwareClass)) {
      try { names.set(path.basename(resolveCatalogPath(entry.modelId)).toLowerCase(), entry); } catch { /* sin archivo propio */ }
    }
  }
  return names;
}

// Los agregados por el usuario más los .gguf y .safetensors (modelos de imagen) sueltos de la carpeta de Tempest.
function listModels() {
  const data = _read();
  const catalog = _catalogNames();
  const added = data.models.map((m) => {
    const size = _size(m.path);
    return { id: m.id, name: m.name, path: m.path, type: m.type, source: 'added', exists: size !== null, sizeBytes: size, catalogId: null };
  });
  const seen = new Set([...data.models.map((m) => _key(m.path)), ...data.hidden]);

  let files = [];
  try { files = fs.readdirSync(_modelsDir()).filter((f) => /\.(gguf|safetensors)$/i.test(f) && !/embed/i.test(f)); } catch { /* sin carpeta */ }
  const detected = files
    .map((file) => ({ file, full: path.join(_modelsDir(), file) }))
    .filter(({ full }) => !seen.has(_key(full)))
    .map(({ file, full }) => {
      const entry = catalog.get(file.toLowerCase()) || null;
      const catalogId = entry ? entry.modelId : null;
      const plainType = entry && entry.group === 'vision' ? 'vision' : 'chat';
      return {
        id: `file:${file}`,
        name: catalogId || path.basename(file).replace(/\.(gguf|safetensors)$/i, ''),
        path: full,
        type: /\.safetensors$/i.test(file) ? 'image' : /mmproj/i.test(file) ? 'mmproj' : plainType,
        source: 'folder',
        exists: true,
        sizeBytes: _size(full),
        catalogId
      };
    });
  return [...added, ...detected];
}

async function addModel({ path: filePath, name } = {}) {
  const type = await _checkFile(filePath);
  const normalized = path.normalize(filePath);
  const data = _read();
  if (data.models.some((m) => _key(m.path) === _key(normalized))) throw _fail('DUPLICATE', 'Ese archivo ya está en la lista');
  const entry = { id: `lib-${crypto.randomBytes(4).toString('hex')}`, name: _cleanName(name, normalized), path: normalized, type, addedAt: new Date().toISOString() };
  data.models.push(entry);
  data.hidden = data.hidden.filter((key) => key !== _key(normalized));
  _write(data);
  return entry;
}

async function relocateModel(id, filePath) {
  const data = _read();
  const entry = data.models.find((m) => m.id === id);
  if (!entry) throw _fail('NOT_FOUND', 'Ese modelo no está en la lista');
  const previousPath = entry.path;
  entry.type = await _checkFile(filePath);
  entry.path = path.normalize(filePath);
  _write(data);
  return { ...entry, previousPath };
}

// Solo quita de la lista; nunca borra el archivo.
function removeModel(id) {
  const data = _read();
  if (id.startsWith('file:')) {
    const full = path.join(_modelsDir(), path.basename(id.slice(5)));
    data.hidden = [...new Set([...data.hidden, _key(full)])];
  } else {
    if (!data.models.some((m) => m.id === id)) throw _fail('NOT_FOUND', 'Ese modelo no está en la lista');
    data.models = data.models.filter((m) => m.id !== id);
  }
  _write(data);
}

module.exports = { LIBRARY_PATH, listModels, addModel, relocateModel, removeModel };
