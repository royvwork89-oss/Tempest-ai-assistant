'use strict';

const path = require('path');
const retriever = require('../chatdocs/chat-docs.retriever');
const { findNamedDocument } = require('../chatdocs/chat-docs.selector');
const { allocateCaps } = require('../chatdocs/chat-docs.service');
const folderMap = require('./folder.map');
const outline = require('./outline');

const MAX_FRAGMENTS_PER_FILE = 3;
const MAX_FRAGMENTS = 6;
const MIN_SCORE_RATIO = 0.4;
const MIN_HEAD_CHARS = 400;
const MIN_SAMPLE_CHARS = 700;
const MAX_LIST_CHARS = 1000;
const SMALL_PROJECT_CHARS = 6000;
const PREFERRED_BOOST = 1.25;
const RRF_K = 60;
const MAX_HEADING_CHARS = 160;
const FOCUS_HEAD_CHARS = 900;
const FILES_WORD_RE = /\b(archivos?|documentos?|carpeta|proyecto)\b/i;
const FILLER = new Set(['resume', 'resumen', 'resumir', 'resumeme', 'lista', 'listar', 'listame', 'enlista',
  'tema', 'punto', 'principal', 'principales', 'clave', 'idea', 'general', 'proyecto', 'carpeta', 'contenido', 'contexto']);

const size = (ranges) => ranges.reduce((sum, r) => sum + r.end - r.start, 0);
const overlaps = (file, c) => [...file.ranges, ...(file.skip || [])].some((r) => c.start < r.end && r.start < c.end);

function dedupe(blocks) {
  const byKey = new Map();
  for (const b of blocks) {
    const key = b.hash || b.content;
    const prev = byKey.get(key);
    if (!prev) byKey.set(key, { ...b });
    else if (b.alwaysInclude) prev.alwaysInclude = true;
  }
  return [...byKey.values()];
}

function listNames(files) {
  const names = [];
  let used = 0;
  for (const f of files) {
    if (used + f.relPath.length > MAX_LIST_CHARS) break;
    names.push(f.relPath);
    used += f.relPath.length + 2;
  }
  const rest = files.length - names.length;
  return names.join(', ') + (rest > 0 ? ` y ${rest} más` : '');
}

function takeHead(file, cap) {
  if (cap < MIN_HEAD_CHARS) return;
  const space = file.content.lastIndexOf(' ', cap);
  file.ranges.push({ start: 0, end: space > cap / 2 ? space : cap });
}

function takeSample(file, cap) {
  if (file.content.length <= cap) { file.ranges = [{ start: 0, end: file.content.length }]; return; }
  const { indexes } = retriever.pickSpread(file.chunks, cap);
  if (indexes.length === 0) { takeHead(file, cap); return; }
  for (const i of indexes) file.ranges.push({ start: file.chunks[i].start, end: file.chunks[i].end });
}

function rankPool(files, question, prefer) {
  const pool = files.flatMap((file) => file.chunks.filter((c) => !overlaps(file, c)).map((c) => ({ ...c, file })));
  let { ranked } = retriever.rankChunks(pool, question);
  if (prefer?.size) {
    ranked = ranked.map((r) => ({ ...r, score: r.score * (prefer.has(pool[r.index].file) ? PREFERRED_BOOST : 1) }))
      .sort((a, b) => b.score - a.score);
  }
  return { pool, ranked };
}

function takeRanked(files, question, { room, limit, perFile, prefer }) {
  const { pool, ranked } = rankPool(files, question, prefer);
  const counts = new Map();
  const taken = [];
  let used = 0;
  for (const r of ranked) {
    if (taken.length >= limit || r.score < ranked[0].score * MIN_SCORE_RATIO) break;
    const c = pool[r.index];
    const count = counts.get(c.file) || 0;
    if (count >= perFile || used + c.text.length > room) continue;
    c.file.ranges.push({ start: c.start, end: c.end });
    counts.set(c.file, count + 1);
    used += c.text.length;
    taken.push(c);
  }
  return { taken, used, matched: ranked.length > 0 };
}

const covered = (file, start, end) => mergeRanges(file.ranges)
  .reduce((sum, r) => sum + Math.max(Math.min(r.end, end) - Math.max(r.start, start), 0), 0);

function headingEnd(content) {
  const match = content.match(/^\s*[^\n]*(\n[^\n]+)?/);
  return Math.min(match ? match[0].length : 0, MAX_HEADING_CHARS);
}

// Fusión por posición (RRF): un trozo que sale en las dos listas suma las dos, y entra una sola vez.
function takeFused(files, pool, words, meaning, { room, limit, perFile, prefer, reorder }) {
  const items = [];
  const add = (list, ranked) => ranked.forEach(({ file, start, end }, rank) => {
    const score = 1 / (RRF_K + rank + 1);
    const same = items.find((i) => i.file === file && start < i.end && i.start < end);
    if (!same) items.push({ file, start, end, score, lists: new Set([list]) });
    else if (!same.lists.has(list)) {
      Object.assign(same, { start: Math.min(same.start, start), end: Math.max(same.end, end), score: same.score + score });
      same.lists.add(list);
    }
  });
  if (words) {
    const lexical = rankPool(pool, words, prefer);
    add('words', lexical.ranked.filter((r) => r.score >= lexical.ranked[0].score * MIN_SCORE_RATIO).map((r) => lexical.pool[r.index]));
  }
  add('meaning', meaning.map((m) => ({ ...m, file: files.find((f) => f.relPath === m.relPath) })).filter((m) => m.file));
  items.sort((a, b) => b.score - a.score);

  const counts = new Map();
  const taken = [];
  const order = [];
  let used = 0;
  for (const item of reorder ? reorder(items) : items) {
    if (taken.length >= limit) break;
    const { file, start, end } = item;
    const count = counts.get(file) || 0;
    const head = file.ranges.length === 0 && start > 0 ? Math.min(headingEnd(file.content), start) : 0;
    const cost = end - start - covered(file, start, end) + head;
    if (count >= perFile || cost === head || used + cost > room) continue;
    if (head) file.ranges.push({ start: 0, end: head });
    file.ranges.push({ start, end });
    counts.set(file, count + 1);
    used += cost;
    if (!order.includes(file)) order.push(file);
    const index = file.chunks.findIndex((c) => c.start < end && start < c.end);
    taken.push({ file, index });
  }
  return { taken, used, matched: items.length > 0, order };
}

function takeAlways(files, question, budget) {
  const admitted = [];
  let reserved = 0;
  for (const f of files) {
    const share = Math.min(f.content.length, MIN_SAMPLE_CHARS);
    if (reserved + share > budget) continue;
    admitted.push(f);
    reserved += share;
  }
  const caps = allocateCaps(admitted.map((f) => f.content.length), budget);
  admitted.forEach((f, i) => {
    if (f.content.length <= caps[i]) { takeSample(f, caps[i]); return; }
    takeRanked([f], question, { room: caps[i], limit: Infinity, perFile: Infinity });
    if (f.ranges.length === 0) takeHead(f, caps[i]);
  });
}

function mergeRanges(ranges) {
  const out = [];
  for (const r of ranges.slice().sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else out.push({ ...r });
  }
  return out;
}

function matchesFiles(blocks, question = '') {
  const files = dedupe(blocks).map((b) => ({ ...b, chunks: retriever.splitIntoChunks(b.content) }));
  if (files.some((f) => f.includeWhenMentioned && findNamedDocument(question, [f]))) return true;
  const words = retriever.tokenize(question).filter((w) => !FILLER.has(w)).join(' ');
  return !!words && retriever.rankChunks(files.flatMap((f) => f.chunks), words).ranked.length > 0;
}

// Preguntas con palabras propias: ahí vale la pena buscar también por significado.
function wantsMeaning(question = '') {
  return String(question).includes('?') && retriever.tokenize(question).some((w) => !FILLER.has(w));
}

// Un solo documento elegido. Para analizarlo, todo lo que quepa, repartido. Para un dato, encabezado
// y lo parecido: con el documento entero el modelo encuentra menos datos.
function takeFocused(file, question, meaning, room) {
  const whole = outline.wantsWhole(question);
  if (file.content.length <= (whole ? room : Math.min(room, SMALL_PROJECT_CHARS))) {
    file.ranges = [{ start: 0, end: file.content.length }];
    return 'small';
  }
  if (whole) {
    takeSample(file, room);
    if (size(file.ranges) > 0) return 'global';
  }
  takeHead(file, Math.min(FOCUS_HEAD_CHARS, room));
  let left = Math.min(room, SMALL_PROJECT_CHARS) - size(file.ranges);
  const add = ({ start, end }) => {
    const extra = end - start - covered(file, start, end);
    if (extra <= 0 || extra > left) return false;
    file.ranges.push({ start, end });
    left -= extra;
    return true;
  };
  const words = retriever.tokenize(question).filter((w) => !FILLER.has(w)).join(' ');
  const byWords = words ? retriever.rankChunks(file.chunks, words).ranked.map((r) => file.chunks[r.index]) : [];
  const found = Array.from({ length: Math.max(meaning.length, byWords.length) }, (_, i) => [meaning[i], byWords[i]]).flat().filter(Boolean);
  if (found.filter(add).length > 0) return 'query';
  left = room - size(file.ranges);
  file.chunks.forEach(add);
  return 'global';
}

function pack(files, report) {
  const out = [];
  for (const f of files) {
    if (f.ranges.length === 0) {
      if (f.alwaysInclude) report.omitted.push({ name: f.name, reason: 'budget_exceeded' });
      continue;
    }
    const total = f.content.length;
    const ranges = mergeRanges(f.ranges);
    const sent = size(ranges);
    const full = sent >= f.content.trim().length;
    const label = full
      ? 'completo'
      : `PARCIAL: caracteres ${ranges.map((r) => `${r.start + 1}-${r.end}`).join(', ')} de ${total}; lo demás NO lo tienes`;
    out.push({ ...f, label, content: ranges.map((r) => f.content.slice(r.start, r.end)).join('\n[... se omite texto ...]\n') });
    report.sentChars += sent;
    report.used.push({ name: f.name, always: !!f.alwaysInclude, completeness: full ? 'full' : 'partial', sentChars: sent, originalChars: total, ranges });
  }
  return out;
}

// Con un solo documento en juego se avisa cuánto de él se leyó.
function markPartial(report, file) {
  const used = file && report.used.find((u) => u.name === file.name);
  if (used && used.completeness === 'partial') used.notice = true;
}

const legacyNote = (stale) => `Estos archivos se guardaron recortados y les falta texto: ${listNames(stale)}. Si el dato no está en lo que recibiste, di que hay que volver a cargarlos y no lo inventes.`;

function selectFiles({ blocks, question = '', maxChars, preferred = [], meaning = [], allWords = false, moreMeaning = false, fusion = false, skip = [], reorder, focused = false }) {
  const files = dedupe(blocks).map((b) => ({ ...b, ranges: [], skip: skip.filter((s) => s.relPath === b.relPath).flatMap((s) => s.ranges), chunks: retriever.splitIntoChunks(b.content) }));
  const report = { mode: 'none', total: files.length, duplicates: blocks.length - files.length, sentChars: 0, used: [], omitted: [], legacy: [] };
  if (files.length === 0) return { blocks: [], note: '', report };

  const mentioned = files.filter((f) => f.includeWhenMentioned && findNamedDocument(question, [f]));
  const target = files.length === 1 ? files[0] : mentioned.length === 1 && !files.some((f) => f.alwaysInclude) ? mentioned[0] : null;
  const headings = target && target.content.length > maxChars && outline.wantsOutline(question, retriever.isGlobalQuestion(question))
    ? outline.headingsOf(target.content) : [];
  if (headings.length >= outline.MIN_HEADINGS) {
    const index = outline.indexOf(headings);
    target.ranges = outline.spread(target.content, headings, Math.max(maxChars - index.length, 0));
    const blocks = pack([target], report);
    if (blocks.length > 0) {
      report.mode = 'outline';
      Object.assign(report.used[0], { notice: true, headings: headings.length });
      blocks[0].content = `${index}\n\nCOMIENZO DE CADA APARTADO:\n${blocks[0].content}`;
      if (target.legacy) report.legacy = [{ name: target.name, source: target.source }];
      const note = [
        `De ${target.relPath} tienes la lista completa de apartados y solo el comienzo de cada uno. Responde con TODOS los apartados de la lista y no inventes lo que no está.`,
        target.legacy ? legacyNote([target]) : '',
      ].filter(Boolean).join('\n');
      return { blocks, note, report };
    }
  }

  if (focused && files.length === 1) {
    const [file] = files;
    report.mode = takeFocused(file, question, meaning.filter((m) => m.relPath === file.relPath), maxChars);
    if (file.legacy) report.legacy = [{ name: file.name, source: file.source }];
    const whole = outline.wantsWhole(question);
    const chosen = `El usuario eligió un solo documento y pregunta sobre él: ${file.relPath}.${whole ? '' : ' Si el dato no está en lo que recibiste, di que no lo encontraste en ese documento.'}`;
    const sent = size(mergeRanges(file.ranges));
    const partial = whole && sent < file.content.trim().length
      ? `Es largo: recibiste partes repartidas y en orden, el ${Math.max(1, Math.round((sent / file.content.length) * 100))} %. Haz lo que te piden con esas partes y termina aclarando que falta texto. No afirmes cuántas secciones tiene en total.`
      : '';
    const note = [chosen, partial, file.legacy ? legacyNote([file]) : ''].filter(Boolean).join('\n');
    const blocks = pack(files, report);
    markPartial(report, file);
    return { blocks, note, report };
  }

  const always = files.filter((f) => f.alwaysInclude);
  takeAlways(always, question, Math.floor(maxChars / 2));
  let room = maxChars - always.reduce((sum, f) => sum + size(f.ranges), 0);

  const words = retriever.tokenize(question).filter((w) => !FILLER.has(w)).join(' ');
  const named = files.filter((f) => f.includeWhenMentioned && findNamedDocument(question, [f]));
  let note = '';
  let order = [];
  let fused = false;
  const entries = files.map((f) => ({ file: f, relPath: f.relPath, description: f.description ?? folderMap.describe({ ext: path.extname(f.relPath), content: f.content }) }));
  const listed = named.length === 0 ? folderMap.inventory(question, entries) : null;
  const chosen = preferred.map((p) => files.find((f) => f.relPath === p)).filter(Boolean);

  if (listed) {
    report.mode = 'map';
    note = folderMap.render(listed, Math.max(Math.floor(room / 2), 300));
  } else if (retriever.isGlobalQuestion(question) || (!words && FILES_WORD_RE.test(question))) {
    report.mode = 'global';
    note = `Archivos del proyecto (${files.length}): ${listNames(files)}.`;
    room -= note.length;
    const pool = files.flatMap((file) => file.chunks.map((c) => ({ ...c, file })));
    const matching = new Set(retriever.rankChunks(pool, words).ranked.map((r) => pool[r.index].file));
    const wanted = named.length > 0 ? named : matching.size > 0 ? [...matching] : files;
    const sample = wanted.filter((f) => f.ranges.length === 0).slice(0, Math.max(Math.floor(room / MIN_SAMPLE_CHARS), 1));
    const caps = allocateCaps(sample.map((f) => f.content.length), room);
    sample.forEach((f, i) => takeSample(f, caps[i]));
  } else {
    let left = MAX_FRAGMENTS;
    let first = { taken: [], used: 0 };
    if (named.length > 0) {
      first = takeRanked(named, words, { room, limit: MAX_FRAGMENTS - 1, perFile: MAX_FRAGMENTS - 1 });
      left -= first.taken.length;
      room -= first.used;
    }
    const pool = chosen.length > 0 && !allWords ? chosen : files;
    const prefer = allWords ? new Set(chosen) : null;
    // Se aparta sitio para el fragmento más parecido por significado, o las palabras lo llenan todo.
    let reserved = meaning.length > 0 ? meaning[0].end - meaning[0].start : 0;
    if (moreMeaning) reserved = Math.max(reserved, Math.min(meaning.reduce((sum, m) => sum + m.end - m.start, 0), Math.floor(room / 2)));
    fused = fusion && meaning.length > 0;
    const forWords = { room: Math.max(room - reserved, 0), limit: left, perFile: MAX_FRAGMENTS_PER_FILE, prefer };
    let others;
    if (fused) {
      const limit = Math.max(left + 1, moreMeaning ? meaning.length : 0);
      others = takeFused(files, pool, words, meaning, { room: Math.max(room, 0), limit, perFile: MAX_FRAGMENTS_PER_FILE, prefer, reorder });
      order = [...named, ...others.order];
    } else {
      others = takeRanked(pool, words, forWords);
      if (chosen.length > 0 && !allWords && !others.matched) others = takeRanked(files, words, forWords);
    }
    room -= others.used;
    const taken = [...first.taken, ...others.taken];
    if (taken.length === 1) {
      const { file, index } = taken[0];
      for (const c of [file.chunks[index + 1], file.chunks[index - 1]]) {
        if (!c || overlaps(file, c) || c.text.length > room) continue;
        file.ranges.push({ start: c.start, end: c.end });
        room -= c.text.length;
      }
    }
    if (taken.length > 0) report.mode = 'query';
    else if (named.length > 0) {
      report.mode = 'named';
      const pending = named.filter((f) => f.ranges.length === 0);
      const caps = allocateCaps(pending.map((f) => f.content.length), room);
      pending.forEach((f, i) => takeSample(f, caps[i]));
    } else if (meaning.length > 0) {
      report.mode = 'meaning';
      for (const m of meaning) {
        const file = files.find((f) => f.relPath === m.relPath);
        if (!file || m.end - m.start > room) continue;
        file.ranges.push({ start: m.start, end: m.end });
        room -= m.end - m.start;
      }
    } else if (chosen.length > 0 || (words && !others.matched && folderMap.locate(entries, words).length > 0)) {
      report.mode = 'located';
      const found = chosen.length > 0 ? chosen.slice(0, folderMap.MAX_LOCATED) : folderMap.locate(entries, words).map((e) => e.file);
      const pending = found.filter((f) => f.ranges.length === 0);
      const caps = allocateCaps(pending.map((f) => f.content.length), room);
      pending.forEach((f, i) => takeSample(f, caps[i]));
    } else if (words && String(question).includes('?') && files.reduce((sum, f) => sum + f.content.length, 0) <= Math.min(room, SMALL_PROJECT_CHARS)) {
      report.mode = 'small';
      for (const f of files) f.ranges = [{ start: 0, end: f.content.length }];
    } else if (others.matched) {
      note = `Hay texto relacionado en los archivos del proyecto (${listNames(files)}), pero no cupo en este mensaje. Dilo y no inventes su contenido.`;
      report.omitted.push({ name: 'Archivos del proyecto', reason: 'budget_exceeded' });
    } else if (words) {
      note = `Ninguna palabra de la pregunta aparece en los archivos del proyecto (${listNames(files)}). Si la pregunta es sobre ellos, dilo y no inventes su contenido.`;
    }
  }

  // Si las palabras llevaron a otra parte, se suma el fragmento más parecido por significado.
  if (report.mode === 'query' && !fused) {
    for (const { relPath, start, end } of meaning.slice(0, moreMeaning ? meaning.length : 1)) {
      const file = files.find((f) => f.relPath === relPath);
      if (!file || (!moreMeaning && overlaps(file, { start, end }))) continue;
      const extra = end - start - covered(file, start, end);
      if (extra <= 0 || extra > room) continue;
      file.ranges.push({ start, end });
      room -= extra;
    }
  }

  const stale = files.filter((f) => f.legacy);
  report.legacy = stale.map((f) => ({ name: f.name, source: f.source }));
  if (stale.length > 0) note = [note, legacyNote(stale)].filter(Boolean).join('\n');
  const packed = pack([...new Set([...order, ...files])], report);
  markPartial(report, target);
  return { blocks: packed, note, report };
}

module.exports = { selectFiles, matchesFiles, wantsMeaning, MAX_FRAGMENTS_PER_FILE, SMALL_PROJECT_CHARS };
