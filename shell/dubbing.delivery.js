const fs = require('fs');
const path = require('path');
const { suggestFileName } = require('../backend/services/dubbing/output.naming');

function createDubbingDelivery({ getDefaultDir, showSaveDialog, showOpenDialog }) {
  let lastDir = null;

  const startDir = () => (lastDir && fs.existsSync(lastDir) ? lastDir : getDefaultDir());

  async function choose({ originalName, extension, multiple } = {}) {
    const directory = startDir();

    if (multiple) {
      const result = await showOpenDialog({
        title: 'Carpeta para los doblajes (se crea una subcarpeta por idioma)',
        defaultPath: directory,
        properties: ['openDirectory', 'createDirectory']
      });
      if (result.canceled || !result.filePaths[0]) return { ok: false, canceled: true };
      lastDir = result.filePaths[0];
      return { ok: true, directory: lastDir };
    }

    const ext = String(extension || 'mp4').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'mp4';
    const result = await showSaveDialog({
      title: 'Guardar doblaje',
      defaultPath: path.join(directory, suggestFileName(directory, originalName, ext)),
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }]
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    lastDir = path.dirname(result.filePath);
    return { ok: true, directory: lastDir, fileName: path.basename(result.filePath) };
  }

  return { choose };
}

function registerDubbingDelivery({ ipcMain, app, dialog, getWindow }) {
  const delivery = createDubbingDelivery({
    getDefaultDir: () => app.getPath('downloads'),
    showSaveDialog: options => dialog.showSaveDialog(getWindow(), options),
    showOpenDialog: options => dialog.showOpenDialog(getWindow(), options)
  });

  ipcMain.handle('dubbing:choose-destination', (_event, data) => delivery.choose(data));
}

module.exports = { createDubbingDelivery, registerDubbingDelivery };
