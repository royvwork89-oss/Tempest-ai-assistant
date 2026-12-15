const path = require('path');
const { DATA_DIR } = require('../config/appPaths');
const {
  MAX_BYTES,
  compileVocabulary,
  createVocabularyProvider
} = require('../services/transcription/vocabulary.provider');

const vocabularyProvider = createVocabularyProvider({ directory: path.join(DATA_DIR, 'vocabulary') });

function handle(action) {
  return async (req, res) => {
    try {
      await action(req, res);
    } catch (error) {
      console.error('Error con el vocabulario:', error);
      res.status(500).json({ ok: false, error: 'No se pudo acceder al vocabulario' });
    }
  };
}

const getVocabulary = handle(async (req, res) => {
  const text = await vocabularyProvider.read(req.user.id);
  const stats = text === null ? null : compileVocabulary(text).stats;
  res.json({ ok: true, text, stats });
});

const saveVocabulary = handle(async (req, res) => {
  const text = req.body?.text;

  if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > MAX_BYTES) {
    return res.status(400).json({ ok: false, error: 'El vocabulario debe ser un texto de hasta 64 KB' });
  }

  if (text.includes('\uFFFD')) {
    return res.status(400).json({ ok: false, error: 'El archivo no está en UTF-8. Guárdalo como UTF-8 y vuelve a cargarlo.' });
  }

  const { stats } = compileVocabulary(text);

  if (!stats.terms && !stats.replacements) {
    return res.status(400).json({ ok: false, error: 'No encontré entradas bajo [vocabulario] ni [reemplazos]' });
  }

  await vocabularyProvider.write(req.user.id, text);
  return res.json({ ok: true, stats });
});

const deleteVocabulary = handle(async (req, res) => {
  await vocabularyProvider.remove(req.user.id);
  res.json({ ok: true });
});

module.exports = {
  vocabularyProvider,
  getVocabulary,
  saveVocabulary,
  deleteVocabulary
};
