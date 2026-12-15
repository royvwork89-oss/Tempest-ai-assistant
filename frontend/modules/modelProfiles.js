import { BASE_URL } from '../config.js';
import { fetchWithAuth } from './login.js';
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
const FN_LABELS = { general: 'General', code: 'Código', vision: 'Visión' };

let _isAdmin = false;
let _onDownloadsVisible = () => {};
let _panelVisible = false;
let _subtab = 'perfiles';
let _view = 'list';
let _list = null;
let _options = [];
let _engines = [];
let _draft = null;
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
  if (!ok || !json.ok) {
    root().replaceChildren(h('p', { class: 'settings-hint', text: 'No se pudo cargar la lista de perfiles.' }));
    return;
  }
  _list = json;
  renderList();
}

function renderList() {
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
    const det = _list.detected;
    const machine = det
      ? `${det.gpuName || 'Sin GPU'}${det.vramTotalBytes ? ` · ${gib(det.vramTotalBytes)}` : ''}`
      : 'Equipo sin detectar todavía';
    children.push(h('div', { class: 'mp-detected' },
      h('div', { class: 'settings-label', text: 'Equipo detectado' }),
      h('div', { text: machine }),
      h('p', { class: 'settings-hint', text: 'Tempest elige el perfil según tu equipo. Cambia a modo Avanzado para crear o editar perfiles.' })
    ));
  }

  if (canEdit) {
    children.push(h('button', { class: 'btn-secondary mp-add', text: '+ Agregar perfil de modelo', onClick: () => openEditor(null) }));
  }
  if (!_isAdmin) {
    children.push(h('p', { class: 'settings-hint', text: 'Solo un administrador puede cambiar el perfil activo.' }));
  }

  const list = h('div', { class: 'mp-list' });
  for (const p of _list.profiles) {
    const pending = status && status.pendingProfileId === p.id;
    const row = h('div', { class: `mp-row${p.active ? ' active' : ''}${_isAdmin && !p.active && !busy ? ' clickable' : ''}`, dataset: { id: p.id } },
      h('div', { class: 'mp-row-main', onClick: () => { if (_isAdmin && !p.active && !busy) activate(p.id); } },
        h('span', { class: 'mp-row-name', text: p.name }),
        p.origin === 'auto' ? h('span', { class: 'mp-tag', text: 'Automático' }) : null,
        p.active ? h('span', { class: 'mp-badge', text: 'Activo' }) : null,
        pending ? h('span', { class: 'mp-badge mp-badge-loading', text: 'Cargando…' }) : null
      ),
      canEdit ? h('button', { class: 'btn-secondary mp-edit', text: p.origin === 'auto' ? 'Ver' : 'Editar', onClick: () => openEditor(p.id) }) : null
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

async function openEditor(id) {
  if (!_options.length) {
    const opt = await api('GET', '/model-profiles/options');
    _options = opt.json.models || [];
  }
  const engineList = await api('GET', '/engine/list');
  _engines = engineList.ok ? (engineList.json.engines || []) : [];
  if (id) {
    const { ok, json } = await api('GET', `/model-profiles/${encodeURIComponent(id)}`);
    if (!ok) { _notice = json.error || 'No se pudo abrir el perfil'; return loadAndRenderList(); }
    const p = json.profile;
    _draft = {
      id: p.id, origin: p.origin, name: p.name, active: json.active,
      general: structuredClone(p.functions.general),
      code: p.functions.code ? structuredClone(p.functions.code) : null,
      vision: p.functions.vision ? structuredClone(p.functions.vision) : null,
      info: {}
    };
  } else {
    _draft = { id: null, origin: 'user', name: '', active: false, general: emptyFunction(), code: null, vision: null, info: {} };
  }
  _view = 'edit';
  _lastEstimate = null;
  renderEditor();
  for (const key of ['general', 'code']) if (_draft[key] && _draft[key].model.modelId) loadInfo(key, false);
  scheduleEstimate();
}

async function loadInfo(fnKey, applySuggested) {
  const fn = _draft[fnKey];
  if (!fn || !fn.model.modelId) return;
  const { ok, json } = await api('POST', '/model-files/inspect', { modelId: fn.model.modelId });
  if (!ok || !json.info) { _draft.info[fnKey] = null; refreshFunctionInfo(fnKey); return; }
  _draft.info[fnKey] = json.info;
  if (applySuggested) {
    const s = json.info.suggested;
    const suggestions = { gpuLayers: s.gpuLayers, contextSize: s.contextSize, temperature: 0.3, repeatPenalty: 1.18 };
    for (const def of PARAMS) {
      const current = fn.params[def.key];
      const origin = def.key === 'contextSize' ? (s.contextOrigin || 'suggested') : 'suggested';
      if (current && current.origin === 'edited') current.suggested = suggestions[def.key];
      else fn.params[def.key] = { value: suggestions[def.key], origin, suggested: suggestions[def.key] };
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
  el.textContent = info
    ? `Leído del GGUF: ${info.totalLayers} capas · entrenado con ${info.trainContextSize || '?'} tokens${info.hasChatTemplate ? '' : ' · sin plantilla de chat'}`
    : '';
}

function readOnly() { return _draft && _draft.origin === 'auto'; }

function modelSelect(fnKey) {
  const fn = _draft[fnKey];
  const current = fn.model.modelId;
  const known = _options.some((o) => o.modelId === current);
  const select = h('select', { class: 'settings-select', disabled: readOnly() },
    h('option', { value: '', text: '— elige un modelo —', selected: !current }),
    !known && current ? h('option', { value: current, text: `${current} (fuera de la lista)`, selected: true }) : null,
    _options.map((o) => h('option', { value: o.modelId, selected: o.modelId === current, text: `${o.label}${o.exists ? '' : ' (sin descargar)'}` }))
  );
  select.addEventListener('change', () => {
    fn.model = { modelId: select.value || null, path: null };
    _draft.info[fnKey] = null;
    if (select.value) loadInfo(fnKey, true);
    else { renderEditor(); scheduleEstimate(); }
  });
  return select;
}

function engineLabel(id) {
  const found = _engines.find((e) => e.id === id);
  return found ? found.label : id;
}

function engineSelect(fnKey) {
  const fn = _draft[fnKey];
  const followsGeneral = fnKey === 'code';
  const usable = _engines.filter((e) => e.usable);
  const hasCurrent = usable.some((e) => e.id === fn.engine);
  const select = h('select', { class: 'settings-select', disabled: readOnly() || followsGeneral },
    usable.map((e) => h('option', { value: e.id, selected: e.id === fn.engine, text: e.label })),
    !hasCurrent ? h('option', { value: fn.engine, selected: true, text: `${engineLabel(fn.engine)} (no disponible)` }) : null
  );
  select.addEventListener('change', () => {
    fn.engine = select.value;
    if (fnKey === 'general' && _draft.code) _draft.code.engine = select.value;
    renderEditor();
    scheduleEstimate();
  });
  return select;
}

function paramRow(fnKey, def) {
  const fn = _draft[fnKey];
  const p = fn.params[def.key];
  const input = h('input', {
    type: 'number', class: 'mp-number', min: def.min, max: def.max, step: def.step,
    value: p ? p.value : '', disabled: readOnly() || !fn.model.modelId, placeholder: p ? '' : '—'
  });
  input.addEventListener('input', () => {
    const value = Number(input.value);
    if (!Number.isFinite(value)) return;
    const current = fn.params[def.key] || { suggested: value };
    fn.params[def.key] = { value, origin: value === current.suggested ? 'suggested' : 'edited', suggested: current.suggested };
    const tag = document.getElementById(`mpOrigin-${fnKey}-${def.key}`);
    if (tag) tag.textContent = ORIGIN_LABELS[fn.params[def.key].origin];
    scheduleEstimate();
  });
  return h('div', { class: 'mp-param' },
    h('label', { text: def.label }),
    input,
    h('span', { id: `mpOrigin-${fnKey}-${def.key}`, class: 'mp-origin', text: p ? ORIGIN_LABELS[p.origin] : '' }),
    p && p.origin === 'edited' && !readOnly()
      ? h('a', { href: '#', class: 'mp-reset', text: 'volver al sugerido', onClick: (e) => {
          e.preventDefault();
          fn.params[def.key] = { value: p.suggested, origin: 'suggested', suggested: p.suggested };
          renderEditor();
          scheduleEstimate();
        } })
      : null
  );
}

function functionSection(fnKey) {
  const fn = _draft[fnKey];
  return h('div', { class: 'mp-function' },
    h('div', { class: 'mp-function-title', text: FN_LABELS[fnKey] }),
    h('div', { class: 'settings-row' },
      h('span', { class: 'settings-label', text: 'Motor' }),
      engineSelect(fnKey)
    ),
    fnKey === 'code' ? h('div', { class: 'settings-hint', text: 'Solo hay un motor de chat cargado a la vez: Código usa el mismo que General.' }) : null,
    h('div', { class: 'settings-row' }, h('span', { class: 'settings-label', text: 'Modelo' }), modelSelect(fnKey)),
    h('div', { id: `mpInfo-${fnKey}`, class: 'settings-hint mp-info' }),
    PARAMS.map((def) => paramRow(fnKey, def))
  );
}

function renderEditor() {
  const container = root();
  if (!container || !_draft) return;
  const isNew = !_draft.id;
  const nameInput = h('input', { type: 'text', class: 'settings-input mp-name', value: _draft.name, maxLength: 60, placeholder: 'Nombre del perfil', disabled: readOnly() });
  nameInput.addEventListener('input', () => { _draft.name = nameInput.value; });

  const codeToggle = h('input', { type: 'checkbox', checked: Boolean(_draft.code), disabled: readOnly() });
  codeToggle.addEventListener('change', () => {
    _draft.code = codeToggle.checked ? { ...emptyFunction(), engine: _draft.general.engine } : null;
    renderEditor();
    scheduleEstimate();
  });

  const children = [
    h('button', { class: 'btn-secondary mp-back', text: '← Volver a la lista', onClick: closeEditor }),
    h('div', { class: 'settings-section-title', text: isNew ? 'Nuevo perfil de modelo' : (readOnly() ? `Perfil automático: ${_draft.name}` : 'Editar perfil') }),
    readOnly()
      ? h('p', { class: 'settings-hint', text: 'Los modelos de un perfil automático los elige Tempest según tu equipo; hoy no se pueden cambiar aquí. Crea un perfil propio para elegirlos tú.' })
      : h('p', { class: 'settings-hint', text: 'Los modelos y la selección por función se aplican al activar el perfil. Los valores de capas, contexto y temperatura se guardan, pero por ahora Tempest sigue calculándolos por modelo.' }),
    h('div', { class: 'settings-row' }, h('span', { class: 'settings-label', text: 'Nombre' }), nameInput),
    functionSection('general'),
    h('label', { class: 'mp-checkrow' }, codeToggle, ' Usar un modelo distinto para código'),
    _draft.code ? functionSection('code') : null,
    _draft.vision
      ? h('div', { class: 'mp-function' },
          h('div', { class: 'mp-function-title', text: 'Visión' }),
          h('p', { class: 'settings-hint', text: `Se ejecuta con Ollama (modelo ${_draft.vision.model.modelId || 'configurado en Modelos descargados'}). Esta función no se edita aquí.` }))
      : null,
    h('div', { id: 'mpEstimate', class: 'mp-estimate' }),
    h('div', { id: 'mpEditorError', class: 'mp-warning mp-error hidden' }),
    h('div', { class: 'mp-editor-actions' },
      h('button', { class: 'btn-secondary', text: readOnly() ? 'Cerrar' : 'Cancelar', onClick: closeEditor }),
      readOnly() ? null : h('button', { class: 'btn-secondary mp-primary', text: 'Guardar', onClick: saveDraft })
    )
  ];

  if (!isNew && _draft.origin === 'user') {
    children.push(h('div', { class: 'mp-delete-zone' },
      _draft.active
        ? h('p', { class: 'settings-hint', text: 'No se puede eliminar el perfil activo. Activa otro perfil primero.' })
        : h('button', { class: 'btn-secondary mp-danger', text: 'Eliminar perfil', onClick: deleteDraft }),
      h('p', { class: 'settings-hint', text: 'Eliminar un perfil no borra los archivos de los modelos.' })
    ));
  }

  container.replaceChildren(...children.filter(Boolean));
  for (const key of ['general', 'code']) refreshFunctionInfo(key);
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
  for (const key of ['general', 'code']) {
    const fn = _draft[key];
    if (!fn) continue;
    fns[key] = { enabled: true, engine: fn.engine, model: fn.model, mmprojPath: fn.mmprojPath || null, params: fn.params };
  }
  return fns;
}

function scheduleEstimate() {
  clearTimeout(_estimateTimer);
  _estimateTimer = setTimeout(runEstimate, 400);
}

async function runEstimate() {
  if (!_draft || !_draft.general.model.modelId) { _lastEstimate = null; renderEstimate(null); return null; }
  const seq = ++_estimateSeq;
  const { ok, json } = await api('POST', '/model-profiles/estimate', { functions: draftFunctions() });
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
    el.append(h('p', { class: 'settings-hint', text: _draft && _draft.general.model.modelId ? 'Calculando uso de VRAM…' : 'Elige un modelo para estimar el uso de VRAM.' }));
    return;
  }
  el.append(h('div', { class: 'settings-label', text: 'Uso estimado de VRAM' }));
  for (const f of est.perFunction) {
    const pct = typeof f.ratio === 'number' ? ` · ${Math.round(f.ratio * 100)} % de la VRAM disponible` : '';
    el.append(h('div', { class: 'mp-estimate-row' },
      h('span', { class: `mp-level mp-level-${f.level}`, text: '●' }),
      h('span', { text: `${FN_LABELS[f.fn] || f.fn}: ${LEVEL_TEXT[f.level] || f.level}${pct}` }),
      f.reason ? h('span', { class: 'settings-hint mp-inline', text: f.reason }) : null
    ));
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
  const box = document.getElementById('mpEditorError');
  if (box) box.classList.add('hidden');
  if (!_draft.name.trim()) return showEditorError('Escribe un nombre para el perfil.');
  if (!_draft.general.model.modelId) return showEditorError('Elige el modelo de la función General.');
  if (_draft.code && !_draft.code.model.modelId) return showEditorError('Elige el modelo de Código o desactívalo.');

  const est = await runEstimate();
  if (est && (est.profileLevel === 'red' || est.profileLevel === 'yellow')) {
    const worst = est.perFunction.filter((f) => typeof f.ratio === 'number').sort((a, b) => b.ratio - a.ratio)[0];
    const accepted = await askConfirm({
      title: est.profileLevel === 'red' ? 'Probablemente no cabe en la VRAM' : 'Queda justo en la VRAM',
      message: `${FN_LABELS[worst.fn]} usaría cerca del ${Math.round(worst.ratio * 100)} % de la VRAM disponible. Puede fallar al cargar; si falla, Tempest vuelve al último perfil que funcionó. ¿Guardar de todos modos?`,
      confirmText: 'Guardar de todos modos',
      danger: est.profileLevel === 'red'
    });
    if (!accepted) return;
  }

  const functions = draftFunctions();
  if (_draft.vision) functions.vision = _draft.vision;
  const payload = { name: _draft.name.trim(), functions };
  const res = _draft.id
    ? await api('PUT', `/model-profiles/${encodeURIComponent(_draft.id)}`, payload)
    : await api('POST', '/model-profiles', payload);
  if (!res.ok) return showEditorError(res.json.error || 'No se pudo guardar el perfil', res.json.details);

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
  try {
    const r = await api('GET', '/engine/list');
    if (r.ok) localai = (r.json.engines || []).find((e) => e.id === 'localai') || null;
  } catch { /* sin dato */ }

  el.replaceChildren(
    h('div', { class: 'settings-section-title', text: 'Motor instalado' }),
    engineRow(`llama.cpp${eng && eng.version ? ` (node-llama-cpp ${eng.version})` : ''}`, 'Incluido en la app para modelos GGUF.', h('span', { class: 'mp-badge', text: '✓ Instalado' })),
    h('div', { class: 'settings-section-title', text: 'Motores no instalados' }),
    engineRow(`LocalAI${localai && localai.version ? ` ${localai.version}` : ''}`, 'Motor alternativo para modelos GGUF.',
      h('span', { class: localai && localai.usable ? 'mp-badge' : 'settings-hint', text: localai ? (localai.usable ? '✓ Instalado y verificado' : (localai.installed ? localai.note : 'No instalado')) : '—' })),
    localai ? h('div', { class: 'mp-warning', text: 'LocalAI descarga sus backends bajo demanda (pueden ser cientos de MB); desactívalo si usas datos móviles.' }) : null,
    localai && _isAdmin ? localAiBlock(localai) : null,
    engineRow('Python', 'Para modelos que solo existen en Python.', h('span', { class: 'settings-hint', text: 'Próximamente' })),
    h('div', { class: 'settings-section-title', text: 'Configuración manual (expertos)' }),
    engineRow('Ollama', 'Ejecuta el análisis de imágenes (Visión). Instalador propio.',
      h('span', { class: ollama && ollama.ollamaInstalled ? 'mp-badge' : 'settings-hint', text: ollama ? (ollama.ollamaInstalled ? '✓ Detectado' : 'No detectado') : '—' })),
    engineRow('NVIDIA NeMo Speech (voz)', 'Motor alternativo de transcripción. Experimental.',
      h('span', { class: nemoInstalled ? 'mp-badge' : 'settings-hint', text: voice ? (nemoInstalled ? '✓ Instalado' : 'No instalado') : '—' })),
    voice && _isAdmin ? transcriptionProviderBlock(voice) : null
  );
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
  _subtab = name;
  document.querySelectorAll('.settings-subtab').forEach((b) => b.classList.toggle('active', b.dataset.subtab === name));
  document.querySelectorAll('[data-subpanel]').forEach((p) => p.classList.toggle('hidden', p.dataset.subpanel !== name));
  _onDownloadsVisible(_panelVisible && name === 'descargados');
  if (!_panelVisible) return;
  if (name === 'perfiles') { _lastSignature = null; _view === 'edit' ? renderEditor() : loadAndRenderList(); }
  if (name === 'motores') renderEngines();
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
  document.querySelectorAll('.settings-subtab').forEach((btn) => {
    btn.addEventListener('click', () => showSubtab(btn.dataset.subtab));
  });
  onEngineStatus(onStatus);
}
