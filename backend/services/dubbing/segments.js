const CHARS_PER_SECOND = { default: 14, es: 15, fr: 15, it: 15, pt: 15, de: 13, ko: 9, hi: 13, ar: 12, tr: 13 };
const NOISE_RE = /^\s*[\[(*♪].*[\])*♪]\s*$/;
const SENTENCE_END_RE = /[.!?…。？！]["')»\]]*\s*$/;
const MAX_REPEATS = 2;
const SLOT_GAP_SECONDS = 0.15;

function cleanText(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function dropNoise(segments) {
  const kept = [];
  let repeats = 0;

  for (const segment of segments) {
    const text = cleanText(segment.text);
    if (!text || NOISE_RE.test(text) || !(segment.end > segment.start)) continue;

    const previous = kept[kept.length - 1];
    repeats = previous && previous.text.toLowerCase() === text.toLowerCase() ? repeats + 1 : 0;
    if (repeats >= MAX_REPEATS) continue;

    kept.push({ start: segment.start, end: segment.end, text });
  }

  return kept;
}

function mergeSegments(raw, { minSeconds = 2, maxSeconds = 12, maxChars = 300, maxSilence = 1.5 } = {}) {
  const merged = [];
  let open = null;

  const close = () => {
    if (open) merged.push(open);
    open = null;
  };

  for (const piece of dropNoise(raw)) {
    if (open) {
      const joinedLength = piece.end - open.start;
      const joinedChars = open.text.length + 1 + piece.text.length;
      const silence = piece.start - open.end;
      if (silence > maxSilence || joinedLength > maxSeconds || joinedChars > maxChars) close();
    }

    open = open
      ? { start: open.start, end: piece.end, text: `${open.text} ${piece.text}` }
      : { ...piece };

    const long = open.end - open.start >= minSeconds;
    if (SENTENCE_END_RE.test(open.text) && long) close();
  }

  close();
  return merged.map((segment, index) => ({ id: index + 1, ...segment }));
}

function assignSlots(segments, totalSeconds) {
  return segments.map((segment, index) => {
    const next = segments[index + 1];
    const limit = next ? next.start - SLOT_GAP_SECONDS : totalSeconds;
    const slotEnd = Math.max(segment.end, Math.min(limit, totalSeconds || limit));
    return { ...segment, slotEnd };
  });
}

function estimateSeconds(text, language) {
  const speed = CHARS_PER_SECOND[language] || CHARS_PER_SECOND.default;
  return Math.round((cleanText(text).length / speed) * 100) / 100;
}

function classifyFit(estimatedSeconds, slotSeconds, { maxTempo = 1.3 } = {}) {
  if (!(slotSeconds > 0)) return 'long';
  const ratio = estimatedSeconds / slotSeconds;
  if (ratio <= 1) return 'ok';
  return ratio <= maxTempo ? 'tight' : 'long';
}

function tempoFor(realSeconds, slotSeconds, { maxTempo = 1.3, freeTempo = 1.15 } = {}) {
  if (!(slotSeconds > 0) || realSeconds <= slotSeconds) return { tempo: 1, fits: true, needsReview: false };
  const needed = realSeconds / slotSeconds;
  const tempo = Math.min(needed, maxTempo);
  return { tempo: Math.round(tempo * 1000) / 1000, fits: needed <= maxTempo, needsReview: needed > freeTempo };
}

module.exports = {
  CHARS_PER_SECOND,
  cleanText,
  dropNoise,
  mergeSegments,
  assignSlots,
  estimateSeconds,
  classifyFit,
  tempoFor
};
