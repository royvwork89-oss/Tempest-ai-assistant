// backend/controllers/context.controller.js
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { loadIndex, saveIndex, loadSettings, getProjectDataPath } = require('../services/context/context.service');
const { extractText } = require('../services/attachment.service');
const { MAX_STORAGE_CHARS } = require('../services/chatdocs/chat-docs.store');
const docFinder = require('../services/context/doc.finder');
const { loadLinkedFolderManifest } = require('../services/context/linked-folder.service');
const { spawn } = require('child_process');

function makeId(index) {
  const nums = index.items
    .map(i => parseInt(i.id.replace('f_', ''), 10))
    .filter(n => !isNaN(n));
  const next = nums.length ? Math.max(...nums) + 1 : 1;
  return `f_${String(next).padStart(3, '0')}`;
}

// GET /project/:projectId/context/items
async function listItems(req, res) {
  try {
    const { projectId } = req.params;
    const userId = req.user?.id || 'local-user';
    const index = loadIndex(projectId, userId);
    res.json({ ok: true, items: index.items });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
}

const MAX_QUERY_CHARS = 500;
const MAX_UNREAD_LISTED = 50;

// POST /project/:projectId/context/find  { query, limit, similar }
async function findDocument(req, res) {
  try {
    const { projectId } = req.params;
    const userId = req.user?.id || 'local-user';
    const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, MAX_QUERY_CHARS) : '';
    if (!query) return res.status(400).json({ ok: false, error: 'Escribe qué documento buscas' });

    const projectDataPath = getProjectDataPath(projectId, userId);
    const { items } = loadIndex(projectId, userId);
    const found = await docFinder.find({
      projectDataPath,
      items,
      query,
      limit: Number(req.body?.limit) || undefined,
      similar: req.body?.similar === true,
      preview: true,
    });
    const broken = Object.entries(loadLinkedFolderManifest(projectDataPath)?.files || {})
      .filter(([, meta]) => meta.error)
      .map(([relPath]) => relPath);
    found.files += broken.length;
    found.unread += broken.length;
    found.unreadFiles = [...found.unreadFiles, ...broken].slice(0, MAX_UNREAD_LISTED);
    res.json(found);
  } catch (err) {
    console.warn('[ContextCtrl] No se pudo buscar el documento:', err.message);
    res.status(500).json({ ok: false, error: 'No pude buscar en los archivos del proyecto' });
  }
}

// POST /project/:projectId/context/upload
async function uploadFiles(req, res) {
  const tempFiles = req.files || [];
  try {
    const { projectId } = req.params;
    const userId = req.user?.id || 'local-user';
    if (!tempFiles.length) return res.status(400).json({ ok: false, error: 'Sin archivos' });

    const index = loadIndex(projectId, userId);
    const projectDataPath = getProjectDataPath(projectId, userId);
    const filesDir = path.join(projectDataPath, 'context', 'files');
    fs.mkdirSync(filesDir, { recursive: true });

    const added = [];
    const failed = [];

    for (const file of tempFiles) {
      const id = makeId(index);

      // Reutiliza extractText de attachment.service — misma firma que adjuntos de chat
      let content = '';
      let reason = null;
      let readName = file.originalname;
      try {
        const extracted = await extractText(file, MAX_STORAGE_CHARS);
        content = extracted.content || '';
        readName = extracted.name || readName;
        reason = extracted.error || (content.trim() ? null : 'el archivo no tiene texto');
      } catch (err) {
        reason = err.message;
      }

      if (reason) {
        console.warn(`[ContextCtrl] No se pudo extraer texto de ${readName}: ${reason}`);
        failed.push({ name: readName, error: reason });
        try { fs.unlinkSync(file.path); } catch (_) { }
        continue;
      }

      const hash = crypto.createHash('sha256').update(content).digest('hex');

      const legacy = index.items.find(i => i.source === 'upload' && !i.charCount && (i.name === readName || i.name === file.originalname));
      if (legacy) {
        fs.writeFileSync(path.join(projectDataPath, 'context', legacy.contentRef), content, 'utf-8');
        Object.assign(legacy, { name: readName, relPath: readName, hash: `sha256:${hash}`, mtimeMs: Date.now(), sizeBytes: file.size, charCount: content.length });
        added.push(legacy);
        try { fs.unlinkSync(file.path); } catch (_) { }
        continue;
      }

      // Deduplicación por hash
      const duplicate = index.items.find(i => i.hash === `sha256:${hash}` && i.source === 'upload');
      if (duplicate) {
        console.log(`[ContextCtrl] Duplicado detectado: ${file.originalname} → mismo hash que ${duplicate.name}`);
        try { fs.unlinkSync(file.path); } catch (_) { }
        continue;
      }

      const contentRef = `files/${id}.txt`;
      const metaRef = `files/${id}.meta.json`;

      fs.writeFileSync(path.join(projectDataPath, 'context', contentRef), content, 'utf-8');
      fs.writeFileSync(path.join(projectDataPath, 'context', metaRef), JSON.stringify({
        originalName: file.originalname,
        mimetype: file.mimetype,
        sizeBytes: file.size,
      }, null, 2));

      const item = {
        id,
        source: 'upload',
        name: readName,
        relPath: readName,
        enabled: true,
        alwaysInclude: false,
        includeWhenMentioned: true,
        priority: 'normal',
        hash: `sha256:${hash}`,
        mtimeMs: Date.now(),
        sizeBytes: file.size,
        charCount: content.length,
        contentRef,
        metaRef,
        lastUsedAtMs: null,
        embeddingId: null,
      };

      index.items.push(item);
      added.push(item);

      try { fs.unlinkSync(file.path); } catch (_) { }
    }

    saveIndex(projectId, index, userId);
    res.json({ ok: true, added, failed });



  } catch (err) {
    console.error('[ContextCtrl] uploadFiles error:', err);
    // Limpiar temporales si algo falló
    for (const f of tempFiles) {
      try { fs.unlinkSync(f.path); } catch (_) { }
    }
    res.status(500).json({ ok: false, error: err.message });
  }
}

// PATCH /project/:projectId/context/item/:id
async function updateItem(req, res) {
  try {
    const { projectId, id } = req.params;
    const userId = req.user?.id || 'local-user';
    const allowed = ['enabled', 'alwaysInclude', 'includeWhenMentioned', 'priority'];
    const index = loadIndex(projectId, userId);
    const item = index.items.find(i => i.id === id);
    if (!item) return res.status(404).json({ ok: false, error: 'Item no encontrado' });

    for (const key of allowed) {
      if (key in req.body) item[key] = req.body[key];
    }

    saveIndex(projectId, index, userId);
    res.json({ ok: true, item });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
}

// DELETE /project/:projectId/context/item/:id
async function deleteItem(req, res) {
  try {
    const { projectId, id } = req.params;
    const userId = req.user?.id || 'local-user';
    const projectDataPath = getProjectDataPath(projectId, userId);
    const index = loadIndex(projectId, userId);
    const idx = index.items.findIndex(i => i.id === id);
    if (idx === -1) return res.status(404).json({ ok: false, error: 'Item no encontrado' });

    const item = index.items[idx];

    if (item.source === 'upload') {
      for (const ref of [item.contentRef, item.metaRef]) {
        if (!ref) continue;
        try { fs.unlinkSync(path.join(projectDataPath, 'context', ref)); } catch (_) { }
      }
    }

    index.items.splice(idx, 1);
    saveIndex(projectId, index, userId);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
}

// GET /project/:projectId/settings
async function getSettings(req, res) {
  try {
    const { projectId } = req.params;
    const userId = req.user?.id || 'local-user';
    const settings = loadSettings(projectId, userId);
    res.json({ ok: true, settings });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
}

// PATCH /project/:projectId/settings
async function updateSettings(req, res) {
  try {
    const { projectId } = req.params;
    const userId = req.user?.id || 'local-user';
    const projectDataPath = getProjectDataPath(projectId, userId);
    const settingsPath = path.join(projectDataPath, 'projectSettings.json');
    const current = loadSettings(projectId, userId);

    if (req.body.prompts) current.prompts = { ...current.prompts, ...req.body.prompts };
    if (req.body.contextRules) current.contextRules = { ...current.contextRules, ...req.body.contextRules };
    if (req.body.preferences) current.preferences = { ...current.preferences, ...req.body.preferences };

    fs.writeFileSync(settingsPath, JSON.stringify(current, null, 2));
    res.json({ ok: true, settings: current });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
}

const busyProjects = new Set();

function syncLinkedItems(index, manifest) {
  const files = manifest?.files || {};
  const known = new Map(index.items.filter(i => i.source === 'linked-folder').map(i => [i.relPath, i]));
  let next = parseInt(makeId(index).replace('f_', ''), 10);
  const linked = [];
  for (const [relPath, meta] of Object.entries(files)) {
    if (meta.error) continue;
    const item = known.get(relPath) || {
      id: `f_${String(next++).padStart(3, '0')}`,
      source: 'linked-folder',
      name: relPath.split('/').pop(),
      relPath,
      includeWhenMentioned: true,
      priority: 'normal',
      contentRef: null,
      metaRef: null,
      lastUsedAtMs: null,
      embeddingId: null,
    };
    Object.assign(item, {
      enabled: true,
      alwaysInclude: false,
      hash: meta.hash,
      mtimeMs: meta.mtimeMs,
      sizeBytes: meta.sizeBytes,
      charCount: meta.charCount,
    });
    linked.push(item);
  }
  index.items = [...index.items.filter(i => i.source !== 'linked-folder'), ...linked];
}

function writeFolders(projectId, userId, mutate) {
  const settings = loadSettings(projectId, userId);
  settings.linkedFolders = mutate(settings.linkedFolders);
  delete settings.linkedFolder;
  fs.writeFileSync(path.join(getProjectDataPath(projectId, userId), 'projectSettings.json'), JSON.stringify(settings, null, 2));
  return settings.linkedFolders;
}

const folderProgress = new Map();
const folderIndexer = require('../services/context/folder.indexer');

// GET /project/:projectId/context/linked-folder/progress
function linkedFolderProgress(req, res) {
  const key = `${req.user?.id || 'local-user'}:${req.params.projectId}`;
  const projectDataPath = getProjectDataPath(req.params.projectId, req.user?.id || 'local-user');
  res.json({ ok: true, progress: folderProgress.get(key) || null, indexing: folderIndexer.status(projectDataPath) });
}

// Deja la búsqueda por significado preparándose sin hacer esperar a la respuesta.
async function prepareSearch(projectId, userId) {
  try {
    const projectDataPath = getProjectDataPath(projectId, userId);
    const { items } = loadIndex(projectId, userId);
    const blocks = [
      ...await require('../services/context/providers/upload.provider').provide({ items, projectDataPath }),
      ...await require('../services/context/providers/linked-folder.provider').provide({ items, projectDataPath }),
    ];
    require('../services/context/folder.index').prepare({ projectDataPath, blocks });
  } catch (err) {
    console.warn('[ContextCtrl] No se pudo preparar la búsqueda:', err.message);
  }
}

// POST /project/:projectId/context/linked-folder/refresh
// { path } agrega la carpeta o la vuelve a leer, { id } lee una, sin cuerpo lee todas.
// { images: 'skip' | 'text' | 'full' } fija cómo leer las imágenes de esa carpeta.
async function refreshLinkedFolder(req, res) {
  const { projectId } = req.params;
  const userId = req.user?.id || 'local-user';
  const lockKey = `${userId}:${projectId}`;
  if (busyProjects.has(lockKey)) {
    return res.status(409).json({ ok: false, code: 'FOLDER_BUSY', error: 'Ya estoy leyendo las carpetas de este proyecto.' });
  }
  busyProjects.add(lockKey);
  try {
    const projectDataPath = getProjectDataPath(projectId, userId);
    const linkedService = require('../services/context/linked-folder.service');
    const folders = loadSettings(projectId, userId).linkedFolders;
    const bodyPath = typeof req.body?.path === 'string' ? req.body.path.trim() : '';
    let targets;

    if (bodyPath) {
      const resolved = path.resolve(bodyPath);
      let stat;
      try { stat = fs.statSync(resolved); } catch (_) {
        return res.status(400).json({ ok: false, error: `La ruta no existe: ${bodyPath}` });
      }
      if (!stat.isDirectory()) {
        return res.status(400).json({ ok: false, error: `La ruta no es una carpeta: ${bodyPath}` });
      }
      const overlap = linkedService.findOverlap(folders, resolved);
      if (overlap && !overlap.same) {
        return res.status(409).json({
          ok: false,
          code: 'FOLDER_NESTED',
          error: `Esa carpeta se cruza con una ya agregada: ${overlap.folder.path}. Quita una de las dos.`,
        });
      }
      targets = [overlap?.folder || {
        id: crypto.randomBytes(6).toString('hex'),
        path: resolved,
        label: linkedService.uniqueLabel(resolved, folders.map(f => f.label)),
        images: 'text',
      }];
    } else if (req.body?.id) {
      targets = folders.filter(f => f.id === req.body.id);
      if (targets.length === 0) return res.status(404).json({ ok: false, error: 'Esa carpeta no está en el proyecto.' });
    } else {
      targets = folders;
      if (targets.length === 0) return res.status(400).json({ ok: false, error: 'No hay carpetas agregadas.' });
    }

    if (linkedService.IMAGE_MODES.includes(req.body?.images) && (bodyPath || req.body?.id)) {
      targets = targets.map(t => ({ ...t, images: req.body.images }));
    }

    const totals = { added: 0, updated: 0, removed: 0, total: 0 };
    const failed = [];
    const errors = [];

    folderIndexer.cancel(projectDataPath);
    for (const target of targets) {
      let entry;
      try {
        const options = {};
        for (const key of ['maxDepth', 'maxFiles', 'maxFileSize', 'ignoreGlobs']) {
          if (target[key] !== undefined) options[key] = target[key];
        }
        const result = await linkedService.generateLinkedFolderIndex(projectDataPath, target.path, { ...options, folder: target, onProgress: (p) => folderProgress.set(lockKey, p) });
        for (const key of Object.keys(totals)) totals[key] += result[key];
        failed.push(...result.failed);
        entry = {
          ...target,
          status: 'ok',
          lastError: null,
          lastIndexed: result.generatedAt,
          totalFiles: result.total,
          totalSizeBytes: result.totalSizeBytes,
          truncated: !!result.truncated,
          skippedImages: result.skippedImages,
          undescribedImages: result.undescribedImages,
        };
      } catch (err) {
        errors.push({ path: target.path, error: err.message });
        if (bodyPath && !folders.some(f => f.id === target.id)) continue;
        entry = { ...target, status: 'error', lastError: err.message };
      }
      writeFolders(projectId, userId, (list) => list.some(f => f.id === entry.id)
        ? list.map(f => (f.id === entry.id ? entry : f))
        : [...list, entry]);
    }

    const index = loadIndex(projectId, userId);
    syncLinkedItems(index, linkedService.loadLinkedFolderManifest(projectDataPath));
    saveIndex(projectId, index, userId);

    const list = loadSettings(projectId, userId).linkedFolders;
    if (errors.length === targets.length) {
      return res.status(400).json({ ok: false, error: errors.map(e => e.error).join('; '), folders: list });
    }
    await prepareSearch(projectId, userId);
    res.json({ ok: true, ...totals, failed, errors, folders: list });
  } catch (err) {
    console.error('[ContextCtrl] refreshLinkedFolder error:', err);
    res.status(500).json({ ok: false, error: err.message });
  } finally {
    busyProjects.delete(lockKey);
    folderProgress.delete(lockKey);
  }
}

// DELETE /project/:projectId/context/linked-folder/:folderId
async function removeLinkedFolder(req, res) {
  const { projectId, folderId } = req.params;
  const userId = req.user?.id || 'local-user';
  if (busyProjects.has(`${userId}:${projectId}`)) {
    return res.status(409).json({ ok: false, code: 'FOLDER_BUSY', error: 'Espera a que termine de leer las carpetas.' });
  }
  try {
    const projectDataPath = getProjectDataPath(projectId, userId);
    const linkedService = require('../services/context/linked-folder.service');
    const folder = loadSettings(projectId, userId).linkedFolders.find(f => f.id === folderId);
    if (!folder) return res.status(404).json({ ok: false, error: 'Esa carpeta no está en el proyecto.' });

    folderIndexer.cancel(projectDataPath);
    const manifest = linkedService.removeLinkedFolder(projectDataPath, folderId);
    const index = loadIndex(projectId, userId);
    syncLinkedItems(index, manifest);

    let snapshotPaused = false;
    const snapshot = require('../services/context/snapshot.service').loadManifest(projectDataPath);
    if (snapshot?.snapshotRoot && linkedService.findOverlap([folder], snapshot.snapshotRoot)) {
      for (const item of index.items) {
        if (item.source === 'snapshot' && item.enabled !== false) {
          item.enabled = false;
          snapshotPaused = true;
        }
      }
    }
    saveIndex(projectId, index, userId);

    const folders = writeFolders(projectId, userId, (list) => list.filter(f => f.id !== folderId));
    await prepareSearch(projectId, userId);
    res.json({ ok: true, folders, snapshotPaused });
  } catch (err) {
    console.error('[ContextCtrl] removeLinkedFolder error:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
}

// POST /project/:projectId/context/snapshot
async function createSnapshot(req, res) {
  try {
    const { projectId } = req.params;
    const userId = req.user?.id || 'local-user';
    const { snapshotRoot, maxFiles, maxChars } = req.body;

    if (!snapshotRoot || typeof snapshotRoot !== 'string') {
      return res.status(400).json({ ok: false, error: 'snapshotRoot es requerido' });
    }

    const root = snapshotRoot.trim();
    if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
      return res.status(400).json({ ok: false, error: `La carpeta no existe o no es una carpeta: ${root}` });
    }

    const projectDataPath = getProjectDataPath(projectId, userId);
    const { generateSnapshot } = require('../services/context/snapshot.service');

    const result = await generateSnapshot(projectDataPath, root, {
      maxFiles: maxFiles || 50,
      maxChars: maxChars || 99999999,
    });

    // Registrar archivos del snapshot en el index (source='snapshot')
    // Solo agrega los que no existen aún — idempotente
    const { loadManifest } = require('../services/context/snapshot.service');
    const manifest = loadManifest(projectDataPath);
    if (manifest) {
      const index = loadIndex(projectId, userId);
      const existingRelPaths = new Set(
        index.items.filter(i => i.source === 'snapshot').map(i => i.relPath)
      );

      // Rehabilitar items snapshot existentes que estén desactivados
      index.items.forEach(item => {
        if (item.source === 'snapshot') item.enabled = true;
      });

      for (const [relPath, meta] of Object.entries(manifest.files)) {
        if (existingRelPaths.has(relPath)) continue;

        const id = makeId(index);
        index.items.push({
          id,
          source: 'snapshot',
          name: relPath.split('/').pop(),
          relPath,
          enabled: true,
          alwaysInclude: false,
          includeWhenMentioned: true,
          priority: 'normal',
          hash: meta.hash,
          mtimeMs: meta.mtimeMs,
          sizeBytes: meta.sizeBytes,
          contentRef: null,
          metaRef: null,
          lastUsedAtMs: null,
          embeddingId: null,
        });
      }

      // Limpiar items snapshot cuyos archivos ya no existen en el manifest
      index.items = index.items.filter(i =>
        i.source !== 'snapshot' || manifest.files[i.relPath]
      );

      saveIndex(projectId, index, userId);
      // Lanzar embeddings en child process con 8GB de heap
      try {
        const scriptPath = path.join(__dirname, '../scripts/generate-embeddings.js');
        writeEmbeddingsStatus(projectDataPath, 'generating', { message: 'Generando embeddings…' });
        const child = spawn('node', [scriptPath, projectId, userId], {
          detached: true,
          windowsHide: true,
          stdio: ['ignore', 'pipe', 'pipe'],
          env: {
            ...process.env,
            ELECTRON_RUN_AS_NODE: '1',
            GENERATE_EMBEDDINGS: '1',
          }
        });
        const forwardLines = (stream, log) => {
          let pending = '';
          stream.setEncoding('utf8');
          stream.on('data', (chunk) => {
            pending += chunk;
            const lines = pending.split(/\r?\n/);
            pending = lines.pop();
            lines.filter(Boolean).forEach((line) => log(line));
          });
          stream.on('end', () => { if (pending) log(pending); });
        };
        forwardLines(child.stdout, (line) => console.log(line));
        forwardLines(child.stderr, (line) => console.warn(line));
        child.on('error', (err) => {
          console.warn('[snapshot] No se pudo ejecutar el proceso de embeddings:', err.message);
          writeEmbeddingsStatus(projectDataPath, 'error', { message: `No se pudo ejecutar el proceso de embeddings (${err.message})` });
        });
        child.on('exit', (code) => {
          const exitLog = code === 0 ? console.log : console.warn;
          exitLog(`[snapshot] Proceso de embeddings terminado (código ${code})`);
          const last = readEmbeddingsStatusRaw(projectDataPath);
          if (!last || last.state === 'generating') {
            if (code === 0) {
              writeEmbeddingsStatus(projectDataPath, 'ok', { chunks: 0, failedFiles: 0, message: 'Sin archivos para indexar' });
            } else {
              writeEmbeddingsStatus(projectDataPath, 'error', { message: `El proceso de embeddings terminó con código ${code}` });
            }
          }
        });
        child.unref();
        console.log(`[snapshot] Embeddings generándose en background (PID: ${child.pid})`);
      } catch (err) {
        console.warn('[snapshot] No se pudo lanzar child process de embeddings:', err.message);
      }
    }

    res.json({ ok: true, ...result, generatedAt: manifest?.generatedAt });

  } catch (err) {
    console.error('[ContextCtrl] createSnapshot error:', err);
    res.status(500).json({ ok: false, error: err.message });
  }
}

const EMBEDDINGS_STATUS_FILE = 'embeddings-status.json';
const EMBEDDINGS_STALE_MS = 10 * 60 * 1000;

function embeddingsStatusPath(projectDataPath) {
  return path.join(projectDataPath, 'context', EMBEDDINGS_STATUS_FILE);
}

function writeEmbeddingsStatus(projectDataPath, state, extra = {}) {
  if (!fs.existsSync(projectDataPath)) return;
  try {
    const p = embeddingsStatusPath(projectDataPath);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, JSON.stringify({ state, updatedAt: new Date().toISOString(), ...extra }, null, 2));
  } catch (err) {
    console.warn('[snapshot] No se pudo escribir el estado de embeddings:', err.message);
  }
}

function readEmbeddingsStatusRaw(projectDataPath) {
  try {
    return JSON.parse(fs.readFileSync(embeddingsStatusPath(projectDataPath), 'utf-8'));
  } catch {
    return null;
  }
}

function readEmbeddingsStatus(projectDataPath) {
  const status = readEmbeddingsStatusRaw(projectDataPath);
  if (status && status.state === 'generating') {
    const age = Date.now() - Date.parse(status.updatedAt || 0);
    if (!(age < EMBEDDINGS_STALE_MS)) {
      return { ...status, state: 'interrupted', message: 'La generación se interrumpió — vuelve a escanear la carpeta' };
    }
  }
  return status;
}

// GET /project/:projectId/context/snapshot/status
async function getSnapshotStatus(req, res) {
  try {
    const { projectId } = req.params;
    const userId = req.user?.id || 'local-user';
    const projectDataPath = getProjectDataPath(projectId, userId);
    const { loadManifest } = require('../services/context/snapshot.service');
    const manifest = loadManifest(projectDataPath);

    if (!manifest) {
      return res.json({ ok: true, hasSnapshot: false, embeddings: readEmbeddingsStatus(projectDataPath) });
    }

    res.json({
      ok: true,
      hasSnapshot: true,
      generatedAt: manifest.generatedAt,
      totalFiles: manifest.totalFiles,
      snapshotRoot: manifest.snapshotRoot,
      embeddings: readEmbeddingsStatus(projectDataPath),
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
}

// POST /project/:projectId/patch/apply
async function applyPatch(req, res) {
  try {
    const { projectId } = req.params;
    const userId = req.user?.id || 'local-user';
    const { filepath, searchContent, replaceContent } = req.body;

    if (!filepath || searchContent === undefined || replaceContent === undefined) {
      return res.status(400).json({ ok: false, error: 'filepath, searchContent y replaceContent son requeridos' });
    }

    // Obtener snapshotRoot del manifest
    const projectDataPath = getProjectDataPath(projectId, userId);
    const { loadManifest } = require('../services/context/snapshot.service');
    const manifest = loadManifest(projectDataPath);

    if (!manifest?.snapshotRoot) {
      return res.status(400).json({ ok: false, error: 'El proyecto no tiene snapshot configurado. Genera uno primero.' });
    }

    const { applyPatch: doApply } = require('../services/patch/apply.service');
    const result = await doApply({
      filepath,
      searchContent,
      replaceContent,
      projectRoot: manifest.snapshotRoot,
      projectDataPath,
    });

    res.json({ ok: true, ...result });

  } catch (err) {
    console.error('[ContextCtrl] applyPatch error:', err.message);
    res.status(400).json({ ok: false, error: err.message });
  }
}

// GET /project/:projectId/patch/applied
// Hashes de los patches ya aplicados en este proyecto. El frontend lo pide una
// vez al abrir un chat y marca los botones "Aplicar" correspondientes — sin
// esto, el estado "ya aplicado" se perdía al recargar y volver a apretar
// duplicaba el cambio en el archivo. Ver DECISIONS.md.
function getAppliedPatches(req, res) {
  try {
    const { projectId } = req.params;
    const userId = req.user?.id || 'local-user';
    const { loadAppliedPatches } = require('../services/patch/apply.service');
    const applied = loadAppliedPatches(getProjectDataPath(projectId, userId));
    res.json({ ok: true, applied });
  } catch (err) {
    console.error('[ContextCtrl] getAppliedPatches error:', err.message);
    res.json({ ok: true, applied: {} }); // degradar sin romper el chat
  }
}



// POST /project/:projectId/context/snapshot/toggle
async function toggleSnapshot(req, res) {
  try {
    const { projectId } = req.params;
    const userId = req.user?.id || 'local-user';
    const { enabled } = req.body;
    const projectDataPath = getProjectDataPath(projectId, userId);
    const { loadManifest } = require('../services/context/snapshot.service');
    const manifest = loadManifest(projectDataPath);

    if (!manifest) {
      return res.status(400).json({ ok: false, error: 'No hay snapshot generado' });
    }

    // Actualizar enabled en todos los items snapshot del index
    const index = loadIndex(projectId, userId);
    index.items.forEach(item => {
      if (item.source === 'snapshot') item.enabled = !!enabled;
    });
    saveIndex(projectId, index, userId);

    res.json({ ok: true, enabled: !!enabled });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
}

// GET /fs/browse?path=H:/
async function browsePath(req, res) {
  try {
    const requestedPath = req.query.path || '';

    // Si no hay path, devolver raíces del sistema
    if (!requestedPath) {
      // En Windows devolver letras de unidad comunes
      const roots = ['C:/', 'D:/', 'E:/', 'F:/', 'G:/', 'H:/'];
      const existing = roots.filter(r => {
        try { fs.accessSync(r); return true; } catch { return false; }
      });
      return res.json({ ok: true, path: '', entries: existing.map(r => ({ name: r, isDir: true })) });
    }

    const resolved = path.resolve(requestedPath);
    const stat = fs.statSync(resolved);

    if (!stat.isDirectory()) {
      return res.status(400).json({ ok: false, error: 'No es una carpeta' });
    }

    const entries = fs.readdirSync(resolved, { withFileTypes: true })
      .filter(e => e.isDirectory() && !e.name.startsWith('.'))
      .map(e => ({ name: e.name, isDir: true }))
      .sort((a, b) => a.name.localeCompare(b.name));

    res.json({ ok: true, path: resolved, entries });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
}

module.exports = { findDocument, listItems, uploadFiles, updateItem, deleteItem, getSettings, updateSettings, createSnapshot, getSnapshotStatus, applyPatch, getAppliedPatches, toggleSnapshot, browsePath, linkedFolderProgress, refreshLinkedFolder, removeLinkedFolder };