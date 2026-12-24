'use strict';

const MB = 1024 * 1024;
const FORM_MARGIN = 64 * MB;

function uploadLimitBytes(variable, fallbackMb) {
  const configured = Number(process.env[variable]);
  return (Number.isFinite(configured) && configured > 0 ? configured : fallbackMb) * MB;
}

function tooLarge(res, maxBytes) {
  const max = maxBytes >= 1024 * MB ? `${Math.round(maxBytes / (102.4 * MB)) / 10} GB` : `${Math.round(maxBytes / MB)} MB`;
  return res.status(413).json({ ok: false, code: 'TOO_LARGE', error: `El archivo supera el máximo de ${max}.` });
}

function bounded(upload, maxBytes) {
  return (req, res, next) => {
    if (Number(req.headers['content-length']) > maxBytes + FORM_MARGIN) return tooLarge(res, maxBytes);
    upload(req, res, (error) => (error?.code === 'LIMIT_FILE_SIZE' ? tooLarge(res, maxBytes) : next(error)));
  };
}

module.exports = { uploadLimitBytes, bounded };
