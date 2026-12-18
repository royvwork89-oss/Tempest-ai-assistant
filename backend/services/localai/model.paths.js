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

module.exports = { isFreeModelPath, validateModelFile };
