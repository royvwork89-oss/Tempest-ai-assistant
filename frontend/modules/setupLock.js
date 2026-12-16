import { BASE_URL } from '../config.js';
import { fetchWithAuth } from './login.js';
import { onEngineStatus, refreshEngineStatusNow } from './engineStatus.js';
import { openModelLibrary, openNewProfile } from './modelProfiles.js';

const HEALTH_RETRIES = 60;

let _banner = null;
let _message = null;
let _detail = null;
let _buttons = [];
let _unsubscribe = null;
let _busy = false;
let _locked = false;
let _target = null;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function _json(method, url) {
  const res = await fetchWithAuth(`${BASE_URL}${url}`, { method });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

async function _health() {
  const res = await fetch(`${BASE_URL}/health`);
  return res.json();
}

function _show(text, isError = false) {
  if (!_detail) return;
  _detail.textContent = text || '';
  _detail.className = `mp-warning ${isError ? 'mp-error' : 'mp-ok'}${text ? '' : ' hidden'}`;
}

function _setBusy(busy) {
  _busy = busy;
  _buttons.forEach((b) => { b.disabled = busy; });
}

function _button(text, primary, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `btn-secondary${primary ? ' mp-primary' : ''}`;
  button.textContent = text;
  button.addEventListener('click', onClick);
  return button;
}

async function _download(modelId) {
  await _json('POST', `/models/${encodeURIComponent(modelId)}/download`);
  for (;;) {
    const { state } = await _json('GET', `/models/${encodeURIComponent(modelId)}/download/status`);
    if (state?.status === 'done') return;
    if (state?.status === 'error') throw new Error(state.error || 'La descarga falló');
    const percent = state?.totalBytes ? ` ${Math.round((state.downloadedBytes / state.totalBytes) * 100)} %` : '';
    _show(state?.status === 'queued' ? 'Descarga en cola…' : `Descargando ${modelId}…${percent}`);
    await wait(1000);
  }
}

async function _recommendedEntry() {
  const catalog = await _json('GET', '/models/catalog');
  const entry = (catalog.models || []).find((m) => m.modelId === _target.modelId);
  if (!entry) throw new Error('No hay un modelo recomendado para este equipo');
  return entry;
}

async function _labelRecommended(button) {
  try {
    const entry = await _recommendedEntry();
    if (entry.exists) return;
    const size = entry.sizeBytes ? ` (${(entry.sizeBytes / 1024 ** 3).toFixed(1)} GB)` : '';
    button.textContent = `Descargar el recomendado${size}`;
  } catch { /* se informa al pulsar */ }
}

async function _useRecommended() {
  if (_busy) return;
  _setBusy(true);
  try {
    const entry = await _recommendedEntry();
    if (!entry.exists) await _download(entry.modelId);

    _show('Activando el perfil recomendado…');
    await _json('POST', `/model-profiles/${encodeURIComponent(_target.profileId)}/activate`);
    refreshEngineStatusNow();
  } catch (err) {
    _show(err.message, true);
  } finally {
    _setBusy(false);
  }
}

function _buildBanner(isAdmin, noRecommended) {
  _banner = document.createElement('div');
  _banner.className = 'mp-setup-banner';
  _message = document.createElement('div');
  _message.className = 'mp-warning';
  _message.textContent = isAdmin
    ? noRecommended
      ? 'Necesitas al menos un perfil activo para usar Tempest. Crea un perfil y elige un modelo tuyo en General.'
      : 'Necesitas al menos un perfil activo para usar Tempest. Crea un perfil y elige un modelo en General, o usa el recomendado.'
    : 'Falta el modelo del perfil activo. Elige otro de tus perfiles o pide al administrador que configure uno.';
  _detail = document.createElement('div');
  _detail.className = 'mp-warning hidden';
  _banner.append(_message);

  _buttons = [];
  if (isAdmin) {
    _buttons = [
      _button('Crear perfil', true, () => openNewProfile()),
      _button('Agregar mi modelo', false, () => openModelLibrary())
    ];
    if (!noRecommended) {
      const recommended = _button('Usar el recomendado', false, _useRecommended);
      _buttons.splice(1, 0, recommended);
      _labelRecommended(recommended);
    }
    const row = document.createElement('div');
    row.className = 'mp-editor-actions';
    row.append(..._buttons);
    _banner.append(row);
  }
  _banner.append(_detail);

  const panel = document.querySelector('.settings-panel[data-panel="modelos"]');
  panel.prepend(_banner);
}

function _unlock() {
  _locked = false;
  _unsubscribe?.();
  _unsubscribe = null;
  const modal = document.getElementById('settingsModal');
  delete modal.dataset.locked;
  modal.classList.remove('setup-locked');
  _banner?.remove();
  _banner = null;
  _health().catch(() => {});
}

function _lock(isAdmin, health) {
  _locked = true;
  _target = { modelId: health.setupModelId, profileId: health.setupProfileId };
  const modal = document.getElementById('settingsModal');
  document.getElementById('settingsBtn').click();
  modal.dataset.locked = '1';
  modal.classList.add('setup-locked');
  _buildBanner(isAdmin, health.setupNoRecommended);
  document.querySelector('.settings-nav-btn[data-section="modelos"]').click();
  if (health.setupError) _show(health.setupError, true);

  _unsubscribe = onEngineStatus((status) => {
    if (!_locked) return;
    if (status.state === 'ready' && !status.pendingProfileId) return _unlock();
    if (status.pendingProfileId) _show('Cargando el modelo…');
    else if (status.activationError) _show(status.activationError, true);
  });
}

export async function initSetupLock(isAdmin) {
  for (let attempt = 0; attempt < HEALTH_RETRIES; attempt++) {
    let health = null;
    try { health = await _health(); } catch { /* el servidor aún no responde */ }
    if (health?.setup === 'needs-model') return _lock(isAdmin, health);
    if (health && health.setup !== 'starting') return;
    await wait(1000);
  }
}
