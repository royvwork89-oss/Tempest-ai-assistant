'use strict';

const { verifyFileTicket } = require('../services/auth.service');
const { authMiddleware } = require('./auth.middleware');
const fileOwner = require('../services/fileOwner.service');

function normalizeFilePath(value) {
  try {
    return decodeURIComponent(String(value).split('?')[0]);
  } catch {
    return null;
  }
}

// Acepta la sesión normal o un permiso de un solo archivo en ?t=.
function fileAccess(req, res, next) {
  const ticket = req.query.t;
  if (ticket) {
    const filePath = normalizeFilePath(req.originalUrl);
    if (filePath && verifyFileTicket(String(ticket), filePath)) return next();
    return res.status(401).json({ ok: false, error: 'El enlace caducó. Vuelve a abrirlo desde Tempest.' });
  }
  return authMiddleware(req, res, () => {
    const filePath = normalizeFilePath(req.originalUrl);
    if (filePath && fileOwner.canRead(req.user, filePath)) return next();
    return res.status(404).json({ ok: false, error: 'Archivo no encontrado' });
  });
}

module.exports = { fileAccess, normalizeFilePath };
