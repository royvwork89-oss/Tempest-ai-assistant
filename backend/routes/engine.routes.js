'use strict';

const express = require('express');
const router = express.Router();
const { authMiddleware, adminMiddleware } = require('../middleware/auth.middleware');
const lifecycle = require('../services/engine/model.lifecycle');
const registry = require('../services/engine/engine.registry');
const settings = require('../services/settings.service');
const profiles = require('../services/profiles/profile.service');
const activation = require('../services/profiles/profile.activation');
const residency = require('../services/engine/gpu.residency');
const installer = require('../services/engine/localai.installer');
const pythonRuntime = require('../services/engine/python.runtime');

const { localEnginePath } = require('../middleware/localPaths.middleware');

let _loggedError = null;

// Estado del modelo para la interfaz: no depende del motor que lo ejecute.
router.get('/engine/status', authMiddleware, async (req, res) => {
  const model = lifecycle.getState();
  if (model.error !== _loggedError) {
    _loggedError = model.error;
    if (model.error) console.warn(`[engine] Estado de error: ${model.error} · motor ${model.engine.id} · modelo ${model.activePath || 'ninguno'}`);
  }
  const profileState = profiles.getState();
  const activationState = activation.getActivationState();
  const active = profiles.getActiveProfile();
  const residencyState = await residency.getResidencyState();

  res.json({
    ok: true,
    state: model.state,
    progress: model.progress,
    error: model.error,
    engine: model.engine,
    activeEngineId: model.engine.id,
    activeModelPath: model.activePath,
    pendingModelPath: model.pendingPath,
    activeProfileId: profileState.activeProfileId,
    activeProfileName: active ? active.name : null,
    lastGoodProfileId: profileState.lastGoodProfileId,
    pendingProfileId: activationState.pendingProfileId,
    queuedProfileId: activationState.queuedProfileId,
    rolledBackFrom: activationState.rolledBackFrom,
    activationError: activationState.lastError,
    mode: profileState.mode,
    hardwareClass: active ? active.hardwareClass : null,
    detected: profileState.detected,
    parallel: residencyState.parallel,
    parallelDegraded: residencyState.parallelDegraded,
    parallelDegradedReason: residencyState.parallelDegradedReason,
    residents: residencyState.residents
  });
});

// Motores de chat disponibles. La ruta del ejecutable solo se muestra al administrador.
router.get('/engine/list', authMiddleware, async (req, res) => {
  try {
    const isAdmin = req.user && req.user.role === 'admin';
    const engines = (await registry.listEngines()).map((e) => {
      if (isAdmin) return e;
      const { exePath, port, detail, checksumFile, ...rest } = e;
      return rest;
    });
    res.json({ ok: true, activeEngineId: lifecycle.getActiveEngineId(), engines });
  } catch (err) {
    console.error('[engine] Error listando motores:', err);
    res.status(500).json({ ok: false, error: 'No se pudo leer la lista de motores' });
  }
});

router.put('/engine/localai', authMiddleware, adminMiddleware, localEnginePath, async (req, res) => {
  const { exePath, port } = req.body || {};
  try {
    if (exePath === undefined && port === undefined) throw new Error('Falta "exePath" o "port"');
    if (exePath !== undefined) settings.setLocalAiExePath(exePath);
    if (port !== undefined) settings.setLocalAiPort(port);
    const engines = await registry.listEngines();
    res.json({ ok: true, activeEngineId: lifecycle.getActiveEngineId(), engines });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

router.get('/engine/localai/install', authMiddleware, adminMiddleware, (req, res) => {
  res.json({ ok: true, info: installer.getInfo(), state: installer.getState() });
});

router.post('/engine/localai/install', authMiddleware, adminMiddleware, (req, res) => {
  if (!req.body || req.body.confirm !== true) return res.status(400).json({ ok: false, error: 'Falta la confirmación de la descarga' });
  installer.start();
  res.status(202).json({ ok: true, state: installer.getState() });
});

router.delete('/engine/localai/install', authMiddleware, adminMiddleware, (req, res) => {
  res.json({ ok: true, cancelled: installer.cancel() });
});

router.delete('/engine/localai', authMiddleware, adminMiddleware, async (req, res) => {
  if (lifecycle.getActiveEngineId() === 'localai' && lifecycle.getActiveModel()) {
    return res.status(409).json({ ok: false, error: 'LocalAI está en uso: activa un perfil con otro motor antes de quitarlo' });
  }
  try {
    installer.remove();
    res.json({ ok: true, engines: await registry.listEngines() });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

router.get('/engine/python/install', authMiddleware, adminMiddleware, async (req, res) => {
  res.json({ ok: true, info: await pythonRuntime.getInfo(), state: pythonRuntime.getState() });
});

router.post('/engine/python/install', authMiddleware, adminMiddleware, (req, res) => {
  if (!req.body || req.body.confirm !== true) return res.status(400).json({ ok: false, error: 'Falta la confirmación de la descarga' });
  pythonRuntime.start();
  res.status(202).json({ ok: true, state: pythonRuntime.getState() });
});

router.delete('/engine/python/install', authMiddleware, adminMiddleware, (req, res) => {
  res.json({ ok: true, cancelled: pythonRuntime.cancel() });
});

router.delete('/engine/python', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    await pythonRuntime.remove();
    res.json({ ok: true, engines: await registry.listEngines() });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

module.exports = router;
