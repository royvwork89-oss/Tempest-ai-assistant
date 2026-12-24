const express = require('express');
const multer = require('multer');
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');

const { authMiddleware } = require('../middleware/auth.middleware');
const { UPLOADS_DIR } = require('../config/appPaths');
const { decodeFileName } = require('../services/attachment.service');
const dubbing = require('../services/dubbing/dubbing.service');
const languages = require('../services/dubbing/languages');
const pipeline = require('../services/dubbing/pipeline');
const glossary = require('../services/dubbing/glossary');
const { uploadLimitBytes, bounded } = require('../middleware/uploadLimit.middleware');
const { DATA_DIR } = require('../config/appPaths');

const router = express.Router();
const glossaryStores = glossary.createStores(DATA_DIR);
const uploadDir = path.join(UPLOADS_DIR, 'dubbing');
fs.mkdirSync(uploadDir, { recursive: true });

const maxVideoBytes = uploadLimitBytes('TEMPEST_MAX_VIDEO_MB', 20480);
const upload = multer({
  limits: { fileSize: maxVideoBytes },
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, uploadDir),
    filename: (req, file, cb) => cb(null, `${Date.now()}-${crypto.randomUUID()}${path.extname(file.originalname).replace(/[^.a-z0-9]/gi, '')}`)
  })
});

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const STATUS_BY_CODE = { VALIDATION: 400, BUSY: 409, NOT_READY: 409 };

function fail(res, err) {
  const status = STATUS_BY_CODE[err.code] || 500;
  if (status === 500) console.warn('[dubbing]', err.message);
  res.status(status).json({ ok: false, error: status === 500 ? 'No se pudo completar la operación de doblaje' : err.message, code: err.code || null, state: err.state || null });
}

function parseTargets(value) {
  if (Array.isArray(value)) return value;
  const text = String(value || '').trim();
  if (text.startsWith('[')) { try { return JSON.parse(text); } catch { return []; } }
  return text.split(',').map((item) => item.trim()).filter(Boolean);
}

router.get('/dubbing/status', authMiddleware, (req, res) => {
  const status = dubbing.getStatus();
  res.json({
    ok: true,
    state: status.state,
    notice: status.notice,
    profileName: status.profileName,
    maxMinutes: pipeline.MAX_SECONDS / 60,
    translator: status.settings ? status.settings.translator : null,
    languages: languages.VOICE_LANGUAGES
  });
});

router.post('/dubbing/jobs', authMiddleware, bounded(upload.fields([{ name: 'media', maxCount: 1 }, { name: 'sample', maxCount: 1 }]), maxVideoBytes), async (req, res) => {
  const media = req.files && req.files.media && req.files.media[0];
  const sample = req.files && req.files.sample && req.files.sample[0];
  try {
    if (!media) return res.status(400).json({ ok: false, error: 'No se recibió el archivo que se va a doblar', code: 'VALIDATION' });
    const job = dubbing.start(req.user, {
      glossary: await glossary.loadSnapshot(glossaryStores, req.user.id),
      inputPath: media.path,
      originalName: decodeFileName(media.originalname),
      targets: parseTargets(req.body.targets),
      sourceLanguage: req.body.sourceLanguage,
      outputKind: req.body.outputKind,
      voiceMode: req.body.voiceMode,
      samplePath: sample ? sample.path : null,
      review: req.body.review === 'true' || req.body.review === true,
      backgroundDb: req.body.backgroundDb
    });
    res.status(202).json({ ok: true, job });
  } catch (err) {
    for (const file of [media, sample]) if (file) fs.rmSync(file.path, { force: true });
    fail(res, err);
  }
});

router.get('/dubbing/glossary', authMiddleware, async (req, res) => {
  try {
    const out = {};
    for (const kind of glossary.KINDS) {
      const text = await glossaryStores[kind].read(req.user.id);
      out[kind] = text === null ? null : { text, stats: glossary.describe(kind, text) };
    }
    res.json({ ok: true, ...out });
  } catch (err) { fail(res, err); }
});

router.put('/dubbing/glossary/:kind', authMiddleware, async (req, res) => {
  try {
    const kind = req.params.kind;
    if (!glossary.KINDS.includes(kind)) return res.status(404).json({ ok: false, error: 'Lista desconocida', code: 'NOT_FOUND' });
    const text = req.body && req.body.text;
    if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > glossary.MAX_BYTES) {
      return res.status(400).json({ ok: false, error: 'El archivo debe ser un texto de hasta 64 KB', code: 'VALIDATION' });
    }
    if (text.includes('\uFFFD')) {
      return res.status(400).json({ ok: false, error: 'El archivo no está en UTF-8. Guárdalo como UTF-8 y vuelve a cargarlo.', code: 'VALIDATION' });
    }
    const stats = glossary.describe(kind, text);
    if (!Object.values(stats).some(Boolean)) {
      return res.status(400).json({ ok: false, error: kind === 'keep' ? 'No encontré términos en el archivo' : 'No encontré entradas bajo [vocabulario], [reemplazos] ni [traducciones]', code: 'VALIDATION' });
    }
    await glossaryStores[kind].write(req.user.id, text);
    res.json({ ok: true, stats });
  } catch (err) { fail(res, err); }
});

router.delete('/dubbing/glossary/:kind', authMiddleware, async (req, res) => {
  try {
    const kind = req.params.kind;
    if (!glossary.KINDS.includes(kind)) return res.status(404).json({ ok: false, error: 'Lista desconocida', code: 'NOT_FOUND' });
    await glossaryStores[kind].remove(req.user.id);
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

router.post('/dubbing/glossary/keep/terms', authMiddleware, async (req, res) => {
  try {
    const terms = req.body && req.body.terms;
    if (!Array.isArray(terms) || terms.length > 500) {
      return res.status(400).json({ ok: false, error: 'Envía una lista de términos (hasta 500)', code: 'VALIDATION' });
    }
    const current = await glossaryStores.keep.read(req.user.id);
    const merged = glossary.appendKeep(current, terms.filter((term) => typeof term === 'string'));
    if (Buffer.byteLength(merged.text, 'utf8') > glossary.MAX_BYTES) {
      return res.status(400).json({ ok: false, error: 'La lista llegaría al límite de 64 KB', code: 'VALIDATION' });
    }
    if (merged.added) await glossaryStores.keep.write(req.user.id, merged.text);
    res.json({ ok: true, added: merged.added, stats: glossary.describe('keep', merged.text) });
  } catch (err) { fail(res, err); }
});

router.get('/dubbing/jobs', authMiddleware, (req, res) => {
  res.json({ ok: true, jobs: dubbing.list(req.user) });
});

const withJob = (action) => (req, res) => {
  try {
    const result = action(req);
    if (!result) return res.status(404).json({ ok: false, error: 'No existe ese doblaje', code: 'NOT_FOUND' });
    res.json({ ok: true, job: result });
  } catch (err) { fail(res, err); }
};

router.get('/dubbing/jobs/:id', authMiddleware, withJob((req) => dubbing.get(req.params.id, req.user)));
router.post('/dubbing/jobs/:id/cancel', authMiddleware, withJob((req) => dubbing.cancel(req.params.id, req.user)));
router.post('/dubbing/jobs/:id/resume', authMiddleware, withJob((req) => dubbing.resume(req.params.id, req.user)));
router.post('/dubbing/jobs/:id/remix', authMiddleware, withJob((req) => dubbing.remix(req.params.id, req.user, req.body && req.body.backgroundDb)));
router.post('/dubbing/jobs/:id/retranslate', authMiddleware, withJob((req) => dubbing.retranslate(req.params.id, req.user, req.body && req.body.terms)));
router.post('/dubbing/jobs/:id/continue', authMiddleware, withJob((req) => dubbing.continueReview(req.params.id, req.user)));
router.put('/dubbing/jobs/:id/translations/:language', authMiddleware, withJob((req) => dubbing.editTranslation(req.params.id, req.user, req.params.language, req.body && req.body.segments)));

router.post('/dubbing/jobs/:id/deliver', authMiddleware, async (req, res) => {
  try {
    if (!LOOPBACK.has(req.socket.remoteAddress)) {
      return res.status(403).json({ ok: false, error: 'Solo se puede elegir carpeta desde el equipo donde corre Tempest; descarga los archivos con su enlace.', code: 'REMOTE' });
    }
    const delivered = await dubbing.deliver(req.params.id, req.user, req.body && req.body.directory, req.body && req.body.fileName);
    if (!delivered) return res.status(404).json({ ok: false, error: 'No existe ese doblaje o todavía no termina', code: 'NOT_FOUND' });
    res.json({ ok: true, delivered });
  } catch (err) { fail(res, err); }
});

router.delete('/dubbing/jobs/:id', authMiddleware, (req, res) => {
  try {
    if (!dubbing.remove(req.params.id, req.user)) return res.status(404).json({ ok: false, error: 'No existe ese doblaje', code: 'NOT_FOUND' });
    res.json({ ok: true });
  } catch (err) { fail(res, err); }
});

module.exports = router;
