'use strict';

const fs = require('fs');
const path = require('path');

const LEGACY_NAME = 'models-localai';
const NEW_NAME = 'modelos';
const STORE_FILES = ['model-profiles.json', 'model-library.json'];

// Nunca sobrescribe: lo que ya existe en el destino se queda en la carpeta vieja.
function _merge(from, to) {
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name);
    const target = path.join(to, entry.name);
    if (!fs.existsSync(target)) fs.renameSync(source, target);
    else if (entry.isDirectory() && fs.statSync(target).isDirectory()) _merge(source, target);
  }
  if (!fs.readdirSync(from).length) fs.rmdirSync(from);
}

// Solo cambia una ruta guardada si el archivo ya está en la carpeta nueva.
function _rewritePaths(value, legacyDir, newDir) {
  if (typeof value === 'string') {
    const normalized = path.normalize(value);
    const prefix = legacyDir + path.sep;
    if (!normalized.toLowerCase().startsWith(prefix.toLowerCase())) return value;
    const moved = path.join(newDir, normalized.slice(prefix.length));
    return fs.existsSync(moved) ? moved : value;
  }
  if (Array.isArray(value)) return value.map((item) => _rewritePaths(item, legacyDir, newDir));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, _rewritePaths(item, legacyDir, newDir)]));
  }
  return value;
}

function _updateStores(dataDir, legacyDir, newDir) {
  for (const name of STORE_FILES) {
    const file = path.join(dataDir, name);
    try {
      if (!fs.existsSync(file)) continue;
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      const updated = _rewritePaths(data, legacyDir, newDir);
      if (JSON.stringify(updated) === JSON.stringify(data)) continue;
      fs.writeFileSync(`${file}.tmp`, JSON.stringify(updated, null, 2), 'utf8');
      fs.renameSync(`${file}.tmp`, file);
      console.log(`[models] Rutas actualizadas en ${name}`);
    } catch (err) {
      console.warn(`[models] No se pudieron actualizar las rutas de ${name}: ${err.message}`);
    }
  }
}

// Devuelve la carpeta de modelos que hay que usar. Si el cambio de nombre falla
// (archivo en uso), se sigue con la carpeta vieja y se reintenta al arrancar.
function migrateModelsDir({ modelsDir, dataDir }) {
  const newDir = path.resolve(modelsDir);
  if (path.basename(newDir) !== NEW_NAME) return newDir;
  const legacyDir = path.join(path.dirname(newDir), LEGACY_NAME);

  if (fs.existsSync(legacyDir)) {
    try {
      if (!fs.existsSync(newDir)) fs.renameSync(legacyDir, newDir);
      else _merge(legacyDir, newDir);
      console.log(`[models] Carpeta "${LEGACY_NAME}" migrada a "${NEW_NAME}"`);
    } catch (err) {
      console.warn(`[models] No se pudo migrar "${LEGACY_NAME}": ${err.message}`);
      if (!fs.existsSync(newDir)) return legacyDir;
    }
  }

  _updateStores(dataDir, legacyDir, newDir);
  return newDir;
}

module.exports = { migrateModelsDir };
