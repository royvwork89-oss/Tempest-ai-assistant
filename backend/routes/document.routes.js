const express = require('express');
const router = express.Router();

const {
  generateDocument,
  viewDocument,
  downloadDocument
} = require('../controllers/document.controller');

const {
  cleanupOldDocuments
} = require('../services/document.service');

const { authMiddleware } = require('../middleware/auth.middleware');
const { fileAccess } = require('../middleware/fileAccess.middleware');
const { validateIds, requireExistingChat } = require('../middleware/validateIds.middleware');

cleanupOldDocuments();

try {
  require('../services/fileOwner.service').ensureReady();
} catch (error) {
  console.error('Error asignando dueño a los archivos anteriores:', error);
}

setInterval(() => {
  try {
    cleanupOldDocuments();
  } catch (error) {
    console.error('Error limpiando documentos temporales:', error);
  }
}, 60 * 60 * 1000); // cada hora

router.post('/document/generate', authMiddleware, validateIds, requireExistingChat, generateDocument);
router.get('/documents/:filename', fileAccess, viewDocument);
router.get('/documents/download/:filename', fileAccess, downloadDocument);

module.exports = router;