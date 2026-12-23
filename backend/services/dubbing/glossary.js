const path = require('path');
const { buildPrompt, createReplacer, createVocabularyProvider, MAX_BYTES } = require('../transcription/vocabulary.provider');

const KINDS = ['corrections', 'keep'];
const SECTIONS = ['vocabulario', 'reemplazos', 'traducciones', 'conservar'];
const APOSTROPHES_RE = /[’‘']/g;
const MARK_OPEN = '⟦';
const MARK_CLOSE = '⟧';
const MARK_RE = /[⟦\[]\s*(\d+)\s*[⟧\]]/g;

function parseCorrections(text) {
  const terms = [];
  const replacements = [];
  const translations = [];
  let section = null;

  for (const rawLine of String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = rawLine.normalize('NFC').trim();
    if (!line || line.startsWith('#')) continue;

    const header = line.match(/^\[\s*([a-záéíóúñ]+)\s*\]$/i);
    if (header) {
      const name = header[1].toLowerCase();
      section = SECTIONS.includes(name) ? name : null;
      continue;
    }

    if (section === 'vocabulario') {
      terms.push(line);
    } else if (section === 'reemplazos' || section === 'traducciones') {
      const [from, ...rest] = line.split('=>');
      const to = rest.join('=>').trim();
      if (!from.trim() || !to) continue;
      if (section === 'reemplazos') {
        replacements.push({ from: from.trim(), to });
        continue;
      }
      const prefixed = from.trim().match(/^([a-z]{2,3})\s*:\s*(.+)$/i);
      translations.push(prefixed
        ? { from: prefixed[2].trim(), to, language: prefixed[1].toLowerCase() }
        : { from: from.trim(), to, language: null });
    }
  }

  return { terms, replacements, translations };
}

function parseKeep(text) {
  const terms = [];
  for (const rawLine of String(text || '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = rawLine.normalize('NFC').trim();
    if (!line || line.startsWith('#')) continue;
    if (/^\[\s*conservar\s*\]$/i.test(line)) continue;
    terms.push(line);
  }
  return terms;
}

function describe(kind, text) {
  if (kind === 'keep') {
    const terms = parseKeep(text);
    return { terms: terms.length };
  }
  const { terms, replacements, translations } = parseCorrections(text);
  return { terms: terms.length, replacements: replacements.length, translations: translations.length };
}

function snapshot({ corrections, keep }) {
  const parsed = parseCorrections(corrections);
  return {
    prompt: buildPrompt(parsed.terms).prompt,
    replacements: parsed.replacements,
    translations: parsed.translations,
    keep: parseKeep(keep)
  };
}

function isEmpty(glossary) {
  return !glossary || (!glossary.prompt && !glossary.replacements.length && !glossary.translations.length && !glossary.keep.length);
}

function correctText(glossary, text) {
  if (!glossary || !glossary.replacements.length) return text;
  return createReplacer(glossary.replacements)(text);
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

function withPlural(key) {
  const source = toPattern(key);
  if (/[^aeiou\W\d_]y$/i.test(key)) return `${toPattern(key.slice(0, -1))}(?:y|ies)`;
  if (/[\p{L}\p{N}]$/u.test(key)) return `${source}(?:e?s)?`;
  return source;
}

function baseForms(norm) {
  const forms = [norm];
  if (/ies$/.test(norm)) forms.push(`${norm.slice(0, -3)}y`);
  if (/es$/.test(norm)) forms.push(norm.slice(0, -2));
  if (/s$/.test(norm)) forms.push(norm.slice(0, -1));
  return forms;
}

function createProtector(glossary, targetCode, { auto = true } = {}) {
  if (!glossary) return null;
  const fixed = new Map();
  for (const entry of glossary.translations || []) {
    if (entry.language && entry.language !== String(targetCode || '').toLowerCase()) continue;
    fixed.set(normalizeMatch(entry.from), entry.to);
  }
  const keys = new Set([...fixed.keys(), ...(glossary.keep || []).map(normalizeMatch)]);
  const autoTerms = auto ? [...new Set(glossary.auto || [])].filter((term) => term && !keys.has(normalizeMatch(term))) : [];
  if (!keys.size && !autoTerms.length) return null;

  const pattern = keys.size
    ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...keys].sort((a, b) => b.length - a.length).map(withPlural).join('|')})(?![\\p{L}\\p{N}])`, 'giu')
    : null;
  const autoPattern = autoTerms.length
    ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${autoTerms.sort((a, b) => b.length - a.length).map((term) => (/\p{Lu}.*\p{Lu}/u.test(term) && !/\s/.test(term) ? `${toPattern(term)}(?:s)?` : toPattern(term))).join('|')})(?![\\p{L}\\p{N}])`, 'gu')
    : null;

  return (text) => {
    const originals = [];
    let protectedText = String(text);
    if (pattern) {
      protectedText = protectedText.replace(pattern, (match) => {
        const index = originals.length;
        const base = baseForms(normalizeMatch(match)).find((form) => fixed.has(form));
        originals.push(base === undefined ? match : fixed.get(base));
        return `${MARK_OPEN}${index + 1}${MARK_CLOSE}`;
      });
    }
    if (autoPattern) {
      protectedText = protectedText.replace(autoPattern, (match) => {
        originals.push(match);
        return `${MARK_OPEN}${originals.length}${MARK_CLOSE}`;
      });
    }
    if (!originals.length) return { text: protectedText, count: 0, restore: (output) => ({ text: output, lost: 0 }) };

    return {
      text: protectedText,
      count: originals.length,
      restore(output) {
        const seen = new Set();
        const restored = String(output).replace(MARK_RE, (all, number) => {
          const original = originals[Number(number) - 1];
          if (original === undefined) return '';
          seen.add(Number(number));
          return original;
        });
        return { text: restored.replace(/\s{2,}/g, ' ').trim(), lost: originals.length - seen.size };
      }
    };
  };
}

const FUNCTION_WORDS = new Set(['the', 'you', 'your', 'then', 'when', 'where', 'first', 'second', 'third', 'now', 'okay', 'ok', 'but', 'and', 'so', 'if', 'we', 'they', 'he', 'she', 'it', 'this', 'that', 'these', 'those', 'after', 'before', 'also', 'once', 'next', 'here', 'there', 'what', 'how', 'why', 'let', 'just', 'all', 'one', 'two', 'three', 'time', 'yes', 'no', 'for', 'with', 'from', 'again', 'finally', 'however', 'while', 'because', 'during', 'as', 'at', 'in', 'on', 'to', 'of', 'a', 'an', 'is', 'are', 'do', 'don', 'can', 'will', 'there', 'some', 'every', 'each', 'both', 'make', 'use', 'get', 'go']);
const COMMON_CAPITALIZED = new Set(['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'january', 'february', 'march', 'april', 'june', 'july', 'august', 'september', 'october', 'november', 'december', 'mr', 'mrs', 'ms', 'dr']);
const CONNECTOR_SEQUENCE_RE = /^(?:of(?: (?:the|a|an))?|in (?:a|an))$/;
const TERM_WORD_RE = /[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;
const SENTENCE_START_RE = /(^|[.!?…:;]["'”’)\]]*)\s*$/;
const CONTRACTION_RE = /['’](?:t|re|ll|ve|d|m)$/i;
const GERMAN_LIKE = ['de'];

function _classifyWord(rawWord, lowercaseWords, germanLike) {
  let word = rawWord;
  if (CONTRACTION_RE.test(word) || /^I['’]/.test(word)) return null;
  word = word.replace(/['’]s$/i, '');
  if (word.length < 2) return null;
  const upper = (word.match(/\p{Lu}/gu) || []).length;
  const hasDigit = /\p{N}/u.test(word);
  const lower = /\p{Ll}/u.test(word);
  const key = word.toLowerCase();
  if (upper >= 2 && !lower && !hasDigit) {
    if (word.length > 4 || FUNCTION_WORDS.has(key) || lowercaseWords.has(key)) return null;
    return 'acronym';
  }
  if (upper >= 2 && (hasDigit || lower)) return 'acronym';
  if (/^\p{Lu}/u.test(word) && hasDigit) return 'acronym';
  if (/^\p{Lu}/u.test(word) && lower) return germanLike ? null : 'capitalized';
  return null;
}

function detectTerms(segments, { known = [], language = '', limit = 300 } = {}) {
  const germanLike = GERMAN_LIKE.includes(String(language).toLowerCase());
  const knownSet = new Set(known.map((term) => String(term).toLowerCase()));
  const lowercaseWords = new Set();
  for (const segment of segments) for (const word of String(segment.text || '').match(TERM_WORD_RE) || []) if (/^\p{Ll}/u.test(word)) lowercaseWords.add(word);
  const found = new Map();
  const add = (phrase, single, mid) => {
    const term = phrase.replace(/['’]s$/i, '').trim();
    const key = term.toLowerCase();
    if (term.length < 2 || term.length > 60 || knownSet.has(key) || COMMON_CAPITALIZED.has(key) || FUNCTION_WORDS.has(key)) return;
    const entry = found.get(key) || { term, count: 0, mid: 0, single };
    entry.count++;
    if (mid) entry.mid++;
    found.set(key, entry);
  };
  for (const segment of segments) {
    const text = String(segment.text || '');
    const tokens = [];
    let match;
    TERM_WORD_RE.lastIndex = 0;
    while ((match = TERM_WORD_RE.exec(text))) {
      const word = match[0];
      const possessive = /['’]s$/i.test(word) ? word.length - word.replace(/['’]s$/i, '').length : 0;
      tokens.push({
        text: word.slice(0, word.length - possessive),
        start: match.index,
        end: match.index + word.length - possessive,
        kind: _classifyWord(word, lowercaseWords, germanLike),
        first: SENTENCE_START_RE.test(text.slice(0, match.index))
      });
    }
    const adjacent = (x, y) => text.slice(tokens[x].end, tokens[y].start).replace(/['’]s/i, '') === ' ';
    for (let i = 0; i < tokens.length; i++) {
      if (!tokens[i].kind) continue;
      let from = i;
      let to = i;
      while (to + 1 < tokens.length) {
        if (tokens[to + 1].kind && adjacent(to, to + 1)) { to++; continue; }
        let reach = to + 1;
        while (reach < tokens.length && /^(?:of|the|a|an|in)$/.test(tokens[reach].text) && adjacent(reach - 1, reach)) reach++;
        const joined = tokens.slice(to + 1, reach).map((token) => token.text).join(' ').toLowerCase();
        if (reach > to + 1 && reach < tokens.length && tokens[reach].kind && adjacent(reach - 1, reach) && CONNECTOR_SEQUENCE_RE.test(joined)) { to = reach; continue; }
        break;
      }
      while (from <= to && tokens[from].kind === 'capitalized' && (FUNCTION_WORDS.has(tokens[from].text.toLowerCase()) || (tokens[from].first && lowercaseWords.has(tokens[from].text.toLowerCase())))) from++;
      if (from > to) { i = to; continue; }
      const single = from === to && tokens[from].kind === 'capitalized';
      add(text.slice(tokens[from].start, tokens[to].end), single, !tokens[from].first);
      i = to;
    }
  }
  return [...found.values()]
    .filter((entry) => !entry.single || entry.mid > 0)
    .sort((x, y) => y.count - x.count || x.term.localeCompare(y.term))
    .slice(0, limit)
    .map((entry) => entry.term);
}

function appendKeep(text, terms) {
  const current = String(text || '');
  const have = new Set(parseKeep(current).map((term) => term.toLowerCase()));
  const fresh = [];
  for (const raw of terms || []) {
    const term = String(raw || '').normalize('NFC').replace(/\s+/g, ' ').trim();
    if (!term || term.length > 60 || /[\r\n]/.test(term) || term.startsWith('#') || term.startsWith('[') || have.has(term.toLowerCase())) continue;
    have.add(term.toLowerCase());
    fresh.push(term);
  }
  if (!fresh.length) return { text: current, added: 0 };
  const base = current && !current.endsWith('\n') ? `${current}\n` : current;
  return { text: `${base}${fresh.join('\n')}\n`, added: fresh.length };
}

function createStores(directory) {
  return {
    corrections: createVocabularyProvider({ directory: path.join(directory, 'dubbing-corrections') }),
    keep: createVocabularyProvider({ directory: path.join(directory, 'dubbing-keep') })
  };
}

async function loadSnapshot(stores, userId) {
  const [corrections, keep] = await Promise.all([stores.corrections.read(userId), stores.keep.read(userId)]);
  const glossary = snapshot({ corrections, keep });
  return isEmpty(glossary) ? null : glossary;
}

module.exports = {
  KINDS,
  MAX_BYTES,
  parseCorrections,
  parseKeep,
  describe,
  snapshot,
  isEmpty,
  correctText,
  createProtector,
  detectTerms,
  appendKeep,
  createStores,
  loadSnapshot
};
