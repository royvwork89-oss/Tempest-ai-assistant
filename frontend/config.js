// Detecta automáticamente si corre en Electron (file://) o en navegador
export const BASE_URL = window.location.protocol === 'file:'
  ? (window.electronAPI?.serverUrl || 'http://localhost:3005')
  : '';

if (window.electronAPI?.isClient) document.documentElement.classList.add('client-mode');
