'use strict';

const express = require('express');
const router = express.Router();
const { authMiddleware, adminMiddleware } = require('../middleware/auth.middleware');
const { getServerMode, setServerMode, getTlsMode, setTlsMode } = require('../services/settings.service');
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
    if (tls) tlsService.loadOrCreate();
    if (tls !== undefined) setTlsMode(tls);
    if (enabled !== undefined) setServerMode(enabled);
    res.json(await status());
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;
