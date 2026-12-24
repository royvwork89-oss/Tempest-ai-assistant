'use strict';

const express = require('express');
const router = express.Router();
const { authMiddleware, adminMiddleware } = require('../middleware/auth.middleware');
const locations = require('../services/localai/model.locations');
const { getCatalog, getCompanionModelIds, isDownloadAllCandidate } = require('../services/localai/models.catalog');
const { checkModelsInventory } = require('../services/localai/models.inventory');
const { getDownloadState, getAllDownloadStates, queueDownload } = require('../services/localai/model.downloader.service');
const { getHardwareProfile } = require('../services/settings.service');
const { getVisionSetupStatus, ensureVisionModelRegistered } = require('../services/attachment/vision.service');

// ─── GET /models/catalog — catálogo completo (chat + Whisper) con estado:
// si existe en disco, si es requerido para el primer arranque (según el
// perfil de hardware activo), de qué perfil es cada modelo (para que el
// frontend filtre), y progreso de descarga si hay una en curso. Alimenta el
// panel de descarga manual. Devuelve TODO el catálogo (no solo el perfil
// activo) — el filtrado por perfil lo hace el frontend con el campo
// `profile` de cada entrada, mismo patrón que ya usa MODEL_PROFILES en
// frontend/modules/models.js para el selector de chat.
const library = require('../services/localai/model.library');
const modelsFolder = require('../services/localai/models.folder');

const { localPathField, localDirField } = require('../middleware/localPaths.middleware');

const LIBRARY_STATUS = { VALIDATION: 400, NOT_FOUND: 404, DUPLICATE: 409 };

function libraryFail(res, err) {
  const status = LIBRARY_STATUS[err.code] || 500;
  if (status === 500) console.error('[model-library] Error:', err);
  res.status(status).json({ ok: false, error: err.message, code: err.code });
}

router.get('/model-library', authMiddleware, adminMiddleware, (req, res) => {
  try { res.json({ ok: true, models: library.listModels() }); } catch (err) { libraryFail(res, err); }
});

router.post('/model-library', authMiddleware, adminMiddleware, localPathField, async (req, res) => {
  try {
    res.status(201).json({ ok: true, model: await library.addModel(req.body || {}) });
  } catch (err) { libraryFail(res, err); }
});

router.put('/model-library/:id', authMiddleware, adminMiddleware, localPathField, async (req, res) => {
  try {
    const { previousPath, ...model } = await library.relocateModel(req.params.id, req.body && req.body.path);
    require('../services/profiles/profile.service').replaceModelPath(previousPath, model.path);
    res.json({ ok: true, model });
  } catch (err) { libraryFail(res, err); }
});

router.delete('/model-library/:id', authMiddleware, adminMiddleware, (req, res) => {
  try {
    library.removeModel(req.params.id);
    res.json({ ok: true });
  } catch (err) { libraryFail(res, err); }
});

const FOLDER_STATUS = { VALIDATION: 400, BUSY: 409 };

function folderReply(res, action) {
  try {
    res.json({ ok: true, ...action() });
  } catch (err) {
    const status = FOLDER_STATUS[err.code] || 500;
    if (status === 500) console.error('[models-folder] Error:', err);
    res.status(status).json({ ok: false, error: err.message, code: err.code });
  }
}

router.get('/models/folder', authMiddleware, adminMiddleware, (req, res) => {
  folderReply(res, () => modelsFolder.getFolder());
});

router.post('/models/folder/preview', authMiddleware, adminMiddleware, localPathField, (req, res) => {
  folderReply(res, () => modelsFolder.previewFolder(req.body && req.body.path));
});

router.put('/models/folder', authMiddleware, adminMiddleware, localPathField, (req, res) => {
  folderReply(res, () => modelsFolder.setFolder(req.body && req.body.path));
});

router.get('/models/catalog', authMiddleware, (req, res) => {
  const profile = getHardwareProfile();
  const catalog = getCatalog(profile);
  const inventory = checkModelsInventory(profile);
  const existsByModelId = new Map(inventory.checked.map((m) => [m.modelId, m.exists]));

  const models = catalog.map((entry) => ({
    ...entry,
    exists: existsByModelId.get(entry.modelId) ?? false,
    download: getDownloadState(entry.modelId)
  }));

  let autoGeneralModelId = null;
  try { autoGeneralModelId = require('../services/profiles/profile.service').autoGeneralModelId(); } catch { /* sin perfiles todavía */ }

  res.json({ ok: true, hardwareProfile: profile, autoGeneralModelId, models });
});

// ─── POST /models/:id/download — encola la descarga y responde de
// inmediato (no espera a que termine). Pasa por queueDownload() — máximo 2
// descargas simultáneas en todo el proceso, así que si ya hay 2 corriendo
// este modelo queda "en cola" hasta que le toque. El cliente sigue el
// progreso con GET /models/downloads/stream (panel de Modelos) o con
// GET /models/:id/download/status (bloqueo sin perfil y tarjetas).
const LOCATION_STATUS = { VALIDATION: 400, FIXED: 400 };

function locationFail(res, err) {
  res.status(LOCATION_STATUS[err.code] || 500).json({ ok: false, error: err.message, code: err.code });
}

router.post('/models/:id/download', authMiddleware, adminMiddleware, localDirField, (req, res) => {
  const modelId = req.params.id;
  const requested = req.body && req.body.dir;
  if (requested && locations.isDownloadActive(getDownloadState(modelId))) {
    return res.status(409).json({ ok: false, error: 'Este modelo se está descargando; espera a que termine para cambiar su ubicación.', code: 'DOWNLOADING' });
  }
  if (requested) {
    try { locations.applyLocation(modelId, requested); } catch (err) { return locationFail(res, err); }
  }
  const blocked = locations.checkReadyToDownload(modelId);
  if (blocked) return res.status(409).json({ ok: false, error: blocked.message, ...blocked });
  queueDownload(modelId);
  const companions = getCompanionModelIds(modelId);
  companions.forEach((id) => queueDownload(id));
  res.json({ ok: true, started: true, companions });
});

// ─── POST /models/download-all — encola todos los modelos del catálogo que
// falten y tengan fuente configurada (hasSource). Los que ya están
// descargados o no tienen url no se tocan. Igual que el click individual,
// respeta el límite de 2 concurrentes — el resto queda en estado 'queued'
// hasta que le toque turno.
router.post('/models/download-all', authMiddleware, adminMiddleware, (req, res) => {
  const profile = getHardwareProfile();
  const catalog = getCatalog(profile);
  const inventory = checkModelsInventory(profile);
  const existsByModelId = new Map(inventory.checked.map((m) => [m.modelId, m.exists]));

  // Solo modelos del perfil activo (+ 'both') — evita que "Descargar todos"
  // en una laptop encole también los modelos de 5-9GB de desktop que ni
  // siquiera se muestran en el panel filtrado.
  const queued = [];
  const skipped = [];
  catalog.forEach((entry) => {
    const exists = existsByModelId.get(entry.modelId) ?? false;
    const relevant = isDownloadAllCandidate(entry, profile);
    if (!exists && entry.hasSource && relevant) {
      const blocked = locations.checkReadyToDownload(entry.modelId);
      if (blocked) {
        skipped.push({ modelId: entry.modelId, code: blocked.code, message: blocked.message });
        return;
      }
      queueDownload(entry.modelId);
      queued.push(entry.modelId);
    }
  });

  res.json({ ok: true, queued, skipped });
});

// ─── GET /models/vision/setup — estado del análisis de imágenes: si Ollama
// está, si los .gguf (pesos + proyector) están, si el modelo ya quedó
// registrado, y cuánto espacio extra ocupará registrarlo. Alimenta la fila de
// visión del panel de Modelos.
//
// Nota de ruteo: ninguna de las rutas con `:id` de este archivo puede capturar
// estas dos ("vision" caería en `:id`, pero el segmento siguiente tendría que
// ser literalmente "download"), así que el orden acá no es crítico. Vale
// tenerlo presente igual si se agregan rutas más genéricas: Express matchea
// por orden de declaración.
// ─── Ubicación propia de cada modelo (ver model.locations.js): solo cambia a
// dónde mira Tempest y dónde se descarga; no mueve archivos.
router.get('/models/:id/location', authMiddleware, (req, res) => {
  const modelId = req.params.id;
  const info = locations.getLocationInfo(modelId);
  res.json({ ok: true, location: info, freeBytes: locations.freeBytes(info.path), needBytes: locations.pendingBytes(modelId) + locations.FREE_MARGIN_BYTES });
});

router.post('/models/:id/location/preview', authMiddleware, adminMiddleware, localDirField, (req, res) => {
  try { res.json({ ok: true, ...locations.previewLocation(req.params.id, req.body && req.body.dir) }); } catch (err) { locationFail(res, err); }
});

router.put('/models/:id/location', authMiddleware, adminMiddleware, localDirField, (req, res) => {
  const modelId = req.params.id;
  if (locations.isDownloadActive(getDownloadState(modelId))) {
    return res.status(409).json({ ok: false, error: 'Este modelo se está descargando; espera a que termine para cambiar su ubicación.', code: 'DOWNLOADING' });
  }
  try { res.json({ ok: true, location: locations.applyLocation(modelId, req.body ? req.body.dir : null) }); } catch (err) { locationFail(res, err); }
});

router.get('/models/vision/setup', authMiddleware, async (req, res) => {
  try {
    res.json({ ok: true, setup: await getVisionSetupStatus() });
  } catch (err) {
    console.error('[models.routes] error consultando setup de visión:', err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ─── POST /models/vision/register — dispara el `ollama create` y responde de
// inmediato, sin esperar: la importación copia varios GB y puede tardar
// minutos. El cliente sigue el progreso con GET /models/vision/setup, mismo
// patrón de polling que ya usan las descargas.
//
// Antes esto solo pasaba solo, escondido dentro del primer mensaje con imagen
// — funcionaba, pero el usuario veía un chat colgado sin explicación. El
// registro automático SIGUE existiendo como respaldo (cubre el caso de
// instalar Ollama después de bajar el modelo); esto le da además una vía
// visible y deliberada. Ver DECISIONS.md.
router.post('/models/vision/register', authMiddleware, adminMiddleware, (req, res) => {
  ensureVisionModelRegistered().catch((err) => {
    console.error('[models.routes] registro de visión falló:', err.message);
  });
  res.json({ ok: true, started: true });
});

// ─── GET /models/:id/download/status — progreso de una descarga puntual.
router.get('/models/:id/download/status', authMiddleware, (req, res) => {
  const state = getDownloadState(req.params.id);
  res.json({ ok: true, state });
});

// SSE con el estado de todas las descargas: máximo 2 mensajes por segundo y solo
// si cambió. Se autentica por header, así que el cliente usa fetch.
const DOWNLOADS_STREAM_MS = 500;
const DOWNLOADS_PING_MS = 15000;

router.get('/models/downloads/stream', authMiddleware, (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive'
  });
  let last = '';
  let lastWrite = 0;
  const tick = () => {
    if (res.writableEnded || res.destroyed) return;
    const payload = JSON.stringify({ downloads: getAllDownloadStates() });
    const now = Date.now();
    if (payload !== last) {
      last = payload;
      lastWrite = now;
      res.write(`data: ${payload}\n\n`);
    } else if (now - lastWrite >= DOWNLOADS_PING_MS) {
      lastWrite = now;
      res.write(': ping\n\n');
    }
  };
  tick();
  const timer = setInterval(tick, DOWNLOADS_STREAM_MS);
  res.on('close', () => clearInterval(timer));
});

module.exports = router;
