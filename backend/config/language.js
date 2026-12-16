const RESPONSE_LANGUAGES = ['es', 'en'];
const DEFAULT_LANGUAGE = 'es';

const isResponseLanguage = (value) => RESPONSE_LANGUAGES.includes(value);

// El override del proyecto gana sobre la preferencia del usuario.
function resolveResponseLanguage({ userLanguage, projectLanguage } = {}) {
  if (isResponseLanguage(projectLanguage)) return { language: projectLanguage, fromProject: true };
  return { language: isResponseLanguage(userLanguage) ? userLanguage : DEFAULT_LANGUAGE, fromProject: false };
}

// Va al final del system prompt. Con instrucciones de proyecto y sin override,
// se deja que estas pidan otro idioma.
function languageInstruction({ language, fromProject }, hasProjectPrompt) {
  const yields = hasProjectPrompt && !fromProject;
  if (language === 'en') {
    return yields
      ? 'Answer in English, unless the project instructions ask for another language.'
      : 'Always answer in English, even if other instructions, the history or the documents are in Spanish.';
  }
  return yields
    ? 'Responde en español, salvo que las instrucciones del proyecto pidan otro idioma.'
    : 'Responde en español.';
}

module.exports = { RESPONSE_LANGUAGES, DEFAULT_LANGUAGE, isResponseLanguage, resolveResponseLanguage, languageInstruction };
