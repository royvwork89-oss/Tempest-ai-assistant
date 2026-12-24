const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const router = express.Router();

const {
  chat,
  listChatDocuments,
  setChatDocumentStatus,
  getChatHistory,
  listChats,
  createChat,
  deleteChat,
  exportChat,
  importChat,
  exportProject,
  importProject,
  listProjects,
  createProject,
  deleteProject,
  renameChat,
  renameProject,
  generateTitle,
  getHardwareProfile,
  setHardwareProfileEndpoint,
  saveMessage
} = require('../controllers/chat.controller');
const { authMiddleware, adminMiddleware } = require('../middleware/auth.middleware');
const { validateIds, requireNewName, requireExistingChat, requireExistingProject } = require('../middleware/validateIds.middleware');
const { sanitizeProjectImport } = require('../middleware/projectImport.middleware');
const { UPLOADS_DIR } = require('../config/appPaths');

const attachmentsDir = path.join(UPLOADS_DIR, 'attachments');

if (!fs.existsSync(attachmentsDir)) {
  fs.mkdirSync(attachmentsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, attachmentsDir);
  },
  filename: (req, file, cb) => {
    const safeName = file.originalname
      .replace(/[\\/:*?"<>|]/g, '')
      .replace(/\s+/g, '_');

    cb(null, `${Date.now()}-${safeName}`);
  }
});

const upload = multer({
  storage,
  limits: {
    files: 8,
    fileSize: 10 * 1024 * 1024
  }
});

router.post('/chat', authMiddleware, upload.array('attachments', 8), validateIds, requireExistingChat, chat);
router.get('/chat/history', authMiddleware, validateIds, requireExistingChat, getChatHistory);
router.get('/chat/documents', authMiddleware, validateIds, requireExistingChat, listChatDocuments);
router.post('/chat/documents/status', authMiddleware, validateIds, requireExistingChat, setChatDocumentStatus);
router.post('/chat/message/save', authMiddleware, validateIds, requireExistingChat, saveMessage);

router.get('/chats', authMiddleware, validateIds, listChats);
router.post('/chat/create', authMiddleware, validateIds, requireNewName('chatId'), requireExistingProject, createChat);
router.post('/chat/delete', authMiddleware, validateIds, deleteChat);
router.post('/chat/export', authMiddleware, validateIds, requireExistingChat, exportChat);
router.post('/chat/import', authMiddleware, validateIds, requireExistingProject, importChat);

router.get('/projects', authMiddleware, validateIds, listProjects);
router.post('/project/create', authMiddleware, validateIds, requireNewName('projectId'), createProject);
router.post('/project/delete', authMiddleware, validateIds, deleteProject);
router.post('/chat/rename', authMiddleware, validateIds, requireExistingChat, renameChat);
router.post('/project/rename', authMiddleware, validateIds, requireNewName('newProjectId'), renameProject);
router.post('/project/export', authMiddleware, validateIds, exportProject);
router.post('/project/import', authMiddleware, validateIds, sanitizeProjectImport, importProject);
router.post('/title/generate', authMiddleware, validateIds, generateTitle);
router.get('/hardware-profile', getHardwareProfile);
router.post('/hardware-profile', authMiddleware, adminMiddleware, setHardwareProfileEndpoint);

// NOTA: los endpoints /settings/log-question-text y /settings/log-response-text
// (switch global) se eliminaron — el consentimiento de log ahora es por
// usuario, ver PATCH /auth/users/:username/log-consent en auth.routes.js.

module.exports = router;