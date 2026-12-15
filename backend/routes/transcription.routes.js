const express = require('express');
const multer = require('multer');
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');

const { transcribeAudio } = require('../controllers/transcription.controller');
const { getVocabulary, saveVocabulary, deleteVocabulary } = require('../controllers/vocabulary.controller');
const { authMiddleware } = require('../middleware/auth.middleware');
const { UPLOADS_DIR } = require('../config/appPaths');

const router = express.Router();

const audioDir = path.join(UPLOADS_DIR, 'audio');

if (!fs.existsSync(audioDir)) {
  fs.mkdirSync(audioDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, audioDir);
  },
  filename: (req, file, cb) => {
    const extension = path.extname(file.originalname).replace(/[^.a-z0-9]/gi, '');
    cb(null, `${Date.now()}-${crypto.randomUUID()}${extension}`);
  }
});

const upload = multer({ storage });

router.post('/transcribe', authMiddleware, upload.single('audio'), transcribeAudio);
router.get('/transcribe/vocabulary', authMiddleware, getVocabulary);
router.put('/transcribe/vocabulary', authMiddleware, saveVocabulary);
router.delete('/transcribe/vocabulary', authMiddleware, deleteVocabulary);

module.exports = router;