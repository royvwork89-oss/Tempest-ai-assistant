const lifecycle = require('../engine/model.lifecycle');
const { englishName } = require('./languages');
const { cleanText } = require('./segments');

const KINDS = ['translategemma', 'general'];
const CONTEXT_SIZE = 2048;
const MIN_TOKENS = 64;
const TOKENS_PER_CHAR = 0.6;
const FENCE_RE = /^```[a-z]*\n?|\n?```$/gi;

function buildTranslateGemmaPrompt({ sourceCode, targetCode, text }) {
  const source = englishName(sourceCode);
  const target = englishName(targetCode);
  return [
    `You are a professional ${source} (${sourceCode}) to ${target} (${targetCode}) translator. Your goal is to accurately convey the meaning and nuances of the original ${source} text while adhering to ${target} grammar, vocabulary, and cultural sensitivities.`,
    `Produce only the ${target} translation, without any additional explanations or commentary. Please translate the following ${source} text into ${target}:`,
    '',
    '',
    cleanText(text)
  ].join('\n');
}

function buildMessages(kind, { sourceCode, targetCode, text }) {
  if (kind === 'translategemma') {
    return [{ role: 'user', content: buildTranslateGemmaPrompt({ sourceCode, targetCode, text }) }];
  }

  const source = englishName(sourceCode);
  const target = englishName(targetCode);
  return [
    {
      role: 'system',
      content: `You translate ${source} to ${target} for spoken dubbing. Reply with the ${target} translation only: no notes, no quotes, no explanations. Keep it natural when spoken aloud and about as short as the original.`
    },
    { role: 'user', content: cleanText(text) }
  ];
}

function cleanOutput(raw) {
  let text = String(raw || '').replace(FENCE_RE, '').trim();
  const quoted = text.match(/^["“«](.*)["”»]$/s);
  if (quoted && !/["“”«»]/.test(quoted[1])) text = quoted[1].trim();
  return cleanText(text);
}

async function defaultGenerate(messages, { modelPath, maxTokens, signal }) {
  let text = '';
  for await (const token of lifecycle.stream(messages, {
    modelPath,
    temperature: 0,
    repeatPenalty: 1,
    maxTokens,
    contextSize: CONTEXT_SIZE,
    signal
  })) text += token;
  return text;
}

function tokenBudget(text) {
  return Math.max(MIN_TOKENS, Math.ceil(cleanText(text).length * TOKENS_PER_CHAR * 2));
}

async function translateText(text, { kind = 'translategemma', sourceCode, targetCode, modelPath, signal, generate = defaultGenerate }) {
  if (!KINDS.includes(kind)) throw new Error(`Traductor desconocido: ${kind}`);
  const messages = buildMessages(kind, { sourceCode, targetCode, text });
  const raw = await generate(messages, { modelPath, maxTokens: tokenBudget(text), signal });
  return cleanOutput(raw);
}

async function translateSegments(segments, { signal, onProgress, retries = 1, protector = null, fallbackProtector = null, ...options }) {
  const out = [];
  for (let index = 0; index < segments.length; index++) {
    if (signal?.aborted) break;
    const segment = segments[index];
    const guard = protector ? protector(segment.text) : null;
    const guarded = Boolean(guard && guard.count);
    let text = '';
    let unprotected = false;

    for (let attempt = 0; attempt <= retries && !text; attempt++) {
      if (signal?.aborted) break;
      try {
        const raw = await translateText(guarded ? guard.text : segment.text, { ...options, signal });
        if (guarded) {
          const restored = guard.restore(raw);
          if (!restored.lost) text = restored.text;
        } else {
          text = raw;
        }
      } catch (error) {
        if (signal?.aborted) break;
        if (attempt === retries) console.warn(`[dubbing] No se pudo traducir el segmento ${segment.id}: ${error.message}`);
      }
    }

    if (!text && guarded && fallbackProtector && !signal?.aborted) {
      const narrower = fallbackProtector(segment.text);
      if (narrower && narrower.count && narrower.count < guard.count) {
        try {
          const restored = narrower.restore(await translateText(narrower.text, { ...options, signal }));
          if (!restored.lost) text = restored.text;
        } catch (error) {
          if (!signal?.aborted) console.warn(`[dubbing] No se pudo traducir el segmento ${segment.id}: ${error.message}`);
        }
      }
    }

    if (!text && guarded && !signal?.aborted) {
      try {
        text = await translateText(segment.text, { ...options, signal });
        unprotected = Boolean(text);
      } catch (error) {
        if (!signal?.aborted) console.warn(`[dubbing] No se pudo traducir el segmento ${segment.id}: ${error.message}`);
      }
    }

    out.push({ id: segment.id, text, status: text ? 'ok' : 'failed', ...(unprotected ? { unprotected: true } : {}) });
    if (onProgress) onProgress({ done: index + 1, total: segments.length });
  }
  return out;
}

async function shortenText(text, { targetSeconds, targetChars, targetCode, modelPath, signal, generate = defaultGenerate }) {
  const target = englishName(targetCode);
  const clean = cleanText(text);
  const goal = targetChars && targetChars > 0
    ? `about ${Math.max(10, Math.round(targetChars))} characters (it has ${clean.length} now)`
    : `short enough to say in about ${Math.max(1, Math.round(targetSeconds))} seconds`;
  const messages = [
    {
      role: 'system',
      content: `You tighten ${target} sentences for spoken dubbing. Keep every important fact, instruction and name. Remove only filler words, repetitions and minor details. Keep game terms and English words exactly as written. The result must be one or more complete, natural sentences, never a list of fragments. Reply with the shortened ${target} text only.`
    },
    { role: 'user', content: `Rewrite this to ${goal}:\n\n${clean}` }
  ];
  return cleanOutput(await generate(messages, { modelPath, maxTokens: tokenBudget(text), signal }));
}

const DETECT_CHUNK_CHARS = 1500;

function _chunks(segments) {
  const out = [];
  let current = '';
  for (const segment of segments) {
    const text = cleanText(segment.text);
    if (current && current.length + text.length + 1 > DETECT_CHUNK_CHARS) { out.push(current); current = ''; }
    current = current ? `${current} ${text}` : text;
  }
  if (current) out.push(current);
  return out;
}

function _escape(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function _parseTermLines(raw, chunk) {
  const terms = [];
  const lines = String(raw || '').replace(/\*\*|__/g, '').split(/\r?\n/).flatMap((line) => (line.includes(',') && !/\s\S/.test(line.replace(/,\s*/g, '')) ? line.split(',') : [line]));
  for (const line of lines) {
    const term = line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').replace(/\s*\([^)]*\)\s*$/, '').replace(/^["'“”]+|["'“”.,;:]+$/g, '').trim();
    if (!term || /^none$/i.test(term) || term.length < 2 || term.length > 60 || term.split(/\s+/).length > 5) continue;
    const found = chunk.match(new RegExp(`(?<![\\p{L}\\p{N}])${_escape(term).replace(/\s+/g, '\\s+')}(?![\\p{L}\\p{N}])`, 'iu'));
    if (!found) continue;
    terms.push(found[0].replace(/\s+/g, ' '));
  }
  return terms;
}

async function detectTermsWithModel(segments, { sourceCode, modelPath, signal, generate = defaultGenerate }) {
  const source = englishName(sourceCode);
  const found = new Map();
  for (const chunk of _chunks(segments)) {
    if (signal && signal.aborted) break;
    const messages = [
      {
        role: 'system',
        content: `You find terms that must stay in ${source} when a video is dubbed into another language: names of people, places, products, abilities, attacks, items and game or technical jargon that speakers keep in ${source}, plus acronyms. Copy each term exactly as written in the text, one per line, with no explanations. Never list ordinary words such as "the", "you", "stack" or "time". List at most 15 terms. If there are none, reply NONE.\n\nExample\nText: Then we face Hell in a Cell, and the M1 tank uses Rampart.\nTerms:\nHell in a Cell\nM1\nRampart`
      },
      { role: 'user', content: `Text: ${chunk}\nTerms:` }
    ];
    let raw = '';
    try {
      raw = await generate(messages, { modelPath, maxTokens: 300, signal });
    } catch (error) {
      if (signal && signal.aborted) break;
      throw error;
    }
    for (const term of _parseTermLines(raw, chunk)) if (!/^\p{Ll}+$/u.test(term) && !found.has(term.toLowerCase())) found.set(term.toLowerCase(), term);
  }
  return [...found.values()];
}

module.exports = {
  KINDS,
  detectTermsWithModel,
  buildTranslateGemmaPrompt,
  buildMessages,
  cleanOutput,
  translateText,
  translateSegments,
  shortenText
};
