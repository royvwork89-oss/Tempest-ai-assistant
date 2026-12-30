// Rutas para el contexto de un proyecto
const express = require('express');
const multer  = require('multer');
const path    = require('path');
const ctrl    = require('../controllers/context.controller');
const { UPLOADS_DIR } = require('../config/appPaths');

const router = express.Router();
const { authMiddleware, adminMiddleware } = require('../middleware/auth.middleware');

const { validateProjectParam, requireExistingProjectParam } = require('../middleware/validateIds.middleware');
const { localOnly } = require('../middleware/localOnly.middleware');
const { localItemEnable } = require('../middleware/contextAccess.middleware');
const { readModelInput, ERROR: MODEL_ERROR } = require('../services/localai/model.input');

router.param('projectId', validateProjectParam);

function validDefaultModel(req, res, next) {
  const { invalid } = readModelInput(req.body?.preferences?.defaultModel);
  return invalid ? res.status(400).json({ ok: false, error: MODEL_ERROR }) : next();
}

const upload = multer({
  dest: path.join(UPLOADS_DIR, 'context-tmp/'),
  limits: { fileSize: 10 * 1024 * 1024, files: 20 },
});

router.get('/project/:projectId/context/items',          authMiddleware, requireExistingProjectParam, ctrl.listItems);
router.post('/project/:projectId/context/find',          authMiddleware, requireExistingProjectParam, ctrl.findDocument);
router.post('/project/:projectId/context/upload', authMiddleware, requireExistingProjectParam, upload.array('files', 20), ctrl.uploadFiles);
router.patch('/project/:projectId/context/item/:id',      authMiddleware, requireExistingProjectParam, localItemEnable, ctrl.updateItem);
router.delete('/project/:projectId/context/item/:id',     authMiddleware, requireExistingProjectParam, ctrl.deleteItem);
router.get('/project/:projectId/settings',               authMiddleware, requireExistingProjectParam, ctrl.getSettings);
router.patch('/project/:projectId/settings',              authMiddleware, requireExistingProjectParam, validDefaultModel, ctrl.updateSettings);
router.post('/project/:projectId/context/snapshot',        authMiddleware, requireExistingProjectParam, localOnly, ctrl.createSnapshot);
router.get('/project/:projectId/context/snapshot/status', authMiddleware, requireExistingProjectParam, ctrl.getSnapshotStatus);
router.post('/project/:projectId/patch/apply',             authMiddleware, requireExistingProjectParam, localOnly, ctrl.applyPatch);
router.get('/project/:projectId/patch/applied',            authMiddleware, requireExistingProjectParam, ctrl.getAppliedPatches);
router.post('/project/:projectId/context/snapshot/toggle', authMiddleware, requireExistingProjectParam, localOnly, ctrl.toggleSnapshot);
router.get('/project/:projectId/context/linked-folder/progress', authMiddleware, requireExistingProjectParam, localOnly, ctrl.linkedFolderProgress);
router.post('/project/:projectId/context/linked-folder/refresh', authMiddleware, requireExistingProjectParam, localOnly, ctrl.refreshLinkedFolder);
router.delete('/project/:projectId/context/linked-folder/:folderId', authMiddleware, requireExistingProjectParam, localOnly, ctrl.removeLinkedFolder);
router.get('/fs/browse', authMiddleware, adminMiddleware, localOnly, ctrl.browsePath);

module.exports = router;