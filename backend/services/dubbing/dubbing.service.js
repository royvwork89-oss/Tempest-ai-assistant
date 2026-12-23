'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const pipeline = require('./pipeline');
const languages = require('./languages');
const naming = require('./output.naming');
const { UPLOADS_DIR } = require('../../config/appPaths');

const VOICE_MODEL = 'chatterbox-mtl-v3';
const TRANSLATOR_MODEL = 'translategemma-4b-q4';
const MIN_DETECT_BILLIONS = 8;
const PARAM_DEFAULTS = { cfgWeight: 0, exaggeration: 0.5, temperature: 0.8, maxTempo: 1.5, backgroundDb: -18, seed: -1 };
const VOICE_MODES = ['original', 'default', 'sample'];
const OUTPUT_KINDS = ['video', 'audio'];
const FINAL = new Set(['done', 'error', 'cancelled']);

const NOTICES = {
  off: (s) => `«Doblar audio» está desactivada${s.profileName ? ` en el perfil «${s.profileName}»` : ''}. Actívala con la casilla «Doblar audio» en Configuración → Modelos → Perfiles; si el perfil no la trae, clónalo y actívala en el clon. General no puede doblar, así que no se hizo nada.`,
  'no-model': 'A «Doblar audio» le falta elegir el modelo de voz en el perfil.',
  'model-missing': 'El modelo de voz de «Doblar audio» no está descargado completo. Descárgalo en Configuración → Modelos.',
  'translator-missing': 'El traductor TranslateGemma no está descargado. Descárgalo en Configuración → Modelos o elige «El modelo de General» como traductor en el perfil.',
  'python-missing': 'El doblaje usa el motor Python y no está instalado. Instálalo en Configuración → Modelos → Motores.',
  'packages-missing': 'Faltan los paquetes de Python de la voz. Vuelve a descargar el modelo de voz o actualiza el motor Python en Configuración → Modelos → Motores.',
  'whisper-missing': 'Falta Whisper para transcribir el audio. Descárgalo en Configuración → Modelos.',
  'ffmpeg-missing': 'Falta ffmpeg para preparar el audio. Descárgalo en Configuración → Modelos.'
};

let _overrides = null;
const _active = new Map();

function _deps() {
  return {
    store: require('./job.store'),
    media: require('./media'),
    mixer: require('./mixer'),
    translateSegments: require('./translator').translateSegments,
    shorten: require('./translator').shortenText,
    detectTerms: require('./translator').detectTermsWithModel,
    transcribe: (...args) => require('../transcription/provider.whisper').transcribeSegments(...args),
    residency: require('../engine/gpu.residency'),
    sidecar: require('../engine/python.sidecar'),
    runtime: require('../engine/python.runtime'),
    profiles: require('../profiles/profile.service'),
    catalog: require('../localai/models.catalog'),
    whisper: require('../transcription/provider.whisper'),
    fileExists: fs.existsSync,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => Date.now(),
    ...(_overrides || {})
  };
}

function setDeps(overrides) {
  _overrides = overrides || null;
}

function _notice(state, extra = {}) {
  const notice = NOTICES[state];
  return typeof notice === 'function' ? notice(extra) : notice || null;
}

function getStatus() {
  const d = _deps();
  const profile = d.profiles.getActiveProfile();
  const fn = profile && profile.functions && profile.functions.dubbing;
  const profileName = profile ? profile.name : null;
  const fail = (state) => ({ state, notice: _notice(state, { profileName }), profileName });
  if (!fn || fn.enabled !== true) return fail('off');
  const modelId = fn.model && fn.model.modelId;
  if (modelId !== VOICE_MODEL) return fail('no-model');
  const files = [d.catalog.resolveCatalogPath(modelId), ...d.catalog.resolveCatalogExtraPaths(modelId)];
  if (!files.every((file) => file && d.fileExists(file))) return fail('model-missing');
  const translator = fn.translator && fn.translator.source === 'general' ? 'general' : 'translategemma';
  const translatorPath = d.catalog.resolveCatalogPath(TRANSLATOR_MODEL);
  if (translator === 'translategemma' && !d.fileExists(translatorPath)) return fail('translator-missing');
  const python = d.runtime.paths();
  if (!d.runtime.isInstalled(python)) return fail('python-missing');
  if (!d.runtime.voiceReady(python)) return fail('packages-missing');
  if (!d.fileExists(d.whisper.WHISPER_BIN) || !d.fileExists(d.catalog.getWhisperModelPath())) return fail('whisper-missing');
  if (!d.fileExists(d.mixer.FFMPEG_BIN) || !d.fileExists(d.media.FFPROBE_BIN)) return fail('ffmpeg-missing');
  const generalId = profile.functions.general && profile.functions.general.model && profile.functions.general.model.modelId;
  const generalPath = generalId ? d.catalog.resolveCatalogPath(generalId) : null;
  const detectId = typeof d.profiles.defaultModelIdFor === 'function' ? d.profiles.defaultModelIdFor(profile) : null;
  const detectPath = detectId ? d.catalog.resolveCatalogPath(detectId) : null;
  const detectSize = detectId && typeof d.catalog.paramsBillions === 'function' ? d.catalog.paramsBillions(detectId) : null;
  const detectTerms = detectSize !== null && detectSize >= MIN_DETECT_BILLIONS && Boolean(detectPath) && d.fileExists(detectPath);
  const params = { ...PARAM_DEFAULTS };
  for (const key of Object.keys(PARAM_DEFAULTS)) {
    const value = fn.params && fn.params[key] && fn.params[key].value;
    if (typeof value === 'number' && Number.isFinite(value)) params[key] = value;
  }
  return {
    state: 'ready', profileName, notice: null,
    settings: { voiceDir: path.dirname(files[0]), translator, translatorPath, generalPath: generalPath && d.fileExists(generalPath) ? generalPath : null, detectTerms, detectPath: detectTerms ? detectPath : null, params }
  };
}

function _fail(code, message) {
  return Object.assign(new Error(message), { code });
}

function _backgroundDb(value) {
  if (value === undefined || value === null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(-60, Math.min(0, number)) : null;
}

function _validateRequest(input) {
  const targets = languages.normalizeTargets(input.targets);
  if (!targets.length) throw _fail('VALIDATION', 'Elige al menos un idioma de destino');
  const source = String(input.sourceLanguage || languages.AUTO).toLowerCase();
  if (source !== languages.AUTO && !/^[a-z]{2,3}$/.test(source)) throw _fail('VALIDATION', 'Idioma de origen no válido');
  const voiceMode = VOICE_MODES.includes(input.voiceMode) ? input.voiceMode : 'original';
  if (voiceMode === 'sample' && !input.samplePath) throw _fail('VALIDATION', 'Falta el audio de muestra para la voz');
  return {
    inputPath: input.inputPath,
    originalName: String(input.originalName || 'audio'),
    targets,
    sourceLanguage: source,
    outputKind: OUTPUT_KINDS.includes(input.outputKind) ? input.outputKind : 'video',
    voiceMode,
    samplePath: input.samplePath || null,
    review: input.review === true,
    backgroundDb: _backgroundDb(input.backgroundDb),
    glossary: input.glossary || null
  };
}

function _view(job) {
  const interrupted = (job.status === 'running' || job.status === 'queued') && !_active.has(job.id);
  const status = interrupted ? 'error' : job.status;
  const error = interrupted ? 'El doblaje se interrumpió. Puedes reanudarlo.' : job.error || null;
  return {
    id: job.id,
    status,
    stage: job.stage || null,
    label: job.label || null,
    waiting: job.waiting === true,
    percent: status === 'done' ? 100 : job.percent || 0,
    elapsedSeconds: job.elapsedSeconds || 0,
    remainingSeconds: status === 'done' ? 0 : job.remainingSeconds ?? null,
    error,
    errorCode: job.errorCode || null,
    interrupted,
    originalName: job.request.originalName,
    targets: job.targets || job.request.targets,
    outputKind: job.request.outputKind,
    review: job.request.review,
    sourceLanguage: job.source ? job.source.language : null,
    segments: status === 'review' && job.source ? job.source.segments.map((s) => ({ id: s.id, start: s.start, end: s.end, text: s.text })) : undefined,
    translations: status === 'review' ? _translationTexts(job) : undefined,
    outputs: (job.outputs || []).map((o) => ({ language: o.language, fileName: o.fileName, url: `/outputs/dubbing/${job.id}/${path.relative(_deps().store.outputDir(job.id), o.path).split(path.sep).join('/')}` })),
    notes: job.notes || {},
    autoTerms: (job.autoTerms || []).map((x) => ({ term: x.term, source: x.source })),
    retranslated: job.retranslated || null,
    createdAt: job.createdAt
  };
}

function _translationTexts(job) {
  const out = {};
  for (const [language, translation] of Object.entries(job.translations || {})) {
    out[language] = translation.segments.map((s) => ({ id: s.id, text: s.text, status: s.status }));
  }
  return out;
}

async function _run(job) {
  const d = _deps();
  const abort = new AbortController();
  const tracker = pipeline.createTracker(d.now);
  _active.set(job.id, { abort, job });
  const ctx = {
    signal: abort.signal,
    deps: d,
    persist: () => d.store.save(job),
    queued: () => { job.waiting = true; },
    stage(stage, fraction, label) {
      job.stage = stage;
      job.label = label || null;
      job.waiting = false;
      Object.assign(job, tracker(pipeline.overall(stage, fraction)));
    }
  };
  job.status = 'running';
  job.error = null;
  job.errorCode = null;
  d.store.save(job);
  try {
    const outcome = await pipeline.execute(job, ctx);
    job.status = outcome === 'review' ? 'review' : 'done';
    job.stage = outcome === 'review' ? 'review' : 'done';
    if (outcome === 'done') { job.percent = 100; job.remainingSeconds = 0; }
  } catch (err) {
    if (abort.signal.aborted || err.name === 'AbortError') {
      job.status = 'cancelled';
    } else {
      job.status = 'error';
      job.errorCode = err.code || null;
      job.error = err instanceof pipeline.DubbingError ? err.message : `El doblaje falló: ${String(err.message || err).slice(0, 300)}`;
      console.warn(`[dubbing] ${job.id}: ${err.message}`);
    }
  } finally {
    job.waiting = false;
    _active.delete(job.id);
    d.store.save(job);
  }
}

function _liveOrStored(id) {
  const active = _active.get(id);
  return active ? active.job : _deps().store.load(id);
}

function _dropUploads(job) {
  const root = path.resolve(UPLOADS_DIR, 'dubbing') + path.sep;
  for (const file of [job.request.inputPath, job.request.samplePath]) {
    if (file && path.resolve(file).startsWith(root)) fs.rmSync(file, { force: true });
  }
}

function _busy() {
  return _active.size > 0;
}

function _own(job, user) {
  return Boolean(job) && (!user || user.role === 'admin' || job.userId === user.id);
}

function start(user, input) {
  const d = _deps();
  if (_busy()) throw _fail('BUSY', 'Ya hay un doblaje en curso. Espera a que termine o cancélalo.');
  const status = getStatus();
  if (status.state !== 'ready') throw Object.assign(_fail('NOT_READY', status.notice), { state: status.state });
  const request = _validateRequest(input);
  const job = {
    id: d.store.newId(),
    userId: user ? user.id : null,
    status: 'queued',
    createdAt: d.now(),
    request,
    settings: status.settings,
    translations: {}
  };
  d.store.save(job);
  _run(job);
  return _view(job);
}

function get(id, user) {
  const d = _deps();
  if (!d.store.isValidId(id)) return null;
  const job = _liveOrStored(id);
  return _own(job, user) ? _view(job) : null;
}

function list(user) {
  return _deps().store.list().map((job) => _liveOrStored(job.id)).filter((job) => _own(job, user)).map(_view);
}

function cancel(id, user) {
  const job = _liveOrStored(id);
  if (!_own(job, user)) return null;
  const active = _active.get(id);
  if (active) active.abort.abort();
  return _view(job);
}

function resume(id, user) {
  const d = _deps();
  const job = d.store.load(id);
  if (!_own(job, user)) return null;
  if (_active.has(id)) return _view(job);
  if (_busy()) throw _fail('BUSY', 'Ya hay un doblaje en curso. Espera a que termine o cancélalo.');
  if (job.status === 'done') return _view(job);
  const status = getStatus();
  if (status.state !== 'ready') throw Object.assign(_fail('NOT_READY', status.notice), { state: status.state });
  job.settings = status.settings;
  _run(job);
  return _view(job);
}

function remix(id, user, backgroundDb) {
  const d = _deps();
  const job = d.store.load(id);
  if (!_own(job, user)) return null;
  if (job.remix && job.status === 'running' && _active.has(job.id)) return _view(job);
  if (job.status !== 'done') return null;
  if (_busy()) throw _fail('BUSY', 'Ya hay un doblaje en curso. Espera a que termine o cancélalo.');
  const status = getStatus();
  if (status.state !== 'ready') throw Object.assign(_fail('NOT_READY', status.notice), { state: status.state });
  const level = _backgroundDb(backgroundDb);
  if (level !== null) job.request.backgroundDb = level;
  job.settings = status.settings;
  job.remix = true;
  _run(job);
  return _view(job);
}

function editTranslation(id, user, language, edits) {
  const d = _deps();
  const job = d.store.load(id);
  if (!_own(job, user) || job.status !== 'review') return null;
  const translation = job.translations && job.translations[language];
  if (!translation) throw _fail('VALIDATION', 'Ese idioma no está en este doblaje');
  for (const edit of Array.isArray(edits) ? edits : []) {
    const entry = translation.segments.find((s) => s.id === edit.id);
    const text = String(edit.text || '').replace(/\s+/g, ' ').trim().slice(0, 1000);
    if (entry && text && (text !== entry.text || entry.status !== 'ok')) { entry.text = text; entry.status = 'ok'; entry.edited = true; }
  }
  d.store.save(job);
  return _view(job);
}

function retranslate(id, user, terms) {
  const d = _deps();
  const job = d.store.load(id);
  if (!_own(job, user) || job.status !== 'review') return null;
  if (!Array.isArray(terms) || terms.length > 500) throw _fail('VALIDATION', 'Envía la lista de términos (hasta 500)');
  if (_busy()) throw _fail('BUSY', 'Ya hay un doblaje en curso. Espera a que termine o cancélalo.');
  const status = getStatus();
  if (status.state !== 'ready') throw Object.assign(_fail('NOT_READY', status.notice), { state: status.state });
  const clean = [...new Set(terms.filter((term) => typeof term === 'string').map((term) => term.replace(/\s+/g, ' ').trim()).filter((term) => term.length >= 2 && term.length <= 60))];
  job.retranslateTerms = clean;
  job.settings = status.settings;
  _run(job);
  return _view(job);
}

function continueReview(id, user) {
  const d = _deps();
  const job = d.store.load(id);
  if (!_own(job, user) || job.status !== 'review') return null;
  if (_busy()) throw _fail('BUSY', 'Ya hay un doblaje en curso. Espera a que termine o cancélalo.');
  const status = getStatus();
  if (status.state !== 'ready') throw Object.assign(_fail('NOT_READY', status.notice), { state: status.state });
  job.reviewed = true;
  job.settings = status.settings;
  _run(job);
  return _view(job);
}

async function deliver(id, user, directory, fileName) {
  const d = _deps();
  const job = d.store.load(id);
  if (!_own(job, user) || job.status !== 'done') return null;
  const target = path.resolve(String(directory || ''));
  if (!path.isAbsolute(String(directory || '')) || /^(\\\\|\/\/)/.test(String(directory))) throw _fail('VALIDATION', 'Elige una carpeta de este equipo');
  await fsp.mkdir(target, { recursive: true });
  const delivered = [];
  for (const output of job.outputs) {
    const folder = job.outputs.length > 1 ? naming.languageDirectory(target, output.language) : target;
    const extension = path.extname(output.path).replace('.', '');
    const baseName = job.outputs.length === 1 && fileName ? String(fileName) : job.request.originalName;
    const reserved = await naming.reserveOutputPath(folder, baseName, extension);
    await fsp.copyFile(output.path, reserved);
    delivered.push({ language: output.language, path: reserved });
  }
  return delivered;
}

function remove(id, user) {
  const d = _deps();
  const job = d.store.load(id);
  if (!_own(job, user)) return false;
  if (_active.has(id)) throw _fail('BUSY', 'Cancela el doblaje antes de borrarlo');
  _dropUploads(job);
  d.store.remove(id);
  return true;
}

module.exports = {
  VOICE_MODEL, TRANSLATOR_MODEL, PARAM_DEFAULTS, NOTICES, FINAL,
  setDeps, getStatus, start, get, list, cancel, resume, remix, editTranslation, retranslate, continueReview, deliver, remove
};
