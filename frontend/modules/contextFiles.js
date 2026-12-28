import { BASE_URL } from '../config.js';
import {
  listContextItems,
  uploadContextFiles,
  updateContextItem,
  deleteContextItem
} from '../api.js';
import { getToken } from './login.js';

let embeddingsPollTimer = null;

function authH(extra = {}) {
  const token = getToken();
  const headers = { ...extra };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return headers;
}

function failedText(res) {
  if (!res?.failed?.length) return '';
  return ` · No se pudo leer: ${res.failed.map((f) => `${f.name} (${f.error})`).join('; ')}`;
}

export async function openContextFilesModal(projectId) {
  const modal        = document.getElementById('contextFilesModal');
  const projectName  = document.getElementById('contextFilesProjectName');
  let list           = document.getElementById('contextFilesList');
  // cloneNode+replaceWith — evita listeners drag&drop acumulados entre aperturas
  const freshList = list.cloneNode(false);
  list.replaceWith(freshList);
  list = freshList;
  const uploadBtn    = document.getElementById('contextUploadBtn');
  const fileInput    = document.getElementById('contextFileInput');
  const uploadStatus = document.getElementById('contextUploadStatus');
  const closeBtn     = document.getElementById('closeContextFilesBtn');

  projectName.textContent = projectId;
  modal.classList.remove('hidden');

  // ── Carpeta del código. Como el modal reutiliza los mismos elementos del DOM
  // para todos los proyectos, el input se limpia antes de prellenarlo.
  const folderInput   = document.getElementById('contextProjectFolderInput');
  const folderBrowse  = document.getElementById('contextProjectFolderBrowse');
  const folderBtn     = document.getElementById('contextProjectFolderBtn');
  folderInput.value = '';

  const snapshotStatus     = document.getElementById('contextSnapshotStatus');
  const embeddingsStatus   = document.getElementById('contextEmbeddingsStatus');
  clearTimeout(embeddingsPollTimer);

  // Toggles — resetear siempre al abrir para evitar estado sucio de proyecto anterior
  let snapshotToggle = document.getElementById('contextSnapshotToggle');
  snapshotToggle.checked  = true;
  snapshotToggle.disabled = false;
  const newSnapToggle = snapshotToggle.cloneNode(false);
  snapshotToggle.replaceWith(newSnapToggle);
  snapshotToggle = newSnapToggle;

  async function getProjectSettings() {
    try {
      const res  = await fetch(`${BASE_URL}/project/${projectId}/settings`, { headers: authH() });
      const data = await res.json();
      return data.ok ? data.settings : null;
    } catch (_) { return null; }
  }

  snapshotToggle.addEventListener('change', async () => {
    await fetch(`${BASE_URL}/project/${projectId}/context/snapshot/toggle`, {
      method: 'POST',
      headers: authH({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ enabled: snapshotToggle.checked })
    });
    await refreshSnapshotStatus();
    await renderItems();
  });

  // ── Explorador de carpetas ─────────────────────────────────
  function attachFolderBrowser(inputEl, browseBtnEl, onPick) {
    if (!browseBtnEl) return;
    let browseDropdown = null;

    function removeBrowseDropdown() {
      if (browseDropdown) { browseDropdown.remove(); browseDropdown = null; }
    }

    async function showBrowse(browsePath) {
      removeBrowseDropdown();
      try {
        const res  = await fetch(`${BASE_URL}/fs/browse?path=${encodeURIComponent(browsePath)}`, { headers: authH() });
        const data = await res.json();
        if (!data.ok) return;

        browseDropdown = document.createElement('div');
        browseDropdown.className = 'fs-browse-dropdown';
        browseDropdown.style.cssText = 'position:absolute;background:var(--bg-secondary,#1e1e2e);border:1px solid var(--border,#333);border-radius:6px;max-height:220px;overflow-y:auto;z-index:9999;min-width:320px;';

        if (data.path) {
          const upItem = document.createElement('div');
          upItem.style.cssText = 'padding:6px 12px;cursor:pointer;font-size:0.85rem;color:var(--text-secondary,#888);border-bottom:1px solid var(--border,#333);';
          upItem.textContent = '↑ Subir';
          upItem.onmouseenter = () => upItem.style.background = 'var(--hover,#2a2a3e)';
          upItem.onmouseleave = () => upItem.style.background = '';
          upItem.onclick = async (e) => {
            e.stopPropagation();
            const parent = data.path.replace(/\\/g, '/').replace(/\/[^/]+\/?$/, '') || '';
            await showBrowse(parent);
          };
          browseDropdown.appendChild(upItem);

          const selectItem = document.createElement('div');
          selectItem.style.cssText = 'padding:6px 12px;cursor:pointer;font-size:0.85rem;color:var(--accent,#7c6af7);border-bottom:1px solid var(--border,#333);font-weight:600;';
          selectItem.textContent = '✓ Usar esta carpeta';
          selectItem.onmouseenter = () => selectItem.style.background = 'var(--hover,#2a2a3e)';
          selectItem.onmouseleave = () => selectItem.style.background = '';
          selectItem.onclick = (e) => {
            e.stopPropagation();
            inputEl.value = data.path.replace(/\\/g, '/');
            removeBrowseDropdown();
            onPick?.();
          };
          browseDropdown.appendChild(selectItem);
        }

        if (!data.entries.length) {
          const empty = document.createElement('div');
          empty.style.cssText = 'padding:6px 12px;font-size:0.85rem;color:var(--text-secondary,#888);';
          empty.textContent = 'Sin subcarpetas';
          browseDropdown.appendChild(empty);
        }

        data.entries.forEach(entry => {
          const item = document.createElement('div');
          item.style.cssText = 'padding:6px 12px;cursor:pointer;font-size:0.85rem;';
          const fullPath = data.path ? `${data.path}/${entry.name}` : entry.name;
          item.textContent = `📁 ${entry.name}`;
          item.onmouseenter = () => item.style.background = 'var(--hover,#2a2a3e)';
          item.onmouseleave = () => item.style.background = '';
          item.onclick = async (e) => {
            e.stopPropagation();
            inputEl.value = fullPath.replace(/\\/g, '/');
            await showBrowse(fullPath);
          };
          browseDropdown.appendChild(item);
        });

        inputEl.insertAdjacentElement('afterend', browseDropdown);
      } catch (_) {}
    }

    browseBtnEl.onclick = async (e) => {
      e.stopPropagation();

      // Electron: diálogo nativo de carpetas. Se manda el valor actual del
      // input como defaultPath — si no, el diálogo recuerda internamente la
      // última carpeta visitada de forma GLOBAL en todo el proceso (ver fix
      // en shell/main.js), no por proyecto.
      if (window.electronAPI?.selectFolder) {
        const folderPath = await window.electronAPI.selectFolder(inputEl.value.trim() || undefined);
        if (folderPath) {
          inputEl.value = folderPath.replace(/\\/g, '/');
          removeBrowseDropdown();
          onPick?.();
        }
        return;
      }

      // Navegador: fallback al dropdown via /fs/browse
      await showBrowse(inputEl.value.trim());
    };

    inputEl.oninput = async () => {
      const val = inputEl.value.trim();
      if (val.length >= 2) await showBrowse(val);
      else removeBrowseDropdown();
    };

    document.addEventListener('click', (e) => {
      if (browseDropdown && !browseDropdown.contains(e.target) && e.target !== browseBtnEl && e.target !== inputEl) {
        removeBrowseDropdown();
      }
    });
  }

  attachFolderBrowser(folderInput, folderBrowse);

  // ── Estado de los embeddings ──────────────────────────────
  function renderEmbeddingsStatus(emb) {
    if (!embeddingsStatus) return;
    clearTimeout(embeddingsPollTimer);
    if (!emb) {
      embeddingsStatus.textContent = 'Sin generar';
      embeddingsStatus.className   = 'snapshot-status snapshot-status--empty';
      return;
    }
    if (emb.state === 'generating') {
      embeddingsStatus.textContent = '⏳ Generando…';
      embeddingsStatus.className   = 'snapshot-status';
      embeddingsPollTimer = setTimeout(async () => {
        if (modal.classList.contains('hidden')) return;
        try {
          const res  = await fetch(`${BASE_URL}/project/${projectId}/context/snapshot/status`, { headers: authH() });
          const data = await res.json();
          renderEmbeddingsStatus(data.embeddings);
        } catch (_) {
          embeddingsStatus.textContent = 'No se pudo verificar los embeddings.';
          embeddingsStatus.className   = 'snapshot-status snapshot-status--empty';
        }
      }, 3000);
      return;
    }
    if (emb.state === 'ok') {
      const fmt = new Date(emb.updatedAt).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });
      embeddingsStatus.textContent = `✓ ${emb.chunks ?? 0} fragmentos · ${fmt}`;
      embeddingsStatus.className   = 'snapshot-status snapshot-status--ok';
      return;
    }
    if (emb.state === 'partial') {
      embeddingsStatus.textContent = `⚠ ${emb.message}`;
      embeddingsStatus.className   = 'snapshot-status snapshot-status--empty';
      return;
    }
    embeddingsStatus.textContent = `✗ ${emb.message || 'Error al generar los embeddings'}`;
    embeddingsStatus.className   = 'snapshot-status snapshot-status--error';
  }

  // ── Estado del snapshot ───────────────────────────────────
  async function refreshSnapshotStatus() {
    try {
      const res  = await fetch(`${BASE_URL}/project/${projectId}/context/snapshot/status`, { headers: authH() });
      const data = await res.json();
      renderEmbeddingsStatus(data.embeddings);

      if (data.hasSnapshot) {
        const d   = new Date(data.generatedAt);
        const fmt = d.toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' });

        // folderInput se limpió al abrir el modal (arriba), así que este
        // fallback solo aplica dentro de la MISMA apertura del modal —
        // nunca hereda el valor de un proyecto distinto.
        folderInput.value = folderInput.value || data.snapshotRoot || '';

        // Carpeta escaneada pero sin archivos de código — nada que activar/pausar.
        // Antes esto se confundía con "nunca se generó snapshot" y forzaba checked=true,
        // dejando el toggle trabado sin poder destildarlo (bug reportado).
        if (!data.totalFiles) {
          snapshotStatus.textContent = 'Sin archivos de código en esta carpeta.';
          snapshotStatus.className   = 'snapshot-status snapshot-status--empty';
          snapshotToggle.checked  = false;
          snapshotToggle.disabled = true;
          snapshotToggle.title    = 'Esta carpeta no tiene archivos de código para patch mode';
          return;
        }

        snapshotToggle.disabled = false;

        // Sincronizar toggle con estado real
        const index         = await fetch(`${BASE_URL}/project/${projectId}/context/items`, { headers: authH() }).then(r => r.json());
        const snapshotItems = (index.items || []).filter(i => i.source === 'snapshot');
        snapshotToggle.checked = snapshotItems.some(i => i.enabled);

        snapshotStatus.textContent = snapshotToggle.checked
          ? `✓ ${data.totalFiles} archivos · ${fmt}`
          : `⏸ Pausado · ${data.totalFiles} archivos · ${fmt}`;
        snapshotStatus.className = snapshotToggle.checked
          ? 'snapshot-status snapshot-status--ok'
          : 'snapshot-status snapshot-status--empty';
      } else {
        snapshotStatus.textContent = 'Sin snapshot — necesario para Patch Mode.';
        snapshotStatus.className   = 'snapshot-status snapshot-status--empty';
        if (snapshotToggle) snapshotToggle.checked = false;
      }
    } catch (_) {
      snapshotStatus.textContent = 'No se pudo verificar el snapshot.';
      snapshotStatus.className   = 'snapshot-status snapshot-status--empty';
    }
  }

  // ── Carpetas agregadas ────────────────────────────────────
  const addInput     = document.getElementById('contextFolderAddInput');
  const addBrowse    = document.getElementById('contextFolderAddBrowse');
  const folderList   = document.getElementById('contextFolderList');
  const folderStatus = document.getElementById('contextFolderStatus');
  let addBtn     = document.getElementById('contextFolderAddBtn');
  let refreshBtn = document.getElementById('contextFolderRefreshBtn');
  const freshAdd = addBtn.cloneNode(true);
  addBtn.replaceWith(freshAdd);
  addBtn = freshAdd;
  const freshRefresh = refreshBtn.cloneNode(true);
  refreshBtn.replaceWith(freshRefresh);
  refreshBtn = freshRefresh;
  const imagesSelect = document.getElementById('contextFolderImages');
  const imagesHint   = document.getElementById('contextFolderImagesHint');
  const IMAGE_HINTS  = {
    skip: 'No lee las imágenes. Es lo más rápido.',
    text: 'Lee las letras de las imágenes; no describe fotos.',
    full: 'Lee las letras y describe cada imagen. Es lo más lento.',
  };
  const showImagesHint = () => { imagesHint.textContent = IMAGE_HINTS[imagesSelect.value]; };
  imagesSelect.value = 'text';
  imagesSelect.onchange = showImagesHint;
  showImagesHint();
  addInput.value = '';
  setFolderStatus('');
  attachFolderBrowser(addInput, addBrowse, () => addBtn.click());
  const syncAddBtn = () => { addBtn.style.display = addInput.value.trim() ? '' : 'none'; };
  addInput.oninput = syncAddBtn;
  addInput.onkeydown = (e) => { if (e.key === 'Enter') addBtn.click(); };
  syncAddBtn();

  function setFolderStatus(text, kind = 'empty') {
    folderStatus.textContent = text;
    folderStatus.className   = `snapshot-status snapshot-status--${kind}`;
  }

  function renderFolders(folders) {
    folderList.innerHTML = '';
    if (folders.length === 0) {
      folderList.innerHTML = '<p class="context-empty">No hay carpetas agregadas. Elige una con 📁 o escribe su ruta.</p>';
    }
    refreshBtn.disabled  = folders.length === 0;
    for (const folder of folders) {
      const row = document.createElement('div');
      row.className = 'context-file-row';

      const info = document.createElement('div');
      info.className = 'context-file-info';
      const route = document.createElement('span');
      route.className   = 'context-file-name context-folder-path';
      route.textContent = folder.path;
      info.appendChild(route);

      const note = folder.status === 'error'
        ? `✗ ${folder.lastError || 'No se pudo leer'}`
        : folder.truncated ? '⚠ No se leyó completa: se alcanzó un límite' : '';
      if (note) {
        const small = document.createElement('span');
        small.className   = 'context-file-size';
        small.textContent = note;
        info.appendChild(small);
      }

      const del = document.createElement('button');
      del.className   = 'context-file-delete context-folder-delete';
      del.textContent = '✕';
      del.title       = 'Quitar del proyecto (tu carpeta no se toca)';
      del.onclick = () => removeFolder(folder.id);

      const mode = document.createElement('div');
      mode.className = 'context-folder-images';
      const label = document.createElement('label');
      label.textContent = 'Imágenes';
      const select = imagesSelect.cloneNode(true);
      select.removeAttribute('id');
      select.value = folder.images || 'full';
      select.title = IMAGE_HINTS[select.value];
      select.setAttribute('aria-label', `Imágenes de la carpeta ${folder.path}`);
      select.onchange = () => scanFolders({ id: folder.id, images: select.value });
      const count = document.createElement('span');
      count.textContent = [
        folder.totalFiles !== undefined ? `${folder.totalFiles} archivos` : '',
        folder.skippedImages ? `${folder.skippedImages} imágenes omitidas` : '',
        folder.undescribedImages ? `${folder.undescribedImages} imágenes sin describir` : '',
      ].filter(Boolean).join(' · ');
      mode.append(label, select, count);
      info.appendChild(mode);

      row.appendChild(info);
      row.appendChild(del);
      folderList.appendChild(row);
    }
  }

  async function loadFolders() {
    const settings = await getProjectSettings();
    renderFolders(settings?.linkedFolders || []);
  }

  async function folderRequest(url, options, working) {
    addBtn.disabled = true;
    refreshBtn.disabled = true;
    setFolderStatus(working);
    try {
      const res = await fetch(`${BASE_URL}/project/${projectId}/context/linked-folder${url}`, options);
      return await res.json();
    } catch (err) {
      return { ok: false, error: err.message };
    } finally {
      addBtn.disabled = false;
      setFolderStatus('');
    }
  }

  function watchProgress() {
    return setInterval(async () => {
      try {
        const res = await fetch(`${BASE_URL}/project/${projectId}/context/linked-folder/progress`, { headers: authH() });
        const { progress } = await res.json();
        if (progress && addBtn.disabled) {
          setFolderStatus(`Leyendo ${progress.current} de ${progress.total} (faltan ${progress.total - progress.current}): ${progress.name}`);
        }
      } catch (_) {}
    }, 1000);
  }

  let indexingTimer = null;

  // Mientras se prepara la búsqueda se puede preguntar; aquí solo se muestra cuánto falta.
  function watchIndexing() {
    clearInterval(indexingTimer);
    let shown = false;
    const tick = async () => {
      try {
        const res = await fetch(`${BASE_URL}/project/${projectId}/context/linked-folder/progress`, { headers: authH() });
        const { indexing } = await res.json();
        if (indexing?.state === 'running' && !addBtn.disabled) {
          shown = true;
          setFolderStatus(`Preparando búsqueda: ${indexing.done} de ${indexing.total}. Ya puedes preguntar.`);
        }
        if (indexing?.state !== 'running') {
          clearInterval(indexingTimer);
          if (shown && !addBtn.disabled) setFolderStatus('');
        }
      } catch (_) {
        clearInterval(indexingTimer);
      }
    };
    indexingTimer = setInterval(tick, 1500);
    tick();
  }

  async function scanFolders(body) {
    const timer = watchProgress();
    const data = await folderRequest('/refresh', {
      method: 'POST',
      headers: authH({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body),
    }, 'Leyendo…');
    clearInterval(timer);
    await loadFolders();
    await renderItems();
    if (!data.ok) {
      setFolderStatus(`✗ ${data.error || 'desconocido'}`, 'error');
      return false;
    }
    const unread = failedText({ failed: data.failed });
    if (unread) setFolderStatus(unread.slice(3), 'error');
    else watchIndexing();
    return true;
  }

  async function removeFolder(folderId) {
    const data = await folderRequest(`/${folderId}`, { method: 'DELETE', headers: authH() }, 'Quitando…');
    await loadFolders();
    if (!data.ok) return setFolderStatus(`✗ ${data.error || 'desconocido'}`, 'error');
    if (data.snapshotPaused) {
      await refreshSnapshotStatus();
      setFolderStatus('También pausé el código que venía de esa carpeta.');
    }
  }

  addBtn.onclick = async () => {
    const root = addInput.value.trim();
    if (!root) return setFolderStatus('✗ Escribe o selecciona una carpeta primero.', 'error');
    if (await scanFolders({ path: root, images: imagesSelect.value })) addInput.value = '';
    syncAddBtn();
  };
  refreshBtn.onclick = () => scanFolders({});

  await refreshSnapshotStatus();
  await loadFolders();
  watchIndexing();

  // ── Botón "Escanear código" ───────────────────────────────
  const newFolderBtn = folderBtn.cloneNode(true);
  folderBtn.replaceWith(newFolderBtn);

  newFolderBtn.onclick = async () => {
    const root = folderInput.value.trim();
    if (!root) {
      snapshotStatus.textContent = '✗ Escribe o selecciona una carpeta primero.';
      snapshotStatus.className   = 'snapshot-status snapshot-status--error';
      return;
    }

    newFolderBtn.disabled      = true;
    newFolderBtn.textContent   = 'Escaneando...';
    snapshotStatus.textContent = 'Escaneando código...';
    snapshotStatus.className   = 'snapshot-status';

    let data;
    try {
      data = await fetch(`${BASE_URL}/project/${projectId}/context/snapshot`, {
        method: 'POST',
        headers: authH({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ snapshotRoot: root }),
      }).then(r => r.json());
    } catch (err) {
      data = { ok: false, error: err.message };
    }

    if (data.ok) {
      await refreshSnapshotStatus();
    } else {
      snapshotStatus.textContent = `✗ Error: ${data.error || 'desconocido'}`;
      snapshotStatus.className   = 'snapshot-status snapshot-status--error';
    }

    newFolderBtn.disabled    = false;
    newFolderBtn.textContent = '↻ Escanear código';
  };

  // ── Lista de archivos ─────────────────────────────────────
  async function renderItems() {
    list.innerHTML           = '';
    uploadStatus.textContent = '';

    let items = [];
    try {
      const res = await listContextItems(projectId);
      items = (res.items || []).filter(i => i.source === 'upload');
    } catch (_) {
      list.innerHTML = '<p class="context-empty">Error al cargar archivos.</p>';
      return;
    }

    if (items.length === 0) {
      list.innerHTML = '<p class="context-empty">No hay archivos agregados a mano. Sube archivos o arrástralos aquí.</p>';
      return;
    }

    items.forEach(item => {
      const row = document.createElement('div');
      row.className = 'context-file-row';

      const info = document.createElement('div');
      info.className = 'context-file-info';

      const name = document.createElement('span');
      name.className   = 'context-file-name';
      name.textContent = item.name;
      const size = document.createElement('span');
      size.className   = 'context-file-size';
      size.textContent = item.sizeBytes ? `${(item.sizeBytes / 1024).toFixed(1)} KB` : '';

      info.appendChild(name);
      info.appendChild(size);

      const controls = document.createElement('div');
      controls.className = 'context-file-controls';

      const enabledLabel = document.createElement('label');
      enabledLabel.className = 'context-toggle';
      const enabledCheck = document.createElement('input');
      enabledCheck.type    = 'checkbox';
      enabledCheck.checked = item.enabled;
      enabledCheck.onchange = async () => {
        await updateContextItem(projectId, item.id, { enabled: enabledCheck.checked });
      };
      enabledLabel.appendChild(enabledCheck);
      enabledLabel.appendChild(document.createTextNode(' activo'));

      const alwaysLabel = document.createElement('label');
      alwaysLabel.className          = 'context-toggle';
      alwaysLabel.style.paddingRight = '4px';
      const alwaysCheck = document.createElement('input');
      alwaysCheck.type    = 'checkbox';
      alwaysCheck.checked = item.alwaysInclude;
      alwaysCheck.onchange = async () => {
        await updateContextItem(projectId, item.id, { alwaysInclude: alwaysCheck.checked });
      };
      alwaysLabel.appendChild(alwaysCheck);
      alwaysLabel.appendChild(document.createTextNode(' siempre'));

      const delBtn = document.createElement('button');
      delBtn.className   = 'context-file-delete';
      delBtn.textContent = '✕';
      delBtn.onclick = async () => {
        await deleteContextItem(projectId, item.id);
        await renderItems();
      };

      const enabledGroup = document.createElement('div');
      enabledGroup.className = 'context-file-toggle';
      enabledGroup.appendChild(enabledLabel);

      const fixedGroup = document.createElement('div');
      fixedGroup.className = 'context-file-toggle';
      fixedGroup.appendChild(alwaysLabel);

      controls.appendChild(enabledGroup);
      controls.appendChild(fixedGroup);
      controls.appendChild(delBtn);

      row.appendChild(info);
      row.appendChild(controls);
      list.appendChild(row);
    });
  }

  await renderItems();

  // ── Drag & drop ───────────────────────────────────────────
  list.addEventListener('dragover', (e) => {
    e.preventDefault();
    list.classList.add('drag-over');
  });

  list.addEventListener('dragleave', (e) => {
    if (!list.contains(e.relatedTarget)) list.classList.remove('drag-over');
  });

  list.addEventListener('drop', async (e) => {
    e.preventDefault();
    list.classList.remove('drag-over');

    const files = Array.from(e.dataTransfer.files);
    if (!files.length) return;

    let currentItems = [];
    try {
      const res = await listContextItems(projectId);
      currentItems = (res.items || []).filter(i => i.source === 'upload');
    } catch (_) {}

    const MAX_FILES = 20;
    const available = MAX_FILES - currentItems.length;

    if (available <= 0) {
      uploadStatus.textContent = `✗ Límite alcanzado (máx ${MAX_FILES} archivos por proyecto)`;
      return;
    }

    const toUpload = files.slice(0, available);
    const skipped  = files.length - toUpload.length;

    uploadStatus.textContent = 'Subiendo...';
    uploadBtn.disabled = true;

    let msg;
    try {
      const res = await uploadContextFiles(projectId, toUpload);
      msg = res.added?.length
        ? `✓ ${res.added.length} archivo(s) agregado(s)`
        : 'Sin cambios (posibles duplicados)';
      if (skipped > 0) msg += ` · ${skipped} omitido(s) por límite`;
      msg += failedText(res);
    } catch (_) {
      msg = '✗ Error al subir archivos';
    }

    uploadBtn.disabled = false;
    await renderItems();
    uploadStatus.textContent = msg;
  });
  // ── /Drag & drop ──────────────────────────────────────────

  // ── Subida manual ─────────────────────────────────────────
  uploadBtn.onclick = () => fileInput.click();

  fileInput.onchange = async () => {
    if (!fileInput.files.length) return;
    uploadStatus.textContent = 'Subiendo...';
    uploadBtn.disabled = true;

    let msg;
    try {
      const res = await uploadContextFiles(projectId, fileInput.files);
      msg = res.added?.length
        ? `✓ ${res.added.length} archivo(s) subido(s)`
        : (res.failed?.length ? 'No se agregó ningún archivo' : 'Sin cambios (posibles duplicados)');
      msg += failedText(res);
    } catch (_) {
      msg = '✗ Error al subir archivos';
    }

    fileInput.value    = '';
    uploadBtn.disabled = false;
    await renderItems();
    uploadStatus.textContent = msg;
  };

  // ── Cerrar modal ──────────────────────────────────────────
  const newClose = closeBtn.cloneNode(true);
  closeBtn.replaceWith(newClose);
  newClose.onclick = () => modal.classList.add('hidden');

  modal.onclick = (e) => {
    if (e.target === modal) modal.classList.add('hidden');
  };
}