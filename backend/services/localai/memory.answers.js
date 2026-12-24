const memory = require('../memory.service');

function normalizeQuestion(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function formatList(items) {
  if (!Array.isArray(items) || items.length === 0) return '';
  return items.filter(Boolean).map(item => `- ${item}`).join('\n');
}

const PRE = '(?:(?:hola|oye|tempest|sabes|recuerdas|dime|me dices|por favor) )*';
const POST = '(?: (?:ahorita|ahora|hoy|actualmente|gracias|por favor))*';

function asks(question, cores) {
  const clean = question.replace(/[^\p{L}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();
  return new RegExp(`^${PRE}(?:${cores})${POST}$`).test(clean);
}

function getCurrentTimeAnswer(message) {
  const question = normalizeQuestion(message);
  
  const asksTime = asks(question, 'que horas? (?:es|son|tienes|traes)|que hora|(?:dime|dame|me das|me dices) la hora|(?:cual es la )?hora actual');
  const asksDate = asks(question, '(?:a )?que (?:dia|fecha) (?:es|estamos)|en que fecha estamos|(?:cual es la )?fecha actual');

  if (!asksTime && !asksDate) return null;

  const now = new Date();

  if (asksDate) {
    const date = now.toLocaleDateString('es-MX', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
    return `Hoy es ${date}.`;
  }

  const time = now.toLocaleTimeString('es-MX', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
  return `Son las ${time}.`;
}

function buildProfileAnswer(profile) {
  const parts = [];
  if (profile.name) parts.push(`Te llamas ${profile.name}.`);
  if (profile.birthPlace) parts.push(`Eres de ${profile.birthPlace}.`);
  if (profile.nationality) parts.push(`Tu nacionalidad es ${profile.nationality}.`);
  if (profile.currentProject) parts.push(`Actualmente trabajas en: ${profile.currentProject}.`);
  if (Array.isArray(profile.likes) && profile.likes.length > 0)
    parts.push(`Te gusta:\n${formatList(profile.likes)}`);
  if (Array.isArray(profile.goals) && profile.goals.length > 0)
    parts.push(`Tus objetivos son:\n${formatList(profile.goals)}`);
  if (Array.isArray(profile.preferences) && profile.preferences.length > 0)
    parts.push(`Tus preferencias son:\n${formatList(profile.preferences)}`);
  return parts.length > 0 ? parts.join('\n\n') : 'No tengo suficiente información sobre ti todavía.';
}

function getControlledMemoryAnswer(message, fullMemory) {
  const question = normalizeQuestion(message);
  const profile = fullMemory.profile || {};
  const projectMemory = fullMemory.projectMemory || {};

  if (asks(question, 'que sabes (?:de|sobre) mi'))
    return buildProfileAnswer(profile);

  if (asks(question, 'como me llamo|cual es mi nombre'))
    return profile.name ? `Te llamas ${profile.name}.` : 'Aún no tengo guardado tu nombre.';

  if (asks(question, 'de donde soy|donde naci'))
    return profile.birthPlace ? `Eres de ${profile.birthPlace}.` : 'Aún no tengo guardado tu lugar de origen.';

  if (asks(question, 'que me gusta|cuales son mis gustos'))
    return Array.isArray(profile.likes) && profile.likes.length > 0
      ? `Te gusta:\n${formatList(profile.likes)}`
      : 'Aún no tengo información sobre tus gustos.';

  if (asks(question, 'que quiero(?: lograr| hacer)?|cuales son mis objetivos'))
    return Array.isArray(profile.goals) && profile.goals.length > 0
      ? `Tus objetivos son:\n${formatList(profile.goals)}`
      : 'Aún no tengo información sobre tus objetivos.';

  if (asks(question, 'en que trabajo|en que estoy trabajando')) {
    if (profile.currentProject) return `Actualmente trabajas en: ${profile.currentProject}.`;
    if (Array.isArray(projectMemory.currentTasks) && projectMemory.currentTasks.length > 0)
      return `Actualmente tienes estas tareas:\n${formatList(projectMemory.currentTasks)}`;
    return 'Aún no tengo información sobre tu trabajo actual.';
  }

  if (asks(question, 'como prefiero(?: las respuestas)?|(?:cuales son )?mis preferencias'))
    return Array.isArray(profile.preferences) && profile.preferences.length > 0
      ? `Tus preferencias son:\n${formatList(profile.preferences)}`
      : 'Aún no tengo información sobre tus preferencias.';

  if (asks(question, 'que sabes de tempest|que es tempest')) {
    const parts = [];
    if (projectMemory.name) parts.push(`Proyecto: ${projectMemory.name}`);
    if (Array.isArray(projectMemory.facts) && projectMemory.facts.length > 0)
      parts.push(`Datos:\n${formatList(projectMemory.facts)}`);
    if (Array.isArray(projectMemory.currentTasks) && projectMemory.currentTasks.length > 0)
      parts.push(`Tareas:\n${formatList(projectMemory.currentTasks)}`);
    if (projectMemory.summary) parts.push(`Resumen:\n${projectMemory.summary}`);
    return parts.length > 0 ? parts.join('\n\n') : 'Aún no tengo memoria suficiente sobre Tempest.';
  }

  return null;
}

module.exports = {
  getCurrentTimeAnswer,
  getControlledMemoryAnswer
};