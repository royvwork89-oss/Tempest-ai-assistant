'use strict';

const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60 * 1000;
const failures = new Map();

// Cuenta solo los intentos fallidos, por equipo y usuario.
function loginLimit(req, res, next) {
  const key = `${req.ip}|${String(req.body?.username || '').toLowerCase()}`;
  const now = Date.now();
  for (const [k, entry] of failures) {
    if (entry.until <= now) failures.delete(k);
  }
  const current = failures.get(key);
  if (current && current.count >= MAX_FAILURES) {
    const minutes = Math.ceil((current.until - now) / 60000);
    return res.status(429).json({ ok: false, error: `Demasiados intentos. Espera ${minutes} min.` });
  }
  res.on('finish', () => {
    if (res.statusCode === 200) return failures.delete(key);
    if (res.statusCode !== 401) return;
    const entry = failures.get(key) || { count: 0, until: now + WINDOW_MS };
    entry.count += 1;
    failures.set(key, entry);
  });
  next();
}

module.exports = { loginLimit };
