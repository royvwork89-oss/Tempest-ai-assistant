const { resolveResponseLanguage } = require('../config/language');
const { loadProjectLanguage } = require('../config/prompts/loaders/project.loader');

// Idioma efectivo de un pedido: proyecto → usuario → español.
function getResponseLanguage(userId, projectId) {
  const { getUserResponseLanguage } = require('./auth.service');
  let userLanguage = null;
  try { userLanguage = getUserResponseLanguage(userId); } catch { /* sin usuarios todavía */ }
  return resolveResponseLanguage({ userLanguage, projectLanguage: loadProjectLanguage(userId, projectId) });
}

module.exports = { getResponseLanguage };
