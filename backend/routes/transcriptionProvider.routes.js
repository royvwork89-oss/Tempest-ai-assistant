'use strict';

const fs = require('fs');
const express = require('express');
const router = express.Router();
const { authMiddleware, adminMiddleware } = require('../middleware/auth.middleware');
const settings = require('../services/settings.service');
const whisper = require('../services/transcription/provider.whisper');
const nemo = require('../services/transcription/provider.nemo');

const { localNemoPaths } = require('../middleware/localPaths.middleware');

const PROVIDERS = [
  { id: 'whisper', label: 'Whisper (whisper.cpp)', module: whisper },
  { id: 'nemo', label: 'NVIDIA NeMo Speech (experimental)', module: nemo }
];

function pathExists(value) {
  return Boolean(value) && fs.existsSync(value);
}

function buildState() {
  const exePath = settings.getNemoSpeechExePath();
  const modelPath = settings.getNemoSpeechModelPath();
  return {
    ok: true,
    provider: settings.getTranscriptionProviderId(),
    providers: PROVIDERS.map((p) => {
      const missing = p.module.getMissingComponents();
      return { id: p.id, label: p.label, available: missing.length === 0, missing };
    }),
    nemo: {
      exePath,
      modelPath,
      exeExists: pathExists(exePath),
      modelExists: pathExists(modelPath)
    }
  };
}

router.get('/transcription/provider', authMiddleware, (req, res) => {
  try {
    res.json(buildState());
  } catch (err) {
    console.error('[transcription-provider] Error:', err);
    res.status(500).json({ ok: false, error: 'No se pudo leer el proveedor de transcripción' });
  }
});

router.put('/transcription/provider', authMiddleware, adminMiddleware, localNemoPaths, (req, res) => {
  const { provider, nemoSpeechExePath, nemoSpeechModelPath } = req.body || {};
  try {
    if (!PROVIDERS.some((p) => p.id === provider)) {
      throw new Error(`Proveedor de transcripción inválido: "${provider}" (válidos: ${PROVIDERS.map((p) => p.id).join(', ')})`);
    }
    const exePath = nemoSpeechExePath !== undefined ? nemoSpeechExePath : settings.getNemoSpeechExePath();
    const modelPath = nemoSpeechModelPath !== undefined ? nemoSpeechModelPath : settings.getNemoSpeechModelPath();

    if (nemoSpeechExePath !== undefined) settings.setNemoSpeechExePath(nemoSpeechExePath);
    if (nemoSpeechModelPath !== undefined) settings.setNemoSpeechModelPath(nemoSpeechModelPath);

    if (provider === 'nemo' && (!pathExists(exePath) || !pathExists(modelPath))) {
      const faltan = [];
      if (!pathExists(exePath)) faltan.push('el ejecutable nemo-speech');
      if (!pathExists(modelPath)) faltan.push('el modelo ASR (.gguf)');
      return res.status(409).json({ ok: false, error: `No se puede activar NeMo: no se encontró ${faltan.join(' ni ')} en disco.` });
    }

    settings.setTranscriptionProviderId(provider);
    res.json(buildState());
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

module.exports = router;
