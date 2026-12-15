const crypto = require('crypto');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { suggestFileName } = require('../backend/services/transcription/output.naming');

const FORMATS = ['txt', 'pdf', 'docx'];
const MAX_ATTEMPTS = 1000;

function isInside(directory, filePath) {
  const relative = path.relative(directory, path.resolve(String(filePath || '')));
  return !!relative && !relative.startsWith('..') && !path.isAbsolute(relative);
}

async function copyToDestination(sourcePath, destination, replace) {
  if (replace) {
    await fsp.copyFile(sourcePath, destination);
    return destination;
  }

  const { dir, name, ext } = path.parse(destination);

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const candidate = attempt > 1 ? path.join(dir, `${name}-${attempt}${ext}`) : destination;

    try {
      await fsp.copyFile(sourcePath, candidate, fs.constants.COPYFILE_EXCL);
      return candidate;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
  }

  throw new Error('No hay un nombre libre en la carpeta elegida');
}

function createTranscriptionDelivery({ getDefaultDir, getSourceDir, showSaveDialog, showItemInFolder }) {
  const tickets = new Map();
  let lastDir = null;

  async function choose({ originalName, format } = {}) {
    if (!FORMATS.includes(format)) return { ok: false, error: 'Formato no soportado' };

    const directory = lastDir && fs.existsSync(lastDir) ? lastDir : getDefaultDir();
    const result = await showSaveDialog({
      title: 'Guardar transcripción',
      defaultPath: path.join(directory, suggestFileName(directory, originalName, format)),
      filters: [{ name: format.toUpperCase(), extensions: [format] }]
    });

    if (result.canceled || !result.filePath) return { ok: false, canceled: true };

    const ticket = crypto.randomUUID();
    lastDir = path.dirname(result.filePath);
    tickets.set(ticket, { destination: result.filePath, replace: fs.existsSync(result.filePath) });

    return { ok: true, ticket, destination: result.filePath };
  }

  async function save({ ticket, sourcePath } = {}) {
    const entry = tickets.get(ticket);
    if (!entry) return { ok: false, error: 'No hay un destino elegido' };
    if (!isInside(getSourceDir(), sourcePath)) return { ok: false, error: 'Archivo de origen no válido' };

    try {
      entry.savedPath = await copyToDestination(sourcePath, entry.destination, entry.replace);
    } catch (error) {
      return { ok: false, error: error.message };
    }

    await fsp.rm(sourcePath, { force: true }).catch(() => {});
    return { ok: true, path: entry.savedPath };
  }

  function show({ ticket } = {}) {
    const savedPath = tickets.get(ticket)?.savedPath;
    if (!savedPath || !fs.existsSync(savedPath)) return { ok: false, error: 'El archivo ya no está en esa carpeta' };

    showItemInFolder(savedPath);
    return { ok: true };
  }

  return { choose, save, show };
}

function registerTranscriptionDelivery({ ipcMain, app, dialog, shell, getWindow }) {
  const delivery = createTranscriptionDelivery({
    getDefaultDir: () => app.getPath('downloads'),
    getSourceDir: () => path.join(require('../backend/config/appPaths').OUTPUTS_DIR, 'transcriptions'),
    showSaveDialog: options => dialog.showSaveDialog(getWindow(), options),
    showItemInFolder: filePath => shell.showItemInFolder(filePath)
  });

  ipcMain.handle('transcription:choose-destination', (_event, data) => delivery.choose(data));
  ipcMain.handle('transcription:save', (_event, data) => delivery.save(data));
  ipcMain.handle('transcription:show-in-folder', (_event, data) => delivery.show(data));
}

module.exports = {
  createTranscriptionDelivery,
  registerTranscriptionDelivery
};
