const AUTO = 'auto';

const VOICE_LANGUAGES = [
  { code: 'ar', label: 'Árabe', english: 'Arabic' },
  { code: 'da', label: 'Danés', english: 'Danish' },
  { code: 'de', label: 'Alemán', english: 'German' },
  { code: 'el', label: 'Griego', english: 'Greek' },
  { code: 'en', label: 'Inglés', english: 'English' },
  { code: 'es', label: 'Español', english: 'Spanish' },
  { code: 'fi', label: 'Finés', english: 'Finnish' },
  { code: 'fr', label: 'Francés', english: 'French' },
  { code: 'hi', label: 'Hindi', english: 'Hindi' },
  { code: 'it', label: 'Italiano', english: 'Italian' },
  { code: 'ko', label: 'Coreano', english: 'Korean' },
  { code: 'ms', label: 'Malayo', english: 'Malay' },
  { code: 'nl', label: 'Neerlandés', english: 'Dutch' },
  { code: 'no', label: 'Noruego', english: 'Norwegian' },
  { code: 'pl', label: 'Polaco', english: 'Polish' },
  { code: 'pt', label: 'Portugués', english: 'Portuguese' },
  { code: 'sv', label: 'Sueco', english: 'Swedish' },
  { code: 'sw', label: 'Suajili', english: 'Swahili' },
  { code: 'tr', label: 'Turco', english: 'Turkish' }
];

const BY_CODE = new Map(VOICE_LANGUAGES.map(language => [language.code, language]));

function isVoiceLanguage(code) {
  return BY_CODE.has(String(code || '').toLowerCase());
}

function getLanguage(code) {
  return BY_CODE.get(String(code || '').toLowerCase()) || null;
}

function englishName(code) {
  const clean = String(code || '').toLowerCase();
  const known = BY_CODE.get(clean);
  if (known) return known.english;
  try {
    return new Intl.DisplayNames(['en'], { type: 'language' }).of(clean) || clean;
  } catch {
    return clean;
  }
}

function normalizeTargets(codes) {
  const seen = new Set();
  for (const code of Array.isArray(codes) ? codes : []) {
    const clean = String(code || '').toLowerCase();
    if (isVoiceLanguage(clean)) seen.add(clean);
  }
  return [...seen];
}

module.exports = { AUTO, VOICE_LANGUAGES, isVoiceLanguage, getLanguage, englishName, normalizeTargets };
