'use strict';

// Búsqueda por fragmentos dentro de UN documento del chat. Módulo puro: sin
// disco, sin modelo, sin GPU. Parte el texto en fragmentos con rango exacto de
// caracteres, los ordena contra la pregunta con BM25 y elige los mejores más
// sus vecinos. No usa embeddings a propósito: nomic-embed rinde mal en español
// y no hace falta para encontrar términos que el texto sí contiene.
//
// Contrato: cada fragmento devuelve { index, start, end, text } con
// text === fullText.slice(start, end). Quien arma el prompt usa start/end para
// decirle al modelo EXACTAMENTE qué partes recibió.

const TARGET_CHUNK_CHARS = 1400;
const HARD_CHUNK_CHARS = 2200;
const MIN_SCORE_RATIO = 0.4;
const MAX_RANKED = 4;

const STOPWORDS = new Set((
  'el la los las un una unos unas de del al a en y o u que qué es son se su sus lo le les me mi te tu ' +
  'transcripcion pdf adjunto por para con sin sobre como cómo más mas pero si sí no ya muy hay este esta esto ese esa eso ' +
  'dice dicen habla hablame háblame cuenta documento archivo texto quiero conocer fondo mucho poco ' +
  'tambien también donde dónde cuando cuándo cual cuál quien quién algo todo todos cuanto cuanta cuantos cuantas ' +
  'menciona mencionan dime dinos explica explicame pasa paso ocurre ocurren trata tratan significa ' +
  'existe existen aparece aparecen cosa cosas ademas segun puedes puedo favor entonces ' +
  'fue fueron era eran ser sido estaba estaban ahora ' +
  'compara comparar comparalo comparalos comparacion diferencia diferencias difieren semejanza semejanzas ' +
  'similitud similitudes parecen diferencian anterior otro otra ambos ambas dos tres'
).split(/\s+/));

// Preguntas sobre el documento ENTERO: no hay palabras que buscar, así que la
// búsqueda devolvería fragmentos al azar. Para estas no se usan fragmentos y
// va completo si cabe y, si no, una muestra repartida (principio y final de respaldo).
// Se resuelven bien con la "ficha" de la Etapa 2 (pendiente).
const GLOBAL_QUESTION_RE = /\b(resum[eiao]\w*|enlist\w*|(?<!\b(?:la|las|esa|esta|mi|tu|su|de) )list(?:a|ar|e|en|ado)(?:me|nos|lo|los|la|las)?|temas?|puntos? (principales|clave)|de que (trata|habla|va)|ideas? (principal(?:es)?|clave)(?! de )|todo el (documento|texto|archivo)|en general)\b/i;
const ALL_DOCS_RE = /\b(estos|esos|los|ambos) (documentos|textos|archivos)\b/;
const SAVE_REQUEST_RE = /^\W*(por favor,? )?(guarda|guardar|guardame|almacena|conserva)(lo|la)? (este |ese |el )?(documento|archivo|texto|pdf)(,? por favor)?\W*$/;

// Peticiones de trabajar el documento entero («lee el documento y analízalo»). Solo cuentan
// como globales si, quitando la petición, no queda ninguna palabra con contenido.
const DOC_VERB = '(?:lee|leer|leas|revis(?:a|ar|es)|checa|checar|cheques|chequea|chequear|anali[sz](?:a|ar)|analices|analises|explica|explicar|expliques|examin(?:a|ar|es)|estudi(?:a|ar|es)|evalu(?:a|ar|es)|describ(?:e|ir|as)|interpret(?:a|ar|es)|sinteti[sz](?:a|ar)|sintetices)';
const DOC_REF = '(?:(?:el|la|los|las|ese|esa|esos|esas|este|esta|estos|estas|mi|mis|tu|tus|dicho)\\s+)?(?:documentos?|archivos?|textos?|pdfs?|adjuntos?|escritos?|transcripcion(?:es)?|presentacion(?:es)?)\\b|lo que te (?:mande|pase|di|envie|adjunte|comparti)\\b';
const DOC_ACTION_RE = new RegExp(
  `\\b(?:${DOC_VERB}(?:me|nos)?(?:lo|la|los|las)?|analisis)\\s+(?:bien\\s+)?(?:(?:de|del)\\s+)?(?:${DOC_REF})` +
  `|\\b${DOC_VERB}(?:me|nos)?(?:lo|la|los|las)\\b`, 'g');
const DOC_ACTION_FILLER_RE = new RegExp(
  `^(?:${DOC_VERB}(?:me|nos)?(?:lo|la|los|las)?|analisi|haz|hazme|dame|importante|principal|mande|pase|envie|adjunte|comparti|subi|completo|entero|detalle|general|cada|uno|opinion|podria|necesito|quisiera|gustaria|ayudame)$`);

function isWholeDocumentRequest(normalized) {
  const rest = normalized.replace(DOC_ACTION_RE, ' ');
  if (rest === normalized) return false;
  return tokenize(rest).every((t) => DOC_ACTION_FILLER_RE.test(t));
}

const WHAT_ABOUT_RE = /(?:^|[\s¿])que (?:(?:se )?trata|habla|va|contiene)(?: (?:el|este|ese|esta|esa|la|mi) (?:documento|archivo|texto|transcripcion|pdf|adjunto)s?)?\W*$/;

function isGlobalQuestion(query) {
  const n = normalize(query || '');
  return GLOBAL_QUESTION_RE.test(n) || WHAT_ABOUT_RE.test(n) || isWholeDocumentRequest(n);
}

const DOC_N = '(?:documentos?|archivos?|textos?|pdfs?|transcripcion(?:es)?|adjuntos?)';
const COMPARE_VERB_RE = /\b(?:compar\w*|diferencias?|difieren|semejanzas?|similitud(?:es)?|en que se (?:parecen|diferencian))\b/;
const COMPARE_REF_RE = new RegExp(
  `\\b(?:ambos|ambas|los dos|las dos|los tres|todos los|estos|esos|los)\\s+${DOC_N}` +
  `|\\b(?:ambos|ambas|los dos|las dos)\\b|\\b(?:tres|3)\\s+${DOC_N}|\\b(?:los|las)\\s+(?:tres|2|3)(?:\\s+${DOC_N}|(?=\\W*$|\\s*[,.;?!]))|\\bcompar\\w*(?:los|las)\\b|lo que (?:dicen|plantean|cuentan)\\b` +
  `|\\b(?:el|la)\\s+(?:anterior|otro|otra|previo|primer)\\s+${DOC_N}` +
  `|\\b(?:el|la|lo)\\s+(?:anterior|otro|otra|previo|de antes)(?=\\W*$|\\s*[,.;?!]|\\s+y\\s)`);

function isCompareRequest(query) {
  const n = normalize(query || '');
  return COMPARE_VERB_RE.test(n) && COMPARE_REF_RE.test(n);
}

function isAllDocumentsQuestion(query) {
  return isGlobalQuestion(query) && ALL_DOCS_RE.test(normalize(query || ''));
}

function isSaveRequest(query) {
  return SAVE_REQUEST_RE.test(normalize(query || ''));
}

// ¿El mensaje parece una pregunta sobre el contenido? Sirve para no tratar un
// "hola" o un "gracias" como una búsqueda fallida. Son palabras de pregunta, no
// de tema: no dependen de qué documento haya ni de qué se le pregunte.
const DOC_QUESTION_RE = /\b(que|quien|quienes|cual|cuales|como|donde|cuando|cuanto|cuanta|cuantos|cuantas|por que|dice|dicen|menciona|mencionan|habla|hablan|aparece|aparecen|existe|existen|hay|segun|documento|texto|archivo)\b/;

function looksLikeDocQuestion(message) {
  const text = String(message || '');
  return /[¿?]/.test(text) || DOC_QUESTION_RE.test(normalize(text));
}

function normalize(s) {
  return String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

const SMALLTALK_WORDS = new Set((
  'hola holi buenas buenos buen dia dias tarde tardes noche noches gracias muchas adios hasta luego ' +
  'saludos hey ok okay vale perfecto genial listo chao bye que tal como estas'
).split(/\s+/));

function isSmallTalk(message) {
  const text = String(message || '');
  if (/[¿?]/.test(text)) return false;
  const words = normalize(text).split(/[^a-z0-9ñ]+/).filter(Boolean);
  return words.length > 0 && words.every((w) => SMALLTALK_WORDS.has(w));
}

function stem(w) {
  return w.length > 4 ? w.replace(/(es|s)$/, '') : w;
}

function tokenize(s) {
  return normalize(s)
    .split(/[^a-z0-9ñ]+/)
    // También filtra por la raíz, para que el plural de una stopword
    // ("documentos", "archivos", "textos") no cuente como palabra con
    // contenido (bug del 26/11: "documentos" salía como "palabra
    // ausente" en el aviso de fragmentos, con el caso de dos documentos).
    .filter((w) => w.length > 2 && !STOPWORDS.has(w) && !STOPWORDS.has(stem(w)))
    .map(stem);
}

// Palabras con contenido de una pregunta: la palabra como la escribió el usuario
// y su raíz (la misma que usa la búsqueda). Sin repetidas.
function queryWords(query) {
  const seen = new Set();
  const words = [];
  for (const raw of String(query || '').split(/[^\p{L}\p{N}]+/u)) {
    if (!raw) continue;
    const stemmed = tokenize(raw)[0];
    if (!stemmed || seen.has(stemmed)) continue;
    seen.add(stemmed);
    words.push({ word: raw.toLowerCase(), stem: stemmed });
  }
  return words;
}

// Qué palabras de la pregunta NO aparecen en ninguna parte del texto completo.
// Es un hecho comprobado, no una opinión del modelo. Busca por palabra: un
// sinónimo o una variante distinta de la transcripción cuenta como ausente.
function findMissingWords(text, query) {
  const words = queryWords(query);
  if (words.length === 0) return { words, missing: [], allMissing: false };
  const present = new Set(tokenize(text));
  const missing = words.filter((w) => !present.has(w.stem));
  return { words, missing, allMissing: missing.length === words.length };
}

const FOLLOW_UP_MAX_WORDS = 8;
const FOLLOW_UP_START_RE = /^\W*(y|e|pero|entonces)\s/;
const FOLLOW_UP_REF_RE = /\b(eso|esto|ese|esa|esos|esas|aquello|ella|ellos|ellas|lo|le|les|su|sus)\b/;
const FOLLOW_UP_MORE_RE = /\b(mas (detalles?|informacion|datos)|algo mas|(cuentame|dime) mas)\b/;
const ARTICLES = new Set(['el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'del', 'al']);

// ¿El mensaje nombra un tema propio? Un número, un nombre con mayúscula o una
// palabra con artículo delante ("¿y la torre?").
function namesOwnTopic(message) {
  const words = String(message || '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return words.some((word, i) => {
    if (tokenize(word).length === 0) return false;
    return /\d/.test(word) || (i > 0 && (/^\p{Lu}/u.test(word) || ARTICLES.has(normalize(words[i - 1]))));
  });
}

// ¿Depende de lo que se preguntó antes? Se decide por la forma de la frase, sin
// palabras de tema.
function isFollowUp(message) {
  if (isGlobalQuestion(message) || isCompareRequest(message) || isSaveRequest(message) || isSmallTalk(message)) return false;
  const text = normalize(message || '');
  const count = text.split(/[^a-z0-9ñ]+/).filter(Boolean).length;
  if (count === 0) return false;
  if (tokenize(message).length === 0) return true;
  if (count > FOLLOW_UP_MAX_WORDS || namesOwnTopic(message)) return false;
  return FOLLOW_UP_START_RE.test(text) || FOLLOW_UP_REF_RE.test(text) || FOLLOW_UP_MORE_RE.test(text);
}

const MAX_PREVIOUS_QUESTION_CHARS = 300;

// La última pregunta completa del usuario + la repregunta; el mensaje solo si no
// es una repregunta o no hay con qué unirla. `previousMessages`: mensajes
// anteriores del usuario, del más viejo al más nuevo; nunca respuestas.
function withPreviousQuestion(message, previousMessages = []) {
  if (!isFollowUp(message)) return message;
  const question = previousMessages.findLast((m) => m && !isFollowUp(m) && !isSmallTalk(m));
  if (!question || isGlobalQuestion(question) || isCompareRequest(question) || isSaveRequest(question)) return message;
  const joined = `${question.slice(0, MAX_PREVIOUS_QUESTION_CHARS)} ${message}`;
  return isGlobalQuestion(joined) ? message : joined;
}

// Parte el texto en fragmentos de ~TARGET_CHUNK_CHARS respetando líneas en blanco
// y, si un bloque no tiene ninguna, líneas simples; como último recurso corta
// duro. Cubre el texto completo sin huecos ni solapes.
function splitIntoChunks(text, target = TARGET_CHUNK_CHARS) {
  const chunks = [];
  if (!text) return chunks;

  const pieces = [];
  const paragraphRe = /[\s\S]*?(?:\n\s*\n|$)/g;
  let m;
  let last = 0;
  while ((m = paragraphRe.exec(text)) !== null) {
    if (m[0].length === 0) { paragraphRe.lastIndex++; if (paragraphRe.lastIndex > text.length) break; continue; }
    pieces.push([m.index, m.index + m[0].length]);
    last = m.index + m[0].length;
  }
  if (last < text.length) pieces.push([last, text.length]);

  const expanded = [];
  for (const [s, e] of pieces) {
    if (e - s <= HARD_CHUNK_CHARS) { expanded.push([s, e]); continue; }
    let cur = s;
    while (cur < e) {
      let cut = Math.min(cur + target, e);
      if (cut < e) {
        const nl = text.lastIndexOf('\n', cut);
        const dot = text.lastIndexOf('. ', cut);
        const best = Math.max(nl, dot >= 0 ? dot + 1 : -1);
        if (best > cur + target / 2) cut = best + 1;
      }
      expanded.push([cur, cut]);
      cur = cut;
    }
  }

  let start = null;
  let end = null;
  const flush = () => {
    if (start === null) return;
    const raw = text.slice(start, end);
    if (raw.trim().length > 0) chunks.push({ index: chunks.length, start, end, text: raw });
    start = null;
    end = null;
  };
  for (const [s, e] of expanded) {
    if (start === null) { start = s; end = e; continue; }
    if (end - start + (e - s) > target) { flush(); start = s; end = e; }
    else end = e;
  }
  flush();
  return chunks;
}

// BM25 sobre los fragmentos. Devuelve [{index, score}] con score > 0, de mayor a menor.
function rankChunks(chunks, query) {
  const queryTerms = [...new Set(tokenize(query))];
  if (queryTerms.length === 0 || chunks.length === 0) return { ranked: [], queryTerms };

  const docs = chunks.map((c) => tokenize(c.text));
  const N = docs.length;
  const avgLen = docs.reduce((a, d) => a + d.length, 0) / N || 1;
  const df = new Map();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) || 0) + 1);

  const ranked = [];
  docs.forEach((d, i) => {
    const counts = new Map();
    for (const t of d) counts.set(t, (counts.get(t) || 0) + 1);
    let score = 0;
    for (const t of queryTerms) {
      const tf = counts.get(t);
      if (!tf) continue;
      const n = df.get(t);
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5));
      score += idf * (tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * d.length / avgLen));
    }
    if (score > 0) ranked.push({ index: i, score });
  });
  ranked.sort((a, b) => b.score - a.score);
  return { ranked, queryTerms };
}

/**
 * Elige fragmentos para una pregunta.
 * @param {Array} chunks - de splitIntoChunks
 * @param {string} query
 * @param {Object} opts
 * @param {number} opts.budgetChars - máximo de caracteres de texto a enviar
 * @param {number[]} [opts.previousIndexes] - fragmentos enviados en el turno anterior
 * @param {number[]} [opts.externalOrder] - fragmentos ya ordenados por otro buscador; vacío = BM25
 * @returns {{indexes:number[], source:'query'|'semantic'|'previous'|'none', queryTerms:string[]}}
 */
function pickFragments(chunks, query, { budgetChars, previousIndexes = [], externalOrder = [] } = {}) {
  if (isGlobalQuestion(query)) return { indexes: [], source: 'none', queryTerms: [] };
  const { ranked, queryTerms } = rankChunks(chunks, query);
  const valid = (previousIndexes || []).filter((i) => Number.isInteger(i) && i >= 0 && i < chunks.length);
  const chars = (i) => chunks[i].text.length;

  let base = [];
  let source = 'none';

  const external = [...new Set(Array.isArray(externalOrder) ? externalOrder : [])]
    .filter((i) => Number.isInteger(i) && i >= 0 && i < chunks.length);

  if (external.length > 0 && queryTerms.length > 0) {
    base = external.slice(0, MAX_RANKED);
    source = 'semantic';
  } else if (ranked.length > 0) {
    const top = ranked[0].score;
    base = ranked.filter((r) => r.score >= top * MIN_SCORE_RATIO).slice(0, MAX_RANKED).map((r) => r.index);
    source = 'query';
  } else if (queryTerms.length === 0 && valid.length > 0) {
    base = valid.slice();
    source = 'previous';
  }
  if (base.length === 0) return { indexes: [], source: 'none', queryTerms };

  const chosen = new Set();
  let used = 0;
  for (const i of base) {
    if (chosen.has(i)) continue;
    if (chosen.size > 0 && used + chars(i) > budgetChars) continue;
    chosen.add(i);
    used += chars(i);
  }

  // Al reutilizar los del turno anterior no se agregan vecinos: esos fragmentos
  // ya los incluían la vez pasada. Con dos o más fragmentos que coinciden
  // tampoco: los vecinos sin la palabra buscada distraen al modelo.
  const addNeighbors = source !== 'previous' && chosen.size < 2;
  for (const i of addNeighbors ? [...chosen] : []) {
    for (const n of [i + 1, i - 1]) {
      if (n < 0 || n >= chunks.length || chosen.has(n)) continue;
      if (used + chars(n) > budgetChars) continue;
      chosen.add(n);
      used += chars(n);
    }
  }

  return { indexes: [...chosen].sort((a, b) => a - b), source, queryTerms };
}

const SPREAD_WINDOW = 3;
const MIN_SPREAD_WINDOWS = 3;

// Muestra repartida para preguntas sobre el documento entero: el primer y el
// último fragmento, y en cada tramo del medio la ventana de fragmentos seguidos
// con más palabras distintas por carácter. Devuelve [] si no caben al menos
// MIN_SPREAD_WINDOWS tramos.
function pickSpread(chunks, budgetChars, maxWindows = Infinity) {
  for (let length = SPREAD_WINDOW; length >= 1; length--) {
    const pick = spreadOf(chunks, budgetChars, maxWindows, length);
    if (pick.indexes.length > 0) return pick;
  }
  return { indexes: [], windows: 0 };
}

function spreadOf(chunks, budgetChars, maxWindows, length) {
  const last = chunks.length - 1;
  const middle = chunks.length - 2;
  if (middle < length * MIN_SPREAD_WINDOWS) return { indexes: [], windows: 0 };

  const size = (from, to) => chunks[to].end - chunks[from].start;
  const free = budgetChars - size(0, 0) - size(last, last);
  const windowChars = (size(1, last - 1) / middle) * length;
  const fit = Math.min(Math.floor(free / windowChars), Math.floor(middle / length), maxWindows);

  const words = chunks.map((c) => tokenize(c.text));
  for (let windows = fit; windows >= MIN_SPREAD_WINDOWS; windows--) {
    const chosen = [0];
    let used = size(0, 0) + size(last, last);
    for (let w = 0; w < windows; w++) {
      const from = 1 + Math.floor((w * middle) / windows);
      const to = Math.floor(((w + 1) * middle) / windows);
      const center = (from + to) / 2;
      let best = null;
      for (let i = from; i + length - 1 <= to; i++) {
        const end = i + length - 1;
        const distinct = new Set(words.slice(i, end + 1).flat()).size;
        const score = distinct / size(i, end);
        const offset = Math.abs((i + end) / 2 - center);
        if (!best || score > best.score || (score === best.score && offset < best.offset)) best = { i, end, score, offset };
      }
      for (let i = best.i; i <= best.end; i++) chosen.push(i);
      used += size(best.i, best.end);
    }
    chosen.push(last);
    if (used <= budgetChars) return { indexes: chosen, windows };
  }
  return { indexes: [], windows: 0 };
}

// ¿Esta pregunta encontraría algo en este texto? Barato; sirve para decidir antes
// de elegir modelo si hace falta la ventana ampliada.
function hasUsableMatch(text, query, previousIndexes = []) {
  if (isGlobalQuestion(query)) return false;
  const chunks = splitIntoChunks(text);
  const { ranked, queryTerms } = rankChunks(chunks, query);
  if (ranked.length > 0) return true;
  return queryTerms.length === 0 && (previousIndexes || []).length > 0;
}

module.exports = {
  TARGET_CHUNK_CHARS,
  tokenize,
  isGlobalQuestion,
  isAllDocumentsQuestion,
  isCompareRequest,
  isSaveRequest,
  looksLikeDocQuestion,
  isSmallTalk,
  isFollowUp,
  withPreviousQuestion,
  queryWords,
  findMissingWords,
  splitIntoChunks,
  rankChunks,
  pickFragments,
  pickSpread,
  hasUsableMatch,
};
