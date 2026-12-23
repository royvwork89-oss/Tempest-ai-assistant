'use strict';

const fs = require('fs');
const { isSafeSegment, isValidNewName } = require('../utils/pathSegment');

const ID_FIELDS = ['projectId', 'chatId', 'oldProjectId', 'newProjectId', 'oldChatId', 'newChatId'];

function invalidField(source) {
  return ID_FIELDS.find((field) => {
    const value = source?.[field];
    if (value === undefined || value === null || value === '') return false;
    return !isSafeSegment(value);
  });
}

function removeUploads(req) {
  const files = [req.file, ...(Array.isArray(req.files) ? req.files : [])].filter(Boolean);
  for (const file of files) {
    try { fs.unlinkSync(file.path); } catch { /* el temporal ya no existe */ }
  }
}

function reject(req, res, field) {
  removeUploads(req);
  return res.status(400).json({ ok: false, error: `Identificador no válido: ${field}` });
}

function validateIds(req, res, next) {
  const field = invalidField(req.body) || invalidField(req.query);
  if (field) return reject(req, res, field);
  return next();
}

function requireNewName(field) {
  return (req, res, next) => {
    const value = req.body?.[field];
    if (value && !isValidNewName(value)) return reject(req, res, field);
    return next();
  };
}

function validateProjectParam(req, res, next, value) {
  if (!isSafeSegment(value)) return reject(req, res, 'projectId');
  return next();
}

module.exports = { validateIds, validateProjectParam, requireNewName };
