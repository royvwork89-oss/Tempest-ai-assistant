// Rutas para el contexto de un proyecto
const express = require('express');
const multer  = require('multer');
const path    = require('path');
const ctrl    = require('../controllers/context.controller');
const { UPLOADS_DIR } = require('../config/appPaths');

const router = express.Router();
const { authMiddleware, adminMiddleware } = require('../middleware/auth.middleware');

const { validateProjectParam } = require('../middleware/validateIds.middleware');
const { localOnly, localLinkedFolder } = require('../middleware/localOnly.middleware');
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

router.get('/project/:projectId/context/items',          authMiddleware, ctrl.listItems);
router.post('/project/:projectId/context/upload', authMiddleware, upload.array('files', 20), ctrl.uploadFiles);
router.patch('/project/:projectId/context/item/:id',      authMiddleware, localItemEnable, ctrl.updateItem);
router.delete('/project/:projectId/context/item/:id',     authMiddleware, ctrl.deleteItem);
router.get('/project/:projectId/settings',               authMiddleware, ctrl.getSettings);
router.patch('/project/:projectId/settings',              authMiddleware, localLinkedFolder, validDefaultModel, ctrl.updateSettings);
router.post('/project/:projectId/context/snapshot',        authMiddleware, localOnly, ctrl.createSnapshot);
router.get('/project/:projectId/context/snapshot/status', authMiddleware, ctrl.getSnapshotStatus);
router.post('/project/:projectId/patch/apply',             authMiddleware, localOnly, ctrl.applyPatch);
router.get('/project/:projectId/patch/applied',            authMiddleware, ctrl.getAppliedPatches);
router.post('/project/:projectId/context/snapshot/toggle', authMiddleware, localOnly, ctrl.toggleSnapshot);
router.post('/project/:projectId/context/linked-folder/refresh', authMiddleware, localOnly, ctrl.refreshLinkedFolder);
router.post('/project/:projectId/context/linked-folder/toggle',  authMiddleware, localOnly, ctrl.toggleLinkedFolder);
router.get('/fs/browse', authMiddleware, adminMiddleware, localOnly, ctrl.browsePath);

module.exports = router;