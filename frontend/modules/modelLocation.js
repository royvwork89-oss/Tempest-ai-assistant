import { BASE_URL } from '../config.js';
import { fetchWithAuth } from './login.js';

async function _send(method, url, body) {
  const res = await fetchWithAuth(`${BASE_URL}${url}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

function _el(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

function _button(text, onClick, primary = false) {
  const button = _el('button', `btn-secondary${primary ? ' mp-primary' : ''}`, text);
  button.type = 'button';
  button.addEventListener('click', onClick);
  return button;
}

const _gb = (bytes) => `${(bytes / 1073741824).toFixed(1)} GB`;

const _spaceText = (free, need) => (free === null || free === undefined
  ? `Necesita ${_gb(need)}`
  : `Libre: ${_gb(free)} · Necesita: ${_gb(need)}`);

export function canChangeModelLocation(model, isAdmin) {
  return Boolean(isAdmin) && !window.electronAPI?.isClient && Boolean(model?.location?.canRelocate);
}

export async function openLocationDialog({ modelId, label, mode = 'download', note = '', onConfirm }) {
  const id = encodeURIComponent(modelId);
  let info;
  try {
    info = await _send('GET', `/models/${id}/location`);
  } catch (err) {
    await onConfirm({ dir: null, reset: false });
    return true;
  }

  return new Promise((resolve) => {
    const overlay = _el('div');
    overlay.style.cssText = 'position:fixed; inset:0; background:rgba(0,0,0,.6); z-index:100000; display:flex; align-items:center; justify-content:center;';
    const panel = _el('div', 'settings-panel');
    panel.style.cssText = 'background:#12121a; border:1px solid rgba(255,255,255,.15); border-radius:10px; padding:18px; width:min(560px, 92vw);';

    const title = _el('div', 'settings-section-title', mode === 'download' ? `Descargar ${label}` : `Ubicación de ${label}`);
    const intro = _el('p', 'settings-hint', mode === 'download'
      ? 'Se descargará en esta carpeta. Puedes cambiarla; Tempest la recordará como la de este modelo.'
      : 'Tempest leerá este modelo desde esta carpeta. No se mueve ningún archivo: solo cambia dónde se busca.');
    const extra = note ? _el('p', 'settings-hint', note) : null;
    const input = _el('input', 'settings-input mp-folder-input');
    input.value = info.location.path;
    input.placeholder = 'C:\\ruta\\de\\la\\carpeta';
    const status = _el('div', 'settings-hint');
    const problem = _el('div', 'mp-warning mp-error');
    problem.style.display = 'none';
    const actions = _el('div', 'mp-editor-actions');

    let busy = false;
    let blocked = false;
    const confirm = _button(mode === 'download' ? 'Descargar' : 'Usar esta ubicación', () => submit(false), true);

    const showProblem = (text) => {
      problem.textContent = text || '';
      problem.style.display = text ? '' : 'none';
    };
    const close = (value) => { overlay.remove(); resolve(value); };

    const check = async () => {
      showProblem('');
      blocked = false;
      const value = input.value.trim();
      if (!value || value.toLowerCase() === info.location.path.toLowerCase()) {
        status.textContent = info.location.available ? _spaceText(info.freeBytes, info.needBytes) : 'La ubicación guardada no está disponible (¿disco desconectado?).';
        blocked = mode === 'download' && !info.location.available;
        confirm.disabled = blocked;
        return;
      }
      try {
        const preview = await _send('POST', `/models/${id}/location/preview`, { dir: value });
        status.textContent = preview.exists ? 'Ya está en esa carpeta: no se descargará de nuevo.' : _spaceText(preview.freeBytes, preview.needBytes);
        blocked = mode === 'download' && !preview.enough;
        if (blocked) showProblem('No cabe en esa carpeta: elige otra con más espacio libre.');
      } catch (err) {
        status.textContent = '';
        blocked = true;
        showProblem(err.message);
      }
      confirm.disabled = blocked;
    };

    async function submit(reset) {
      if (busy) return;
      busy = true;
      confirm.disabled = true;
      showProblem('');
      const value = input.value.trim();
      const changed = !reset && value && value.toLowerCase() !== info.location.path.toLowerCase();
      try {
        await onConfirm({ dir: changed ? value : null, reset });
        close(true);
      } catch (err) {
        showProblem(err.message);
        busy = false;
        confirm.disabled = blocked;
      }
    }

    input.addEventListener('change', check);
    if (window.electronAPI?.selectModelsFolder) {
      actions.append(_button('Elegir…', async () => {
        const chosen = await window.electronAPI.selectModelsFolder(input.value || info.location.path, `Carpeta para ${label}`);
        if (!chosen) return;
        input.value = chosen;
        await check();
      }));
    }
    if (info.location.custom) actions.append(_button('Restablecer', () => submit(true)));
    actions.append(_button('Cancelar', () => close(false)), confirm);

    panel.append(title, intro, ...(extra ? [extra] : []), input, status, problem, actions);
    overlay.append(panel);
    overlay.addEventListener('click', (event) => { if (event.target === overlay) close(false); });
    document.body.append(overlay);
    check();
  });
}

export async function changeLocationRequest(modelId, { dir, reset }) {
  if (reset) await _send('PUT', `/models/${encodeURIComponent(modelId)}/location`, { dir: null });
  else if (dir) await _send('PUT', `/models/${encodeURIComponent(modelId)}/location`, { dir });
}

export async function startDownloadRequest(modelId, { dir, reset }) {
  const id = encodeURIComponent(modelId);
  if (reset) await _send('PUT', `/models/${id}/location`, { dir: null });
  await _send('POST', `/models/${id}/download`, dir ? { dir } : undefined);
}
