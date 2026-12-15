const fsp = require('fs/promises');
const path = require('path');

const MAX_BYTES = 64 * 1024;
const MAX_PROMPT_TOKENS = 180;
const BYTES_PER_TOKEN = 2;
const APOSTROPHES_RE = /[’‘']/g;

function parseVocabulary(text) {
  const terms = [];
  const replacements = [];
  let section = null;

  for (const rawLine of String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = rawLine.normalize('NFC').trim();
    if (!line || line.startsWith('#')) continue;

    const header = line.match(/^\[\s*(vocabulario|reemplazos)\s*\]$/i);
    if (header) {
      section = header[1].toLowerCase();
      continue;
    }

    if (section === 'vocabulario') {
      terms.push(line);
    } else if (section === 'reemplazos') {
      const [from, ...rest] = line.split('=>');
      const to = rest.join('=>').trim();
      if (from.trim() && to) replacements.push({ from: from.trim(), to });
    }
  }

  return { terms, replacements };
}

function buildPrompt(terms) {
  const maxBytes = MAX_PROMPT_TOKENS * BYTES_PER_TOKEN;
  const included = [];
  let bytes = 0;

  for (const term of terms) {
    const size = Buffer.byteLength(`${term}, `, 'utf8');
    if (bytes + size > maxBytes) break;
    included.push(term);
    bytes += size;
  }

  return {
    prompt: included.length ? `${included.join(', ')}.` : '',
    used: included.length
  };
}

function normalizeMatch(text) {
  return text.toLowerCase().replace(APOSTROPHES_RE, "'").replace(/\s+/g, ' ');
}

function toPattern(source) {
  return source
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(APOSTROPHES_RE, '[’‘\']')
    .replace(/\s+/g, '\\s+');
}

function createReplacer(replacements) {
  if (!replacements.length) return text => text;

  const targets = new Map(replacements.map(({ from, to }) => [normalizeMatch(from), to]));
  const alternatives = [...targets.keys()]
    .sort((a, b) => b.length - a.length)
    .map(toPattern)
    .join('|');
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{N}])`, 'giu');

  return text => text.replace(pattern, match => {
    const to = targets.get(normalizeMatch(match));
    if (to === undefined) return match;

    const startsUpper = match[0] !== match[0].toLowerCase();
    return startsUpper ? to[0].toUpperCase() + to.slice(1) : to;
  });
}

function compileVocabulary(text) {
  const { terms, replacements } = parseVocabulary(text);
  const { prompt, used } = buildPrompt(terms);

  return {
    prompt,
    stats: { terms: terms.length, used, replacements: replacements.length },
    apply: createReplacer(replacements)
  };
}

function createVocabularyProvider({ directory }) {
  function filePath(userId) {
    const name = encodeURIComponent(String(userId || '')).replace(/\*/g, '%2A');
    if (!name) throw new Error('Usuario no válido');
    return path.join(directory, `${name}.txt`);
  }

  async function read(userId) {
    try {
      return await fsp.readFile(filePath(userId), 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  async function write(userId, text) {
    const target = filePath(userId);
    await fsp.mkdir(directory, { recursive: true });
    await fsp.writeFile(target, text, 'utf8');
  }

  async function remove(userId) {
    await fsp.rm(filePath(userId), { force: true });
  }

  async function load(userId) {
    const text = await read(userId);
    return text === null ? null : compileVocabulary(text);
  }

  return { read, write, remove, load };
}

module.exports = {
  MAX_BYTES,
  parseVocabulary,
  buildPrompt,
  createReplacer,
  compileVocabulary,
  createVocabularyProvider
};
