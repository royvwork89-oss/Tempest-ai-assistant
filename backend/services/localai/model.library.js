'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('../../config/appPaths');
const { validateModelFile, validateImageModel, validateVideoModel, isMediaGguf } = require('./model.paths');
const { getCatalog, resolveCatalogPath, resolveCatalogExtraPaths, resolveVideoPieces } = require('./models.catalog');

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

const SAFETENSORS_HEADER_MAX = 64 * 1024 * 1024;

function _checkSafetensors(filePath) {
  const reason = validateModelFile(filePath, 'safetensors');
  if (reason) throw _fail('VALIDATION', reason);
  if (validateModelFile(fs.realpathSync(filePath), 'safetensors')) throw _fail('VALIDATION', 'El archivo real al que apunta la ruta no es válido');
  const invalid = () => _fail('VALIDATION', 'El archivo no es un safetensors válido');
  const fd = fs.openSync(filePath, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const lengthBytes = Buffer.alloc(8);
    if (fs.readSync(fd, lengthBytes, 0, 8, 0) !== 8) throw invalid();
    const headerLength = Number(lengthBytes.readBigUInt64LE(0));
    if (!Number.isSafeInteger(headerLength) || headerLength < 2 || headerLength > SAFETENSORS_HEADER_MAX || 8 + headerLength > size) throw invalid();
    const headerBytes = Buffer.alloc(headerLength);
    if (fs.readSync(fd, headerBytes, 0, headerLength, 8) !== headerLength) throw invalid();
    let header;
    try { header = JSON.parse(headerBytes.toString('utf8')); } catch { throw invalid(); }
    const tensors = header && typeof header === 'object' ? Object.entries(header).filter(([key]) => key !== '__metadata__') : [];
    if (!tensors.length || tensors.some(([, t]) => !t || typeof t.dtype !== 'string' || !Array.isArray(t.shape))) throw invalid();
    return _safetensorsKind(tensors.map(([key]) => key));
  } finally {
    fs.closeSync(fd);
  }
}

async function _checkFile(filePath) {
  if (typeof filePath === 'string' && /\.safetensors$/i.test(filePath)) return _checkSafetensors(filePath);
  const reason = validateModelFile(filePath);
  if (reason) throw _fail('VALIDATION', reason);
  if (validateModelFile(fs.realpathSync(filePath))) throw _fail('VALIDATION', 'El archivo real al que apunta la ruta no es válido');
  if (!_hasMagic(filePath)) throw _fail('VALIDATION', 'El archivo no es un GGUF');
  if (isMediaGguf(filePath)) {
    if (!validateVideoModel(filePath)) return 'video-model';
    if (validateImageModel(filePath)) throw _fail('VALIDATION', 'Es un modelo de imagen o video que Tempest no puede usar');
    return 'image';
  }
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
  const clean = String(name || '').trim() || path.basename(filePath).replace(/\.(gguf|safetensors)$/i, '');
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
        type: /\.safetensors$/i.test(file) ? _kindOfFile(full) : /mmproj/i.test(file) ? 'mmproj' : plainType,
        source: 'folder',
        exists: true,
        sizeBytes: _size(full),
        catalogId
      };
    });
  return [...added, ...detected, ..._nestedImageModels(seen), ..._nestedVideoFiles(seen), ..._nestedWan22(seen)];
}

// Las piezas de video se distinguen de los modelos de imagen por sus tensores.
function _safetensorsKind(names) {
  const has = (part) => names.some((name) => name.includes(part));
  if (has('head.modulation')) return 'video-model';
  if (has('encoder.block.0.layer.0.SelfAttention') && has('encoder.block.1.layer.0.SelfAttention.relative_attention_bias')) return 'video-encoder';
  if (has('decoder.middle.0.residual.0.gamma')) return 'video-vae';
  return 'image';
}

function _kindOfFile(filePath) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const lengthBytes = Buffer.alloc(8);
    fs.readSync(fd, lengthBytes, 0, 8, 0);
    const length = Number(lengthBytes.readBigUInt64LE(0));
    if (!Number.isSafeInteger(length) || length < 2 || length > SAFETENSORS_HEADER_MAX) return 'image';
    const header = Buffer.alloc(length);
    fs.readSync(fd, header, 0, length, 8);
    return _safetensorsKind(Object.keys(JSON.parse(header.toString('utf8'))));
  } catch { return 'image'; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

// Piezas de video de la subcarpeta del catálogo.
function _nestedVideoFiles(seen) {
  const catalogId = 'wan21-t2v-1.3b';
  return [resolveCatalogPath(catalogId), ...resolveCatalogExtraPaths(catalogId)]
    .filter((full) => !seen.has(_key(full)) && fs.existsSync(full))
    .map((full) => ({
      id: `file:${path.basename(full)}`, name: path.basename(full).replace(/\.safetensors$/i, ''), path: full,
      type: _kindOfFile(full), source: 'folder', exists: true, sizeBytes: _size(full), catalogId
    }));
}

function _nestedWan22(seen) {
  const catalogId = 'wan22-ti2v-5b-q8';
  const pieces = resolveVideoPieces(catalogId);
  if (validateVideoModel(pieces.transformer)) return [];
  return [
    ['transformer', 'video-model', catalogId],
    ['textEncoder', 'video-encoder', 'Wan 2.2 codificador de texto'],
    ['vae', 'video-vae', 'Wan 2.2 VAE']
  ].filter(([key]) => !seen.has(_key(pieces[key])) && fs.existsSync(pieces[key]))
    .map(([key, type, name]) => ({ id: `file:${catalogId}:${key}`, name, path: pieces[key], type, source: 'folder', exists: true, sizeBytes: _size(pieces[key]), catalogId }));
}

// Modelos de imagen del catálogo que viven en su propia subcarpeta.
function _nestedImageModels(seen) {
  const catalogId = 'z-image-turbo-q8';
  const full = resolveCatalogPath(catalogId);
  if (seen.has(_key(full)) || validateImageModel(full)) return [];
  return [{ id: `file:${catalogId}`, name: catalogId, path: full, type: 'image', source: 'folder', exists: true, sizeBytes: _size(full), catalogId }];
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
