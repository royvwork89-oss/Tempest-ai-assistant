'use strict';

const express = require('express');
const router  = express.Router();
const { authMiddleware, adminMiddleware } = require('../middleware/auth.middleware');
const { listUsers } = require('../services/auth.service');
const { getUsage, isValidRange } = require('../services/usage.service');
const { FUNCTIONS } = require('../services/model.router/function.registry');
const { localStamp } = require('../utils/logger');
const { getTokenMetrics } = require('../services/localai.service');

router.get('/localai/metrics', authMiddleware, adminMiddleware, (req, res) => {
  const tokens = getTokenMetrics();
  res.json({ ok: true, tokens, requests: {} });
});

const FUNCTION_LABELS = {
  ...Object.fromEntries(FUNCTIONS.map((f) => [f.key, f.label])),
  direct: 'Sin modelo',
  vision: 'Imagen adjunta',
  other: 'Otra'
};

router.get('/usage/summary', authMiddleware, adminMiddleware, (req, res) => {
  const { from, to } = req.query;
  if (!isValidRange(from, to)) {
    return res.status(400).json({ ok: false, error: 'Fechas no válidas (máximo 366 días)' });
  }
  try {
    const created = new Map(listUsers().map((u) => [u.id, u.createdAt ? localStamp(new Date(u.createdAt)).slice(0, 10) : '']));
    const { rows, today } = getUsage(from, to);
    res.json({
      ok: true,
      today,
      rows: rows.map((row) => ({
        ...row,
        label: FUNCTION_LABELS[row.fn] || row.fn,
        removed: !created.has(row.userId) || row.day < created.get(row.userId)
      }))
    });
  } catch (err) {
    console.error('[usage] no se pudo armar el resumen:', err.message);
    res.status(500).json({ ok: false, error: 'No se pudo leer el uso' });
  }
});

module.exports = router;