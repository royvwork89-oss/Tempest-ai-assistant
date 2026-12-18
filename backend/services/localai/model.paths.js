'use strict';

const fs = require('fs');
const path = require('path');

const WINDOWS_DRIVE = /^[a-zA-Z]:[\\/]/;

// Una ruta libre es absoluta con letra de unidad (Windows) o desde la raíz (otros sistemas).
function isFreeModelPath(value) {
  if (typeof value !== 'string' || !value) return false;
  if (/^[\\/]{2}/.test(value)) return true;
  return process.platform === 'win32' ? WINDOWS_DRIVE.test(value) : value.startsWith('/');
}

// Devuelve null si la ruta sirve; si no, el motivo en español.
function validateModelFile(value, extension = 'gguf') {
  if (typeof value !== 'string' || !value.trim()) return 'La ruta del modelo está vacía';
  if (/^[\\/]{2}/.test(value)) return 'No se aceptan rutas de red (UNC)';
  if (value.split(/[\\/]/).includes('..')) return 'La ruta no puede contener ".."';
  if (!isFreeModelPath(value) || !path.isAbsolute(value)) return 'La ruta debe ser absoluta';
  if (!value.toLowerCase().endsWith(`.${extension}`)) return `La ruta debe apuntar a un archivo .${extension}`;
  let stat;
  try { stat = fs.statSync(value); } catch { return 'El archivo no existe'; }
  if (!stat.isFile()) return 'La ruta no es un archivo';
  return null;
}

function validateImageModel(value) {
  if (!String(value).toLowerCase().endsWith('.gguf')) return validateModelFile(value, 'safetensors');
  if (!isFreeModelPath(value) || /^[\\/]{2}/.test(value)) return validateModelFile(value);
  const folder = path.dirname(value);
  const complete = ['model_index.json', path.join('transformer', 'config.json')]
    .every((name) => fs.existsSync(path.join(folder, name)));
  if (!complete || ggufArchitecture(value) !== 'lumina2') return 'La ruta debe apuntar a un archivo .safetensors o al .gguf de Z-Image con sus carpetas al lado';
  return validateModelFile(value);
}

const MEDIA_ARCHS = new Set(['lumina2', 'wan', 'flux', 'sd1', 'sdxl', 'sd3', 'ltxv', 'hyvid', 'hidream', 'qwen_image']);

function ggufArchitecture(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const head = Buffer.alloc(4096);
    fs.readSync(fd, head, 0, head.length, 0);
    const key = 'general.architecture';
    const at = head.indexOf(key);
    if (head.toString('ascii', 0, 4) !== 'GGUF' || at < 0) return null;
    const pos = at + key.length;
    if (head.readUInt32LE(pos) !== 8) return null;
    const length = Number(head.readBigUInt64LE(pos + 4));
    return head.toString('utf8', pos + 12, pos + 12 + length);
  } catch { return null; } finally { if (fd !== undefined) fs.closeSync(fd); }
}

function validateVideoModel(value) {
  if (!String(value).toLowerCase().endsWith('.gguf')) return validateModelFile(value, 'safetensors');
  const reason = validateModelFile(value);
  if (reason) return reason;
  const folder = path.dirname(value);
  const complete = ['model_index.json', path.join('text_encoder', 'config.json'), path.join('tokenizer', 'tokenizer.json')]
    .every((name) => fs.existsSync(path.join(folder, name)));
  return complete && ggufArchitecture(value) === 'wan' ? null : 'El .gguf de video debe ser de Wan y tener sus carpetas al lado';
}

const isMediaGguf = (file) => MEDIA_ARCHS.has(ggufArchitecture(file));

function validateChatModel(value) {
  return validateModelFile(value) || (isMediaGguf(value) ? 'Es un modelo de imagen o video, no sirve para chat' : null);
}

module.exports = { isFreeModelPath, validateModelFile, validateImageModel, validateChatModel, validateVideoModel, ggufArchitecture, isMediaGguf };
