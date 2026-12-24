const { contextBridge, ipcRenderer } = require('electron');

const isClient = process.argv.includes('--tempest-client');

// En modo cliente los archivos viven en el servidor: no se ofrecen funciones de disco.
const LOCAL_DISK = [
  'selectFolder', 'selectModelFile', 'chooseTranscriptionDestination', 'chooseDubbingDestination', 'saveTranscription',
  'showTranscriptionInFolder', 'openDocumentsFolder', 'openModelsFolder', 'openChatFolder', 'openProjectFolder', 'selectModelsFolder', 'relaunchApp'
];

const api = {
  isElectron: true,
  isClient,
  serverUrl: (process.argv.find((arg) => arg.startsWith('--tempest-server=')) || '').split('=').slice(1).join('=') || null,
  selectFolder: (defaultPath) => ipcRenderer.invoke('select-folder', defaultPath),
  selectModelFile: (defaultPath) => ipcRenderer.invoke('select-model-file', defaultPath),
  chooseTranscriptionDestination: (data) => ipcRenderer.invoke('transcription:choose-destination', data),
  saveTranscription: (data) => ipcRenderer.invoke('transcription:save', data),
  chooseDubbingDestination: (data) => ipcRenderer.invoke('dubbing:choose-destination', data),
  showTranscriptionInFolder: (data) => ipcRenderer.invoke('transcription:show-in-folder', data),
  openDocumentsFolder: () => ipcRenderer.invoke('open-documents-folder'),
  openModelsFolder: () => ipcRenderer.invoke('open-models-folder'),
  selectModelsFolder: (defaultPath, title) => ipcRenderer.invoke('select-models-folder', defaultPath, title),
  relaunchApp: () => ipcRenderer.invoke('relaunch-app'),
  openLogsFolder: () => ipcRenderer.invoke('open-logs-folder'),
  openChatFolder: (chatId, userId) => ipcRenderer.invoke('open-chat-folder', chatId, userId),
  openProjectFolder: (projectId, userId) => ipcRenderer.invoke('open-project-folder', projectId, userId),
  // send() (fire-and-forget), no invoke() — el renderer no necesita esperar
  // respuesta para loguear un error, y usar invoke() acá agregaría latencia
  // a cada console.error/warn de la UI sin ningún beneficio. Ver
  // frontend/modules/rendererLogger.js.
  logRendererError: (level, args) => ipcRenderer.send('renderer-log', { level, args }),
  getAppVersion: () => ipcRenderer.invoke('get-app-version'),
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  downloadUpdate: () => ipcRenderer.invoke('download-update'),
  cancelDownloadUpdate: () => ipcRenderer.invoke('cancel-download-update'),
  // onUpdateDownloadProgress: se suscribe al progreso real de electron-updater
  // ({ percent, bytesPerSecond, transferred, total }). Devuelve una función
  // para desuscribirse — el modal de actualización se puede abrir más de una
  // vez en la misma sesión y no hay que ir acumulando listeners.
  onUpdateDownloadProgress: (callback) => {
    const listener = (_event, progress) => callback(progress);
    ipcRenderer.on('update-download-progress', listener);
    return () => ipcRenderer.removeListener('update-download-progress', listener);
  }
};

if (isClient) LOCAL_DISK.forEach((name) => delete api[name]);

contextBridge.exposeInMainWorld('electronAPI', api);
