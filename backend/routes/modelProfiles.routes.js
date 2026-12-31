'use strict';

const fs = require('fs');
const express = require('express');
const router = express.Router();
const { authMiddleware, adminMiddleware } = require('../middleware/auth.middleware');
const profiles = require('../services/profiles/profile.service');
const activation = require('../services/profiles/profile.activation');
const access = require('../services/modelAccess.service');
const lifecycle = require('../services/engine/model.lifecycle');
const { estimateFunctions } = require('../services/profiles/profile.estimate');
const engine = require('../services/engine/nodeLlamaCpp.engine');
const { validateModelFile } = require('../services/localai/model.paths');

const { localProfilePaths, localInspectPath } = require('../middleware/localPaths.middleware');

const STATUS_BY_CODE = {
  VALIDATION: 400,
  NOT_FOUND: 404,
  MODEL_MISSING: 422,
  NO_GENERAL_MODEL: 409,
  ACTIVE_PROFILE: 409,
  AUTO_PROFILE: 409,
  NOT_AUTO: 409,
  NOT_ALLOWED: 403,
  MODEL_BUSY: 409
};

function fail(res, err) {
  const status = STATUS_BY_CODE[err.code] || 500;
  if (status === 500) console.error('[model-profiles] Error:', err);
  res.status(status).json({ ok: false, error: err.message, code: err.code, details: err.details });
}

function summary(state, user) {
  return {
    ok: true,
    mode: state.mode,
    activeProfileId: state.activeProfileId,
    lastGoodProfileId: state.lastGoodProfileId,
    hardwareChoice: state.hardwareChoice,
    detected: state.detected,
    profiles: state.profiles.filter((p) => access.canUse(user, p.id)).map((p) => ({
      id: p.id,
      name: p.name,
      origin: p.origin,
      hardwareClass: p.origin === 'auto' ? p.hardwareClass : undefined,
      active: p.id === state.activeProfileId
    }))
  };
}

router.get('/model-profiles', authMiddleware, (req, res) => {
  try { res.json(summary(profiles.getState(), req.user)); } catch (err) { fail(res, err); }
});

// Funciones de un perfil con sus disparadores (registro único del router).
router.get('/model-profiles/functions', authMiddleware, (req, res) => {
  const { FUNCTIONS } = require('../services/model.router/function.registry');
  res.json({ ok: true, functions: FUNCTIONS.map(({ key, label, kind, triggers, signals }) => ({ key, label, kind, triggers, signals })) });
});

// Qué función correspondería a un mensaje; no carga ni elige modelo.
router.post('/model-profiles/route-preview', authMiddleware, (req, res) => {
  const { classify } = require('../services/model.router');
  const message = String((req.body && req.body.message) || '').slice(0, 2000);
  const mode = req.body && req.body.mode === 'coder' ? 'coder' : 'general';
  const { fn, trigger, reason } = classify({ rawMessage: message, mode });
  res.json({ ok: true, fn, trigger, reason });
});

// Modelos de chat que un perfil puede usar: los del catálogo con su archivo en disco o sin él.
router.get('/model-profiles/options', authMiddleware, (req, res) => {
  try {
    const { getCatalog } = require('../services/localai/models.catalog');
    const { checkModelsInventory } = require('../services/localai/models.inventory');
    const { getKnownModelIds } = require('../services/localai.service');
    const { getHardwareProfile } = require('../services/settings.service');
    const hardwareClass = getHardwareProfile();
    const known = new Set(getKnownModelIds());
    const exists = new Map(checkModelsInventory(hardwareClass).checked.map((m) => [m.modelId, m.exists]));
    const models = getCatalog(hardwareClass)
      .filter((m) => known.has(m.modelId) && m.group === 'general')
      .map((m) => ({
        modelId: m.modelId,
        label: m.label,
        sizeBytes: m.sizeBytes || null,
        exists: exists.get(m.modelId) ?? false
      }));
    const autoGeneralId = profiles.autoGeneralModelId();
    res.json({ ok: true, models, autoGeneralReady: exists.get(autoGeneralId) ?? false });
  } catch (err) { fail(res, err); }
});

// VRAM para la que está pensado cada automático.
const AUTO_VRAM_GB = { laptop: 6, desktop: 12 };

router.get('/model-profiles/recommended', authMiddleware, (req, res) => {
  try {
    const { getCatalog } = require('../services/localai/models.catalog');
    const { checkModelsInventory } = require('../services/localai/models.inventory');
    const state = profiles.getState();
    const detected = state.detected || {};
    const { getHardwareProfile, skipsRecommendedProfile } = require('../services/settings.service');
    const chosen = getHardwareProfile();
    const showAll = req.user.role === 'admin' && state.mode === 'advanced';
    const cards = state.profiles.filter((p) => p.origin === 'auto' && access.canUse(req.user, p.id)
      && (showAll || (skipsRecommendedProfile()
        ? p.id === state.activeProfileId && state.hardwareChoice === 'user'
        : p.hardwareClass === chosen || p.id === state.activeProfileId))).map((p) => {
      const modelId = profiles.defaultModelIdFor(p);
      const entry = getCatalog(p.hardwareClass).find((m) => m.modelId === modelId);
      const exists = checkModelsInventory(p.hardwareClass).checked.some((m) => m.modelId === modelId && m.exists);
      const minVramGb = AUTO_VRAM_GB[p.hardwareClass];
      return {
        id: p.id,
        name: p.name,
        active: p.id === state.activeProfileId,
        recommended: p.hardwareClass === detected.hardwareClass,
        minVramGb,
        // Margen de 0.5 GiB: las tarjetas informan algo menos de su tamaño nominal.
        minVramBytes: (minVramGb - 0.5) * 1024 ** 3,
        model: { modelId, label: entry ? entry.label : modelId, sizeBytes: (entry && entry.sizeBytes) || null, exists }
      };
    });
    res.json({ ok: true, gpuName: detected.gpuName || null, vramTotalBytes: detected.vramTotalBytes || null, cards });
  } catch (err) { fail(res, err); }
});

router.post('/model-profiles/detect', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const result = await profiles.refreshDetection();
    if (!result) return res.status(500).json({ ok: false, error: 'No se pudo detectar el equipo' });
    res.json({ ok: true, ...result });
  } catch (err) { fail(res, err); }
});

router.put('/model-profiles/mode', authMiddleware, adminMiddleware, (req, res) => {
  try {
    profiles.setMode(req.body && req.body.mode);
    res.json(summary(profiles.getState(), req.user));
  } catch (err) { fail(res, err); }
});

router.post('/model-profiles/estimate', authMiddleware, adminMiddleware, localProfilePaths, async (req, res) => {
  try {
    const functions = req.body && req.body.functions;
    if (!functions || typeof functions !== 'object') {
      return res.status(400).json({ ok: false, error: 'Falta "functions"' });
    }
    const result = await estimateFunctions(functions, { engine, parallel: req.body.parallel === true });
    res.json({ ok: true, ...result });
  } catch (err) { fail(res, err); }
});

router.post('/model-profiles/auto', authMiddleware, adminMiddleware, (req, res) => {
  try {
    const { checkModelsInventory } = require('../services/localai/models.inventory');
    const { getHardwareProfile } = require('../services/settings.service');
    const exists = new Map(checkModelsInventory(getHardwareProfile()).checked.map((m) => [m.modelId, m.exists]));
    const profile = profiles.createAutoFromDownloads(exists);
    res.status(201).json({ ok: true, profile });
  } catch (err) { fail(res, err); }
});

router.post('/model-profiles/import', authMiddleware, adminMiddleware, (req, res) => {
  try {
    const profile = profiles.importProfile(req.body);
    res.status(201).json({ ok: true, profile });
  } catch (err) { fail(res, err); }
});

router.get('/model-profiles/:id/export', authMiddleware, adminMiddleware, (req, res) => {
  try {
    res.json({ ok: true, profile: profiles.exportProfile(req.params.id) });
  } catch (err) { fail(res, err); }
});

router.get('/model-access/:type/:id', authMiddleware, adminMiddleware, (req, res) => {
  try {
    res.json({ ok: true, modelProfiles: access.getAccess(req.params.type, req.params.id) });
  } catch (err) { fail(res, err); }
});

router.put('/model-access/:type/:id', authMiddleware, adminMiddleware, (req, res) => {
  try {
    const modelProfiles = access.setAccess(req.params.type, req.params.id, req.body && req.body.modelProfiles);
    res.json({ ok: true, modelProfiles });
  } catch (err) { fail(res, err); }
});

router.get('/model-profiles/:id', authMiddleware, adminMiddleware, (req, res) => {
  const profile = profiles.getProfile(req.params.id);
  if (!profile) return res.status(404).json({ ok: false, error: `No existe el perfil "${req.params.id}"`, code: 'NOT_FOUND' });
  res.json({ ok: true, profile, active: profiles.getState().activeProfileId === profile.id, loadModelId: profiles.defaultModelIdFor(profile) });
});

router.post('/model-profiles', authMiddleware, adminMiddleware, localProfilePaths, (req, res) => {
  try {
    const profile = profiles.createProfile(req.body || {});
    res.status(201).json({ ok: true, profile });
  } catch (err) { fail(res, err); }
});

router.put('/model-profiles/:id', authMiddleware, adminMiddleware, localProfilePaths, (req, res) => {
  try {
    const profile = profiles.updateProfile(req.params.id, req.body || {});
    res.json({ ok: true, profile });
  } catch (err) { fail(res, err); }
});

router.put('/model-profiles/:id/functions/:key', authMiddleware, adminMiddleware, (req, res) => {
  try {
    res.json({ ok: true, profile: profiles.setAutoFunction(req.params.id, req.params.key, req.body?.enabled) });
  } catch (err) { fail(res, err); }
});

router.delete('/model-profiles/:id', authMiddleware, adminMiddleware, (req, res) => {
  try {
    profiles.deleteProfile(req.params.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.post('/model-profiles/:id/duplicate', authMiddleware, adminMiddleware, (req, res) => {
  try {
    const { checkModelsInventory } = require('../services/localai/models.inventory');
    const source = profiles.getProfile(req.params.id);
    const hardwareClass = source ? source.hardwareClass : 'desktop';
    const exists = new Map(checkModelsInventory(hardwareClass).checked.map((m) => [m.modelId, m.exists]));
    res.status(201).json({ ok: true, profile: profiles.duplicateProfile(req.params.id, exists, req.body && req.body.name) });
  } catch (err) { fail(res, err); }
});

router.post('/model-profiles/:id/restore', authMiddleware, adminMiddleware, (req, res) => {
  try {
    res.json({ ok: true, profile: profiles.restoreAutoProfile(req.params.id) });
  } catch (err) { fail(res, err); }
});

router.post('/model-profiles/:id/activate', authMiddleware, (req, res) => {
  try {
    if (!access.canUse(req.user, req.params.id)) {
      return res.status(403).json({ ok: false, error: 'No tienes permiso para usar este perfil', code: 'NOT_ALLOWED' });
    }
    if (req.user.role !== 'admin' && (lifecycle.getState().activeLeases > 0 || activation.getActivationState().pendingProfileId)) {
      return res.status(409).json({ ok: false, error: 'El modelo está ocupado. Intenta de nuevo cuando termine la respuesta en curso.', code: 'MODEL_BUSY' });
    }
    res.status(202).json({ ok: true, ...activation.requestActivation(req.params.id) });
  } catch (err) { fail(res, err); }
});

router.post('/model-files/inspect', authMiddleware, adminMiddleware, localInspectPath, async (req, res) => {
  try {
    const { resolveModelPath, getKnownModelIds } = require('../services/localai.service');
    const { MODEL_CONTEXT_SIZES } = require('../services/localai/token.profiles');
    const modelId = req.body && req.body.modelId;
    if (modelId !== undefined && !getKnownModelIds().includes(modelId)) {
      return res.status(400).json({ ok: false, error: 'Modelo desconocido' });
    }
    const filePath = modelId ? resolveModelPath(modelId) : (req.body && req.body.path);
    if (!modelId) {
      const reason = validateModelFile(filePath);
      if (reason === 'El archivo no existe') return res.status(404).json({ ok: false, error: reason });
      if (reason) return res.status(400).json({ ok: false, error: reason });
    } else if (!fs.existsSync(filePath)) {
      return res.status(404).json({ ok: false, error: 'El archivo no existe' });
    }
    const info = await engine.inspectModel(filePath);
    const { suggestWindow } = require('../services/engine/window.fit');
    info.windowThatFits = await suggestWindow({ engine, modelPath: filePath, gpuLayers: info.suggested.gpuLayers, trainContext: info.trainContextSize });
    if (modelId && MODEL_CONTEXT_SIZES[modelId]) {
      info.suggested.contextSize = MODEL_CONTEXT_SIZES[modelId];
      info.suggested.contextOrigin = 'suggested';
    } else {
      info.suggested.contextSize = Math.min(info.suggested.contextSize, info.windowThatFits);
      info.suggested.contextOrigin = 'suggested';
    }
    res.json({ ok: true, info });
  } catch (err) {
    res.status(422).json({ ok: false, error: `No se pudo leer el archivo como GGUF: ${err.message}` });
  }
});

module.exports = router;
