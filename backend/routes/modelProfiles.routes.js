'use strict';

const fs = require('fs');
const express = require('express');
const router = express.Router();
const { authMiddleware, adminMiddleware } = require('../middleware/auth.middleware');
const profiles = require('../services/profiles/profile.service');
const activation = require('../services/profiles/profile.activation');
const { estimateFunctions } = require('../services/profiles/profile.estimate');
const engine = require('../services/engine/nodeLlamaCpp.engine');
const { validateModelFile } = require('../services/localai/model.paths');

const STATUS_BY_CODE = {
  VALIDATION: 400,
  NOT_FOUND: 404,
  ACTIVE_PROFILE: 409,
  AUTO_PROFILE: 409,
  NOT_AUTO: 409
};

function fail(res, err) {
  const status = STATUS_BY_CODE[err.code] || 500;
  if (status === 500) console.error('[model-profiles] Error:', err);
  res.status(status).json({ ok: false, error: err.message, code: err.code, details: err.details });
}

function summary(state) {
  return {
    ok: true,
    mode: state.mode,
    activeProfileId: state.activeProfileId,
    lastGoodProfileId: state.lastGoodProfileId,
    hardwareChoice: state.hardwareChoice,
    detected: state.detected,
    profiles: state.profiles.map((p) => ({
      id: p.id,
      name: p.name,
      origin: p.origin,
      active: p.id === state.activeProfileId
    }))
  };
}

router.get('/model-profiles', authMiddleware, (req, res) => {
  try { res.json(summary(profiles.getState())); } catch (err) { fail(res, err); }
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
    res.json({ ok: true, models });
  } catch (err) { fail(res, err); }
});

router.put('/model-profiles/mode', authMiddleware, adminMiddleware, (req, res) => {
  try {
    profiles.setMode(req.body && req.body.mode);
    res.json(summary(profiles.getState()));
  } catch (err) { fail(res, err); }
});

router.post('/model-profiles/estimate', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const functions = req.body && req.body.functions;
    if (!functions || typeof functions !== 'object') {
      return res.status(400).json({ ok: false, error: 'Falta "functions"' });
    }
    const result = await estimateFunctions(functions, { engine });
    res.json({ ok: true, ...result });
  } catch (err) { fail(res, err); }
});

router.get('/model-profiles/:id', authMiddleware, (req, res) => {
  const profile = profiles.getProfile(req.params.id);
  if (!profile) return res.status(404).json({ ok: false, error: `No existe el perfil "${req.params.id}"`, code: 'NOT_FOUND' });
  res.json({ ok: true, profile, active: profiles.getState().activeProfileId === profile.id });
});

router.post('/model-profiles', authMiddleware, adminMiddleware, (req, res) => {
  try {
    const profile = profiles.createProfile(req.body || {});
    res.status(201).json({ ok: true, profile });
  } catch (err) { fail(res, err); }
});

router.put('/model-profiles/:id', authMiddleware, adminMiddleware, (req, res) => {
  try {
    const profile = profiles.updateProfile(req.params.id, req.body || {});
    res.json({ ok: true, profile });
  } catch (err) { fail(res, err); }
});

router.delete('/model-profiles/:id', authMiddleware, adminMiddleware, (req, res) => {
  try {
    profiles.deleteProfile(req.params.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.post('/model-profiles/:id/restore', authMiddleware, adminMiddleware, (req, res) => {
  try {
    res.json({ ok: true, profile: profiles.restoreAutoProfile(req.params.id) });
  } catch (err) { fail(res, err); }
});

router.post('/model-profiles/:id/activate', authMiddleware, adminMiddleware, (req, res) => {
  try {
    res.status(202).json({ ok: true, ...activation.requestActivation(req.params.id) });
  } catch (err) { fail(res, err); }
});

router.post('/model-files/inspect', authMiddleware, adminMiddleware, async (req, res) => {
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
    if (modelId && MODEL_CONTEXT_SIZES[modelId]) {
      info.suggested.contextSize = MODEL_CONTEXT_SIZES[modelId];
      info.suggested.contextOrigin = 'suggested';
    } else {
      info.suggested.contextOrigin = 'read';
    }
    res.json({ ok: true, info });
  } catch (err) {
    res.status(422).json({ ok: false, error: `No se pudo leer el archivo como GGUF: ${err.message}` });
  }
});

module.exports = router;
