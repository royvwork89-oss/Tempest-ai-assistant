import {
  getDubbingStatus,
  startDubbing,
  getDubbingJob,
  cancelDubbing,
  resumeDubbing,
  continueDubbing,
  remixDubbing,
  editDubbingTranslation,
  addDubbingKeepTerms,
  retranslateDubbing,
  deliverDubbing,
  listDubbingJobs,
  getDubbingGlossary,
  saveDubbingGlossary,
  deleteDubbingGlossary,
  saveMessageToHistory
} from '../api.js';
import { addMessage, showErrorToast } from '../ui.js';
import { stampRow, syncDayBars } from './messageTime.js';
import { BASE_URL } from '../config.js';

const POLL_MS = 2000;
const STAGES = {
  prepare: 'Preparando el archivo',
  transcribe: 'Transcribiendo el audio',
  translate: 'Traduciendo',
  voice: 'Generando la voz',
  mix: 'Ajustando y mezclando'
};
const LABELS = { retranslate: 'Retraduciendo las frases afectadas', terms: 'Buscando términos que no se traducen', shorten: 'Acortando frases que no caben', 'voice-retry': 'Repitiendo las frases acortadas', fit: 'Ajustando la duración' };

export function initDubbing({ dubbingBtn, toolMenuPanel, isChatBusy }) {
  const $ = (id) => document.getElementById(id);
  const modal = $('dubbingModal');
  const notice = $('dubbingNotice');
  const form = $('dubbingForm');
  const reviewPane = $('dubbingReviewPane');
  const progressPane = $('dubbingProgressPane');
  const mediaInput = $('dubbingMedia');
  const sourceSelect = $('dubbingSource');
  const targetsBox = $('dubbingTargets');
  const voiceSelect = $('dubbingVoice');
  const sampleInput = $('dubbingSample');
  const outputSelect = $('dubbingOutput');
  const reviewCheck = $('dubbingReview');
  const limitText = $('dubbingLimit');
  const startBtn = $('dubbingStartBtn');
  const statusText = $('dubbingStatusText');
  const percentLabel = $('dubbingPercent');
  const percentBar = $('dubbingPercentBar');
  const remainingLabel = $('dubbingRemaining');
  const resultsBox = $('dubbingResults');
  const abortBtn = $('dubbingAbortBtn');
  const resumeBtn = $('dubbingResumeBtn');
  const hideBtn = $('dubbingHideBtn');
  const saveBtn = $('dubbingSaveBtn');
  const closeBtn = $('dubbingCloseBtn');
  const chip = $('dubbingChip');
  const chatBox = $('chatBox');
  const electron = window.electronAPI?.chooseDubbingDestination && !window.electronAPI.isClient ? window.electronAPI : null;

  let languages = [];
  let ready = false;
  let job = null;
  let folder = null;
  let folderFile = null;
  let poll = null;
  let countdown = null;
  let secondsLeft = null;
  let announced = null;
  let chatTarget = null;

  function outputExtension(name, isVideo, outputKind) {
    const ext = (name.split('.').pop() || '').toLowerCase();
    if (outputKind === 'video' && isVideo) return ['mp4', 'm4v', 'mov', 'mkv'].includes(ext) ? ext : 'mp4';
    if (isVideo) return 'm4a';
    return ['wav', 'mp3', 'm4a', 'flac', 'ogg'].includes(ext) ? ext : 'wav';
  }

  const clock = (seconds) => {
    if (seconds >= 3600) return `${Math.floor(seconds / 3600)} h ${Math.floor((seconds % 3600) / 60)} min`;
    if (seconds >= 60) return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
    return `${seconds} s`;
  };

  const languageName = (code) => languages.find((l) => l.code === code)?.label || code;

  function show(pane) {
    form.classList.toggle('hidden', pane !== 'form');
    reviewPane.classList.toggle('hidden', pane !== 'review');
    progressPane.classList.toggle('hidden', pane !== 'progress');
  }

  function buttons(...visible) {
    for (const button of [abortBtn, resumeBtn, hideBtn, saveBtn, closeBtn]) {
      button.classList.toggle('hidden', !visible.includes(button));
    }
  }

  function paintTime() {
    const time = secondsLeft === null ? 'Calculando…' : clock(secondsLeft);
    remainingLabel.textContent = time;
    chip.textContent = `Doblando ${job?.percent ?? 0} % · ${time}`;
  }

  function startCountdown() {
    stopCountdown();
    countdown = setInterval(() => {
      if (secondsLeft > 0) {
        secondsLeft -= 1;
        paintTime();
      }
    }, 1000);
  }

  function stopCountdown() {
    clearInterval(countdown);
    countdown = null;
  }

  function stopPolling() {
    clearTimeout(poll);
    poll = null;
  }

  const glossaryTexts = { corrections: null, keep: null };
  const glossaryIds = { corrections: 'dubbingCorrections', keep: 'dubbingKeep' };
  const glossaryHints = {
    corrections: 'Sin archivo. Un .txt con [vocabulario], [reemplazos] y [traducciones].',
    keep: 'Sin archivo. Un .txt con un término por línea.'
  };

  function glossarySummary(kind, stats) {
    if (kind === 'keep') return `${stats.terms} términos que no se traducen`;
    return `${stats.terms} términos · ${stats.replacements} reemplazos · ${stats.translations} traducciones fijas`;
  }

  function showGlossary(kind, entry) {
    const id = glossaryIds[kind];
    glossaryTexts[kind] = entry ? entry.text : null;
    $(`${id}Status`).textContent = entry ? glossarySummary(kind, entry.stats) : glossaryHints[kind];
    $(`${id}DownloadBtn`).classList.toggle('hidden', !entry);
    $(`${id}RemoveBtn`).classList.toggle('hidden', !entry);
  }

  async function refreshGlossary() {
    try {
      const data = await getDubbingGlossary();
      if (!data.ok) return;
      showGlossary('corrections', data.corrections);
      showGlossary('keep', data.keep);
    } catch (error) {
      console.error('[dubbing] glosario:', error);
    }
  }

  function bindGlossary(kind) {
    const id = glossaryIds[kind];
    $(`${id}LoadBtn`).addEventListener('click', () => $(`${id}Input`).click());
    $(`${id}Input`).addEventListener('change', async (event) => {
      const file = event.target.files[0];
      event.target.value = '';
      if (!file) return;
      try {
        const data = await saveDubbingGlossary(kind, await file.text());
        if (!data.ok) return showErrorToast(data.error || 'No se pudo cargar el archivo.');
        await refreshGlossary();
      } catch (error) {
        console.error('[dubbing] glosario:', error);
        showErrorToast('No se pudo cargar el archivo.');
      }
    });
    $(`${id}DownloadBtn`).addEventListener('click', () => {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([glossaryTexts[kind] || ''], { type: 'text/plain;charset=utf-8' }));
      link.download = kind === 'keep' ? 'terminos-sin-traducir.txt' : 'correcciones-doblaje.txt';
      link.click();
      URL.revokeObjectURL(link.href);
    });
    $(`${id}RemoveBtn`).addEventListener('click', async () => {
      try {
        const data = await deleteDubbingGlossary(kind);
        if (!data.ok) showErrorToast(data.error || 'No se pudo quitar el archivo.');
        await refreshGlossary();
      } catch (error) {
        console.error('[dubbing] glosario:', error);
        showErrorToast('No se pudo quitar el archivo.');
      }
    });
  }

  function openPanel() {
    chip.classList.add('hidden');
    modal.classList.remove('hidden');
    refreshGlossary();
  }

  const prefsKey = 'dubbingPrefs';

  function savePrefs() {
    const prefs = {
      source: sourceSelect.value,
      targets: selectedTargets(),
      voice: voiceSelect.value === 'sample' ? 'original' : voiceSelect.value,
      output: outputSelect.value,
      background: $('dubbingBackground').value,
      review: reviewCheck.checked
    };
    try { localStorage.setItem(prefsKey, JSON.stringify(prefs)); } catch { /* sin almacenamiento */ }
  }

  function applyPrefs() {
    let prefs = null;
    try { prefs = JSON.parse(localStorage.getItem(prefsKey) || 'null'); } catch { prefs = null; }
    if (!prefs) return;
    const pick = (select, value) => {
      if (value !== undefined && [...select.options].some((option) => option.value === value)) select.value = value;
    };
    pick(sourceSelect, prefs.source);
    pick(voiceSelect, prefs.voice);
    pick(outputSelect, prefs.output);
    pick($('dubbingBackground'), prefs.background);
    reviewCheck.checked = prefs.review === true;
    const wanted = new Set(Array.isArray(prefs.targets) ? prefs.targets : []);
    for (const box of targetsBox.querySelectorAll('input')) box.checked = wanted.has(box.value);
  }

  function fillLanguages() {
    sourceSelect.textContent = '';
    sourceSelect.append(new Option('Detectar automáticamente', 'auto'));
    for (const language of languages) sourceSelect.append(new Option(language.label, language.code));
    targetsBox.textContent = '';
    for (const language of languages) {
      const label = document.createElement('label');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = language.code;
      label.append(box, document.createTextNode(language.label));
      targetsBox.append(label);
    }
    applyPrefs();
  }

  async function loadStatus() {
    try {
      const data = await getDubbingStatus();
      if (!data.ok) throw new Error(data.error || 'estado');
      if (!languages.length) {
        languages = data.languages;
        fillLanguages();
      }
      ready = data.state === 'ready';
      notice.textContent = data.notice || '';
      notice.classList.toggle('hidden', ready);
      limitText.textContent = `Hasta ${data.maxMinutes} min por archivo y una sola voz. La voz tarda varias veces lo que dura el archivo.`;
    } catch (error) {
      console.error('[dubbing] estado:', error);
      ready = false;
      notice.textContent = 'No pude consultar el estado de «Doblar audio».';
      notice.classList.remove('hidden');
    }
    startBtn.disabled = !ready;
  }

  function selectedTargets() {
    return [...targetsBox.querySelectorAll('input:checked')].map((box) => box.value);
  }

  function renderJob() {
    const status = job.status;
    const stage = STAGES[job.stage] || 'Preparando';
    const detail = job.waiting ? 'Esperando a que la GPU quede libre' : LABELS[job.label] || stage;
    percentLabel.textContent = `${job.percent} %`;
    percentBar.value = job.percent;
    secondsLeft = Number.isFinite(job.remainingSeconds) ? job.remainingSeconds : null;
    resultsBox.textContent = '';

    if (status === 'queued' || status === 'running') {
      $('dubbingRemix').classList.add('hidden');
      $('dubbingProgress').classList.remove('hidden');
      statusText.textContent = `${detail} · ${job.originalName}`;
      buttons(abortBtn, hideBtn);
      paintTime();
      return;
    }

    chip.classList.add('hidden');
    $('dubbingRemix').classList.toggle('hidden', status !== 'done');
    $('dubbingProgress').classList.toggle('hidden', status === 'done');
    if (status === 'cancelled') {
      statusText.textContent = 'Doblaje cancelado. Lo ya hecho se conserva y puedes reanudarlo.';
      buttons(resumeBtn, closeBtn);
    } else if (status === 'error') {
      statusText.textContent = job.error || 'El doblaje falló.';
      buttons(job.errorCode ? closeBtn : resumeBtn, closeBtn);
    } else if (status === 'done') {
      renderDone();
    }
  }

  function reviewAsText() {
    const list = $('dubbingReviewList');
    const source = (job.sourceLanguage || '').toUpperCase();
    const lines = [`Doblaje: ${languageName(job.sourceLanguage)} → ${Object.keys(job.translations || {}).map(languageName).join(', ')}`];
    for (const [code, items] of Object.entries(job.translations || {})) {
      lines.push('', `== ${languageName(code)} ==`);
      for (const item of items) {
        const original = job.segments.find((s) => s.id === item.id);
        const area = list.querySelector(`textarea[data-language="${code}"][data-id="${item.id}"]`);
        lines.push(
          `${item.id} [${clock(Math.round(original?.start || 0))}]`,
          `${source}: ${original?.text || ''}`,
          `${code.toUpperCase()}: ${area ? area.value : item.text}`
        );
      }
    }
    return lines.join('\n');
  }

  async function copyReview() {
    const text = reviewAsText();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement('textarea');
      area.value = text;
      document.body.append(area);
      area.select();
      const copied = document.execCommand('copy');
      area.remove();
      if (!copied) return showErrorToast('No se pudo copiar el texto.');
    }
    const button = $('dubbingReviewCopyBtn');
    button.textContent = 'Texto copiado';
    setTimeout(() => { button.textContent = 'Copiar texto'; }, 2000);
  }

  function renderDone() {
    const delivered = job.delivered;
    const lines = [`Doblaje listo: ${job.originalName}`];
    for (const [code, note] of Object.entries(job.notes || {})) {
      if (note.review || note.failed || note.trimmed) {
        lines.push(`${languageName(code)}: ${note.review ? `${note.review} frase(s) quedaron algo aceleradas` : ''}${note.trimmed ? ` ${note.trimmed} frase(s) se recortaron por no caber` : ''}${note.failed ? ` ${note.failed} frase(s) no se tradujeron` : ''}`.trim());
      }
    }
    statusText.textContent = lines.join('\n');

    for (const output of job.outputs) {
      const row = document.createElement('div');
      const link = document.createElement('a');
      link.href = `${BASE_URL}${output.url}`;
      link.target = '_blank';
      link.textContent = `${languageName(output.language)} · ${output.fileName}`;
      row.append(link);
      const placed = delivered?.find((item) => item.language === output.language);
      if (placed) row.append(document.createTextNode(` → ${placed.path}`));
      resultsBox.append(row);
    }
    buttons(...(electron && !delivered ? [saveBtn, closeBtn] : [closeBtn]));
  }

  async function announce() {
    if (announced === job.id) return;
    announced = job.id;
    const names = job.outputs.map((o) => languageName(o.language)).join(', ');
    const where = job.delivered?.length ? `\nGuardado en: ${[...new Set(job.delivered.map((d) => d.path))].join('\n')}` : '';
    const text = `Doblaje «${job.originalName}» a ${names}: listo.${where}`;
    stampRow(addMessage(chatBox, 'Tempest', text), new Date());
    syncDayBars(chatBox);
    try {
      await saveMessageToHistory('assistant', text, chatTarget || undefined);
    } catch (error) {
      console.error('[dubbing] historial:', error);
    }
  }

  async function deliverToFolder() {
    if (!folder || job.delivered) return;
    try {
      const data = await deliverDubbing(job.id, folder, folderFile);
      if (data.ok) job.delivered = data.delivered;
      else showErrorToast(data.error || 'No se pudo guardar en esa carpeta.');
    } catch (error) {
      console.error('[dubbing] entrega:', error);
      showErrorToast('No se pudo guardar en esa carpeta.');
    }
  }

  function addTermChip(term, title) {
    const list = $('dubbingTermsList');
    const label = document.createElement('label');
    label.className = 'dubbing-term';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = true;
    box.value = term;
    label.append(box, document.createTextNode(` ${term}`));
    if (title) label.title = title;
    list.append(label);
  }

  function renderTerms() {
    $('dubbingTermsList').textContent = '';
    $('dubbingTermsInput').value = '';
    $('dubbingTermsBlock').classList.remove('hidden');
    for (const entry of job.autoTerms || []) {
      addTermChip(entry.term, entry.source === 'model' ? 'Detectado por el modelo' : entry.source === 'user' ? 'Agregado por ti' : '');
    }
  }

  function addTerm() {
    const input = $('dubbingTermsInput');
    const term = input.value.replace(/\s+/g, ' ').trim();
    if (term.length < 2) return showErrorToast('Escribe el término tal como se dice en el audio.');
    const present = [...$('dubbingTermsList').querySelectorAll('input')].some((box) => box.value.toLowerCase() === term.toLowerCase());
    if (!present) addTermChip(term, 'Agregado por ti');
    input.value = '';
  }

  async function applyTerms() {
    const terms = [...$('dubbingTermsList').querySelectorAll('input:checked')].map((box) => box.value);
    const button = $('dubbingTermsApplyBtn');
    button.disabled = true;
    try {
      const byLanguage = {};
      for (const area of $('dubbingReviewList').querySelectorAll('textarea')) {
        (byLanguage[area.dataset.language] ||= []).push({ id: Number(area.dataset.id), text: area.value });
      }
      for (const [language, segments] of Object.entries(byLanguage)) {
        const edited = await editDubbingTranslation(job.id, language, segments);
        if (!edited.ok) return showErrorToast(edited.error || 'No se pudo guardar la revisión.');
      }
      const data = await retranslateDubbing(job.id, terms);
      if (!data.ok) return showErrorToast(data.error || 'No se pudo retraducir.');
      setChatBlocked(true);
      attach(data.job);
    } catch (error) {
      console.error('[dubbing] retraducir:', error);
      showErrorToast('No se pudo retraducir.');
    } finally {
      button.disabled = false;
    }
  }

  async function saveTerms() {
    const terms = [...$('dubbingTermsList').querySelectorAll('input:checked')].map((box) => box.value);
    if (!terms.length) return showErrorToast('No hay términos marcados.');
    try {
      const data = await addDubbingKeepTerms(terms);
      if (!data.ok) return showErrorToast(data.error || 'No se pudieron guardar los términos.');
      showErrorToast(data.added ? `Se agregaron ${data.added} término(s) a tu archivo.` : 'Esos términos ya estaban en tu archivo.');
      refreshGlossary();
    } catch (error) {
      console.error('[dubbing] guardar términos:', error);
      showErrorToast('No se pudieron guardar los términos.');
    }
  }

  async function renderReview() {
    stopCountdown();
    chip.classList.add('hidden');
    renderTerms();
    if (job.retranslated) {
      const { affected, skipped } = job.retranslated;
      showErrorToast(`Se retradujeron ${affected} frase(s)${skipped ? `; ${skipped} editada(s) a mano no se tocaron` : ''}.`);
      job.retranslated = null;
    }
    const list = $('dubbingReviewList');
    list.textContent = '';
    for (const [code, items] of Object.entries(job.translations || {})) {
      const title = document.createElement('h3');
      title.textContent = languageName(code);
      list.append(title);
      for (const item of items) {
        const source = job.segments.find((s) => s.id === item.id);
        const original = document.createElement('div');
        original.className = 'dubbing-original';
        original.textContent = source?.text || '';
        const area = document.createElement('textarea');
        area.dataset.language = code;
        area.dataset.id = String(item.id);
        area.value = item.status === 'ok' ? item.text : '';
        area.placeholder = item.status === 'ok' ? '' : 'No se tradujo; escríbela o se omite';
        list.append(original, area);
      }
    }
    show('review');
    openPanel();
  }

  async function tick() {
    stopPolling();
    try {
      const data = await getDubbingJob(job.id);
      if (!data.ok) throw new Error(data.error || 'estado');
      job = { ...data.job, delivered: job.delivered };
    } catch (error) {
      console.error('[dubbing] estado del trabajo:', error);
      poll = setTimeout(tick, POLL_MS * 2);
      return;
    }

    if (job.status === 'review') {
      await renderReview();
      return;
    }

    show('progress');
    if (job.status === 'queued' || job.status === 'running') {
      renderJob();
      poll = setTimeout(tick, POLL_MS);
      return;
    }

    stopCountdown();
    setChatBlocked(false);
    if (job.status === 'done') {
      await deliverToFolder();
      await announce();
    }
    renderJob();
  }

  function setChatBlocked(blocked) {
    const typing = $('typing');
    const send = $('sendBtn');
    const input = $('userInput');
    if (typing) typing.textContent = blocked ? 'Doblando audio...' : '';
    if (send) send.disabled = blocked;
    if (input) input.disabled = blocked;
  }

  function attach(next) {
    job = next;
    announced = next.status === 'done' ? next.id : announced;
    show('progress');
    startCountdown();
    renderJob();
    if (next.status === 'queued' || next.status === 'running') {
      poll = setTimeout(tick, POLL_MS);
    } else if (next.status === 'review') {
      renderReview();
    }
  }

  async function begin() {
    const media = mediaInput.files[0];
    const targets = selectedTargets();
    const voiceMode = voiceSelect.value;
    const sample = sampleInput.files[0];

    if (!media) return showErrorToast('Selecciona el audio o el video que quieres doblar.');
    if (!targets.length) return showErrorToast('Elige al menos un idioma de destino.');
    if (voiceMode === 'sample' && !sample) return showErrorToast('Sube la muestra de voz o elige otra voz.');
    if (isChatBusy()) return showErrorToast('Espera a que el chat termine de responder antes de doblar.');

    folder = null;
    folderFile = null;
    if (electron) {
      const outputKind = media.type.startsWith('audio/') ? 'audio' : outputSelect.value;
      const chosen = await electron.chooseDubbingDestination({
        originalName: media.name,
        extension: outputExtension(media.name, media.type.startsWith('video/'), outputKind),
        multiple: targets.length > 1
      });
      if (!chosen.ok) return;
      folder = chosen.directory;
      folderFile = chosen.fileName || null;
    }

    startBtn.disabled = true;
    savePrefs();
    try {
      const data = await startDubbing({
        media,
        sample: voiceMode === 'sample' ? sample : null,
        targets,
        sourceLanguage: sourceSelect.value,
        outputKind: media.type.startsWith('audio/') ? 'audio' : outputSelect.value,
        voiceMode,
        review: reviewCheck.checked,
        backgroundDb: $('dubbingBackground').value
      });
      if (!data.ok) {
        showErrorToast(data.error || 'No se pudo iniciar el doblaje.');
        return;
      }
      chatTarget = null;
      setChatBlocked(true);
      attach(data.job);
    } catch (error) {
      console.error('[dubbing]', error);
      showErrorToast('No se pudo iniciar el doblaje.');
    } finally {
      startBtn.disabled = !ready;
    }
  }

  async function sendReview() {
    const byLanguage = {};
    for (const area of $('dubbingReviewList').querySelectorAll('textarea')) {
      (byLanguage[area.dataset.language] ||= []).push({ id: Number(area.dataset.id), text: area.value });
    }
    try {
      for (const [language, segments] of Object.entries(byLanguage)) {
        const edited = await editDubbingTranslation(job.id, language, segments);
        if (!edited.ok) return showErrorToast(edited.error || 'No se pudo guardar la revisión.');
      }
      const data = await continueDubbing(job.id);
      if (!data.ok) return showErrorToast(data.error || 'No se pudo continuar el doblaje.');
      setChatBlocked(true);
      attach(data.job);
    } catch (error) {
      console.error('[dubbing] revisión:', error);
      showErrorToast('No se pudo continuar el doblaje.');
    }
  }

  const dismissedKey = 'dubbingDismissed';
  const dismissed = () => {
    try { return JSON.parse(localStorage.getItem(dismissedKey) || '[]'); } catch { return []; }
  };
  const dismiss = (id) => {
    try { localStorage.setItem(dismissedKey, JSON.stringify([...dismissed(), id].slice(-50))); } catch { /* sin almacenamiento */ }
  };

  function reset() {
    if (job?.interrupted) dismiss(job.id);
    modal.classList.add('hidden');
    chip.classList.add('hidden');
    stopPolling();
    stopCountdown();
    job = null;
    mediaInput.value = '';
    sampleInput.value = '';
    show('form');
    loadStatus();
  }

  dubbingBtn.addEventListener('click', async () => {
    toolMenuPanel.classList.add('hidden');
    openPanel();
    if (!job) {
      show('form');
      await loadStatus();
    }
  });

  voiceSelect.addEventListener('change', () => sampleInput.classList.toggle('hidden', voiceSelect.value !== 'sample'));
  mediaInput.addEventListener('change', () => {
    const audioOnly = mediaInput.files[0]?.type.startsWith('audio/');
    outputSelect.disabled = Boolean(audioOnly);
  });
  $('dubbingCancelBtn').addEventListener('click', () => modal.classList.add('hidden'));
  startBtn.addEventListener('click', begin);
  $('dubbingReviewContinueBtn').addEventListener('click', sendReview);
  $('dubbingReviewCopyBtn').addEventListener('click', copyReview);
  $('dubbingTermsSaveBtn').addEventListener('click', saveTerms);
  $('dubbingTermsApplyBtn').addEventListener('click', applyTerms);
  $('dubbingTermsAddBtn').addEventListener('click', addTerm);
  $('dubbingTermsInput').addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { event.preventDefault(); addTerm(); }
  });
  bindGlossary('corrections');
  bindGlossary('keep');
  $('dubbingReviewCancelBtn').addEventListener('click', async () => {
    if (job) await cancelDubbing(job.id).catch(() => {});
    reset();
  });
  abortBtn.addEventListener('click', async () => {
    abortBtn.disabled = true;
    try {
      await cancelDubbing(job.id);
    } finally {
      abortBtn.disabled = false;
    }
  });
  resumeBtn.addEventListener('click', async () => {
    try {
      const data = await resumeDubbing(job.id);
      if (!data.ok) return showErrorToast(data.error || 'No se pudo reanudar el doblaje.');
      setChatBlocked(true);
      attach(data.job);
    } catch (error) {
      console.error('[dubbing] reanudar:', error);
      showErrorToast('No se pudo reanudar el doblaje.');
    }
  });
  $('dubbingRemixBtn').addEventListener('click', async () => {
    if ($('dubbingRemixBtn').disabled) return;
    $('dubbingRemixBtn').disabled = true;
    $('dubbingRemixBackground').disabled = true;
    try {
      const data = await remixDubbing(job.id, $('dubbingRemixBackground').value);
      if (!data.ok) return showErrorToast(data.error || 'No se pudo remezclar el doblaje.');
      attach(data.job);
    } catch (error) {
      console.error('[dubbing] remezclar:', error);
      showErrorToast('No se pudo remezclar el doblaje.');
    } finally {
      $('dubbingRemixBtn').disabled = false;
      $('dubbingRemixBackground').disabled = false;
    }
  });
  hideBtn.addEventListener('click', () => {
    modal.classList.add('hidden');
    chip.classList.remove('hidden');
  });
  chip.addEventListener('click', openPanel);
  saveBtn.addEventListener('click', async () => {
    const outputName = job.outputs[0]?.fileName || '';
    const chosen = await electron.chooseDubbingDestination({
      originalName: job.originalName,
      extension: outputName.split('.').pop(),
      multiple: job.outputs.length > 1
    });
    if (!chosen.ok) return;
    folder = chosen.directory;
    folderFile = chosen.fileName || null;
    await deliverToFolder();
    renderJob();
  });
  closeBtn.addEventListener('click', reset);

  (async () => {
    try {
      const data = await listDubbingJobs();
      const active = data.ok ? data.jobs.find((item) => ['queued', 'running', 'review'].includes(item.status)) : null;
      const interrupted = !active && data.ok ? data.jobs.find((item) => item.interrupted && !dismissed().includes(item.id)) : null;
      if (interrupted) {
        attach(interrupted);
        openPanel();
      } else if (active) {
        setChatBlocked(active.status !== 'review');
        attach(active);
        if (active.status !== 'review') chip.classList.remove('hidden');
      }
    } catch (error) {
      console.error('[dubbing] trabajos:', error);
    }
  })();
}
