import { BASE_URL } from '../config.js';
import { fetchWithAuth } from './login.js';

const PRIVATE_PATH = /^\/(documents|outputs)\//;

// El permiso solo se pide y se envía para archivos del propio servidor de Tempest.
function _privateUrl(href) {
  let url;
  try { url = new URL(href, BASE_URL || window.location.origin); } catch { return null; }
  const server = new URL(BASE_URL || window.location.origin);
  // Los enlaces guardados en los chats apuntan a la dirección local del servidor.
  if (['localhost', '127.0.0.1'].includes(url.hostname) && url.port === '3005' && PRIVATE_PATH.test(url.pathname)) {
    url = new URL(url.pathname + url.search, server);
  }
  const sameHost = url.hostname === server.hostname || (url.hostname === 'localhost' && server.hostname === '127.0.0.1') || (url.hostname === '127.0.0.1' && server.hostname === 'localhost');
  if (url.protocol !== server.protocol || url.port !== server.port || !sameHost) return null;
  return PRIVATE_PATH.test(url.pathname) ? url : null;
}

// Dirección de un archivo privado con su permiso de un solo uso, para <img>.
export async function privateFileUrl(href) {
  const url = _privateUrl(href);
  if (!url) return href;
  const res = await fetchWithAuth(`${BASE_URL}/auth/file-ticket`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: url.pathname })
  });
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'No se pudo abrir la imagen');
  url.searchParams.set('t', data.ticket);
  return url.href;
}

const _blobs = new Map();

export async function privateBlobUrl(href) {
  const url = _privateUrl(href);
  if (!url) return href;
  if (!_blobs.has(url.pathname)) {
    const res = await fetchWithAuth(url.href);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    _blobs.set(url.pathname, URL.createObjectURL(await res.blob()));
  }
  return _blobs.get(url.pathname);
}

export async function openFile(href) {
  const url = _privateUrl(href);
  if (!url) return window.open(href, '_blank', 'noopener');
  const res = await fetchWithAuth(`${BASE_URL}/auth/file-ticket`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: url.pathname })
  });
  const data = await res.json();
  if (!data.ok) return console.error('[fileLinks]', data.error);
  url.searchParams.set('t', data.ticket);
  window.open(url.href, '_blank', 'noopener');
}

export function initFileLinks() {
  const handle = (event) => {
    if (event.button > 1) return;
    const link = event.target.closest?.('a[href]');
    if (!link || !_privateUrl(link.getAttribute('href'))) return;
    event.preventDefault();
    openFile(link.getAttribute('href')).catch((err) => console.error('[fileLinks]', err.message));
  };
  document.addEventListener('click', handle, true);
  document.addEventListener('auxclick', handle, true);
}
