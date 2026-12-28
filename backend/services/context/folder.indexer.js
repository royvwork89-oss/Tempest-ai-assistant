'use strict';

// Indexa en segundo plano, por lotes, lo que falte de un proyecto. Entre lote y lote
// suelta el turno para que el chat pueda contestar.

const store = require('./fragment.store');

const BATCH = 400;
const PAUSE_MS = 3000;
const MAX_MISSES = 40;

const jobs = new Map();
let _timing = { pause: PAUSE_MS };

const chatBusy = () => require('../engine/model.lifecycle').getState().activeLeases > 0;
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms).unref?.(); });

async function run(job, { projectDataPath, pending, modelId, model, embedder, busy }) {
  let misses = 0;
  while (pending.length > 0 && !job.cancelled) {
    await sleep(_timing.pause);
    if (busy() || job.cancelled) continue;
    const batch = pending.slice(0, BATCH);
    const vectors = await embedder.indexTexts({ texts: batch.map((f) => f.text), modelId, signal: job.abort.signal });
    if (job.cancelled) return;
    if (!vectors) {
      if (++misses >= MAX_MISSES) { job.state = 'stopped'; return; }
      continue;
    }
    misses = 0;
    store.add(projectDataPath, model, batch.map((f, i) => [f.hash, vectors[i]]));
    pending.splice(0, batch.length);
    job.done += batch.length;
  }
  job.state = 'done';
}

/** fragments: todos los del proyecto, sin repetir; missing: los que no tienen vector. */
function start({ projectDataPath, total, missing, modelId, model, embedder, busy = chatBusy }) {
  const current = jobs.get(projectDataPath);
  if (current?.state === 'running') return current.promise;
  const job = { state: 'running', done: total - missing.length, total, cancelled: false, abort: new AbortController() };
  jobs.set(projectDataPath, job);
  job.promise = run(job, { projectDataPath, pending: missing.slice(), modelId, model, embedder, busy })
    .catch((err) => {
      job.state = 'stopped';
      console.warn('[folder.indexer] Se detuvo la preparación:', err.message);
    });
  return job.promise;
}

function cancel(projectDataPath) {
  const job = jobs.get(projectDataPath);
  if (!job) return;
  job.cancelled = true;
  job.abort.abort();
  jobs.delete(projectDataPath);
}

function status(projectDataPath) {
  const job = jobs.get(projectDataPath);
  return job ? { done: job.done, total: job.total, state: job.state } : null;
}

const isIndexing = (projectDataPath) => jobs.get(projectDataPath)?.state === 'running';

function setTiming(timing) {
  _timing = { pause: PAUSE_MS, ...(timing || {}) };
}

module.exports = { start, cancel, status, isIndexing, setTiming };
