import { BASE_URL } from '../config.js';
import { fetchWithAuth } from './login.js';
import { buildRecommendedCards } from './recommendedCards.js';
import { fetchLibrary, renderModelLibrary } from './modelLibrary.js';
import { renderModelsFolder } from './modelsFolder.js';
import { canChangeModelLocation, openLocationDialog, startDownloadRequest } from './modelLocation.js';
import { onEngineStatus, getEngineStatus, describeState, refreshEngineStatusNow } from './engineStatus.js';

// ─────────────────────────────────────────────
// Configuración → Modelos → Perfiles / Modelos descargados / Motores
// Solo habla con /model-profiles, /engine/status y /model-files: nada de aquí
// depende del motor que ejecuta el modelo.
// ─────────────────────────────────────────────

const PARAMS = [
  { key: 'gpuLayers',     label: 'Capas en GPU',                 min: 0,   max: 999,    step: 1,    hint: '99 = todas las que quepan' },
  { key: 'contextSize',   label: 'Contexto (tokens)',            min: 512, max: 131072, step: 256,  hint: '' },
  { key: 'temperature',   label: 'Temperatura',                  min: 0,   max: 2,      step: 0.05, hint: '' },
  { key: 'repeatPenalty', label: 'Penalización de repetición',   min: 0.5, max: 2,      step: 0.01, hint: '' }
];
const ORIGIN_LABELS = { read: 'leído del GGUF', suggested: 'sugerido', edited: 'editado' };
const LEVEL_TEXT = {
  green: 'Cabe en la VRAM',
  yellow: 'Justo: puede ir lento o fallar con contextos largos',
  red: 'Probablemente no cabe en la VRAM',
  unknown: 'Sin estimación',
  off: 'Desactivada'
};
const FN_LABELS = { general: 'General', vision: 'Visión' };
const CONTEXT_PARAMS = [
  { key: 'flashAttention', label: 'Flash attention', options: [[true, 'Activado'], [false, 'Desactivado']] },
  { key: 'kvCacheType', label: 'Tipo de KV cache', options: [['F16', 'F16 (normal)'], ['Q8_0', 'Q8_0 (menos VRAM)'], ['Q4_0', 'Q4_0 (mínima VRAM)']] }
];
const isOn = (fn) => Boolean(fn) && fn.enabled !== false;

let _isAdmin = false;
let _onDownloadsVisible = () => {};
let _panelVisible = false;
let _subtab = 'perfiles';
let _view = 'list';
let _list = null;
let _showAllAuto = false;
let _options = [];
let _library = [];
let _libraryCatalog = [];
let _libraryImages = [];
let _libraryVideo = [];
let _libraryAll = [];
let _engines = [];
let _functions = [];
const chatKeys = () => _functions.filter((f) => f.kind === 'chat').map((f) => f.key);
let _draft = null;
let _saving = false;
let _estimateTimer = null;
let _estimateSeq = 0;
let _lastEstimate = null;
let _lastSignature = null;
let _notice = null;

// ── Utilidades de DOM ──────────────────────────────────────────────────────

function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key in el) el[key] = value;
    else el.setAttribute(key, value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return el;
}

async function api(method, url, body) {
  const res = await fetchWithAuth(`${BASE_URL}${url}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  let json = null;
  try { json = await res.json(); } catch { /* sin cuerpo */ }
  return { status: res.status, ok: res.ok, json: json || {} };
}

function root() { return document.getElementById('modelProfilesRoot'); }

function gib(bytes) { return `${(bytes / 1024 ** 3).toFixed(1)} GiB`; }

function askConfirm({ title, message, confirmText = 'Aceptar', danger = false }) {
  return new Promise((resolve) => {
    const close = (value) => { overlay.remove(); resolve(value); };
    const overlay = h('div', { class: 'mp-confirm-overlay' },
      h('div', { class: 'mp-confirm-box' },
        h('div', { class: 'mp-confirm-title', text: title }),
        h('p', { class: 'settings-hint', text: message }),
        h('div', { class: 'mp-confirm-actions' },
          h('button', { class: 'btn-secondary', text: 'Cancelar', onClick: () => close(false) }),
          h('button', { class: `btn-secondary ${danger ? 'mp-danger' : 'mp-primary'}`, text: confirmText, onClick: () => close(true) })
        )
      )
    );
    document.body.append(overlay);
  });
}

function askName({ title, value, confirmText }) {
  return new Promise((resolve) => {
    const close = (result) => { overlay.remove(); resolve(result); };
    const input = h('input', { type: 'text', class: 'settings-input', id: 'mpCloneName', maxLength: 60, value });
    const accept = () => close(input.value.trim() || null);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') accept();
      if (e.key === 'Escape') { e.stopPropagation(); close(null); }
    });
    const overlay = h('div', { class: 'mp-confirm-overlay' },
      h('div', { class: 'mp-confirm-box' },
        h('div', { class: 'mp-confirm-title', text: title }),
        input,
        h('div', { class: 'mp-confirm-actions' },
          h('button', { class: 'btn-secondary', text: 'Cancelar', onClick: () => close(null) }),
          h('button', { class: 'btn-secondary mp-primary', text: confirmText, onClick: accept })
        )
      )
    );
    document.body.append(overlay);
    input.focus();
    input.select();
  });
}

// ── Estado del modelo (barra superior) ─────────────────────────────────────

function renderStatusBar(status) {
  const bar = document.getElementById('mpStatusBar');
  if (!bar) return;
  bar.replaceChildren();
  const d = describeState(status);
  const fileName = status && status.activeModelPath ? String(status.activeModelPath).split(/[\\/]/).pop() : null;

  bar.append(h('div', { class: 'mp-status-main' },
    h('span', { class: 'engine-chip', dataset: { state: d.state }, text: `● ${d.text}` }),
    fileName ? h('span', { class: 'settings-hint mp-inline', text: fileName }) : null,
    status && status.pendingProfileId ? h('span', { class: 'settings-hint mp-inline', text: 'Cambiando de perfil…' }) : null
  ));

  if (status && status.state === 'loading') {
    bar.append(h('div', { class: 'mp-progress' }, h('div', { class: 'mp-progress-fill', style: `width:${Math.round((status.progress || 0) * 100)}%` })));
  }
  if (status && status.state === 'error') {
    bar.append(h('div', { class: 'mp-warning mp-error', text: status.error || 'El modelo no se pudo cargar' }));
  }
  if (status && status.parallelDegraded) {
    bar.append(h('div', { class: 'mp-warning', text: `Modo paralelo desactivado en esta sesión: ${status.parallelDegradedReason || 'no cabe en la VRAM'}. Se usa en serie.` }));
  }
  if (status && status.rolledBackFrom && status.activationError) {
    const active = status.activeProfileName || 'el perfil anterior';
    bar.append(h('div', { class: 'mp-warning', text: `El perfil elegido no se pudo cargar (${status.activationError}). Se volvió a «${active}».` }));
  }
}

function onStatus(status) {
  renderStatusBar(status);
  if (!_panelVisible || _view !== 'list' || _subtab !== 'perfiles') return;
  const signature = `${status.activeProfileId}|${status.pendingProfileId}|${status.queuedProfileId}`;
  if (signature !== _lastSignature) {
    _lastSignature = signature;
    loadAndRenderList();
  }
}

// ── Lista de perfiles ──────────────────────────────────────────────────────

async function loadAndRenderList() {
  const { ok, json } = await api('GET', '/model-profiles');
  if (_view !== 'list') return;
  if (!ok || !json.ok) {
    root().replaceChildren(h('p', { class: 'settings-hint', text: 'No se pudo cargar la lista de perfiles.' }));
    return;
  }
  _list = json;
  renderList();
}

async function renderList() {
  const container = root();
  if (!container || !_list) return;
  const status = getEngineStatus();
  const advanced = _list.mode === 'advanced';
  const canEdit = _isAdmin && advanced;
  const busy = Boolean(status && (status.pendingProfileId || status.queuedProfileId));

  const children = [h('div', { id: 'mpStatusBar', class: 'mp-status' })];

  if (_notice) {
    children.push(h('div', { class: 'mp-warning mp-ok', text: _notice }));
    _notice = null;
  }

  children.push(h('div', { class: 'mp-mode-row' },
    h('span', { class: 'settings-label', text: 'Modo' }),
    _isAdmin
      ? h('div', { class: 'mp-segmented' },
          h('button', { class: `btn-secondary${advanced ? '' : ' active'}`, text: 'Básico', onClick: () => setMode('basic') }),
          h('button', { class: `btn-secondary${advanced ? ' active' : ''}`, text: 'Avanzado', onClick: () => setMode('advanced') }))
      : h('span', { text: advanced ? 'Avanzado' : 'Básico' })
  ));

  if (!advanced) {
    children.push(await buildRecommendedCards({
      api, isAdmin: _isAdmin, locked: setupLocked(), confirm: askConfirm, activate, clone: cloneProfile, reload: loadAndRenderList
    }));
    if (_view !== 'list') return;
  }

  if (canEdit) {
    children.push(h('button', { class: 'btn-secondary mp-add', text: '+ Agregar perfil de modelo', onClick: () => openEditor(null) }));
    children.push(h('button', { class: 'btn-secondary mp-import', text: 'Importar perfil', onClick: importProfileFile }));
  }
  if (!_isAdmin && !_list.profiles.length) {
    children.push(h('p', { class: 'settings-hint', text: 'No tienes perfiles de modelo autorizados. Pide acceso al administrador.' }));
  }

  const detectedClass = _list.detected && _list.detected.hardwareClass;
  const otherAuto = (x) => x.origin === 'auto' && detectedClass && x.hardwareClass && x.hardwareClass !== detectedClass && !x.active;
  const hiddenCount = advanced ? _list.profiles.filter(otherAuto).length : 0;
  if (hiddenCount || _showAllAuto) {
    const showAll = h('input', { type: 'checkbox', id: 'mpShowAllAuto', checked: _showAllAuto });
    showAll.addEventListener('change', () => { _showAllAuto = showAll.checked; renderList(); });
    children.push(h('label', { class: 'mp-checkrow' }, showAll, ' Mostrar todos los recomendados (incluidos los de otro equipo)'));
  }
  const list = h('div', { class: 'mp-list' });
  for (const p of _list.profiles.filter((x) => (advanced || x.origin !== 'auto') && (_showAllAuto || !otherAuto(x)))) {
    const pending = status && status.pendingProfileId === p.id;
    const row = h('div', { class: `mp-row${p.active ? ' active' : ''}${(!p.active || setupLocked()) && !busy ? ' clickable' : ''}`, dataset: { id: p.id }, onClick: (e) => { if (!e.target.closest('button') && (!p.active || setupLocked()) && !busy) activate(p.id); } },
      h('div', { class: 'mp-row-main' },
        h('span', { class: 'mp-row-name', text: p.name }),
        p.origin === 'auto' ? h('span', { class: 'mp-tag', text: 'Automático' }) : null,
        p.active ? h('span', { class: 'mp-badge', text: 'Activo' }) : null,
        pending ? h('span', { class: 'mp-badge mp-badge-loading', text: 'Cargando…' }) : null
      ),
      canEdit ? h('button', { class: 'btn-secondary mp-export', text: 'Exportar', onClick: () => exportProfileFile(p) }) : null,
      _isAdmin ? h('button', { class: 'btn-secondary mp-edit', text: 'Clonar', onClick: () => cloneProfile(p) }) : null,
      canEdit ? h('button', { class: 'btn-secondary mp-edit', text: p.origin === 'auto' ? 'Ver' : 'Editar', onClick: () => openEditor(p.id) }) : null,
      canEdit && p.origin === 'user'
        ? h('button', { class: 'btn-secondary mp-edit mp-danger', text: 'Eliminar', disabled: p.active, title: p.active ? 'No se puede eliminar el perfil activo. Activa otro perfil primero.' : '', onClick: () => deleteProfileFromList(p) })
        : null
    );
    list.append(row);
  }
  children.push(list);

  container.replaceChildren(...children);
  renderStatusBar(status);
}

async function setMode(mode) {
  const { ok, json } = await api('PUT', '/model-profiles/mode', { mode });
  if (!ok) { _notice = json.error || 'No se pudo cambiar el modo'; }
  await loadAndRenderList();
}

async function deleteProfileFromList(p) {
  const accepted = await askConfirm({
    title: `Eliminar «${p.name}»`,
    message: 'Se eliminará el perfil. No se borra ningún archivo de modelo.',
    confirmText: 'Eliminar perfil',
    danger: true
  });
  if (!accepted) return;
  const res = await api('DELETE', `/model-profiles/${encodeURIComponent(p.id)}`);
  _notice = res.ok ? `Perfil «${p.name}» eliminado.` : (res.json.error || 'No se pudo eliminar el perfil');
  await loadAndRenderList();
}

async function exportProfileFile(p) {
  const { ok, json } = await api('GET', `/model-profiles/${encodeURIComponent(p.id)}/export`);
  if (!ok || !json.ok) {
    _notice = json.error || 'No se pudo exportar el perfil';
    renderList();
    return;
  }
  const safeName = String(p.name).replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 40) || 'perfil';
  const url = URL.createObjectURL(new Blob([JSON.stringify(json.profile, null, 2)], { type: 'application/json' }));
  const link = h('a', { href: url });
  link.download = `${safeName}.tempest-profile.json`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function importProfileFile() {
  const input = h('input', { type: 'file', accept: '.json,application/json' });
  input.addEventListener('change', async () => {
    const file = input.files && input.files[0];
    if (!file) return;
    let data;
    try { data = JSON.parse(await file.text()); } catch { data = null; }
    if (!data) {
      _notice = 'El archivo no es un JSON válido';
      renderList();
      return;
    }
    const { ok, json } = await api('POST', '/model-profiles/import', data);
    _notice = ok ? `Perfil importado: ${json.profile.name}` : (json.error || 'No se pudo importar el perfil');
    await loadAndRenderList();
  });
  input.click();
}

async function cloneProfile({ id, name }) {
  const chosen = await askName({ title: 'Clonar perfil', value: `${name} (clon)`, confirmText: 'Clonar' });
  if (!chosen) return;
  const res = await api('POST', `/model-profiles/${encodeURIComponent(id)}/duplicate`, { name: chosen });
  _notice = res.ok ? `Perfil clonado: ${res.json.profile.name}` : (res.json.error || 'No se pudo clonar el perfil');
  await loadAndRenderList();
}

async function activate(id) {
  const { ok, json } = await api('POST', `/model-profiles/${encodeURIComponent(id)}/activate`);
  if (!ok) _notice = json.error || 'No se pudo activar el perfil';
  refreshEngineStatusNow();
  await loadAndRenderList();
}

// ── Editor de perfil ───────────────────────────────────────────────────────

function emptyFunction() {
  return { enabled: true, engine: 'node-llama-cpp', model: { modelId: null, path: null }, mmprojPath: null, params: {} };
}

async function loadLibrary(keepOnEmpty = false) {
  const library = _isAdmin ? await fetchLibrary() : [];
  if (keepOnEmpty && !library.length && _libraryAll.length) return;
  _library = library.filter((m) => !m.catalogId);
  _libraryCatalog = library.filter((m) => m.catalogId && (m.type === 'vision' || m.type === 'mmproj'));
  _libraryImages = library.filter((m) => m.type === 'image');
  _libraryVideo = library.filter((m) => String(m.type || '').startsWith('video-'));
  _libraryAll = library;
}

async function openEditor(id) {
  const opt = await api('GET', '/model-profiles/options');
  _options = opt.json.models || [];
  await loadLibrary();
  const engineList = await api('GET', '/engine/list');
  _engines = engineList.ok ? (engineList.json.engines || []) : [];
  if (!_functions.length) {
    const registry = await api('GET', '/model-profiles/functions');
    _functions = registry.ok ? registry.json.functions : [];
    for (const f of _functions) FN_LABELS[f.key] = f.label;
  }
  if (id) {
    const { ok, json } = await api('GET', `/model-profiles/${encodeURIComponent(id)}`);
    if (!ok) { _notice = json.error || 'No se pudo abrir el perfil'; return loadAndRenderList(); }
    const p = json.profile;
    _draft = {
      id: p.id, origin: p.origin, name: p.name, active: json.active, parallel: p.parallel === true,
      ...Object.fromEntries(chatKeys().map((key) => [key, p.functions[key] ? structuredClone(p.functions[key]) : null])),
      vision: p.functions.vision ? structuredClone(p.functions.vision) : null,
      recommendedVision: p.functions.vision && p.functions.vision.model.modelId ? structuredClone(p.functions.vision) : null,
      imageGen: p.functions.imageGen ? structuredClone(p.functions.imageGen) : null,
      videoGen: p.functions.videoGen ? structuredClone(p.functions.videoGen) : null,
      videoSound: p.functions.videoSound ? structuredClone(p.functions.videoSound) : null,
      dubbing: p.functions.dubbing ? structuredClone(p.functions.dubbing) : null,
      docSearch: p.functions.docSearch ? structuredClone(p.functions.docSearch) : null,
      loadModelId: json.loadModelId || null,
      info: {}
    };
  } else {
    _draft = { id: null, origin: 'user', name: '', active: false, parallel: false, ...Object.fromEntries(chatKeys().map((key) => [key, null])), general: emptyFunction(), vision: null, recommendedVision: null, imageGen: null, videoGen: null, videoSound: null, dubbing: null, docSearch: null, info: {} };
  }
  _view = 'edit';
  _lastEstimate = null;
  renderEditor();
  for (const key of chatKeys()) if (hasModel(_draft[key])) loadInfo(key, false);
  scheduleEstimate();
}

async function loadInfo(fnKey, applySuggested) {
  const fn = _draft[fnKey];
  if (!fn || !hasModel(fn)) return;
  const { ok, json } = await api('POST', '/model-files/inspect', fn.model.path ? { path: fn.model.path } : { modelId: fn.model.modelId });
  if (!ok || !json.info) { _draft.info[fnKey] = null; refreshFunctionInfo(fnKey); return; }
  _draft.info[fnKey] = json.info;
  if (applySuggested) {
    const s = json.info.suggested;
    const suggestions = { gpuLayers: s.gpuLayers, contextSize: s.contextSize, temperature: 0.3, repeatPenalty: 1.18 };
    for (const def of PARAMS) {
      const origin = def.key === 'contextSize' ? (s.contextOrigin || 'suggested') : 'suggested';
      fn.params[def.key] = { value: suggestions[def.key], origin, suggested: suggestions[def.key] };
    }
    renderEditor();
    scheduleEstimate();
  } else {
    refreshFunctionInfo(fnKey);
  }
}

function refreshFunctionInfo(fnKey) {
  const el = document.getElementById(`mpInfo-${fnKey}`);
  if (!el) return;
  const info = _draft.info[fnKey];
  const model = _draft[fnKey]?.model || {};
  const missing = model.path
    ? _library.some((m) => m.path === model.path && !m.exists)
    : Boolean(model.modelId) && !_options.some((o) => o.modelId === model.modelId && o.exists);
  el.textContent = missing
    ? 'Este modelo no está detectado en este equipo: elige otro o agrégalo en la pestaña Modelos.'
    : info
    ? `Leído del GGUF: ${info.totalLayers} capas · entrenado con ${info.trainContextSize || '?'} tokens${info.hasChatTemplate ? '' : ' · sin plantilla de chat'}${_draft[fnKey]?.engine === 'node-llama-cpp' && info.windowThatFits ? ` · en este equipo cabe un contexto de ${info.windowThatFits} (estimado)` : ''}`
    : '';
}

function readOnly() { return _draft && _draft.origin === 'auto'; }

function setupLocked() {
  return Boolean(document.getElementById('settingsModal')?.dataset.locked);
}

export function openModelLibrary() {
  showSubtab('descargados');
}

export async function openNewProfile() {
  if (_subtab !== 'perfiles') showSubtab('perfiles');
  await api('PUT', '/model-profiles/mode', { mode: 'advanced' });
  const { ok, json } = await api('GET', '/model-profiles');
  if (ok && json.ok) _list = json;
  await openEditor(null);
  const names = new Set((_list?.profiles || []).map((p) => p.name));
  let name = 'Mi perfil';
  for (let n = 2; names.has(name); n++) name = `Mi perfil ${n}`;
  _draft.name = name;
  renderEditor();
}

function hasModel(fn) {
  return Boolean(fn && fn.model && (fn.model.modelId || fn.model.path));
}

function modelSelect(fnKey) {
  const fn = _draft[fnKey];
  const currentPath = fn.model.path || null;
  const current = currentPath ? `path:${currentPath}` : fn.model.modelId;
  const own = _library.filter((m) => m.type === 'chat' && (m.exists || m.path === currentPath)).map((m) => ({ value: `path:${m.path}`, text: m.name }));
  if (currentPath && !own.some((o) => o.value === current)) own.push({ value: current, text: currentPath.split(/[\\/]/).pop() });
  const detected = _options.filter((o) => o.exists || o.modelId === current);
  const known = Boolean(currentPath) || detected.some((o) => o.modelId === current);
  const select = h('select', { id: `mpModel-${fnKey}`, class: 'settings-select', disabled: readOnly() },
    h('option', { value: '', text: '— elige un modelo —', selected: !current }),
    !known && current ? h('option', { value: current, text: current, selected: true }) : null,
    own.length ? h('optgroup', { label: 'Mis modelos' }, own.map((o) => h('option', { value: o.value, selected: o.value === current, text: o.text }))) : null,
    h('optgroup', { label: 'Recomendados' }, detected.map((o) => h('option', { value: o.modelId, selected: o.modelId === current, text: o.label })))
  );
  select.addEventListener('change', () => {
    const firstModel = !hasModel(fn) || Object.keys(fn.params).length === 0;
    fn.model = select.value.startsWith('path:')
      ? { modelId: null, path: select.value.slice(5) }
      : { modelId: select.value || null, path: null };
    _draft.info[fnKey] = null;
    if (select.value) {
      loadInfo(fnKey, firstModel);
      if (!firstModel) scheduleEstimate();
    } else { renderEditor(); scheduleEstimate(); }
  });
  return select;
}

function modelLabel(modelId) {
  const found = _options.find((o) => o.modelId === modelId);
  return found ? found.label : modelId;
}

function engineLabel(id) {
  const found = _engines.find((e) => e.id === id);
  return found ? found.label : id;
}

function engineSelect(fnKey) {
  const fn = _draft[fnKey];
  const usable = _engines.filter((e) => e.usable && (fnKey === 'vision' ? e.id === 'ollama' : !e.functions || e.functions.includes(fnKey)));
  const hasCurrent = usable.some((e) => e.id === fn.engine);
  const select = h('select', { id: `mpEngine-${fnKey}`, class: 'settings-select', disabled: readOnly() },
    usable.map((e) => h('option', { value: e.id, selected: e.id === fn.engine, text: e.label })),
    !hasCurrent ? h('option', { value: fn.engine, selected: true, text: `${engineLabel(fn.engine)} (no disponible)` }) : null
  );
  select.addEventListener('change', () => {
    fn.engine = select.value;
    renderEditor();
    scheduleEstimate();
  });
  return select;
}

function paramRow(fnKey, def) {
  const fn = _draft[fnKey];
  const p = fn.params[def.key];
  const shown = fnKey === 'vision' && p && p.origin !== 'edited' ? null : p;
  const input = h('input', {
    type: 'number', class: 'mp-number', min: def.min, max: def.max, step: def.step,
    value: shown ? shown.value : '', disabled: readOnly() || !(hasModel(fn) || (fnKey === 'vision' && fn.engine === 'python')), placeholder: shown ? '' : '—'
  });
  input.addEventListener('input', () => {
    const value = Number(input.value);
    if (input.value === '') { delete fn.params[def.key]; scheduleEstimate(); return; }
    if (!Number.isFinite(value)) return;
    const current = fn.params[def.key] || {};
    fn.params[def.key] = { value, origin: value === current.suggested ? 'suggested' : 'edited', suggested: current.suggested };
    const tag = document.getElementById(`mpOrigin-${fnKey}-${def.key}`);
    if (tag) tag.textContent = ORIGIN_LABELS[fn.params[def.key].origin];
    scheduleEstimate();
  });
  return h('div', { class: 'mp-param' },
    h('label', { text: def.label }),
    input,
    h('span', { id: `mpOrigin-${fnKey}-${def.key}`, class: 'mp-origin', text: shown ? ORIGIN_LABELS[shown.origin] : '' }),
    p && p.origin === 'edited' && p.suggested !== undefined && !readOnly()
      ? h('a', { href: '#', class: 'mp-reset', text: 'volver al sugerido', onClick: (e) => {
          e.preventDefault();
          fn.params[def.key] = { value: p.suggested, origin: 'suggested', suggested: p.suggested };
          renderEditor();
          scheduleEstimate();
        } })
      : null
  );
}

function contextRow(fnKey, def) {
  const fn = _draft[fnKey];
  const p = fn.params[def.key];
  const select = h('select', { id: `mpParam-${fnKey}-${def.key}`, class: 'settings-select', disabled: readOnly() || !hasModel(fn) },
    h('option', { value: '', text: 'Automático', selected: !p }),
    def.options.map(([value, text]) => h('option', { value: String(value), text, selected: !!p && p.value === value })));
  select.addEventListener('change', () => {
    const found = def.options.find(([value]) => String(value) === select.value);
    if (found) fn.params[def.key] = { value: found[0], origin: 'edited' };
    else delete fn.params[def.key];
  });
  return h('div', { class: 'mp-param' }, h('label', { text: def.label }), select);
}

function contextRows(fnKey) {
  if (_draft[fnKey].engine !== 'node-llama-cpp') {
    return h('p', { class: 'settings-hint', text: 'Flash attention y KV cache solo se pueden ajustar aquí con llama.cpp.' });
  }
  return [
    ...CONTEXT_PARAMS.map((def) => contextRow(fnKey, def)),
    h('p', { class: 'settings-hint', text: 'Un KV cache Q8_0 o Q4_0 necesita flash attention activado. Es experimental: puede fallar y cerrar Tempest; si pasa, vuelve a F16.' })
  ];
}

function triggerInfo(f) {
  return h('details', { class: 'mp-triggers' },
    h('summary', { class: 'settings-hint', text: 'Cuándo se usa' }),
    h('div', { class: 'settings-hint', text: f.signals.join(' · ') }),
    f.triggers.length ? h('div', { class: 'settings-hint', text: `Palabras que la activan: ${f.triggers.join(', ')}` }) : null);
}

function previewSection() {
  const input = h('input', { type: 'text', id: 'mpPreviewText', class: 'settings-input', placeholder: 'Escribe una frase de prueba' });
  const codeMode = h('input', { type: 'checkbox' });
  const result = h('div', { id: 'mpPreviewResult', class: 'settings-hint' });
  const run = async () => {
    const { ok, json } = await api('POST', '/model-profiles/route-preview', { message: input.value, mode: codeMode.checked ? 'coder' : 'general' });
    if (!ok || !json.ok) { result.textContent = 'No se pudo probar la frase.'; return; }
    const off = json.fn !== 'general' && !isOn(_draft[json.fn]);
    result.textContent = `Función: ${FN_LABELS[json.fn] || json.fn}${json.trigger ? ` · por «${json.trigger}»` : ''}${off ? ' · está apagada, la atiende General' : ''}`;
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } });
  return h('div', { class: 'mp-function' },
    h('div', { class: 'mp-function-title', text: 'Probar frase' }),
    h('div', { class: 'settings-row' }, input, h('button', { class: 'btn-secondary', id: 'mpPreviewRun', text: 'Probar', onClick: run })),
    h('label', { class: 'mp-checkrow' }, codeMode, ' Como en modo código'),
    result);
}

async function toggleFunction(key, on) {
  if (readOnly()) {
    const res = await api('PUT', `/model-profiles/${encodeURIComponent(_draft.id)}/functions/${key}`, { enabled: on });
    if (res.ok) _draft[key] = { ..._draft[key], enabled: on };
    await renderEditor();
    if (!res.ok) {
      const error = document.getElementById('mpEditorError');
      if (error) { error.textContent = res.json.error || 'No se pudo cambiar la función'; error.classList.remove('hidden'); }
    }
    return scheduleEstimate();
  }
  if (on) _draft.info[key] = null;
  _draft[key] = on
    ? { ...emptyFunction(), enabled: true, engine: _draft[key]?.engine || _draft.general.engine }
    : _draft[key] && { ..._draft[key], enabled: false };
  renderEditor();
  scheduleEstimate();
}

function functionSection(f) {
  const fnKey = f.key;
  const fn = _draft[fnKey];
  const general = fnKey === 'general';
  const notDownloaded = !general && readOnly() && Boolean(fn?.model?.modelId) && !_options.some((o) => o.modelId === fn.model.modelId && o.exists);
  const on = general || (isOn(fn) && !notDownloaded);
  const toggle = h('input', { type: 'checkbox', id: `mpOn-${fnKey}`, checked: on, disabled: general || notDownloaded });
  toggle.addEventListener('change', () => toggleFunction(fnKey, toggle.checked));
  const header = h('label', { class: 'mp-checkrow mp-function-title' }, toggle, ` ${f.label}${general ? ' (siempre activa)' : ''}`);
  if (!on) {
    const note = notDownloaded
      ? 'Modelo no descargado: descárgalo en la pestaña Modelos para activarla. Mientras tanto la atiende General.'
      : 'Apagada: la atiende General.';
    return h('div', { class: 'mp-function' }, header, h('p', { class: 'settings-hint', text: note }), triggerInfo(f));
  }
  return h('div', { class: 'mp-function' },
    header,
    triggerInfo(f),
    h('div', { class: 'settings-row' }, h('span', { class: 'settings-label', text: 'Motor' }), engineSelect(fnKey)),
    h('div', { class: 'settings-row' }, h('span', { class: 'settings-label', text: 'Modelo' }), modelSelect(fnKey)),
    general && readOnly() && _draft.loadModelId && _draft.loadModelId !== fn.model.modelId
      ? h('p', { class: 'settings-hint', text: `Al activarse, General carga ${modelLabel(_draft.loadModelId)} y pasa a ${modelLabel(fn.model.modelId)} cuando la consulta lo pide.` })
      : null,
    h('div', { id: `mpInfo-${fnKey}`, class: 'settings-hint mp-info' }),
    PARAMS.map((def) => paramRow(fnKey, def)),
    contextRows(fnKey)
  );
}

function visionSwitch() {
  const toggle = h('input', { type: 'checkbox', id: 'mpOn-vision', checked: isOn(_draft.vision) });
  toggle.addEventListener('change', () => {
    if (readOnly()) return toggleFunction('vision', toggle.checked);
    const current = _draft.vision;
    _draft.vision = toggle.checked
      ? { ...(current || { engine: 'ollama', model: { modelId: null, path: null }, mmprojPath: null, params: {} }), enabled: true }
      : (current && { ...current, enabled: false });
    renderEditor();
    scheduleEstimate();
  });
  return toggle;
}

function visionSection() {
  const vision = _draft.vision;
  const ownPath = vision?.model?.path || null;
  const recommended = _draft.recommendedVision?.model?.modelId || null;
  const models = _libraryAll.filter((m) => m.type !== 'mmproj' && m.type !== 'image' && !String(m.type).startsWith('video-') && m.exists);
  const projectors = _libraryCatalog.concat(_library).filter((m) => m.type === 'mmproj' && m.exists);
  if (!ownPath && !recommended && readOnly()) return null;
  if (readOnly() && _isAdmin && vision?.engine === 'ollama' && recommended
    && !_libraryCatalog.some((m) => m.catalogId === recommended && m.type === 'vision' && m.exists)) {
    const off = h('input', { type: 'checkbox', id: 'mpOn-vision', checked: false, disabled: true });
    return h('div', { class: 'mp-function' },
      h('label', { class: 'mp-checkrow mp-function-title' }, off, ' Visión'),
      h('p', { class: 'settings-hint', text: 'Modelo no descargado: descárgalo en la pestaña Modelos para activarla. Mientras tanto Tempest solo lee el texto de las imágenes.' }),
      triggerInfo(_functions.find((f) => f.key === 'vision')));
  }

  if (!isOn(vision)) {
    return h('div', { class: 'mp-function' },
      h('label', { class: 'mp-checkrow mp-function-title' }, visionSwitch(), ' Visión'),
      h('p', { class: 'settings-hint', text: 'Apagada: Tempest solo lee el texto de las imágenes.' }),
      triggerInfo(_functions.find((f) => f.key === 'vision')));
  }

  const options = (items, current) => {
    const list = items.map((m) => h('option', { value: m.path, selected: m.path === current, text: m.catalogId && m.catalogId === recommended ? `${m.name} (recomendado)` : m.name }));
    if (current && !items.some((m) => m.path === current)) list.push(h('option', { value: current, selected: true, text: current.split(/[\\/]/).pop() }));
    return list;
  };
  const profileId = vision.model?.modelId || null;
  const currentModel = ownPath || (profileId ? (_libraryCatalog.find((m) => m.catalogId === profileId && m.exists)?.path || null) : null);
  const modelField = h('select', { id: 'mpModel-vision', class: 'settings-select', disabled: readOnly() },
    h('option', { value: '', selected: !currentModel && !profileId, text: '— elige un modelo —' }),
    profileId && !currentModel ? h('option', { value: '__profile', selected: true, text: `${profileId} (no descargado)` }) : null,
    options(models, currentModel));
  modelField.addEventListener('change', () => {
    const picked = models.find((m) => m.path === modelField.value);
    if (modelField.value === '__profile') return;
    if (picked && picked.catalogId && picked.catalogId === recommended) _draft.vision = { ...structuredClone(_draft.recommendedVision), enabled: true };
    else _draft.vision = { enabled: true, engine: 'ollama', model: { modelId: null, path: modelField.value || null }, mmprojPath: profileId ? null : (vision.mmprojPath || null), params: {} };
    renderEditor();
    scheduleEstimate();
  });

  const paired = profileId ? `El de ${profileId} (su pareja)` : null;
  const projector = h('select', { id: 'mpMmproj', class: 'settings-select', disabled: readOnly() || !!paired },
    h('option', { value: '', selected: !vision?.mmprojPath, text: paired || '— elige el mmproj —' }),
    paired ? null : options(projectors, vision.mmprojPath));
  projector.addEventListener('change', () => { vision.mmprojPath = projector.value || null; });
  const projectorRow = h('div', { class: 'settings-row' }, h('span', { class: 'settings-label', text: 'mmproj' }), projector);

  const python = _engines.find((e) => e.id === 'python');
  const onPython = vision?.engine === 'python';
  const engineField = h('select', { id: 'mpEngine-vision', class: 'settings-select', disabled: readOnly() },
    h('option', { value: 'ollama', selected: !onPython, text: 'Ollama' }),
    h('option', { value: 'python', selected: onPython, text: python && python.usable ? 'Python (Qwen3-VL 2B)' : 'Python (no instalado)' }));
  engineField.addEventListener('change', () => {
    _draft.vision = { enabled: true, engine: engineField.value, model: { modelId: null, path: null }, mmprojPath: null, params: {} };
    renderEditor();
    scheduleEstimate();
  });
  const engineRow = h('div', { class: 'settings-row' }, h('span', { class: 'settings-label', text: 'Motor' }), engineField);

  if (onPython) {
    return h('div', { class: 'mp-function' },
      h('label', { class: 'mp-checkrow mp-function-title' }, visionSwitch(), ' Visión'),
      engineRow,
      h('div', { class: 'settings-row' }, h('span', { class: 'settings-label', text: 'Modelo' }),
        h('select', { id: 'mpModel-vision', class: 'settings-select', disabled: readOnly() },
          h('option', { value: '', selected: true, text: python && python.usable ? 'Qwen3-VL 2B (recomendado)' : 'Qwen3-VL 2B (recomendado, motor no instalado)' }))),
      python && python.usable
        ? h('p', { class: 'settings-hint', text: 'Las imágenes se analizan con Qwen3-VL 2B en el motor Python. Mientras analiza, el modelo de chat sale de la GPU y vuelve después.' })
        : h('div', { class: 'mp-warning', text: 'El motor Python no está instalado: instálalo en la pestaña Motores. Hasta entonces las imágenes no se analizan.' }),
      triggerInfo(_functions.find((f) => f.key === 'vision')),
      PYTHON_VISION_PARAMS.map((def) => paramRow('vision', def)),
      h('p', { class: 'settings-hint', text: 'Lo que dejes vacío lo decide Tempest: los tokens según tu equipo, temperatura 0 y penalización 1.05. El motor Python no usa capas en GPU, contexto, flash attention ni KV cache.' }));
  }

  return h('div', { class: 'mp-function' },
    h('label', { class: 'mp-checkrow mp-function-title' }, visionSwitch(), ' Visión'),
    engineRow,
    h('div', { class: 'settings-row' }, h('span', { class: 'settings-label', text: 'Modelo' }), modelField),
    projectorRow,
    ownPath && !projectors.length
      ? h('div', { class: 'mp-warning', text: 'No hay ningún archivo mmproj. Agrégalo en la pestaña Modelos con «+ Agregar modelo»: el modelo de visión lo necesita.' })
      : null,
    visionRegisterBlock(),
    h('p', { class: 'settings-hint', text: 'Las imágenes se analizan con Ollama. Elige el modelo y su mmproj de las listas de la pestaña Modelos: tienen que ser pareja y, si eliges mal, el análisis falla.' }),
    vision && triggerInfo(_functions.find((f) => f.key === 'vision')),
    vision ? PARAMS.map((def) => paramRow('vision', def)) : null,
    vision ? h('p', { class: 'settings-hint', text: 'Lo que dejes vacío lo decide Tempest. Flash attention y KV cache no se ajustan por perfil en Ollama.' }) : null);
}

let _registerPoll = null;

function visionRegisterBlock() {
  if (!_isAdmin || !_draft.id || !_draft.active) return null;
  setTimeout(refreshVisionRegister, 0);
  return h('div', { id: 'mpVisionRegister', class: 'mp-register' });
}

async function refreshVisionRegister() {
  const el = document.getElementById('mpVisionRegister');
  clearTimeout(_registerPoll);
  if (!el) return;
  const res = await api('GET', '/models/vision/setup');
  const s = res.ok && res.json.setup;
  if (!s || s.engine === 'python' || s.disabled || !s.supported) { el.replaceChildren(); return; }
  const reg = s.registration || {};
  let text = '';
  let action = null;
  if (!s.ollamaInstalled) text = 'Ollama no está instalado: las imágenes no se analizan hasta instalarlo.';
  else if (!s.ggufReady) text = 'Faltan archivos del modelo de imagen en el disco.';
  else if (reg.status === 'registering') text = 'Registrando en Ollama: copiando el modelo, puede tardar varios minutos…';
  else if (s.registered) text = '✓ Registrado en Ollama: listo para analizar imágenes.';
  else if (reg.status === 'error') { text = `El registro falló: ${reg.error || 'error desconocido'}`; action = 'Reintentar registro'; }
  else { text = 'Sin registrar en Ollama: hay que registrarlo una vez para poder analizar imágenes.'; action = 'Registrar en Ollama'; }
  const button = action ? h('button', { class: 'btn-secondary', text: action, onclick: async (event) => {
    event.target.disabled = true;
    event.target.textContent = 'Iniciando…';
    await api('POST', '/models/vision/register');
    refreshVisionRegister();
  } }) : null;
  el.replaceChildren(...[
    h('div', { class: s.registered ? 'mp-warning mp-ok' : 'mp-warning', text }),
    button,
    button && !readOnly() ? h('p', { class: 'settings-hint', text: 'Se registra el modelo y el mmproj guardados del perfil activo: guarda el perfil antes si los cambiaste.' }) : null].filter(Boolean));
  if (reg.status === 'registering') _registerPoll = setTimeout(refreshVisionRegister, 3000);
}

const PYTHON_VISION_PARAMS = [
  { key: 'maxNewTokens', label: 'Tokens máximos de respuesta', min: 1, max: 2048, step: 1 },
  { key: 'temperature', label: 'Temperatura (0 = determinista)', min: 0, max: 2, step: 0.1 },
  { key: 'repeatPenalty', label: 'Penalización de repetición', min: 0.5, max: 2, step: 0.01 }
];

const IMAGE_PARAMS = [
  { key: 'steps', label: 'Pasos', min: 1, max: 150, step: 1, value: 20 },
  { key: 'guidanceScale', label: 'Guía (CFG)', min: 1, max: 30, step: 0.5, value: 7.5 },
  { key: 'width', label: 'Ancho (múltiplo de 8)', min: 256, max: 1024, step: 8, value: 512 },
  { key: 'height', label: 'Alto (múltiplo de 8)', min: 256, max: 1024, step: 8, value: 512 },
  { key: 'seed', label: 'Semilla (-1 = al azar)', min: -1, max: 2147483647, step: 1, value: -1 }
];
const IMAGE_SCHEDULERS = [['default', 'Del modelo'], ['euler_a', 'Euler ancestral'], ['dpmpp_2m', 'DPM++ 2M']];

const ZIMAGE_VALUES = { steps: 9, guidanceScale: 1, width: 1024, height: 1024 };

function imageDownload(modelId, noun = 'imagen') {
  const size = (bytes) => `${(bytes / 1073741824).toFixed(1).replace('.', ',')} GB`;
  const status = h('p', { class: 'settings-hint' });
  let total = null;
  let entryInfo = null;
  const button = h('button', { class: 'btn-secondary mp-primary', type: 'button', id: 'mpImageDownload', text: `Descargar modelo de ${noun}`, onClick: () => start() });
  api('GET', '/models/catalog').then(({ json }) => {
    const entry = (json.models || []).find((m) => m.modelId === modelId);
    entryInfo = entry || null;
    if (!entry?.sizeBytes) return;
    total = entry.sizeBytes;
    button.textContent = `Descargar modelo de ${noun} (${size(total)})`;
  });
  const follow = async () => {
    const { json } = await api('GET', `/models/${encodeURIComponent(modelId)}/download/status`);
    const state = json.state;
    if (!button.isConnected) return;
    if (state?.status === 'done') { await loadLibrary(); renderEditor(); return; }
    if (state?.status === 'error') { status.textContent = state.error || 'La descarga falló'; button.disabled = false; return; }
    status.textContent = state?.totalBytes ? `Descargando: ${size(state.downloadedBytes)} de ${size(state.totalBytes)}` : 'Descarga en cola…';
    setTimeout(follow, 1000);
  };
  const start = async () => {
    if (entryInfo && canChangeModelLocation(entryInfo, _isAdmin)) {
      const done = await openLocationDialog({
        modelId,
        label: entryInfo.label || modelId,
        mode: 'download',
        note: [
          modelId === 'z-image-turbo-q8' || modelId === 'wan22-ti2v-5b-q8' ? 'Si el motor Python está instalado, se añaden unos 0,6 MB de paquetes de PyPI.' : '',
          modelId === SOUND_MODEL ? 'Es de uso no comercial (CC BY-NC 4.0). Si el motor Python está instalado, se añaden unos 125 MB de paquetes de PyPI.' : '',
          modelId === DUBBING_VOICE ? 'Licencia MIT. Las voces generadas llevan una marca de agua inaudible.' : '',
          modelId === DUBBING_TRANSLATOR_MODEL ? 'Se usa bajo los términos de uso de Gemma.' : ''
        ].filter(Boolean).join(' '),
        onConfirm: async (choice) => { await startDownloadRequest(modelId, choice); }
      });
      if (done) { button.disabled = true; follow(); }
      return;
    }
    const accepted = await askConfirm({
      title: `Descargar el modelo de ${noun}`,
      message: `Se descargarán ${total ? size(total) : 'varios GB'} desde huggingface.co a la carpeta de modelos del equipo donde corre Tempest.${modelId === 'z-image-turbo-q8' || modelId === 'wan22-ti2v-5b-q8' ? ' Si el motor Python está instalado, se añaden unos 0,6 MB de paquetes de PyPI.' : ''}${modelId === SOUND_MODEL ? ' Es de uso no comercial (CC BY-NC 4.0). Si el motor Python está instalado, se añaden unos 125 MB de paquetes de PyPI.' : ''}`,
      confirmText: 'Descargar'
    });
    if (!accepted) return;
    button.disabled = true;
    const r = await api('POST', `/models/${encodeURIComponent(modelId)}/download`);
    if (!r.ok) { status.textContent = r.json.error || 'No se pudo iniciar la descarga'; button.disabled = false; return; }
    follow();
  };
  return h('div', {}, button, status);
}

function imageGenSection() {
  const f = _functions.find((x) => x.key === 'imageGen');
  if (!f) return null;
  const fn = _draft.imageGen;
  const locked = readOnly();
  if (locked && !fn) {
    const none = h('input', { type: 'checkbox', id: 'mpOn-imageGen', checked: false, disabled: true });
    return h('div', { class: 'mp-function' },
      h('label', { class: 'mp-checkrow mp-function-title' }, none, ' ', f.label),
      h('p', { class: 'settings-hint', text: 'Este perfil recomendado no la incluye. Clónalo y actívala en el clon para elegir el modelo de imagen. Mientras tanto Tempest no crea imágenes y lo avisa en el chat.' }),
      triggerInfo(f));
  }
  const downloaded = !locked || (Boolean(fn.model?.modelId) && _libraryImages.some((m) => m.catalogId === fn.model.modelId && m.exists));
  const on = isOn(fn) && downloaded;
  const toggle = h('input', { type: 'checkbox', id: 'mpOn-imageGen', checked: on, disabled: locked && !downloaded });
  toggle.addEventListener('change', () => {
    if (locked) return toggleFunction('imageGen', toggle.checked);
    _draft.imageGen = toggle.checked
      ? { enabled: true, engine: 'python', model: { modelId: null, path: null }, mmprojPath: null, params: {} }
      : (fn ? { ...fn, enabled: false } : null);
    renderEditor();
  });
  const header = h('label', { class: 'mp-checkrow mp-function-title' }, toggle, ' ', f.label);
  if (!on) {
    const note = locked && !downloaded
      ? 'Modelo no descargado: descárgalo para activarla. Mientras tanto Tempest no crea imágenes y lo avisa en el chat.'
      : 'Apagada: Tempest no crea imágenes y lo avisa en el chat.';
    const download = locked && !downloaded && _isAdmin && fn?.model?.modelId ? imageDownload(fn.model.modelId) : null;
    return h('div', { class: 'mp-function' }, header, h('p', { class: 'settings-hint', text: note }), download, triggerInfo(f));
  }
  const python = _engines.find((e) => e.id === 'python');
  const images = _libraryImages.filter((m) => m.exists || m.path === fn.model.path);
  const select = h('select', { id: 'mpModel-imageGen', class: 'settings-select', disabled: locked },
    h('option', { value: '', selected: !hasModel(fn), text: '— elige el modelo de imagen —' }),
    images.map((m) => h('option', { value: m.path, selected: m.path === fn.model.path || Boolean(fn.model.modelId && m.catalogId === fn.model.modelId), text: m.catalogId ? `${m.name} (recomendado)` : m.name })));
  select.addEventListener('change', () => {
    const first = !fn.model.path || Object.keys(fn.params).length === 0;
    fn.model = { modelId: null, path: select.value || null };
    if (select.value && first) {
      const own = select.value.toLowerCase().endsWith('.gguf') ? ZIMAGE_VALUES : {};
      for (const def of IMAGE_PARAMS) {
        const value = own[def.key] ?? def.value;
        fn.params[def.key] = { value, origin: 'suggested', suggested: value };
      }
      fn.params.scheduler = { value: 'default', origin: 'suggested', suggested: 'default' };
    }
    renderEditor();
  });
  const scheduler = fn.params.scheduler;
  const schedulerSelect = h('select', { id: 'mpParam-imageGen-scheduler', class: 'settings-select', disabled: locked || !hasModel(fn) },
    IMAGE_SCHEDULERS.map(([value, text]) => h('option', { value, text, selected: (scheduler ? scheduler.value : 'default') === value })));
  schedulerSelect.addEventListener('change', () => { fn.params.scheduler = { value: schedulerSelect.value, origin: 'edited' }; });
  return h('div', { class: 'mp-function' }, header,
    triggerInfo(f),
    h('div', { class: 'settings-row' }, h('span', { class: 'settings-label', text: 'Motor' }), h('select', { id: 'mpEngine-imageGen', class: 'settings-select', disabled: locked }, h('option', { value: 'python', selected: true, text: python && python.usable ? 'Python (diffusers)' : 'Python (no instalado)' }))),
    python && python.usable ? null : h('div', { class: 'mp-warning', text: 'El motor Python no está instalado: instálalo en la pestaña Motores.' }),
    h('div', { class: 'settings-row' }, h('span', { class: 'settings-label', text: 'Modelo' }), select),
    images.length || locked ? null : h('p', { class: 'settings-hint', text: 'No hay modelos de imagen: agrégalos en la pestaña Modelos con «+ Agregar modelo».' }),
    IMAGE_PARAMS.map((def) => paramRow('imageGen', def)),
    h('div', { class: 'mp-param' }, h('label', { text: 'Muestreador' }), schedulerSelect),
    h('p', { class: 'settings-hint', text: 'Mientras genera, el modelo de chat sale de la GPU y vuelve después. Funcionan Stable Diffusion 1.5 y Z-Image Turbo; las descripciones en inglés suelen dar mejor resultado. Z-Image no usa la guía ni el muestreador.' }),
    locked ? h('p', { class: 'settings-hint', text: 'Perfil recomendado: para usar otro modelo de imagen o cambiar los parámetros, clona este perfil y edita el clon.' }) : null);
}

const VIDEO_PARAMS = [
  { key: 'width', label: 'Ancho (múltiplo de 16; Wan 2.2: de 32)', min: 256, max: 1280, step: 16, value: 512 },
  { key: 'height', label: 'Alto (múltiplo de 16; Wan 2.2: de 32)', min: 256, max: 1280, step: 16, value: 288 },
  { key: 'frames', label: 'Fotogramas (17, 33, 49...)', min: 5, max: 121, step: 4, value: 33 },
  { key: 'fps', label: 'Fotogramas por segundo', min: 1, max: 60, step: 1, value: 16 },
  { key: 'steps', label: 'Pasos', min: 1, max: 100, step: 1, value: 25 },
  { key: 'guidanceScale', label: 'Guía (CFG)', min: 1, max: 30, step: 0.5, value: 5 },
  { key: 'flowShift', label: 'Desplazamiento de flujo', min: 0.5, max: 20, step: 0.5, value: 3 },
  { key: 'seed', label: 'Semilla (-1 = al azar)', min: -1, max: 2147483647, step: 1, value: -1 }
];
const WAN22_VALUES = { width: 1280, height: 704, frames: 49, fps: 24, steps: 30, flowShift: 5 };
const VIDEO_PIECES = [
  { type: 'video-model', label: 'Modelo de video', id: 'mpModel-videoGen', get: (fn) => fn.model.path, set: (fn, value) => { fn.model = { modelId: null, path: value }; } },
  { type: 'video-encoder', label: 'Codificador de texto', id: 'mpEncoder-videoGen', get: (fn) => fn.textEncoderPath, set: (fn, value) => { fn.textEncoderPath = value; } },
  { type: 'video-vae', label: 'VAE', id: 'mpVae-videoGen', get: (fn) => fn.vaePath, set: (fn, value) => { fn.vaePath = value; } }
];

function videoGenSection() {
  const f = _functions.find((x) => x.key === 'videoGen');
  if (!f) return null;
  const fn = _draft.videoGen;
  const locked = readOnly();
  const recommended = fn?.model?.modelId || null;
  if (locked && !recommended) {
    const none = h('input', { type: 'checkbox', id: 'mpOn-videoGen', checked: false, disabled: true });
    return h('div', { class: 'mp-function' },
      h('label', { class: 'mp-checkrow mp-function-title' }, none, ' ', f.label),
      h('p', { class: 'settings-hint', text: 'Este perfil recomendado todavía no tiene un modelo de video. Clónalo para elegir las piezas. Mientras tanto Tempest no crea videos y lo avisa en el chat.' }),
      triggerInfo(f));
  }
  const downloaded = !locked || _libraryVideo.filter((m) => m.catalogId === recommended && m.exists).length === VIDEO_PIECES.length;
  const on = isOn(fn) && downloaded;
  const toggle = h('input', { type: 'checkbox', id: 'mpOn-videoGen', checked: on, disabled: locked && !downloaded });
  toggle.addEventListener('change', () => {
    if (locked) return toggleFunction('videoGen', toggle.checked);
    _draft.videoGen = toggle.checked
      ? { enabled: true, engine: 'python', model: { modelId: null, path: null }, mmprojPath: null, textEncoderPath: null, vaePath: null, params: {} }
      : (fn ? { ...fn, enabled: false } : null);
    renderEditor();
  });
  const header = h('label', { class: 'mp-checkrow mp-function-title' }, toggle, ' ', f.label);
  if (!on) {
    const note = locked && !downloaded
      ? 'Modelo no descargado: descárgalo para activarla. Mientras tanto Tempest no crea videos y lo avisa en el chat.'
      : 'Apagada: Tempest no crea videos y lo avisa en el chat.';
    const download = locked && !downloaded && _isAdmin ? imageDownload(recommended, 'video') : null;
    return h('div', { class: 'mp-function' }, header, h('p', { class: 'settings-hint', text: note }), download, triggerInfo(f));
  }
  const python = _engines.find((e) => e.id === 'python');
  const pieceRow = (piece) => {
    const current = piece.get(fn);
    const select = h('select', { id: piece.id, class: 'settings-select', disabled: locked },
      h('option', { value: '', selected: !current && !recommended, text: '— elige el archivo —' }),
      _libraryVideo.filter((m) => m.type === piece.type && (m.exists || m.path === current))
        .map((m) => h('option', { value: m.path, selected: m.path === current || Boolean(!current && recommended && m.catalogId === recommended), text: m.catalogId ? `${m.name} (recomendado)` : m.name })));
    select.addEventListener('change', () => {
      piece.set(fn, select.value || null);
      if (select.value && Object.keys(fn.params).length === 0) {
        const own = String(fn.model.path || '').toLowerCase().endsWith('.gguf') ? WAN22_VALUES : {};
        for (const def of VIDEO_PARAMS) {
          const value = own[def.key] ?? def.value;
          fn.params[def.key] = { value, origin: 'suggested', suggested: value };
        }
      }
      renderEditor();
    });
    return h('div', { class: 'settings-row' }, h('span', { class: 'settings-label', text: piece.label }), select);
  };
  return h('div', { class: 'mp-function' }, header,
    triggerInfo(f),
    h('div', { class: 'settings-row' }, h('span', { class: 'settings-label', text: 'Motor' }), h('select', { id: 'mpEngine-videoGen', class: 'settings-select', disabled: locked }, h('option', { value: 'python', selected: true, text: python && python.usable ? 'Python (diffusers)' : 'Python (no instalado)' }))),
    python && python.usable ? null : h('div', { class: 'mp-warning', text: 'El motor Python no está instalado: instálalo en la pestaña Motores.' }),
    VIDEO_PIECES.map(pieceRow),
    VIDEO_PARAMS.map((def) => paramRow('videoGen', def)),
    h('p', { class: 'settings-hint', text: 'Funciona con Wan 2.1 T2V 1.3B y Wan 2.2 TI2V 5B (solo texto a video). Tarda varios minutos y, mientras tanto, no hay imagen ni visión. Las descripciones en inglés suelen dar mejor resultado.' }),
    locked ? h('p', { class: 'settings-hint', text: 'Perfil recomendado: para usar otras piezas o cambiar los parámetros, clona este perfil y edita el clon.' }) : null);
}

const SOUND_MODEL = 'mmaudio-large-44k-v2';
const SOUND_PARAMS = [
  { key: 'steps', label: 'Pasos', min: 1, max: 100, step: 1, value: 25 },
  { key: 'cfgStrength', label: 'Guía (CFG)', min: 1, max: 15, step: 0.5, value: 4.5 },
  { key: 'seed', label: 'Semilla (-1 = la del video)', min: -1, max: 2147483647, step: 1, value: -1 }
];

function videoSoundSection() {
  const f = _functions.find((x) => x.key === 'videoSound');
  if (!f) return null;
  const fn = _draft.videoSound;
  const locked = readOnly();
  const header = (toggle) => h('label', { class: 'mp-checkrow mp-function-title' }, toggle, ' ', f.label);
  const license = h('p', { class: 'settings-hint', text: 'El modelo MMAudio es solo para uso no comercial (CC BY-NC 4.0). Crea efectos y ambiente, no voces.' });
  if (locked && !fn?.model?.modelId) {
    const none = h('input', { type: 'checkbox', id: 'mpOn-videoSound', checked: false, disabled: true });
    return h('div', { class: 'mp-function' }, header(none),
      h('p', { class: 'settings-hint', text: 'Este perfil recomendado no la incluye porque el modelo de sonido no cabe con margen en su GPU. Los videos salen mudos y Tempest lo avisa en el chat.' }),
      triggerInfo(f));
  }
  const on = isOn(fn);
  const toggle = h('input', { type: 'checkbox', id: 'mpOn-videoSound', checked: on });
  toggle.addEventListener('change', () => {
    if (locked) return toggleFunction('videoSound', toggle.checked);
    _draft.videoSound = toggle.checked
      ? { enabled: true, engine: 'python', model: fn?.model || { modelId: null, path: null }, mmprojPath: null, params: fn?.params || {} }
      : (fn ? { ...fn, enabled: false } : null);
    renderEditor();
  });
  const state = h('div', {});
  api('GET', '/models/catalog').then(({ json }) => {
    const entry = (json.models || []).find((m) => m.modelId === SOUND_MODEL);
    if (!entry || entry.exists || !state.isConnected) return;
    state.append(h('p', { class: 'settings-hint', text: 'Modelo no descargado: mientras tanto los videos salen mudos y Tempest lo avisa en el chat.' }));
    if (_isAdmin) state.append(imageDownload(SOUND_MODEL, 'sonido'));
  });
  if (!on) {
    return h('div', { class: 'mp-function' }, header(toggle),
      h('p', { class: 'settings-hint', text: 'Apagada: los videos salen mudos y Tempest lo avisa en el chat.' }),
      license, state, triggerInfo(f));
  }
  const select = h('select', { id: 'mpModel-videoSound', class: 'settings-select', disabled: locked },
    h('option', { value: '', selected: !hasModel(fn), text: '— elige el modelo de sonido —' }),
    h('option', { value: SOUND_MODEL, selected: fn.model.modelId === SOUND_MODEL, text: 'MMAudio large 44k v2 (recomendado)' }));
  select.addEventListener('change', () => {
    fn.model = { modelId: select.value || null, path: null };
    if (select.value && Object.keys(fn.params).length === 0) {
      for (const def of SOUND_PARAMS) fn.params[def.key] = { value: def.value, origin: 'suggested', suggested: def.value };
    }
    renderEditor();
  });
  return h('div', { class: 'mp-function' }, header(toggle),
    triggerInfo(f),
    h('div', { class: 'settings-row' }, h('span', { class: 'settings-label', text: 'Motor' }), h('select', { id: 'mpEngine-videoSound', class: 'settings-select', disabled: locked }, h('option', { value: 'python', selected: true, text: 'Python (MMAudio)' }))),
    h('div', { class: 'settings-row' }, h('span', { class: 'settings-label', text: 'Modelo' }), select),
    state,
    SOUND_PARAMS.map((def) => paramRow('videoSound', def)),
    license,
    locked ? h('p', { class: 'settings-hint', text: 'Perfil recomendado: para cambiar los parámetros, clona este perfil y edita el clon.' }) : null);
}

const SEARCH_MODEL = 'bge-m3';
const SEARCH_PARAMS = [
  { key: 'threshold', label: 'Parecido mínimo para responder (0 a 1)', min: 0, max: 1, step: 0.05, value: 0.45 }
];

function docSearchSection() {
  const f = _functions.find((x) => x.key === 'docSearch');
  if (!f) return null;
  const fn = _draft.docSearch;
  const locked = readOnly();
  const on = isOn(fn);
  const toggle = h('input', { type: 'checkbox', id: 'mpOn-docSearch', checked: on });
  toggle.addEventListener('change', () => {
    if (locked) return toggleFunction('docSearch', toggle.checked);
    _draft.docSearch = toggle.checked
      ? { enabled: true, engine: 'node-llama-cpp', model: fn?.model || { modelId: null, path: null }, mmprojPath: null, params: fn?.params || {} }
      : (fn ? { ...fn, enabled: false } : null);
    renderEditor();
  });
  const header = h('label', { class: 'mp-checkrow mp-function-title' }, toggle, ' ', f.label);
  const about = h('p', { class: 'settings-hint', text: 'Encuentra en los documentos largos del chat lo que preguntas aunque lo digas con otras palabras. El índice se crea en la primera pregunta, que tarda más.' });
  const state = h('div', {});
  api('GET', '/models/catalog').then(({ json }) => {
    const entry = (json.models || []).find((m) => m.modelId === SEARCH_MODEL);
    if (!entry || entry.exists || !state.isConnected) return;
    state.append(h('p', { class: 'settings-hint', text: 'Modelo no descargado: mientras tanto se busca solo por las palabras del texto.' }));
    if (_isAdmin) state.append(imageDownload(SEARCH_MODEL, 'búsqueda'));
  });
  if (!on) {
    return h('div', { class: 'mp-function' }, header,
      h('p', { class: 'settings-hint', text: 'Apagada: se busca solo por las palabras del texto.' }),
      about, state, triggerInfo(f));
  }
  const select = h('select', { id: 'mpModel-docSearch', class: 'settings-select', disabled: locked },
    h('option', { value: '', selected: !hasModel(fn), text: '— elige el modelo de búsqueda —' }),
    h('option', { value: SEARCH_MODEL, selected: fn.model.modelId === SEARCH_MODEL, text: 'bge-m3 Q8_0 (recomendado)' }));
  select.addEventListener('change', () => {
    fn.model = { modelId: select.value || null, path: null };
    if (select.value && Object.keys(fn.params).length === 0) {
      for (const def of SEARCH_PARAMS) fn.params[def.key] = { value: def.value, origin: 'suggested', suggested: def.value };
    }
    renderEditor();
  });
  return h('div', { class: 'mp-function' }, header,
    about,
    triggerInfo(f),
    h('div', { class: 'settings-row' }, h('span', { class: 'settings-label', text: 'Motor' }), h('select', { id: 'mpEngine-docSearch', class: 'settings-select', disabled: locked }, h('option', { value: 'node-llama-cpp', selected: true, text: 'llama.cpp (incluido)' }))),
    h('div', { class: 'settings-row' }, h('span', { class: 'settings-label', text: 'Modelo' }), select),
    state,
    SEARCH_PARAMS.map((def) => paramRow('docSearch', def)),
    locked ? h('p', { class: 'settings-hint', text: 'Perfil recomendado: para cambiar los parámetros, clona este perfil y edita el clon.' }) : null);
}

const DUBBING_VOICE = 'chatterbox-mtl-v3';
const DUBBING_TRANSLATOR_MODEL = 'translategemma-4b-q4';
const DUBBING_PARAMS = [
  { key: 'cfgWeight', label: 'Guía de la voz (0 = sin acento heredado)', min: 0, max: 1, step: 0.1, value: 0 },
  { key: 'exaggeration', label: 'Expresividad', min: 0.25, max: 2, step: 0.05, value: 0.5 },
  { key: 'temperature', label: 'Temperatura', min: 0.05, max: 5, step: 0.05, value: 0.8 },
  { key: 'maxTempo', label: 'Aceleración máxima de la frase (1,5 = 50 % más rápido)', min: 1, max: 1.5, step: 0.05, value: 1.5 },
  { key: 'backgroundDb', label: 'Bajar el audio original (dB)', min: -60, max: 0, step: 1, value: -18 },
  { key: 'seed', label: 'Semilla (-1 = al azar)', min: -1, max: 2147483647, step: 1, value: -1 }
];
const DUBBING_TRANSLATORS = [['translategemma', 'TranslateGemma 4B (recomendado)'], ['general', 'El modelo de General']];

function dubbingSection() {
  const f = _functions.find((x) => x.key === 'dubbing');
  if (!f) return null;
  const fn = _draft.dubbing;
  const locked = readOnly();
  const header = (toggle) => h('label', { class: 'mp-checkrow mp-function-title' }, toggle, ' ', f.label);
  const license = h('p', { class: 'settings-hint', text: 'La voz es Chatterbox Multilingual V3 (licencia MIT) y TranslateGemma sigue los términos de uso de Gemma. Las voces generadas llevan una marca de agua inaudible. Úsalo solo con voces que tengas derecho a clonar.' });
  const on = isOn(fn);
  const toggle = h('input', { type: 'checkbox', id: 'mpOn-dubbing', checked: on });
  toggle.addEventListener('change', () => {
    if (locked) return toggleFunction('dubbing', toggle.checked);
    _draft.dubbing = toggle.checked
      ? { enabled: true, engine: 'python', model: fn?.model || { modelId: null, path: null }, mmprojPath: null, translator: fn?.translator || { source: 'translategemma' }, params: fn?.params || {} }
      : (fn ? { ...fn, enabled: false } : null);
    renderEditor();
  });
  const state = h('div', {});
  api('GET', '/models/catalog').then(({ json }) => {
    if (!state.isConnected) return;
    const missing = (id) => { const entry = (json.models || []).find((m) => m.modelId === id); return entry && !entry.exists; };
    if (missing(DUBBING_VOICE)) {
      state.append(h('p', { class: 'settings-hint', text: 'Modelo de voz no descargado: sin él Tempest avisa y no dobla.' }));
      if (_isAdmin) state.append(imageDownload(DUBBING_VOICE, 'voz'));
    }
    if (fn?.translator?.source !== 'general' && missing(DUBBING_TRANSLATOR_MODEL)) {
      state.append(h('p', { class: 'settings-hint', text: 'Traductor no descargado: puedes descargarlo o elegir «El modelo de General».' }));
      if (_isAdmin) state.append(imageDownload(DUBBING_TRANSLATOR_MODEL, 'traductor'));
    }
  });
  if (!on) {
    return h('div', { class: 'mp-function' }, header(toggle),
      h('p', { class: 'settings-hint', text: 'Apagada: «Doblar audio» avisa que está desactivada y no dobla; General no puede hacerlo.' }),
      license, state, triggerInfo(f));
  }
  const select = h('select', { id: 'mpModel-dubbing', class: 'settings-select', disabled: locked },
    h('option', { value: '', selected: !hasModel(fn), text: '— elige el modelo de voz —' }),
    h('option', { value: DUBBING_VOICE, selected: fn.model.modelId === DUBBING_VOICE, text: 'Chatterbox Multilingual V3 (recomendado)' }));
  select.addEventListener('change', () => {
    fn.model = { modelId: select.value || null, path: null };
    if (select.value && Object.keys(fn.params).length === 0) {
      for (const def of DUBBING_PARAMS) fn.params[def.key] = { value: def.value, origin: 'suggested', suggested: def.value };
    }
    renderEditor();
  });
  const translator = h('select', { id: 'mpTranslator-dubbing', class: 'settings-select', disabled: locked },
    DUBBING_TRANSLATORS.map(([value, text]) => h('option', { value, selected: (fn.translator?.source || 'translategemma') === value, text })));
  translator.addEventListener('change', () => {
    fn.translator = { source: translator.value };
    renderEditor();
  });
  return h('div', { class: 'mp-function' }, header(toggle),
    triggerInfo(f),
    h('div', { class: 'settings-row' }, h('span', { class: 'settings-label', text: 'Motor' }), h('select', { id: 'mpEngine-dubbing', class: 'settings-select', disabled: locked }, h('option', { value: 'python', selected: true, text: 'Python (Chatterbox)' }))),
    h('div', { class: 'settings-row' }, h('span', { class: 'settings-label', text: 'Modelo de voz' }), select),
    h('div', { class: 'settings-row' }, h('span', { class: 'settings-label', text: 'Traductor' }), translator),
    state,
    DUBBING_PARAMS.map((def) => paramRow('dubbing', def)),
    h('p', { class: 'settings-hint', text: 'Dobla el audio o el video a 19 idiomas con la voz original clonada o una voz de muestra. Mientras dobla, la GPU queda reservada: no hay chat, imagen ni visión. «General» solo acorta frases que no caben.' }),
    license,
    locked ? h('p', { class: 'settings-hint', text: 'Perfil recomendado: para cambiar el modelo o los parámetros, clona este perfil y edita el clon.' }) : null);
}

function renderEditor() {
  const container = root();
  if (!container || !_draft) return;
  const isNew = !_draft.id;
  const nameInput = h('input', { type: 'text', class: 'settings-input mp-name', value: _draft.name, maxLength: 60, placeholder: 'Nombre del perfil', disabled: readOnly() });
  nameInput.addEventListener('input', () => { _draft.name = nameInput.value; });

  const parallelToggle = h('input', { type: 'checkbox', checked: _draft.parallel === true });
  parallelToggle.addEventListener('change', () => {
    _draft.parallel = parallelToggle.checked;
    scheduleEstimate();
  });

  const children = [
    h('button', { class: 'btn-secondary mp-back', text: '← Volver a la lista', onClick: closeEditor }),
    h('div', { class: 'settings-section-title', text: isNew ? 'Nuevo perfil de modelo' : (readOnly() ? `Perfil automático: ${_draft.name}` : 'Editar perfil') }),
    readOnly()
      ? h('p', { class: 'mp-locked-notice', text: '🔒 Perfil recomendado: solo puedes activar o desactivar funciones. Clónalo para cambiar lo demás.' })
      : h('p', { class: 'settings-hint', text: 'Cada función tiene su modelo y sus parámetros; se aplican al activar el perfil. Una función apagada la atiende General.' }),
    h('div', { class: 'settings-row' }, h('span', { class: 'settings-label', text: 'Nombre' }), nameInput),
    ..._functions.filter((f) => f.kind === 'chat').map(functionSection),
    docSearchSection(),
    visionSection(),
    imageGenSection(),
    videoGenSection(),
    videoSoundSection(),
    dubbingSection(),
    previewSection(),
    readOnly() ? null : h('div', { class: 'mp-function' },
      h('label', { class: 'mp-checkrow' }, parallelToggle, ' Modo paralelo'),
      h('p', { class: 'settings-hint', text: 'Apagado: el modelo de chat se descarga de la GPU mientras se analiza una imagen y se vuelve a cargar después. Encendido: el chat y la visión conviven en la GPU (puede no caber en 6 GB).' })),
    h('div', { id: 'mpEstimate', class: 'mp-estimate' }),
    h('div', { id: 'mpEditorError', class: 'mp-warning mp-error hidden' }),
    h('div', { class: 'mp-editor-actions' },
      h('button', { class: 'btn-secondary', text: readOnly() ? 'Cerrar' : 'Cancelar', onClick: closeEditor }),
      readOnly() ? null : h('button', { class: 'btn-secondary mp-primary', text: setupLocked() ? 'Guardar y activar' : 'Guardar', onClick: saveDraft })
    )
  ];

  if (!isNew && _draft.origin === 'user') {
    children.push(h('div', { class: 'mp-delete-zone' },
      h('button', { class: 'btn-secondary mp-danger', text: 'Eliminar perfil', disabled: _draft.active, onClick: deleteDraft }),
      _draft.active ? h('p', { class: 'settings-hint', text: 'No se puede eliminar el perfil activo. Activa otro perfil primero.' }) : null,
      h('p', { class: 'settings-hint', text: 'Eliminar un perfil no borra los archivos de los modelos.' })
    ));
  }

  container.classList.toggle('mp-locked', Boolean(readOnly()));
  const scroller = container.closest('.settings-content');
  const keptTop = scroller ? scroller.scrollTop : 0;
  container.replaceChildren(...children.filter(Boolean));
  if (scroller) {
    scroller.scrollTop = keptTop;
    requestAnimationFrame(() => { if (scroller.scrollTop !== keptTop) scroller.scrollTop = keptTop; });
  }
  for (const key of chatKeys()) refreshFunctionInfo(key);
  renderEstimate(_lastEstimate);
}

function closeEditor() {
  _view = 'list';
  _draft = null;
  _lastSignature = null;
  loadAndRenderList();
}

// ── Estimación de VRAM ─────────────────────────────────────────────────────

function draftFunctions() {
  const fns = {};
  for (const key of chatKeys()) {
    const fn = _draft[key];
    if (!fn) continue;
    fns[key] = { enabled: key === 'general' || isOn(fn), engine: fn.engine, model: fn.model, mmprojPath: fn.mmprojPath || null, params: fn.params };
  }
  return fns;
}

function scheduleEstimate() {
  clearTimeout(_estimateTimer);
  _estimateTimer = setTimeout(runEstimate, 400);
}

async function runEstimate() {
  if (!_draft || !hasModel(_draft.general)) { _lastEstimate = null; renderEstimate(null); return null; }
  const seq = ++_estimateSeq;
  const functions = draftFunctions();
  if (_draft.parallel && _draft.vision) functions.vision = _draft.vision;
  const { ok, json } = await api('POST', '/model-profiles/estimate', { functions, parallel: _draft.parallel === true });
  if (seq !== _estimateSeq) return null;
  _lastEstimate = ok && json.ok ? json : null;
  renderEstimate(_lastEstimate);
  return _lastEstimate;
}

function renderEstimate(est) {
  const el = document.getElementById('mpEstimate');
  if (!el) return;
  el.replaceChildren();
  if (!est) {
    el.append(h('p', { class: 'settings-hint', text: _draft && hasModel(_draft.general) ? 'Calculando uso de VRAM…' : 'Elige un modelo para estimar el uso de VRAM.' }));
    return;
  }
  el.append(h('div', { class: 'settings-label', text: 'Uso estimado de VRAM' }));
  for (const f of est.perFunction.filter((x) => x.level !== 'off')) {
    const pct = typeof f.ratio === 'number' ? ` · ${Math.round(f.ratio * 100)} % de la VRAM ${est.parallel ? 'total' : 'disponible'}${f.confidence === 'approx' ? ' (aproximado)' : ''}` : '';
    el.append(h('div', { class: 'mp-estimate-row' },
      h('span', { class: `mp-level mp-level-${f.level}`, text: '●' }),
      h('span', { text: `${FN_LABELS[f.fn] || f.fn}: ${LEVEL_TEXT[f.level] || f.level}${pct}` }),
      f.reason ? h('span', { class: 'settings-hint mp-inline', text: f.reason }) : null
    ));
  }
  if (est.parallel && est.parallelSum) {
    const sum = est.parallelSum;
    el.append(h('div', { class: 'mp-estimate-row' },
      h('span', { class: `mp-level mp-level-${sum.level}`, text: '●' }),
      h('span', { text: typeof sum.ratio === 'number'
        ? `Chat + Imagen + embeddings juntos: ${Math.round(sum.ratio * 100)} % de la VRAM total (${gib(sum.bytes)} de ${gib(sum.totalVramBytes)}) · ${LEVEL_TEXT[sum.level]}${est.confidence === 'approx' ? ' (aproximado)' : ''}`
        : `Suma en paralelo: ${LEVEL_TEXT.unknown}` })
    ));
    if (sum.level === 'red') el.append(h('div', { class: 'mp-warning', text: 'La suma no cabe: al activar este perfil funcionará en serie, como con el modo paralelo apagado.' }));
  }
  if (est.profileLevel === 'red' || est.profileLevel === 'yellow') {
    el.append(h('div', { class: 'mp-warning', text: est.profileLevel === 'red'
      ? 'Alerta: probablemente no cabe en tu tarjeta. Baja el contexto o las capas en GPU, o elige un modelo más chico.'
      : 'Aviso: queda justo en tu tarjeta; puede ir lento o fallar con contextos largos.' }));
  }
  el.append(h('p', { class: 'settings-hint', text: est.availableVramBytes
    ? `VRAM disponible para el modelo: ${gib(est.availableVramBytes)}. Es una estimación, no bloquea el guardado.`
    : 'No se detectó VRAM; no hay estimación.' }));
}

// ── Guardar y eliminar ─────────────────────────────────────────────────────

function showEditorError(message, details) {
  const box = document.getElementById('mpEditorError');
  if (!box) return;
  box.replaceChildren(message, ...(details || []).map((d) => h('div', { text: `• ${d}` })));
  box.classList.remove('hidden');
}

async function saveDraft() {
  if (_saving) return;
  _saving = true;
  try { await persistDraft(); } finally { _saving = false; }
}

async function persistDraft() {
  const draft = _draft;
  if (!draft) return;
  const box = document.getElementById('mpEditorError');
  if (box) box.classList.add('hidden');
  if (!_draft.name.trim()) return showEditorError('Escribe un nombre para el perfil.');
  const missing = chatKeys().filter((key) => (key === 'general' || isOn(_draft[key])) && !hasModel(_draft[key]));
  for (const key of chatKeys()) document.getElementById(`mpModel-${key}`)?.classList.toggle('mp-invalid', missing.includes(key));
  if (missing.includes('general')) return showEditorError('Elige el modelo de la función General.');
  if (missing.length) return showEditorError(`Elige el modelo de ${FN_LABELS[missing[0]]} o apaga la función.`);

  if (isOn(_draft.vision) && _draft.vision.model?.path && !_draft.vision.mmprojPath) {
    document.getElementById('mpMmproj')?.classList.add('mp-invalid');
    return showEditorError('Elige el mmproj de tu modelo de imagen.');
  }

  if (isOn(_draft.imageGen) && !_draft.imageGen.model?.path) {
    document.getElementById('mpModel-imageGen')?.classList.add('mp-invalid');
    return showEditorError('Elige el modelo de Generar imagen o apaga la función.');
  }

  if (isOn(_draft.videoGen)) {
    const missingPiece = VIDEO_PIECES.find((piece) => !piece.get(_draft.videoGen));
    if (missingPiece) {
      document.getElementById(missingPiece.id)?.classList.add('mp-invalid');
      return showEditorError(`Elige el archivo de ${missingPiece.label} de Crear video o apaga la función.`);
    }
  }

  if (isOn(_draft.videoSound) && !_draft.videoSound.model?.modelId) {
    document.getElementById('mpModel-videoSound')?.classList.add('mp-invalid');
    return showEditorError('Elige el modelo de Sonido para video o apaga la función.');
  }

  if (isOn(_draft.dubbing) && !_draft.dubbing.model?.modelId) {
    document.getElementById('mpModel-dubbing')?.classList.add('mp-invalid');
    return showEditorError('Elige el modelo de voz de Doblar audio o apaga la función.');
  }

  if (isOn(_draft.docSearch) && !_draft.docSearch.model?.modelId) {
    document.getElementById('mpModel-docSearch')?.classList.add('mp-invalid');
    return showEditorError('Elige el modelo de Búsqueda en documentos o apaga la función.');
  }

  const est = await runEstimate();
  if (_draft !== draft) return;
  if (est && (est.profileLevel === 'red' || est.profileLevel === 'yellow')) {
    const worst = est.perFunction.filter((f) => typeof f.ratio === 'number').sort((a, b) => b.ratio - a.ratio)[0];
    const subject = est.parallel ? 'Chat e Imagen juntos' : FN_LABELS[worst.fn];
    const percent = Math.round((est.parallel ? est.parallelSum.ratio : worst.ratio) * 100);
    const accepted = await askConfirm({
      title: est.profileLevel === 'red' ? 'Probablemente no cabe en la VRAM' : 'Queda justo en la VRAM',
      message: `${subject} usaría cerca del ${percent} % de la VRAM ${est.parallel ? 'total' : 'disponible'}. Puede fallar al cargar; si falla, Tempest vuelve al último perfil que funcionó. ¿Guardar de todos modos?`,
      confirmText: 'Guardar de todos modos',
      danger: est.profileLevel === 'red'
    });
    if (!accepted || _draft !== draft) return;
  }

  const functions = draftFunctions();
  if (_draft.vision) functions.vision = _draft.vision;
  if (_draft.imageGen) functions.imageGen = _draft.imageGen;
  if (_draft.videoGen) functions.videoGen = _draft.videoGen;
  if (_draft.videoSound) functions.videoSound = _draft.videoSound;
  if (_draft.dubbing) functions.dubbing = _draft.dubbing;
  if (_draft.docSearch) functions.docSearch = _draft.docSearch;
  const payload = { name: _draft.name.trim(), parallel: _draft.parallel === true, functions };
  const res = _draft.id
    ? await api('PUT', `/model-profiles/${encodeURIComponent(_draft.id)}`, payload)
    : await api('POST', '/model-profiles', payload);
  if (!res.ok) return showEditorError(res.json.error || 'No se pudo guardar el perfil', res.json.details);

  if (setupLocked()) {
    _view = 'list';
    _draft = null;
    _lastSignature = null;
    return activate(res.json.profile.id);
  }

  _notice = _draft.id ? `Perfil «${payload.name}» guardado.` : `Perfil «${payload.name}» creado. Pulsa su nombre en la lista para activarlo.`;
  closeEditor();
}

async function deleteDraft() {
  const accepted = await askConfirm({
    title: `Eliminar «${_draft.name}»`,
    message: 'Se eliminará el perfil. No se borra ningún archivo de modelo.',
    confirmText: 'Eliminar perfil',
    danger: true
  });
  if (!accepted) return;
  const res = await api('DELETE', `/model-profiles/${encodeURIComponent(_draft.id)}`);
  if (!res.ok) return showEditorError(res.json.error || 'No se pudo eliminar el perfil');
  _notice = `Perfil «${_draft.name}» eliminado.`;
  closeEditor();
}

// ── Pestaña Motores (solo admin) ───────────────────────────────────────────

function engineRow(name, description, right) {
  return h('div', { class: 'mp-engine-row' },
    h('div', { class: 'mp-engine-text' }, h('div', { text: name }), h('div', { class: 'settings-hint', text: description })),
    right
  );
}

async function renderEngines() {
  const el = document.getElementById('modelEnginesRoot');
  if (!el) return;
  const status = getEngineStatus();
  const eng = status && status.engine;
  let ollama = null;
  try { ollama = (await api('GET', '/models/vision/setup')).json.setup; } catch { /* sin dato */ }
  let voice = null;
  try { const r = await api('GET', '/transcription/provider'); if (r.ok) voice = r.json; } catch { /* sin dato */ }
  const nemoInstalled = Boolean(voice && voice.nemo.exeExists && voice.nemo.modelExists);
  let localai = null;
  let ollamaChat = null;
  let pythonEngine = null;
  try {
    const r = await api('GET', '/engine/list');
    if (r.ok) {
      pythonEngine = (r.json.engines || []).find((e) => e.id === 'python') || null;
      localai = (r.json.engines || []).find((e) => e.id === 'localai') || null;
      ollamaChat = (r.json.engines || []).find((e) => e.id === 'ollama') || null;
    }
  } catch { /* sin dato */ }

  el.replaceChildren(
    h('div', { class: 'settings-section-title', text: 'Motor instalado' }),
    engineRow(`llama.cpp${eng && eng.version ? ` (node-llama-cpp ${eng.version})` : ''}`, 'Incluido en la app para modelos GGUF.', h('span', { class: 'mp-badge', text: '✓ Instalado' })),
    h('div', { class: 'settings-section-title', text: 'Motores no instalados' }),
    engineRow(`LocalAI${localai && localai.version ? ` ${localai.version}` : ''}`, 'Motor alternativo para modelos GGUF.',
      h('span', { class: localai && localai.usable ? 'mp-badge' : 'settings-hint', text: localai ? (localai.usable ? '✓ Instalado y verificado' : (localai.installed ? localai.note : 'No instalado')) : '—' })),
    localai && _isAdmin ? localAiInstallBlock(localai) : null,
    localai && _isAdmin ? localAiBlock(localai) : null,
    engineRow(`Python${pythonEngine && pythonEngine.version ? ` ${pythonEngine.version}` : ''}`, 'Analiza imágenes con Qwen3-VL 2B sin Ollama (función Imagen). Usa el Python instalado en el equipo.',
      h('span', { class: pythonEngine && pythonEngine.usable ? 'mp-badge' : 'settings-hint', text: pythonEngine ? (pythonEngine.usable ? '✓ Instalado' : pythonEngine.note) : '—' })),
    pythonEngine && _isAdmin ? pythonInstallBlock(pythonEngine) : null,
    h('div', { class: 'settings-section-title', text: 'Configuración manual (expertos)' }),
    engineRow(`Ollama${ollamaChat && ollamaChat.version ? ` ${ollamaChat.version}` : ''}`, 'Motor de chat y de análisis de imágenes (Visión). Instalador propio.',
      h('span', { class: ollama && ollama.ollamaInstalled ? 'mp-badge' : 'settings-hint', text: ollamaChat ? ollamaChat.note : (ollama ? (ollama.ollamaInstalled ? '✓ Detectado' : 'No detectado') : '—') })),
    ollamaChat && ollamaChat.usable ? h('div', { class: 'mp-warning', text: `Para chatear con Ollama, Tempest registra una copia del archivo GGUF en el almacén de Ollama${ollamaChat.url ? ` (${ollamaChat.url})` : ''}; ocupa el mismo espacio en disco otra vez.` }) : null,
    engineRow('NVIDIA NeMo Speech (voz)', 'Motor alternativo de transcripción. Experimental.',
      h('span', { class: nemoInstalled ? 'mp-badge' : 'settings-hint', text: voice ? (nemoInstalled ? '✓ Instalado' : 'No instalado') : '—' })),
    voice && _isAdmin ? transcriptionProviderBlock(voice) : null
  );
}

function pythonInstallBlock(engine) {
  const box = h('div', { class: 'mp-voice', id: 'mpPythonInstall' });
  const gb = (bytes) => `${(bytes / 1073741824).toFixed(1).replace('.', ',')} GB`;
  const steps = { detect: 'Buscando Python', venv: 'Creando el entorno', packages: 'Descargando paquetes', torch: 'Descargando PyTorch (CUDA)', verify: 'Comprobando la instalación', model: 'Descargando el modelo Qwen3-VL 2B' };
  const paint = ({ info, state }) => {
    const busy = state.status === 'working';
    const children = [];
    if (busy) {
      children.push(
        h('div', { class: 'settings-hint', text: `${steps[state.step] || 'Instalando'}: ${gb(state.downloadedBytes)} de unos ${gb(state.totalBytes)}` }),
        h('button', { class: 'btn-secondary', type: 'button', id: 'mpPythonCancel', text: 'Cancelar', onClick: () => api('DELETE', '/engine/python/install') }));
    } else {
      if (state.status === 'error') children.push(h('div', { class: 'mp-warning mp-error', text: state.error }));
      if (state.status === 'cancelled') children.push(h('div', { class: 'settings-hint', text: 'Instalación cancelada. Al reintentar, el modelo continúa donde se quedó.' }));
      if (!info.python) children.push(h('div', { class: 'mp-warning', text: 'No se encontró Python 3.12 a 3.14 de 64 bits en el equipo. Instálalo desde python.org y vuelve a abrir esta pestaña.' }));
      if (info.installed || info.modelReady) {
        children.push(h('button', { class: 'btn-secondary mp-danger', type: 'button', id: 'mpPythonRemove', text: 'Quitar Python', onClick: () => remove() }));
      }
      if (!info.ready && info.python) {
        children.push(h('button', { class: 'btn-secondary mp-primary', type: 'button', id: 'mpPythonDownload', text: `Descargar e instalar (unos ${gb(info.downloadBytes)})`, onClick: () => install(info) }));
      }
    }
    box.replaceChildren(...children);
    return busy;
  };
  const refresh = async (wasBusy) => {
    if (wasBusy && !box.isConnected) return;
    const r = await api('GET', '/engine/python/install');
    if (!r.ok) return;
    if (paint(r.json)) setTimeout(() => refresh(true), 1000);
    else if (wasBusy && r.json.state.status === 'done') await renderEngines();
  };
  const install = async (info) => {
    const accepted = await askConfirm({
      title: 'Instalar el motor Python',
      message: `Se descargarán unos ${gb(info.downloadBytes)} en el equipo donde corre Tempest: PyTorch con CUDA (download.pytorch.org), paquetes de PyPI y el modelo ${info.model} (huggingface.co, licencia ${info.license.name}). Se crea un entorno aparte con Python ${info.python.version}; ocupa cerca de 10 GB en disco.`,
      confirmText: 'Descargar e instalar'
    });
    if (!accepted) return;
    await api('POST', '/engine/python/install', { confirm: true });
    await refresh(true);
  };
  const remove = async () => {
    const accepted = await askConfirm({ title: 'Quitar el motor Python', message: 'Se borrarán el entorno de Python y el modelo descargados. Para volver a usarlo habrá que descargarlos otra vez. El Python del sistema no se toca.', confirmText: 'Quitar', danger: true });
    if (!accepted) return;
    const r = await api('DELETE', '/engine/python');
    if (!r.ok) { box.append(h('div', { class: 'mp-warning mp-error', text: r.json.error || 'No se pudo quitar Python' })); return; }
    await renderEngines();
  };
  refresh(false);
  return box;
}

function localAiInstallBlock(localai) {
  const box = h('div', { class: 'mp-voice', id: 'mpLocalAiInstall' });
  const mb = (bytes) => `${Math.round(bytes / 1048576)} MB`;
  const paint = ({ info, state }) => {
    const busy = ['downloading', 'verifying', 'installing'].includes(state.status);
    const label = state.status === 'verifying' ? 'Comprobando' : state.status === 'installing' ? 'Instalando' : 'Descargando';
    const children = [];
    if (busy) {
      children.push(
        h('div', { class: 'settings-hint', text: `${label} ${state.part || ''}: ${mb(state.downloadedBytes)} de ${mb(state.totalBytes)}` }),
        h('button', { class: 'btn-secondary', type: 'button', id: 'mpLocalAiCancel', text: 'Cancelar', onClick: () => api('DELETE', '/engine/localai/install') }));
    } else {
      if (state.status === 'error') children.push(h('div', { class: 'mp-warning mp-error', text: state.error }));
      if (state.status === 'cancelled') children.push(h('div', { class: 'settings-hint', text: 'Descarga cancelada. Al reintentar continúa donde se quedó.' }));
      if (info.installed) {
        children.push(h('button', { class: 'btn-secondary mp-danger', type: 'button', id: 'mpLocalAiRemove', text: 'Quitar LocalAI', onClick: () => remove() }));
      } else if (!localai.usable) {
        children.push(h('button', { class: 'btn-secondary mp-primary', type: 'button', id: 'mpLocalAiDownload', text: `Descargar e instalar (${mb(info.downloadBytes)})`, onClick: () => install(info) }));
      }
    }
    box.replaceChildren(...children);
    return busy;
  };
  const refresh = async (wasBusy) => {
    if (wasBusy && !box.isConnected) return;
    const r = await api('GET', '/engine/localai/install');
    if (!r.ok) return;
    if (paint(r.json)) setTimeout(() => refresh(true), 1000);
    else if (wasBusy && r.json.state.status === 'done') await renderEngines();
  };
  const install = async (info) => {
    const accepted = await askConfirm({
      title: `Descargar LocalAI ${info.version}`,
      message: `Se descargarán ${mb(info.downloadBytes)} en el equipo donde corre Tempest (ocupan unos 420 MB). Es el ejecutable oficial de LocalAI, sin firma digital; Tempest comprueba su huella sha256 antes de usarlo. Licencia ${info.license.name}: ${info.license.url}`,
      confirmText: 'Descargar e instalar'
    });
    if (!accepted) return;
    await api('POST', '/engine/localai/install', { confirm: true });
    await refresh(true);
  };
  const remove = async () => {
    const accepted = await askConfirm({ title: 'Quitar LocalAI', message: 'Se borrarán el programa y su motor descargados. Para volver a usarlo habrá que descargarlo otra vez. Tus modelos no se tocan.', confirmText: 'Quitar', danger: true });
    if (!accepted) return;
    const r = await api('DELETE', '/engine/localai');
    if (!r.ok) { box.append(h('div', { class: 'mp-warning mp-error', text: r.json.error || 'No se pudo quitar LocalAI' })); return; }
    await renderEngines();
  };
  refresh(false);
  return box;
}

function localAiBlock(localai) {
  const exe = h('input', { type: 'text', class: 'settings-input mp-voice-input', id: 'mpLocalAiExe', placeholder: 'C:\\ruta\\local-ai.exe', value: localai.exePath || '' });
  const port = h('input', { type: 'number', class: 'settings-input mp-voice-input', id: 'mpLocalAiPort', min: 1024, max: 65535, value: localai.port || 8081 });
  const msg = h('div', { class: 'mp-warning hidden', id: 'mpLocalAiMsg' });
  const save = h('button', { class: 'btn-secondary mp-primary', type: 'button', text: 'Guardar y verificar' });
  save.addEventListener('click', async () => {
    save.disabled = true;
    const body = { port: Number(port.value) };
    if (exe.value.trim()) body.exePath = exe.value.trim();
    try {
      const r = await api('PUT', '/engine/localai', body);
      if (r.ok) {
        await renderEngines();
        return;
      }
      msg.textContent = r.json.error || 'No se pudo guardar la configuración de LocalAI';
      msg.className = 'mp-warning mp-error';
    } catch {
      msg.textContent = 'No se pudo conectar con el servidor';
      msg.className = 'mp-warning mp-error';
    }
    save.disabled = false;
  });
  return h('div', { class: 'mp-voice' },
    h('label', { class: 'settings-hint', for: 'mpLocalAiExe', text: 'Ruta de LocalAI (.exe). Debe haber un archivo de checksums junto al ejecutable' }), exe,
    h('label', { class: 'settings-hint', for: 'mpLocalAiPort', text: 'Puerto local' }), port,
    msg,
    h('div', { class: 'mp-editor-actions' }, save)
  );
}

function transcriptionProviderBlock(voice) {
  const select = h('select', { class: 'settings-input mp-voice-input', id: 'mpVoiceProvider' },
    ...voice.providers.map((p) => h('option', { value: p.id, text: p.label, selected: p.id === voice.provider })));
  const exe = h('input', { type: 'text', class: 'settings-input mp-voice-input', id: 'mpVoiceExe', placeholder: 'C:\\ruta\\nemo-speech.exe', value: voice.nemo.exePath || '' });
  const model = h('input', { type: 'text', class: 'settings-input mp-voice-input', id: 'mpVoiceModel', placeholder: 'C:\\ruta\\modelo-asr.gguf', value: voice.nemo.modelPath || '' });
  const msg = h('div', { class: 'mp-warning hidden', id: 'mpVoiceMsg' });
  const show = (text, ok) => {
    msg.textContent = text;
    msg.className = `mp-warning ${ok ? 'mp-ok' : 'mp-error'}`;
  };
  const save = h('button', { class: 'btn-secondary mp-primary', type: 'button', text: 'Guardar' });
  save.addEventListener('click', async () => {
    save.disabled = true;
    const body = { provider: select.value };
    if (exe.value.trim()) body.nemoSpeechExePath = exe.value.trim();
    if (model.value.trim()) body.nemoSpeechModelPath = model.value.trim();
    try {
      const r = await api('PUT', '/transcription/provider', body);
      if (r.ok) show('Proveedor de transcripción guardado.', true);
      else show(r.json.error || 'No se pudo guardar el proveedor de transcripción', false);
    } catch {
      show('No se pudo conectar con el servidor', false);
    }
    save.disabled = false;
  });
  return h('div', { class: 'mp-voice' },
    h('div', { class: 'settings-section-title', text: 'Proveedor de transcripción' }),
    h('div', { class: 'mp-warning', text: 'NVIDIA NeMo Speech es experimental y no se ha verificado con el binario real. Whisper sigue siendo el proveedor recomendado.' }),
    h('label', { class: 'settings-hint', for: 'mpVoiceProvider', text: 'Proveedor' }), select,
    h('label', { class: 'settings-hint', for: 'mpVoiceExe', text: 'Ruta de nemo-speech (.exe)' }), exe,
    h('label', { class: 'settings-hint', for: 'mpVoiceModel', text: 'Ruta del modelo ASR (.gguf)' }), model,
    msg,
    h('div', { class: 'mp-editor-actions' }, save)
  );
}

// ── Subpestañas y arranque ─────────────────────────────────────────────────

function showSubtab(name) {
  if (!_isAdmin && (name === 'descargados' || name === 'motores')) name = 'perfiles';
  _subtab = name;
  document.querySelectorAll('.settings-subtab').forEach((b) => b.classList.toggle('active', b.dataset.subtab === name));
  document.querySelectorAll('[data-subpanel]').forEach((p) => p.classList.toggle('hidden', p.dataset.subpanel !== name));
  _onDownloadsVisible(_panelVisible && name === 'descargados');
  if (!_panelVisible) return;
  if (name === 'perfiles') {
    _lastSignature = null;
    if (_view === 'edit') loadLibrary(true).then(renderEditor, renderEditor);
    else loadAndRenderList();
  }
  if (name === 'motores') renderEngines();
  if (name === 'descargados') {
    renderModelsFolder({ isAdmin: _isAdmin });
    renderModelLibrary({ isAdmin: _isAdmin });
  }
}

export function setModelsPanelVisible(visible) {
  _panelVisible = visible;
  if (visible) showSubtab(_subtab);
  else _onDownloadsVisible(false);
}

export function initModelProfiles({ isAdmin, onDownloadsVisible }) {
  _isAdmin = isAdmin;
  _onDownloadsVisible = onDownloadsVisible || (() => {});
  const motores = document.getElementById('settingsSubtabMotores');
  if (motores && isAdmin) motores.classList.remove('hidden');
  const modelos = document.getElementById('settingsSubtabModelos');
  if (modelos && isAdmin) modelos.classList.remove('hidden');
  document.querySelectorAll('.settings-subtab').forEach((btn) => {
    btn.addEventListener('click', () => showSubtab(btn.dataset.subtab));
  });
  onEngineStatus(onStatus);
}
