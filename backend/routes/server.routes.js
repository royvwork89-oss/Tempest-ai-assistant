'use strict';

const express = require('express');
const router = express.Router();
const { authMiddleware, adminMiddleware } = require('../middleware/auth.middleware');
const { getServerMode, setServerMode, getTlsMode, setTlsMode, getSessionHours, setSessionHours, SESSION_HOURS_MAX } = require('../services/settings.service');
const tlsService = require('../services/tls.service');
const { hasDefaultAdminPassword } = require('../services/auth.service');
const network = require('../services/network.service');
const { version } = require('../../package.json');

const { API_VERSION } = require('../config/apiVersion');

router.get('/version', (req, res) => {
  res.json({ ok: true, app: version, api: API_VERSION });
});

async function status() {
  const enabled = getServerMode();
  const tls = getTlsMode();
  const { requested, active, tlsRequested, tlsActive, tlsError } = network.state();
  return {
    ok: true,
    enabled,
    active,
    tls,
    tlsActive,
    tlsError,
    fingerprint: tls ? tlsService.currentFingerprint() : null,
    restartNeeded: enabled !== requested || (enabled && tls !== tlsRequested),
    addresses: network.lanAddresses(),
    defaultPassword: await hasDefaultAdminPassword()
  };
}

router.get('/server-mode', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    res.json(await status());
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.put('/server-mode', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { enabled, tls } = req.body || {};
    const given = [enabled, tls].filter((value) => value !== undefined);
    if (!given.length || given.some((value) => typeof value !== 'boolean')) {
      return res.status(400).json({ ok: false, error: 'Falta "enabled"' });
    }
    if (enabled && await hasDefaultAdminPassword()) {
      return res.status(409).json({ ok: false, code: 'DEFAULT_PASSWORD', error: 'Cambia la contraseña "admin" antes de abrir Tempest a la red.' });
    }
    if (enabled && getSessionHours() === 0) {
      return res.status(409).json({ ok: false, code: 'SESSION_NEVER_EXPIRES', error: 'Pon un número de horas en «Sesión» antes de abrir Tempest a la red.' });
    }
    if (tls) tlsService.loadOrCreate();
    if (tls !== undefined) setTlsMode(tls);
    if (enabled !== undefined) setServerMode(enabled);
    res.json(await status());
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.get('/session-duration', authMiddleware, adminMiddleware, (req, res) => {
  res.json({ ok: true, hours: getSessionHours() });
});

router.put('/session-duration', authMiddleware, adminMiddleware, (req, res) => {
  const { hours } = req.body || {};
  if (!Number.isInteger(hours) || hours < 0 || hours > SESSION_HOURS_MAX) {
    return res.status(400).json({ ok: false, error: `Indica un número entero de horas entre 0 y ${SESSION_HOURS_MAX}.` });
  }
  if (hours === 0 && getServerMode()) {
    return res.status(409).json({ ok: false, code: 'SERVER_MODE', error: 'Con el modo servidor activo la sesión debe cerrarse sola: elige un número de horas.' });
  }
  setSessionHours(hours);
  res.json({ ok: true, hours });
});

module.exports = router;
