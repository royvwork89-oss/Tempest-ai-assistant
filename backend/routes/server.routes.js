'use strict';

const express = require('express');
const router = express.Router();
const { authMiddleware, adminMiddleware } = require('../middleware/auth.middleware');
const { getServerMode, setServerMode } = require('../services/settings.service');
const { hasDefaultAdminPassword } = require('../services/auth.service');
const network = require('../services/network.service');
const { version } = require('../../package.json');

// Sube solo cuando cambia el contrato entre la interfaz y el servidor.
const API_VERSION = 1;

router.get('/version', (req, res) => {
  res.json({ ok: true, app: version, api: API_VERSION });
});

async function status() {
  const enabled = getServerMode();
  const active = network.isServing();
  return {
    ok: true,
    enabled,
    active,
    restartNeeded: enabled !== active,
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
    const enabled = req.body?.enabled;
    if (typeof enabled !== 'boolean') return res.status(400).json({ ok: false, error: 'Falta "enabled"' });
    if (enabled && await hasDefaultAdminPassword()) {
      return res.status(409).json({ ok: false, code: 'DEFAULT_PASSWORD', error: 'Cambia la contraseña "admin" antes de abrir Tempest a la red.' });
    }
    setServerMode(enabled);
    res.json(await status());
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

module.exports = router;
