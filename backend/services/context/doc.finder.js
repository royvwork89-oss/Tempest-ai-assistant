'use strict';

// Encuentra qué archivo del proyecto pide el usuario. Solo lee: no indexa ni borra vectores.

const path = require('path');
const retriever = require('../chatdocs/chat-docs.retriever');
const store = require('./fragment.store');
const indexer = require('./folder.indexer');
const folderIndex = require('./folder.index');
const uploadProvider = require('./providers/upload.provider');
const linkedFolderProvider = require('./providers/linked-folder.provider');

const MAX_RESULTS = 20;
const HEAD_CHARS = 600;
const PREVIEW_CHARS = 1200;
const LINE_CHARS = 160;
const BEST_FRAGMENTS = 3;
const MAX_NAME_WORDS = 6;
const COMMON_NAME_FLOOR = 3;
const MAX_UNREAD_LISTED = 50;
const MAX_CACHED = 4000;

const MONTHS = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ');
const SHORT_MONTHS = 'ene feb mar abr may jun jul ago sep oct nov dic'.split(' ');
const UNITS = 'cero uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciseis diecisiete dieciocho diecinueve veinte veintiuno veintidos veintitres veinticuatro veinticinco veintiseis veintisiete veintiocho veintinueve'.split(' ');
const TENS = ['treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];

const NUMBER_WORDS = new Map(UNITS.map((w, i) => [w, i]));
NUMBER_WORDS.set('primero', 1).set('veintiun', 21);
TENS.forEach((ten, i) => {
  NUMBER_WORDS.set(ten, 30 + i * 10);
  for (let u = 1; u <= 9; u++) NUMBER_WORDS.set(`${ten} y ${UNITS[u]}`, 30 + i * 10 + u);
});

const PARTICLES = new Set(['de', 'del', 'la', 'las', 'los']);
const STOP = new Set((
  'el un una unos unas al a ante bajo con contra desde durante en entre hacia hasta para por segun sin sobre tras y e o u ni ' +
  'que quien quienes cual cuales como donde cuando cuanto cuanta cuantos porque pero sino si no ya muy mas menos tambien ' +
  'yo tu me te se le les lo nos su sus mi mis este esta estos estas ese esa esos esas aquel aquella eso esto ' +
  'es son era eran fue fueron ser sido esta estan estaba hay tiene tienen tienes tengo ha han habia puede puedes puedo ' +
  'busca buscar busco buscame buscas dame dime muestrame ensename necesito necesitamos quiero queremos quisiera revisar ver ' +
  'abre abreme abrir encuentra encontrar encuentrame localiza localizar ubica ubicar favor porfa hola gracias ayudame ' +
  'dicto dictada dictado resolvio resuelto promovio promovido presentado presentada seguido interpuesto ' +
  'archivo archivos documento documentos expediente expedientes exp sentencia sentencias resolucion resoluciones ' +
  'fallo caso casos juicio juicios asunto asuntos demanda toca causa amparo carpeta escrito contrato oficio acta ' +
  'numero num fecha fechado nombre parte actor actora demandado demandada promovente quejoso tercero juez jueza ' +
  'senor senora sr sra don dona licenciado licenciada lic persona hoy ayer ' +
  'apellido apellidos apellida apellidan llama llaman llamado llamada nombrado partes una uno'
).split(' '));

const plain = (text) => String(text).replace(/[^\x00-\x7f]/g, (c) => c.normalize('NFD')[0].toLowerCase()).toLowerCase();
const alternation = (list) => list.slice().sort((a, b) => b.length - a.length).join('|');

const NUMBER_RE = alternation([...NUMBER_WORDS.keys()]);
const DAY = `(\\d{1,2}|${NUMBER_RE})`;
const MONTH = `(${alternation(MONTHS)})`;
const ANY_MONTH = `(${alternation([...MONTHS, ...SHORT_MONTHS, 'setiembre', 'sept'])})`;
const YEAR = `(\\d{4}|dos mil(?: (?:${NUMBER_RE}))?|mil novecientos(?: (?:${NUMBER_RE}))?)`;
const OF_YEAR = '(?:\\s+(?:de|del)(?:\\s+ano)?\\s+|\\s*,\\s*|\\s+)';

const dayValue = (text) => (/^\d/.test(text) ? Number(text) : NUMBER_WORDS.get(text.replace(/\s+/g, ' ')));
const monthValue = (text) => {
  const full = MONTHS.indexOf(text);
  return 1 + (full >= 0 ? full : text.startsWith('set') ? 8 : SHORT_MONTHS.indexOf(text.slice(0, 3)));
};

function yearValue(text) {
  if (!text) return null;
  const clean = text.replace(/\s+/g, ' ');
  if (/^\d+$/.test(clean)) return clean.length === 2 ? (Number(clean) < 50 ? 2000 : 1900) + Number(clean) : Number(clean);
  const [, base, rest] = clean.match(/^(dos mil|mil novecientos)(?: (.+))?$/);
  return (base === 'dos mil' ? 2000 : 1900) + (rest ? NUMBER_WORDS.get(rest) : 0);
}

const DATE_PATTERNS = [
  [/(?<!\d)((?:19|20)\d\d)([-/._])(\d{1,2})\2(\d{1,2})(?!\d)/g, (m) => [m[4], m[3], m[1]].map(Number)],
  [/(?<!\d)(\d{1,2})([-/._])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/g, (m) => [Number(m[1]), Number(m[3]), yearValue(m[4])]],
  [new RegExp(`(?<![a-z0-9])${DAY}[º°]?(?:\\s+de\\s+|\\s*[-/_]\\s*|\\s+)${ANY_MONTH}(?:${OF_YEAR}|\\s*[-/_]\\s*)${YEAR}(?![a-z0-9])`, 'g'), (m) => [dayValue(m[1]), monthValue(m[2]), yearValue(m[3])]],
  [new RegExp(`(?<![a-z])${MONTH}\\s+(\\d{1,2})(?:\\s*,\\s*|\\s+de\\s+|\\s+)(\\d{4})(?!\\d)`, 'g'), (m) => [Number(m[2]), monthValue(m[1]), Number(m[3])]],
  [new RegExp(`(?<![a-z0-9])${DAY}[º°]?\\s+de\\s+${MONTH}(?![a-z])`, 'g'), (m) => [dayValue(m[1]), monthValue(m[2]), null]],
  [new RegExp(`(?<![a-z])${MONTH}\\s+(?:de|del)(?:\\s+ano)?\\s+${YEAR}(?![a-z0-9])`, 'g'), (m) => [null, monthValue(m[1]), yearValue(m[2])]],
];

const blank = (text, start, length) => text.slice(0, start) + text.slice(start, start + length).replace(/[^\n]/g, ' ') + text.slice(start + length);

/** Fechas de un texto ya plano, y el texto sin ellas para que no se lean como expediente. */
function takeDates(text) {
  const dates = [];
  let rest = text;
  for (const [pattern, read] of DATE_PATTERNS) {
    for (const match of rest.matchAll(pattern)) {
      const [d, m, y] = read(match);
      if (m < 1 || m > 12 || (d !== null && (d < 1 || d > 31))) continue;
      dates.push({ d, m, y, at: match.index, length: match[0].length });
    }
    for (const date of dates) rest = blank(rest, date.at, date.length);
  }
  return { dates, rest };
}

const KEYWORD = '(?<![a-z])(?:expediente|expedinte|exp|asunto|juicio|toca|causa|amparo)(?![a-z])\\.?\\s*(?:(?:numero|num|no|n)\\.?(?![a-z])\\s*|[º°#]\\s*)?:?\\s*';
const SLASHED = /(?<![\d/])(\d{1,5})\s*\/\s*((?:19|20)\d\d)(?![\d/])/g;
const KEYED = new RegExp(`${KEYWORD}(\\d{1,5})(?!\\d)(?:\\s*(?:\\/|-|del?(?![a-z]))\\s*(\\d{4}|\\d{2})(?!\\d))?`, 'g');
const LOOSE = /(?<![\d/])(\d{1,5})(?:\s*-\s*|\s+del?\s+)(20\d\d)(?![\d/])/g;
const IN_NAME = /(?<!\d)(\d{1,5})(?:\s*[-_]\s*|\s+del?\s+)((?:19|20)\d\d)(?!\d)/g;

function takeNumbers(text, { inQuery = false, inName = false } = {}) {
  const found = [];
  let rest = text;
  for (const pattern of [KEYED, SLASHED, ...(inQuery ? [LOOSE] : []), ...(inName ? [IN_NAME] : [])]) {
    for (const match of rest.matchAll(pattern)) {
      if (!match[2] && !inQuery) continue;
      found.push({ n: Number(match[1]), y: match[2] ? yearValue(match[2]) : null, at: match.index, length: match[0].length });
    }
    for (const e of found) rest = blank(rest, e.at, e.length);
  }
  return { numbers: found, rest };
}

/** Palabras en orden, con si van en mayúscula. Un punto o una línea en blanco cortan. */
function words(text) {
  const list = [];
  let broken = true;
  let line = 0;
  for (const [token] of text.matchAll(/[\p{L}\p{N}]+|[.;:!?¿¡()"«»|]|\n[ \t\r]*(?=\n)|\n/gu)) {
    if (token === '\n') { line++; continue; }
    if (!/^[\p{L}\p{N}]/u.test(token)) {
      broken = true;
      if (token[0] === '\n') line++;
      continue;
    }
    const w = plain(token);
    if (PARTICLES.has(w)) continue;
    list.push({ w, raw: token, cap: token[0] !== token[0].toLowerCase(), broken, line });
    broken = false;
  }
  return list;
}

function positions(list) {
  const map = new Map();
  list.forEach((t, i) => {
    if (!map.has(t.w)) map.set(t.w, []);
    map.get(t.w).push(i);
  });
  return map;
}

function analyze(block) {
  const content = block.content.normalize('NFC');
  const flat = plain(content);
  const { dates, rest } = takeDates(flat);
  const { numbers } = takeNumbers(rest);
  const list = words(content);
  const lower = new Set();
  const upper = new Set();
  for (const [token] of content.matchAll(/\p{L}+/gu)) (token[0] === token[0].toLowerCase() ? lower : upper).add(plain(token));

  const base = block.relPath.split('/').pop().replace(/\.[a-z0-9]{1,5}$/i, '').normalize('NFC');
  const nameDates = takeDates(plain(base));
  const nameList = words(base.replace(/[_\-.,]+/g, ' '));
  return {
    lines: content.split('\n'),
    flat,
    dates,
    numbers,
    list,
    at: positions(list),
    lower,
    upper,
    file: { dates: nameDates.dates, numbers: takeNumbers(nameDates.rest, { inName: true }).numbers, list: nameList, at: positions(nameList) },
  };
}

const analyses = new Map();

function analysisOf(projectDataPath, block) {
  const key = `${projectDataPath}|${block.relPath}`;
  const mark = `${block.hash || ''}|${block.content.length}`;
  const known = analyses.get(key);
  if (block.hash && known?.mark === mark) return known.value;
  if (analyses.size >= MAX_CACHED) analyses.clear();
  const value = analyze(block);
  analyses.set(key, { mark, value });
  return value;
}

async function collect(projectDataPath, items) {
  const scope = (items || []).filter((i) => i.enabled !== false && (i.source === 'upload' || i.source === 'linked-folder'));
  const blocks = [
    ...await uploadProvider.provide({ items: scope, projectDataPath }),
    ...await linkedFolderProvider.provide({ items: scope, projectDataPath }),
  ];
  const byId = new Map(blocks.map((b) => [b.id, b]));
  return scope.map((item) => {
    const block = byId.get(item.id);
    const content = block?.content || '';
    const relPath = item.relPath || item.name;
    return {
      itemId: item.id,
      relPath,
      name: item.name || path.posix.basename(relPath),
      mtimeMs: block?.mtimeMs || 0,
      read: !!content.trim(),
      block: { relPath, content, hash: block?.hash, mtimeMs: block?.mtimeMs },
    };
  });
}

const clipLine = (line) => {
  const clean = String(line || '').replace(/\s+/g, ' ').trim();
  return clean.length > LINE_CHARS ? `${clean.slice(0, LINE_CHARS - 1)}…` : clean;
};
const lineAt = (doc, offset) => clipLine(doc.data.lines[doc.data.flat.slice(0, offset).split('\n').length - 1]);

const result = (doc, line, reason) => ({ itemId: doc.itemId, relPath: doc.relPath, name: doc.name, line, reason });

function preview(doc) {
  const content = doc.block.content.normalize('NFC');
  const scanned = content.slice(0, HEAD_CHARS).match(/Páginas OCR: \d+ \(primeras (\d+)\)/);
  return {
    head: content.replace(/\n{3,}/g, '\n\n').trim().slice(0, PREVIEW_CHARS),
    ...(scanned ? { ocrPages: Number(scanned[1]) } : {}),
  };
}

const sameDate = (asked, found) => asked.m === found.m && (asked.d === null || asked.d === found.d) && (asked.y === null || asked.y === found.y);
const sameNumber = (asked, found) => asked.n === found.n && (asked.y === null || asked.y === found.y);

const dateLabel = (date) => [date.d, date.d && 'de', MONTHS[date.m - 1], date.y && 'de', date.y].filter(Boolean).join(' ');

function matchData(doc, asked, same, key, label) {
  const inText = doc.data[key].filter((found) => same(asked, found));
  const inName = doc.data.file[key].filter((found) => same(asked, found));
  if (inText.length === 0 && inName.length === 0) return null;
  const head = inText.some((found) => found.at < HEAD_CHARS);
  const first = inText[0];
  return {
    score: inText.length + (head ? 10 : 0) + (inName.length ? 20 : 0),
    line: first ? lineAt(doc, first.at) : '',
    reason: `${label(first || inName[0])}${first ? '' : ' (en el nombre del archivo)'}`,
  };
}

const inProperName = (list, i) => (i > 0 && !list[i].broken && list[i - 1].cap) || (!!list[i + 1]?.cap && !list[i + 1].broken);

// Ventanas de palabras seguidas que contienen todas las del nombre, en cualquier orden.
function windows(list, at, wanted, needCap) {
  const found = [];
  const size = wanted.length;
  const seen = new Set();
  for (const variant of wanted[0]) {
    for (const p of at.get(variant) || []) {
      for (let from = Math.max(p - size + 1, 0); from <= p && from + size <= list.length; from++) {
        if (seen.has(from)) continue;
        const slice = list.slice(from, from + size);
        if (slice.some((t, i) => (i > 0 && t.broken) || (needCap && !t.cap))) continue;
        const free = slice.map((t) => t.w);
        const all = wanted.every((variants) => {
          const i = free.findIndex((w) => w !== null && variants.has(w));
          if (i < 0) return false;
          free[i] = null;
          return true;
        });
        if (!all) continue;
        seen.add(from);
        found.push({ from, slice });
      }
    }
  }
  return found.sort((a, b) => a.from - b.from);
}

/** Documentos donde está el nombre. null si está en tantos que no identifica a ninguno. */
function matchName(docs, wanted) {
  const hits = new Map();
  let inText = 0;
  for (const doc of docs) {
    const text = windows(doc.data.list, doc.data.at, wanted, true)
      .filter((w) => wanted.length > 1 || inProperName(doc.data.list, w.from));
    const file = windows(doc.data.file.list, doc.data.file.at, wanted, false);
    if (text.length === 0 && file.length === 0) continue;
    if (text.length > 0) inText++;
    const first = text[0];
    const shown = (first || file[0]).slice.map((t) => t.raw).join(' ');
    const head = !!first && first.slice[0].line < 12;
    hits.set(doc, {
      score: text.length + (head ? 10 : 0) + (file.length ? 20 : 0),
      line: first ? clipLine(doc.data.lines[first.slice[0].line]) : '',
      shown,
      reason: `nombre ${shown}${first ? '' : ' (en el nombre del archivo)'}`,
    });
  }
  return inText > Math.max(COMMON_NAME_FLOOR, docs.length / 2) ? null : hits;
}

/** Tramos de la consulta que podrían ser un nombre o un apellido: palabras seguidas que no son de la petición. */
function nameRuns(text) {
  const runs = [];
  let run = [];
  const close = () => {
    if (run.length >= 1 && run.length <= MAX_NAME_WORDS) runs.push(run);
    run = [];
  };
  words(text).forEach((token, i) => {
    if (token.broken) close();
    if (STOP.has(token.w) || token.w.length < 2 || /\d/.test(token.w)) { close(); return; }
    run.push({ w: token.w, capMid: token.cap && i > 0 && !token.broken });
  });
  close();
  return runs;
}

function findNames(docs, runs) {
  const lower = (w) => docs.some((d) => d.data.lower.has(w));
  const upper = (w) => docs.some((d) => d.data.upper.has(w));
  const names = [];
  const single = (t) => t.w.length >= 3 && upper(t.w) && (t.capMid || !lower(t.w));
  const exact = (list) => matchName(docs, list.map((t) => new Set([t.w])));
  const addSingle = (t) => {
    const hits = single(t) ? exact([t]) : null;
    if (hits?.size) names.push({ words: [t], hits, nameLike: false });
  };
  for (const run of runs) {
    if (run.length === 1) { addSingle(run[0]); continue; }
    let used = run;
    let hits = exact(used);
    if (hits && hits.size === 0) {
      const trimmed = run.filter((t) => t.capMid || !lower(t.w));
      if (trimmed.length === 1) { addSingle(trimmed[0]); continue; }
      if (trimmed.length >= 2 && trimmed.length < run.length) {
        used = trimmed;
        hits = exact(used);
      }
    }
    if (!hits) continue;
    const nameLike = used.every((t) => t.capMid || (upper(t.w) && !lower(t.w)));
    names.push({ words: used, hits, nameLike });
  }
  return names;
}

function distance(a, b, limit) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let before = [];
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    before = previous;
    previous = row;
  }
  return previous[b.length];
}

const allowed = (word) => (word.length >= 8 ? 2 : word.length >= 4 ? 1 : 0);

function similarNames(docs, names) {
  const vocabulary = new Set();
  for (const d of docs) for (const t of [...d.data.list, ...d.data.file.list]) if (t.cap || d.data.file.at.has(t.w)) vocabulary.add(t.w);
  const best = new Map();
  for (const name of names.filter((n) => n.hits.size === 0)) {
    const wanted = name.words.map(({ w }) => new Set([...vocabulary].filter((v) => distance(w, v, allowed(w)) <= allowed(w))));
    if (wanted.some((variants) => variants.size === 0)) continue;
    for (const [doc, hit] of matchName(docs, wanted) || []) best.set(doc, hit);
  }
  return best;
}

function similarDates(docs, flat) {
  let fixed = false;
  const corrected = flat.replace(/[a-z]{4,}/g, (word) => {
    if (MONTHS.includes(word) || NUMBER_WORDS.has(word)) return word;
    const month = MONTHS.find((m) => m.length > 4 && distance(word, m, 1) === 1);
    if (month) fixed = true;
    return month || word;
  });
  if (!fixed) return null;
  const { dates } = takeDates(corrected);
  if (dates.length === 0) return null;
  const hits = new Map();
  for (const doc of docs) {
    for (const date of dates) {
      const hit = matchData(doc, date, sameDate, 'dates', dateLabel);
      if (hit) hits.set(doc, { ...hit, shown: hit.reason });
    }
  }
  return hits;
}

// Primero cuántos datos coinciden; después si el dato es del propio documento o solo mencionado; a igualdad, significado.
const ordered = (entries, meaning) => entries.sort((a, b) => b.matched - a.matched
  || (meaning ? Number(b.score >= 10) - Number(a.score >= 10) || (meaning.get(b.doc) ?? -1) - (meaning.get(a.doc) ?? -1) : 0)
  || b.score - a.score || b.doc.mtimeMs - a.doc.mtimeMs || a.doc.relPath.localeCompare(b.doc.relPath));

/** Coincidencia por datos. null: la consulta no trae ninguno y hay que buscar por significado. */
function searchData(docs, query) {
  const flat = plain(query);
  const { dates, rest: noDates } = takeDates(flat);
  const { numbers, rest } = takeNumbers(noDates, { inQuery: true });
  let remaining = query;
  for (let i = 0; i < query.length; i++) {
    if (rest[i] === ' ' && flat[i] !== ' ') remaining = `${remaining.slice(0, i)}.${remaining.slice(i + 1)}`;
  }
  const runs = nameRuns(remaining);
  const names = findNames(docs, runs);
  const used = new Set(names.filter((n) => n.hits.size > 0).flatMap((n) => n.words.map((t) => t.w)));
  const described = runs.flat().some((t) => !used.has(t.w));

  const groups = [
    ...numbers.map((asked) => ({ number: true, of: (doc) => matchData(doc, asked, sameNumber, 'numbers', (f) => `expediente ${f.n}/${f.y}`) })),
    ...dates.map((asked) => ({ of: (doc) => matchData(doc, asked, sameDate, 'dates', (f) => `fecha ${dateLabel(f)}`) })),
    ...names.filter((n) => n.hits.size > 0).map((n) => ({ of: (doc) => n.hits.get(doc) || null })),
  ];

  const entries = [];
  for (const doc of docs) {
    const hits = groups.map((g) => ({ g, hit: g.of(doc) })).filter((x) => x.hit);
    if (hits.length === 0 || (numbers.length > 0 && !hits.some((x) => x.g.number))) continue;
    entries.push({
      doc,
      matched: hits.length,
      score: hits.reduce((sum, x) => sum + x.hit.score, 0),
      line: hits.find((x) => x.hit.line)?.hit.line || '',
      reason: `Coincide: ${hits.map((x) => x.hit.reason).join(', ')}`,
    });
  }
  if (entries.length > 0) return { kind: 'exact', entries: ordered(entries), described };
  if (numbers.length > 0) return { kind: 'none', entries: [] };

  const near = new Map([...similarNames(docs, names), ...(similarDates(docs, flat) || [])]);
  if (near.size > 0) {
    return { kind: 'similar', entries: ordered([...near].map(([doc, hit]) => ({ doc, matched: 1, score: hit.score, line: hit.line, reason: `Parecido a: ${hit.shown}` }))) };
  }
  if (dates.length > 0 || names.some((n) => n.nameLike)) return { kind: 'none', entries: [] };
  return null;
}

const unit = (vector) => {
  const norm = Math.hypot(...vector) || 1;
  return Float32Array.from(vector, (x) => x / norm);
};

function bestLine(text, query) {
  const wanted = new Set(retriever.tokenize(query));
  let best = null;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const score = new Set(retriever.tokenize(line).filter((w) => wanted.has(w))).size;
    if (!best || score > best.score) best = { line, score };
  }
  return clipLine(best?.line);
}

function byWords(docs, query) {
  const chunks = docs.map((d) => ({ text: `${d.relPath.replace(/[/\\_.-]+/g, ' ')}\n${d.block.content}` }));
  const asked = retriever.queryWords(query);
  return retriever.rankChunks(chunks, query).ranked.map((r) => {
    const doc = docs[r.index];
    const present = new Set(retriever.tokenize(chunks[r.index].text));
    const found = asked.filter((w) => present.has(w.stem)).map((w) => w.word);
    return { doc, line: bestLine(doc.block.content, query), reason: `Coinciden palabras: ${found.join(', ')}` };
  });
}

const fragmentsFor = (doc) => (doc.data.fragments ||= folderIndex.bothSizes([doc.block]));

async function byMeaning({ projectDataPath, docs, query, config, embedder }) {
  const search = folderIndex.searchModel({ config, embedder });
  if (!search) return null;
  const known = store.load(projectDataPath, search.model);
  if (known.size === 0) return null;
  const wanted = unit(await search.docEmbedder.embedQuery({ text: query, modelId: search.modelId }));

  const scores = new Map();
  let missing = false;
  for (const fragment of docs.flatMap(fragmentsFor)) {
    const vector = known.get(fragment.hash);
    if (!vector) { missing = true; continue; }
    let score = 0;
    for (let i = 0; i < wanted.length; i++) score += vector[i] * wanted[i];
    if (!scores.has(fragment.relPath)) scores.set(fragment.relPath, []);
    scores.get(fragment.relPath).push({ score, text: fragment.text });
  }

  const ranked = [];
  for (const doc of docs) {
    const list = scores.get(doc.relPath);
    if (!list) continue;
    list.sort((a, b) => b.score - a.score);
    const top = list.slice(0, BEST_FRAGMENTS);
    ranked.push({ doc, score: top.reduce((sum, f) => sum + f.score, 0) / top.length, text: top[0].text });
  }
  ranked.sort((a, b) => b.score - a.score);
  return {
    missing,
    unranked: docs.filter((d) => !scores.has(d.relPath)),
    entries: ranked.map((r) => ({ doc: r.doc, text: r.text, score: r.score, reason: 'Parecido por significado' })),
  };
}

/** Entre varios candidatos, el resto de la petición decide el orden. Sin vectores, lo deciden las palabras. */
async function rankCandidates({ projectDataPath, entries, query, config, embedder }) {
  const docs = entries.map((e) => e.doc);
  let meaning = null;
  try {
    meaning = await byMeaning({ projectDataPath, docs, query, config, embedder });
  } catch (err) {
    console.warn('[doc.finder] No se pudo ordenar por significado:', err.message);
  }
  const scores = meaning
    ? new Map(meaning.entries.map((e) => [e.doc, e.score]))
    : new Map(byWords(docs, query).map((e, i, all) => [e.doc, all.length - i]));
  return ordered(entries, scores);
}

async function searchText({ projectDataPath, docs, query, config, embedder, limit }) {
  const readable = docs.filter((d) => d.read);
  if (retriever.tokenize(query).length === 0 || readable.length === 0) return { kind: 'none', entries: [], partial: false };
  let meaning = null;
  try {
    meaning = await byMeaning({ projectDataPath, docs: readable, query, config, embedder });
  } catch (err) {
    console.warn('[doc.finder] No se pudo buscar por significado:', err.message);
  }
  if (!meaning) return { kind: 'words', entries: byWords(readable, query), partial: true };
  const unranked = new Set(meaning.unranked);
  const extra = unranked.size > 0 ? byWords(readable, query).filter((e) => unranked.has(e.doc)) : [];
  const mixed = [];
  for (let i = 0; i < Math.max(meaning.entries.length, extra.length); i++) {
    if (meaning.entries[i]) mixed.push(meaning.entries[i]);
    if (extra[i]) mixed.push(extra[i]);
  }
  const entries = mixed.map((e, i) => (i < limit && e.line === undefined ? { ...e, line: bestLine(e.text, query) } : e));
  return { kind: 'meaning', entries, partial: meaning.missing };
}

/** `similar` salta la coincidencia por datos: es «Ver parecidos». */
async function find({ projectDataPath, items, query, limit = MAX_RESULTS, similar = false, preview: withPreview = false, config, embedder }) {
  const text = String(query || '').normalize('NFC').trim();
  const top = Math.min(Math.max(Math.trunc(limit) || MAX_RESULTS, 1), MAX_RESULTS);
  const docs = await collect(projectDataPath, items);
  for (const doc of docs) doc.data = analysisOf(projectDataPath, doc.block);
  const unread = docs.filter((d) => !d.read);

  let found = { kind: 'none', entries: [] };
  if (text && docs.length > 0) {
    found = (similar ? null : searchData(docs, text))
      || await searchText({ projectDataPath, docs, query: text, config, embedder, limit: top });
    if (found.described && found.entries.length > 1) {
      found.entries = await rankCandidates({ projectDataPath, entries: found.entries, query: text, config, embedder });
    }
  }
  return {
    ok: true,
    kind: found.kind,
    total: found.entries.length,
    files: docs.length,
    unread: unread.length,
    unreadFiles: unread.slice(0, MAX_UNREAD_LISTED).map((d) => d.relPath),
    indexing: indexer.isIndexing(projectDataPath),
    partial: !!found.partial,
    results: found.entries.slice(0, top).map((e) => ({ ...result(e.doc, e.line, e.reason), ...(withPreview ? preview(e.doc) : {}) })),
  };
}

module.exports = { find };
