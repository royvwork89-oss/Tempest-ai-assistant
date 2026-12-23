'use strict';

const fs = require('fs');
const path = require('path');
const glossaryLib = require('./glossary');
const segmentsLib = require('./segments');
const naming = require('./output.naming');
const wavUtil = require('./wav.util');
const mixerLib = require('./mixer');

const MAX_SECONDS = 15 * 60;
const POLL_MS = 1500;
const REFERENCE_SECONDS = 10;
const WEIGHTS = { prepare: 0.04, transcribe: 0.16, translate: 0.12, voice: 0.5, mix: 0.18 };
const ORDER = Object.keys(WEIGHTS);
const SHORTEN_MARGIN = 0.92;
const TRIM_SLACK_SECONDS = 0.4;
const LAG_SECONDS = 2.0;
const SHORTEN_FILL = 0.95;
const TRIM_FADE_SECONDS = 0.08;

class DubbingError extends Error {
  constructor(message, code = 'DUBBING_FAILED') {
    super(message);
    this.name = 'DubbingError';
    this.code = code;
  }
}

function overall(stage, fraction = 0) {
  let sum = 0;
  for (const name of ORDER) {
    if (name === stage) return Math.min(0.999, sum + WEIGHTS[name] * Math.max(0, Math.min(1, fraction)));
    sum += WEIGHTS[name];
  }
  return 1;
}

function createTracker(now = Date.now, minElapsedMs = 5000) {
  const started = now();
  let first = null;
  return (progress) => {
    if (first === null) first = progress;
    const elapsed = now() - started;
    const gained = progress - first;
    const remainingSeconds = gained > 0.02 && elapsed >= minElapsedMs
      ? Math.round((elapsed / gained) * (1 - progress) / 1000)
      : null;
    return { percent: Math.min(99, Math.floor(progress * 100)), elapsedSeconds: Math.round(elapsed / 1000), remainingSeconds };
  };
}

const segKey = (language, id) => `${language}-${id}`;

function _checkAbort(signal) {
  if (signal && signal.aborted) throw Object.assign(new Error('Cancelado'), { name: 'AbortError' });
}

function _skippedMessage(outcome) {
  return outcome.notice || 'No se pudo reservar la GPU para el doblaje. Inténtalo de nuevo cuando termine la respuesta en curso.';
}

async function _exclusive(ctx, task) {
  const outcome = await ctx.deps.residency.runExclusiveTask(task, { signal: ctx.signal, onQueued: () => ctx.queued && ctx.queued() });
  if (!outcome.ran) {
    _checkAbort(ctx.signal);
    throw new DubbingError(_skippedMessage(outcome), 'GPU_BUSY');
  }
  return outcome.result;
}

async function prepare(job, ctx) {
  if (job.source) return;
  const d = ctx.deps;
  const dir = d.store.workDir(job.id);
  ctx.stage('prepare', 0);
  job.media = await d.media.probe(job.request.inputPath, { signal: ctx.signal });
  if (!job.media.hasAudio) throw new DubbingError('El archivo no tiene pista de audio.', 'NO_AUDIO');
  if (job.media.duration > MAX_SECONDS) {
    throw new DubbingError(`El archivo dura ${Math.ceil(job.media.duration / 60)} min y el doblaje admite hasta ${MAX_SECONDS / 60} min por ahora.`, 'TOO_LONG');
  }
  fs.mkdirSync(dir, { recursive: true });
  const sourceWav = path.join(dir, 'source.wav');
  await d.media.extractSourceAudio(job.request.inputPath, sourceWav, { signal: ctx.signal });
  ctx.stage('transcribe', 0);
  const language = job.request.sourceLanguage;
  const glossary = job.request.glossary || null;
  const promptArgs = glossary && glossary.prompt && d.whisper && d.whisper.buildPromptArgs
    ? await d.whisper.buildPromptArgs(glossary.prompt)
    : [];
  const transcription = await _exclusive(ctx, () => d.transcribe(sourceWav, {
    language,
    signal: ctx.signal,
    promptArgs,
    onPercent: (percent) => ctx.stage('transcribe', percent / 100)
  }));
  const corrected = (transcription.segments || []).map((segment) => ({ ...segment, text: glossaryLib.correctText(glossary, segment.text) }));
  const merged = segmentsLib.mergeSegments(corrected);
  if (!merged.length) throw new DubbingError('No se detectó voz en el archivo.', 'NO_SPEECH');
  job.source = {
    language: (transcription.language || language || '').toLowerCase(),
    segments: segmentsLib.assignSlots(merged, job.media.duration)
  };
  fs.rmSync(sourceWav, { force: true });
  ctx.persist();
}

async function detect(job, ctx) {
  if (job.autoTerms) return;
  const glossary = job.request.glossary;
  const known = new Set([...((glossary && glossary.keep) || []), ...((glossary && glossary.translations) || []).map((t) => t.from)].map((t) => String(t).toLowerCase()));
  const found = new Map(glossaryLib.detectTerms(job.source.segments, { known: [...known], language: job.source.language }).map((term) => [term.toLowerCase(), { term, source: 'case' }]));
  if (job.settings.detectTerms && job.settings.detectPath && ctx.deps.detectTerms) {
    ctx.stage('translate', 0, 'terms');
    try {
      const fromModel = await ctx.deps.detectTerms(job.source.segments, { sourceCode: job.source.language, modelPath: job.settings.detectPath, signal: ctx.signal });
      _checkAbort(ctx.signal);
      for (const term of fromModel) {
        const key = term.toLowerCase();
        if (!known.has(key) && !found.has(key)) found.set(key, { term, source: 'model' });
      }
    } catch (error) {
      _checkAbort(ctx.signal);
      console.warn(`[dubbing] No se pudieron detectar términos con el modelo: ${error.message}`);
    }
  }
  job.autoTerms = [...found.values()];
  ctx.persist();
}

function _protectors(job, language) {
  const glossary = job.request.glossary;
  return {
    protector: glossaryLib.createProtector({ prompt: '', replacements: [], translations: [], keep: [], ...(glossary || {}), auto: (job.autoTerms || []).map((x) => x.term) }, language),
    fallbackProtector: glossaryLib.createProtector(glossary, language, { auto: false })
  };
}

async function translate(job, ctx) {
  const d = ctx.deps;
  const targets = job.request.targets.filter((code) => code !== job.source.language);
  if (!targets.length) throw new DubbingError('El idioma del archivo es el mismo que el de destino; elige otro idioma.', 'SAME_LANGUAGE');
  job.translations = job.translations || {};
  let finished = 0;
  for (const language of targets) {
    _checkAbort(ctx.signal);
    if (job.translations[language] && job.translations[language].complete) { finished++; continue; }
    ctx.stage('translate', finished / targets.length);
    const results = await d.translateSegments(job.source.segments, {
      signal: ctx.signal,
      kind: job.settings.translator,
      sourceCode: job.source.language,
      targetCode: language,
      modelPath: job.settings.translator === 'translategemma' ? job.settings.translatorPath : job.settings.generalPath || undefined,
      ..._protectors(job, language),
      onProgress: ({ done, total }) => ctx.stage('translate', (finished + done / total) / targets.length)
    });
    _checkAbort(ctx.signal);
    if (!results.some((r) => r.status === 'ok')) throw new DubbingError('No se pudo traducir el texto. Revisa que el modelo traductor esté descargado.', 'TRANSLATE_FAILED');
    job.translations[language] = { complete: true, segments: results.map((r) => ({ ...r })) };
    finished++;
    ctx.persist();
  }
  job.targets = targets;
}

function _items(job, language) {
  const translation = job.translations[language];
  return job.source.segments
    .map((segment) => ({ segment, entry: translation.segments.find((t) => t.id === segment.id) }))
    .filter(({ entry }) => entry && entry.status === 'ok' && entry.text);
}

function _wavPath(job, ctx, language, id) {
  return path.join(ctx.deps.store.workDir(job.id), 'voice', language, `seg-${id}.wav`);
}

async function _referenceFor(job, ctx) {
  const mode = job.request.voiceMode;
  if (mode === 'sample') return job.request.samplePath || null;
  if (mode !== 'original') return null;
  const target = path.join(ctx.deps.store.workDir(job.id), 'reference.wav');
  if (fs.existsSync(target)) return target;
  const window = ctx.deps.media.pickReferenceWindow(job.source.segments, { seconds: REFERENCE_SECONDS });
  await ctx.deps.media.extractReference(job.request.inputPath, target, { start: window.start, seconds: window.seconds, signal: ctx.signal });
  return target;
}

async function _voiceRound(job, ctx, wanted, label) {
  if (!wanted.length) return;
  const d = ctx.deps;
  const total = wanted.length;
  const referencePath = await _referenceFor(job, ctx);
  const items = wanted.map(({ language, segment, entry }) => ({
    id: segKey(language, segment.id),
    text: entry.text,
    language,
    outputPath: _wavPath(job, ctx, language, segment.id)
  }));
  await _exclusive(ctx, async () => {
    const jobId = await d.sidecar.startVoice({
      modelDir: job.settings.voiceDir,
      referencePath,
      items,
      exaggeration: job.settings.params.exaggeration,
      cfgWeight: job.settings.params.cfgWeight,
      temperature: job.settings.params.temperature,
      seed: job.settings.params.seed
    });
    const onAbort = () => { d.sidecar.cancelVoice(jobId).catch(() => {}); };
    if (ctx.signal) ctx.signal.addEventListener('abort', onAbort, { once: true });
    try {
      for (;;) {
        _checkAbort(ctx.signal);
        const view = await d.sidecar.voiceStatus(jobId);
        ctx.stage('voice', ctx.voiceBase + (ctx.voiceSpan * (view.done || 0)) / total, label);
        if (view.status === 'done') return view.result;
        if (view.status === 'cancelled') throw Object.assign(new Error('Cancelado'), { name: 'AbortError' });
        if (view.status === 'error') throw new DubbingError(view.error || 'La voz no se pudo generar.', 'VOICE_FAILED');
        await d.sleep(POLL_MS);
      }
    } finally {
      if (ctx.signal) ctx.signal.removeEventListener('abort', onAbort);
    }
  });
}

function _trimWav(input, output, seconds) {
  const wav = wavUtil.readWavMono(input);
  const keep = Math.max(1, Math.min(wav.samples.length, Math.floor(seconds * wav.sampleRate)));
  const samples = wav.samples.slice(0, keep);
  const fade = Math.min(keep, Math.floor(TRIM_FADE_SECONDS * wav.sampleRate));
  for (let i = 0; i < fade; i++) samples[keep - fade + i] *= 1 - (i + 1) / fade;
  wavUtil.writeWavMono16(output, samples, wav.sampleRate);
}

function _measure(job, ctx, language, segment) {
  const file = _wavPath(job, ctx, language, segment.id);
  if (!fs.existsSync(file)) return null;
  const wav = wavUtil.readWavMono(file);
  return { file, real: wav.samples.length / wav.sampleRate };
}

async function voice(job, ctx) {
  const d = ctx.deps;
  const maxTempo = job.settings.params.maxTempo;
  const pending = (languages) => languages.flatMap((language) => _items(job, language)
    .filter(({ segment }) => !fs.existsSync(_wavPath(job, ctx, language, segment.id)))
    .map((x) => ({ language, ...x })));

  ctx.voiceBase = 0;
  ctx.voiceSpan = 0.7;
  await _voiceRound(job, ctx, pending(job.targets), 'voice');

  job.shortened = job.shortened || {};
  const toShorten = [];
  for (const language of job.targets) {
    for (const { segment, entry } of _items(job, language)) {
      const measured = _measure(job, ctx, language, segment);
      if (!measured || job.shortened[segKey(language, segment.id)]) continue;
      const plan = mixerLib.planFit(measured.real, segment.slotEnd + LAG_SECONDS - segment.start, { maxTempo });
      if (plan.action === 'shorten') toShorten.push({ language, segment, entry, measured });
    }
  }

  if (toShorten.length) {
    ctx.stage('voice', 0.7, 'shorten');
    for (const { language, segment, entry, measured } of toShorten) {
      _checkAbort(ctx.signal);
      job.shortened[segKey(language, segment.id)] = true;
      let shorter = '';
      try {
        const budget = (segment.slotEnd + LAG_SECONDS - segment.start) * maxTempo * SHORTEN_MARGIN;
        const targetChars = Math.floor(entry.text.length * Math.min(1, budget / measured.real) * SHORTEN_FILL);
        shorter = await d.shorten(entry.text, { targetSeconds: budget, targetChars, targetCode: language, modelPath: job.settings.generalPath || undefined, signal: ctx.signal });
      } catch (error) {
        _checkAbort(ctx.signal);
        console.warn(`[dubbing] No se pudo acortar la frase ${segment.id}: ${error.message}`);
      }
      if (shorter && shorter.length < entry.text.length) {
        entry.text = shorter;
        entry.shortened = true;
        fs.rmSync(_wavPath(job, ctx, language, segment.id), { force: true });
      }
    }
    ctx.persist();
    ctx.voiceBase = 0.7;
    ctx.voiceSpan = 0.3;
    await _voiceRound(job, ctx, pending(job.targets), 'voice-retry');
  }
  ctx.persist();
}

function _outputExtension(job) {
  const original = path.extname(job.request.originalName || '').replace('.', '').toLowerCase();
  if (job.request.outputKind === 'video' && job.media.hasVideo) return mixerLib.containerFor(original, true).ext;
  return job.media.hasVideo ? 'm4a' : mixerLib.containerFor(original, false).ext;
}

async function mix(job, ctx) {
  const d = ctx.deps;
  const maxTempo = job.settings.params.maxTempo;
  const keepVideo = job.request.outputKind === 'video' && job.media.hasVideo;
  const extension = _outputExtension(job);
  job.outputs = job.outputs || [];
  job.notes = job.notes || {};
  const baseDir = d.store.outputDir(job.id);
  let finished = 0;

  for (const language of job.targets) {
    _checkAbort(ctx.signal);
    const existing = job.outputs.find((o) => o.language === language);
    if (existing && fs.existsSync(existing.path)) { finished++; continue; }
    ctx.stage('mix', finished / job.targets.length, 'fit');
    const placed = [];
    let review = 0;
    let trimmed = 0;
    let cursor = 0;
    for (const { segment } of _items(job, language)) {
      const measured = _measure(job, ctx, language, segment);
      if (!measured) continue;
      const start = Math.max(segment.start, cursor);
      const windowEnd = segment.slotEnd + LAG_SECONDS;
      const plan = mixerLib.planFit(measured.real, Math.max(0.3, windowEnd - start), { maxTempo });
      if (plan.needsReview) review++;
      let file = measured.file;
      let duration = measured.real;
      if (plan.tempo > 1) {
        file = file.replace(/\.wav$/, '.fit.wav');
        await d.mixer.fitSegmentFile({ input: measured.file, output: file, tempo: plan.tempo, signal: ctx.signal });
        duration = measured.real / plan.tempo;
      }
      const allowed = Math.max(0.3, windowEnd - start) + TRIM_SLACK_SECONDS;
      if (duration > allowed) {
        const trimmedFile = file.replace(/\.wav$/, '.trim.wav');
        _trimWav(file, trimmedFile, allowed);
        file = trimmedFile;
        duration = allowed;
        trimmed++;
      }
      placed.push({ path: file, start, duration, until: segment.end });
      cursor = start + duration + 0.08;
    }
    if (!placed.length) throw new DubbingError(`No se generó voz para ${language}.`, 'VOICE_EMPTY');
    const directory = job.targets.length > 1 ? naming.languageDirectory(baseDir, language) : baseDir;
    fs.mkdirSync(directory, { recursive: true });
    const outputPath = path.join(directory, naming.buildFileName(job.request.originalName, extension));
    await d.mixer.mixDub({
      inputPath: job.request.inputPath,
      outputPath,
      segments: placed,
      backgroundDb: job.request.backgroundDb ?? job.settings.params.backgroundDb,
      hasVideo: keepVideo,
      hasOriginalAudio: job.media.hasAudio,
      totalSeconds: job.media.duration,
      workDir: d.store.workDir(job.id),
      signal: ctx.signal,
      onProgress: (fraction) => ctx.stage('mix', (finished + fraction) / job.targets.length, 'mix')
    });
    job.outputs = job.outputs.filter((o) => o.language !== language);
    job.outputs.push({ language, path: outputPath, fileName: path.basename(outputPath) });
    job.notes[language] = { review, trimmed, failed: job.translations[language].segments.filter((s) => s.status !== 'ok').length };
    finished++;
    ctx.persist();
  }
}

function cleanup(job, ctx) {
  const dir = ctx.deps.store.workDir(job.id);
  for (const name of ['reference.wav', 'source.wav']) fs.rmSync(path.join(dir, name), { recursive: true, force: true });
}

async function retranslate(job, ctx) {
  const d = ctx.deps;
  const wanted = (job.retranslateTerms || []).map((term) => String(term).trim()).filter(Boolean);
  delete job.retranslateTerms;
  const before = job.autoTerms || [];
  const previous = new Map(before.map((entry) => [entry.term.toLowerCase(), entry]));
  const wantedKeys = new Set(wanted.map((term) => term.toLowerCase()));
  const changed = [
    ...before.filter((entry) => !wantedKeys.has(entry.term.toLowerCase())).map((entry) => entry.term),
    ...wanted.filter((term) => !previous.has(term.toLowerCase()))
  ];
  job.autoTerms = wanted.map((term) => previous.get(term.toLowerCase()) || { term, source: 'user' });
  const finder = glossaryLib.createProtector({ keep: changed, translations: [], replacements: [] }, 'xx');
  let affected = 0;
  let skipped = 0;
  for (const language of job.targets || []) {
    _checkAbort(ctx.signal);
    const translation = job.translations && job.translations[language];
    if (!translation || !finder) continue;
    const hit = job.source.segments.filter((segment) => finder(segment.text).count > 0);
    const editable = hit.filter((segment) => {
      const entry = translation.segments.find((s) => s.id === segment.id);
      return entry && !entry.edited;
    });
    skipped += hit.length - editable.length;
    if (!editable.length) continue;
    ctx.stage('translate', 0, 'retranslate');
    const results = await d.translateSegments(editable, {
      signal: ctx.signal,
      kind: job.settings.translator,
      sourceCode: job.source.language,
      targetCode: language,
      modelPath: job.settings.translator === 'translategemma' ? job.settings.translatorPath : job.settings.generalPath || undefined,
      ..._protectors(job, language),
      onProgress: ({ done, total }) => ctx.stage('translate', done / total, 'retranslate')
    });
    _checkAbort(ctx.signal);
    for (const result of results) {
      if (result.status !== 'ok') continue;
      const index = translation.segments.findIndex((s) => s.id === result.id);
      if (index >= 0) { translation.segments[index] = { ...result }; affected++; }
    }
  }
  job.retranslated = { affected, skipped };
  ctx.persist();
  return 'review';
}

async function remix(job, ctx) {
  const d = ctx.deps;
  const voiceDir = path.join(d.store.workDir(job.id), 'voice');
  const hasVoice = (job.targets || []).length > 0 && job.targets.every((language) => fs.existsSync(path.join(voiceDir, language)));
  if (!hasVoice || !fs.existsSync(job.request.inputPath)) {
    throw new DubbingError('Este doblaje ya no conserva la voz ni el archivo original. Repite el doblaje para poder remezclarlo.', 'NO_VOICE');
  }
  for (const output of job.outputs || []) fs.rmSync(output.path, { force: true });
  job.outputs = [];
  ctx.stage('mix', 0, 'fit');
  await mix(job, ctx);
  job.remix = false;
  ctx.persist();
  return 'done';
}

async function execute(job, ctx) {
  if (job.remix) return remix(job, ctx);
  if (job.retranslateTerms) return retranslate(job, ctx);
  await prepare(job, ctx);
  await detect(job, ctx);
  await translate(job, ctx);
  if (job.request.review && !job.reviewed) return 'review';
  await voice(job, ctx);
  await mix(job, ctx);
  cleanup(job, ctx);
  return 'done';
}

module.exports = { MAX_SECONDS, WEIGHTS, DubbingError, overall, createTracker, segKey, execute };
