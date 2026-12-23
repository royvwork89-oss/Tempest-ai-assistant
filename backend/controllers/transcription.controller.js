const fsp = require('fs/promises');
const { processAudioTranscription } = require('../services/transcription.service');
const { decodeFileName } = require('../services/attachment.service');
const { vocabularyProvider } = require('./vocabulary.controller');
const fileOwner = require('../services/fileOwner.service');

async function transcribeAudio(req, res) {
  const abort = new AbortController();
  res.on('close', () => abort.abort());
  if (res.destroyed) abort.abort();

  const send = event => {
    if (res.writableEnded || res.destroyed) return;

    if (!res.headersSent) {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
      });
    }

    res.write(`data: ${JSON.stringify(event)}\n\n`);
  };

  try {
    if (!req.file) {
      return res.status(400).json({
        ok: false,
        error: 'No se recibió ningún archivo de audio'
      });
    }

    const vocabulary = await vocabularyProvider.load(req.user?.id).catch(error => {
      console.warn('No se pudo leer el vocabulario:', error.message);
      return null;
    });

    const transcription = await processAudioTranscription(req.file.path, {
      vocabulary,
      mode: req.body.mode || 'plain',
      format: req.body.format || 'txt',
      originalName: decodeFileName(req.file.originalname),
      signal: abort.signal,
      onProgress: progress => send({ type: 'progress', ...progress })
    });

    if (abort.signal.aborted) {
      await fsp.rm(transcription.filePath, { force: true }).catch(() => {});
      return;
    }

    fileOwner.claim(transcription.filePath, req.user?.id);
    send({ type: 'done', transcription });
    return res.end();
  } catch (error) {
    if (abort.signal.aborted) return;

    console.error('Error al transcribir audio:', error);

    // Mismo mensaje que chat y documentos para el caso de un modelo/binario
    // requerido que no está en disco — ver transcription.service.js.
    const userFacingError = error.code === 'MODEL_NOT_DOWNLOADED'
      ? `El modelo "${error.modelId || ''}" todavía no está descargado. Andá a Configuración → Modelos para descargarlo.`
      : 'Error al transcribir el audio';

    if (res.headersSent) {
      send({ type: 'error', error: userFacingError });
      return res.end();
    }

    return res.status(500).json({
      ok: false,
      error: userFacingError
    });
  }
}

module.exports = {
  transcribeAudio
};