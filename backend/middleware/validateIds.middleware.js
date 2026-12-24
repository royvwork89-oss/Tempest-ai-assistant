'use strict';

const fs = require('fs');
const { isSafeSegment, isValidNewName, isReservedProject } = require('../utils/pathSegment');
const memory = require('../services/memory.service');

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

function requestTarget(req) {
  return {
    userId: req.user?.id || memory.DEFAULT_USER_ID,
    projectId: req.body?.projectId || req.query?.projectId,
    chatId: req.body?.chatId || req.query?.chatId || memory.DEFAULT_CHAT_ID
  };
}

function projectExists(target) {
  return isReservedProject(target.projectId) || memory.listProjects(target).includes(target.projectId);
}

function rejectMissing(req, res) {
  removeUploads(req);
  return res.status(404).json({ ok: false, error: 'chat_missing', message: 'Este chat o proyecto ya no existe.' });
}

function requireExistingProject(req, res, next) {
  const target = requestTarget(req);
  if (target.projectId && !projectExists(target)) return rejectMissing(req, res);
  return next();
}

function requireExistingChat(req, res, next) {
  const target = requestTarget(req);
  if (!target.projectId) return next();
  const found = target.chatId === memory.DEFAULT_CHAT_ID ? projectExists(target) : memory.chatExists(target);
  if (!found) return rejectMissing(req, res);
  return next();
}

function requireExistingProjectParam(req, res, next) {
  const target = { userId: req.user?.id || memory.DEFAULT_USER_ID, projectId: req.params.projectId };
  if (target.projectId === memory.DEFAULT_PROJECT_ID || projectExists(target)) return next();
  return res.status(404).json({ ok: false, code: 'chat_missing', error: 'Este proyecto ya no existe.' });
}

module.exports = { validateIds, validateProjectParam, requireNewName, requireExistingChat, requireExistingProject, requireExistingProjectParam };
