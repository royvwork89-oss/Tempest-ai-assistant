const gb = (bytes) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let _busy = false;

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

async function _download(api, modelId, show) {
  const started = await api('POST', `/models/${encodeURIComponent(modelId)}/download`);
  if (!started.ok) throw new Error(started.json.error || 'No se pudo iniciar la descarga');
  for (;;) {
    const { json } = await api('GET', `/models/${encodeURIComponent(modelId)}/download/status`);
    const state = json.state;
    if (state?.status === 'done') return;
    if (state?.status === 'error') throw new Error(state.error || 'La descarga falló');
    const percent = state?.totalBytes ? ` ${Math.round((state.downloadedBytes / state.totalBytes) * 100)} %` : '';
    show(`Descargando ${modelId}…${percent}`);
    await wait(1000);
  }
}

async function _choose(card, data, deps, show) {
  if (_busy) return;
  const notEnough = data.vramTotalBytes && card.minVramBytes > data.vramTotalBytes;
  if (notEnough) {
    const accepted = await deps.confirm({
      title: `${card.name} pide más VRAM`,
      message: `${card.name} está pensado para ${card.minVramGb} GB y tu equipo tiene ${gb(data.vramTotalBytes)}. Puede ir lento o no cargar. ¿Usarlo de todos modos?`,
      confirmText: 'Usar de todos modos',
      danger: true
    });
    if (!accepted) return;
  }
  _busy = true;
  try {
    if (!card.model.exists) await _download(deps.api, card.model.modelId, show);
    await deps.activate(card.id);
  } catch (err) {
    show(err.message, true);
  } finally {
    _busy = false;
  }
}

function _card(card, data, deps, show) {
  const box = _el('div', `mp-card${card.active && !deps.locked ? ' active' : ''}`);
  const title = _el('div', 'mp-card-title');
  title.append(_el('span', 'mp-row-name', card.name));
  if (card.recommended) title.append(_el('span', 'mp-tag mp-tag-recommended', 'Recomendado'));
  if (card.active && !deps.locked) title.append(_el('span', 'mp-badge', 'Activo'));

  const size = card.model.sizeBytes ? ` · ${gb(card.model.sizeBytes)}` : '';
  const short = data.vramTotalBytes && card.minVramBytes > data.vramTotalBytes;
  box.append(
    title,
    _el('div', short ? 'mp-library-missing' : 'settings-hint', `Para ${card.minVramGb} GB de VRAM`),
    _el('div', 'settings-hint', `${card.model.label}${size}${card.model.exists ? '' : ' · sin descargar'}`)
  );

  if (deps.isAdmin) {
    const actions = _el('div', 'mp-editor-actions');
    if (!card.active || deps.locked) {
      const text = card.model.exists ? 'Usar' : `Descargar y usar${size ? ` (${gb(card.model.sizeBytes)})` : ''}`;
      actions.append(_button(text, () => _choose(card, data, deps, show), card.recommended));
    }
    actions.append(_button('Personalizar', () => deps.customize(card.id)));
    box.append(actions);
  } else if (card.model.exists && (!card.active || deps.locked)) {
    const actions = _el('div', 'mp-editor-actions');
    actions.append(_button('Usar', () => deps.activate(card.id), card.recommended));
    box.append(actions);
  }
  return box;
}

export async function buildRecommendedCards(deps) {
  const wrapper = _el('div', 'mp-detected');
  const { ok, json } = await deps.api('GET', '/model-profiles/recommended');
  if (!ok || !json.ok) {
    wrapper.append(_el('p', 'settings-hint', 'No se pudieron cargar los perfiles recomendados.'));
    return wrapper;
  }
  const status = _el('div', 'mp-warning hidden');
  const show = (text, isError = false) => {
    status.textContent = text;
    status.className = `mp-warning ${isError ? 'mp-error' : 'mp-ok'}`;
  };

  const header = _el('div', 'mp-card-title');
  header.append(_el('span', 'settings-label', `${json.gpuName || 'Sin GPU detectada'}${json.vramTotalBytes ? ` · ${gb(json.vramTotalBytes)}` : ''}`));
  if (deps.isAdmin) {
    header.append(_button('Volver a detectar', async () => {
      const result = await deps.api('POST', '/model-profiles/detect');
      if (!result.ok) return show(result.json.error || 'No se pudo detectar el equipo', true);
      await deps.reload();
    }));
  }
  const cards = _el('div', 'mp-cards');
  cards.append(...json.cards.map((card) => _card(card, json, deps, show)));
  wrapper.append(header, cards, status);
  return wrapper;
}
