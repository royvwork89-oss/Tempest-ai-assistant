'use strict';

const express = require('express');
const router = express.Router();
const { login, createUser, deleteUser, listUsers, createFileTicket, getUserResponseLanguage, setUserResponseLanguage } = require('../services/auth.service');
const { isResponseLanguage, resolveResponseLanguage } = require('../config/language');
const { authMiddleware, adminMiddleware } = require('../middleware/auth.middleware');
const { normalizeFilePath } = require('../middleware/fileAccess.middleware');
const { loginLimit } = require('../middleware/loginLimit.middleware');
const fileOwner = require('../services/fileOwner.service');

// Login
router.post('/auth/login', loginLimit, async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ ok: false, error: 'Usuario y contraseña requeridos' });
    }
    const result = await login(username, password);
    if (!result) {
      return res.status(401).json({ ok: false, error: 'Credenciales incorrectas' });
    }
    res.json({ ok: true, token: result.token, user: result.user });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Logout (el frontend elimina el token)
router.post('/auth/logout', authMiddleware, (req, res) => {
  res.json({ ok: true });
});

router.post('/auth/file-ticket', authMiddleware, (req, res) => {
  const filePath = normalizeFilePath(req.body?.path || '');
  if (!filePath || !/^\/(documents|outputs)\//.test(filePath)) {
    return res.status(400).json({ ok: false, error: 'Ruta no válida' });
  }
  if (!fileOwner.canRead(req.user, filePath)) {
    return res.status(404).json({ ok: false, error: 'Archivo no encontrado' });
  }
  res.json({ ok: true, ticket: createFileTicket(filePath) });
});

// Listar usuarios (solo admin)
router.get('/auth/users', authMiddleware, adminMiddleware, (req, res) => {
  try {
    res.json({ ok: true, users: listUsers() });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Crear usuario (solo admin)
router.post('/auth/users', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { username, password, role } = req.body;
    if (!username || !password) {
      return res.status(400).json({ ok: false, error: 'Usuario y contraseña requeridos' });
    }
    const user = await createUser(username, password, role || 'user');
    res.json({ ok: true, user });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});
// Cambiar contraseña (el usuario cambia la suya, o admin cambia la de cualquiera)
router.patch('/auth/users/:username/password', authMiddleware, async (req, res) => {
  try {
    const { password } = req.body;
    if (!password) return res.status(400).json({ ok: false, error: 'Contraseña requerida' });
    if (req.user.username !== req.params.username && req.user.role !== 'admin') {
      return res.status(403).json({ ok: false, error: 'No autorizado' });
    }
    const { changePassword } = require('../services/auth.service');
    await changePassword(req.params.username, password);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// Cambiar rol (solo admin)
router.patch('/auth/users/:username/role', authMiddleware, adminMiddleware, async (req, res) => {
  try {
    const { role } = req.body;
    if (!role) return res.status(400).json({ ok: false, error: 'Rol requerido' });
    const { changeRole } = require('../services/auth.service');
    await changeRole(req.params.username, role);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// Consentimiento de log por usuario — permite/deniega que la pregunta Y la
// respuesta de ESE usuario en particular se guarden en el trace de
// diagnóstico (requests-*.jsonl). Un solo campo para ambas cosas: son "datos
// personales" y se aceptan o no en bloque. Solo admin. Ver DECISIONS.md →
// "Trace de ejecución por request — consentimiento de log por usuario".
router.patch('/auth/users/:username/log-consent', authMiddleware, adminMiddleware, (req, res) => {
  try {
    const { allowPersonalDataLog } = req.body || {};
    const { setUserLogConsent } = require('../services/auth.service');
    const result = setUserLogConsent(req.params.username, { allowPersonalDataLog });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

router.patch('/auth/users/:username/show-tokens', authMiddleware, adminMiddleware, (req, res) => {
  try {
    const { setUserShowTokens } = require('../services/auth.service');
    res.json({ ok: true, ...setUserShowTokens(req.params.username, req.body?.showTokens) });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// Eliminar usuario (solo admin)
router.delete('/auth/users/:username', authMiddleware, adminMiddleware, (req, res) => {
  try {
    deleteUser(req.params.username);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

// ─── Idioma de las respuestas (cada usuario cambia solo el suyo) ─────────────
router.get('/auth/me/response-language', authMiddleware, (req, res) => {
  const { language } = resolveResponseLanguage({ userLanguage: getUserResponseLanguage(req.user.id) });
  res.json({ ok: true, language });
});

router.patch('/auth/me/response-language', authMiddleware, (req, res) => {
  const language = req.body?.language;
  if (!isResponseLanguage(language)) return res.status(400).json({ ok: false, error: 'Idioma no admitido' });
  try {
    setUserResponseLanguage(req.user.id, language);
    res.json({ ok: true, language });
  } catch (err) {
    res.status(404).json({ ok: false, error: err.message });
  }
});

module.exports = router;