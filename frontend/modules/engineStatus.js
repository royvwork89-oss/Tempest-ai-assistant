import { BASE_URL } from '../config.js';
import { fetchWithAuth } from './login.js';
import { initHardwareProfile } from './models.js';

const POLL_BUSY_MS = 1000;
const POLL_IDLE_MS = 5000;

export const STATE_LABELS = {
  idle: 'Inactivo',
  loading: 'Cargando',
  ready: 'Listo',
  error: 'Error'
};

let _status = null;
let _timer = null;
let _lastHardwareClass = null;
const _listeners = new Set();

export function getEngineStatus() {
  return _status;
}

export function onEngineStatus(listener) {
  _listeners.add(listener);
  if (_status) listener(_status);
  return () => _listeners.delete(listener);
}

function _fileName(path) {
  return path ? String(path).split(/[\\/]/).pop() : '';
}

export function describeState(status) {
  if (!status) return { state: 'idle', text: 'Sin datos', title: '' };
  const label = STATE_LABELS[status.state] || status.state;
  const pct = Math.round((status.progress || 0) * 100);
  let text = label;
  if (status.state === 'loading') text = `${label} ${pct}%`;
  if (status.activeProfileName && status.state !== 'loading') text += ` · ${status.activeProfileName}`;

  const lines = [];
  if (status.activeModelPath) lines.push(`Modelo: ${_fileName(status.activeModelPath)}`);
  if (status.pendingProfileId) lines.push('Cambiando de perfil…');
  if (status.error) lines.push(`Error: ${status.error}`);
  if (status.rolledBackFrom && status.activationError) lines.push(`Se volvió al perfil anterior: ${status.activationError}`);
  return { state: status.state, text, title: lines.join('\n') };
}

function _renderChip() {
  const chip = document.getElementById('engineStatusChip');
  if (!chip) return;
  const d = describeState(_status);
  chip.dataset.state = d.state;
  chip.textContent = `● ${d.text}`;
  chip.title = d.title;
  chip.classList.remove('hidden');
}

async function _poll() {
  let next = POLL_IDLE_MS;
  try {
    const res = await fetchWithAuth(`${BASE_URL}/engine/status`);
    const data = await res.json();
    if (data && data.ok) {
      _status = data;
      _renderChip();
      _listeners.forEach((fn) => { try { fn(_status); } catch (e) { console.error('[engineStatus] listener:', e); } });

      if (_lastHardwareClass && data.hardwareClass && data.hardwareClass !== _lastHardwareClass) {
        await initHardwareProfile();
        window.dispatchEvent(new CustomEvent('hardwareprofile-changed'));
      }
      _lastHardwareClass = data.hardwareClass || _lastHardwareClass;

      if (data.state === 'loading' || data.pendingProfileId || data.queuedProfileId) next = POLL_BUSY_MS;
    }
  } catch (e) {
    console.warn('[engineStatus] sin respuesta:', e.message);
  }
  _timer = setTimeout(_poll, next);
}

export function startEngineStatus() {
  if (_timer) return;
  _timer = setTimeout(_poll, 0);
}

export function refreshEngineStatusNow() {
  if (_timer) clearTimeout(_timer);
  _timer = setTimeout(_poll, 0);
}
