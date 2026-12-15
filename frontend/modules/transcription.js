import { transcribeAudio, getVocabulary, saveVocabulary, deleteVocabulary } from '../api.js';
import { showErrorToast } from '../ui.js';
import { openFile } from './fileLinks.js';

export function initTranscription(deps) {
  const {
    transcriptionBtn,
    transcriptionModal,
    transcriptionAudioInput,
    transcriptionMode,
    transcriptionFormat,
    cancelTranscriptionBtn,
    processTranscriptionBtn,
    toolMenuPanel,
    typing,
    sendBtn,
    userInput,
    isChatBusy
  } = deps;

  const form = document.getElementById('transcriptionForm');
  const status = document.getElementById('transcriptionStatus');
  const statusText = document.getElementById('transcriptionStatusText');
  const hideBtn = document.getElementById('hideTranscriptionBtn');
  const retrySaveBtn = document.getElementById('retrySaveTranscriptionBtn');
  const openBtn = document.getElementById('openTranscriptionBtn');
  const closeBtn = document.getElementById('closeTranscriptionBtn');
  const abortBtn = document.getElementById('abortTranscriptionBtn');
  const progressBox = document.getElementById('transcriptionProgress');
  const percentLabel = document.getElementById('transcriptionPercent');
  const percentBar = document.getElementById('transcriptionPercentBar');
  const remainingLabel = document.getElementById('transcriptionRemaining');
  const chip = document.getElementById('transcriptionChip');
  const vocabularyStatus = document.getElementById('transcriptionVocabularyStatus');
  const vocabularyInput = document.getElementById('transcriptionVocabularyInput');
  const loadVocabularyBtn = document.getElementById('loadVocabularyBtn');
  const downloadVocabularyBtn = document.getElementById('downloadVocabularyBtn');
  const removeVocabularyBtn = document.getElementById('removeVocabularyBtn');
  const electron = window.electronAPI?.chooseTranscriptionDestination ? window.electronAPI : null;

  let busy = false;
  let current = null;
  let runAbort = null;
  let percentDone = 0;
  let secondsLeft = null;
  let countdown = null;
  let vocabularyText = null;

  if (!electron) openBtn.textContent = 'Abrir archivo';

  function showStatus(message, ...buttons) {
    statusText.textContent = message;

    for (const button of [abortBtn, hideBtn, retrySaveBtn, openBtn, closeBtn]) {
      button.classList.toggle('hidden', !buttons.includes(button));
    }

    progressBox.classList.toggle('hidden', !buttons.includes(abortBtn));
    chip.classList.add('hidden');
    form.classList.add('hidden');
    status.classList.remove('hidden');
    transcriptionModal.classList.remove('hidden');
  }

  function describeVocabulary({ terms, used, replacements }) {
    const termsLabel = used < terms ? `${used} de ${terms} términos (los demás no caben)` : `${terms} términos`;
    return `${termsLabel} · ${replacements} reemplazos`;
  }

  function showVocabulary(text, stats) {
    vocabularyText = text;
    vocabularyStatus.textContent = stats
      ? describeVocabulary(stats)
      : 'Sin vocabulario. Carga un .txt con las secciones [vocabulario] y [reemplazos].';
    downloadVocabularyBtn.classList.toggle('hidden', !stats);
    removeVocabularyBtn.classList.toggle('hidden', !stats);
  }

  async function refreshVocabulary() {
    try {
      const data = await getVocabulary();
      if (data.ok) showVocabulary(data.text, data.stats);
    } catch (error) {
      console.error('[transcription] vocabulario:', error);
    }
  }

  function vocabularySummary(stats) {
    return stats ? `\nVocabulario: ${describeVocabulary(stats)}` : '';
  }

  function formatDuration(totalSeconds) {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    if (hours > 0) return `${hours} h ${minutes} min`;
    if (minutes > 0) return `${minutes} min ${seconds} s`;
    return `${seconds} s`;
  }

  function paintProgress() {
    const time = secondsLeft === null ? 'Calculando…' : formatDuration(secondsLeft);

    remainingLabel.textContent = time;
    chip.textContent = `Transcribiendo ${percentDone} % · ${time}`;
  }

  function startCountdown() {
    countdown = setInterval(() => {
      if (secondsLeft > 0) {
        secondsLeft -= 1;
        paintProgress();
      }
    }, 1000);
  }

  function stopCountdown() {
    clearInterval(countdown);
    countdown = null;
  }

  function openPanel() {
    chip.classList.add('hidden');
    transcriptionModal.classList.remove('hidden');
  }

  function renderProgress({ stage, percent, remainingSeconds }) {
    statusText.textContent = `${stage === 'preparing' ? 'Preparando' : 'Transcribiendo'} ${current.originalName}`;
    percentLabel.textContent = `${percent} %`;
    percentBar.value = percent;
    percentDone = percent;
    secondsLeft = Number.isFinite(remainingSeconds) ? remainingSeconds : null;
    paintProgress();
  }

  function setChatBlocked(blocked) {
    typing.textContent = blocked ? 'Transcribiendo audio...' : '';
    sendBtn.disabled = blocked;
    userInput.disabled = blocked;
  }

  async function chooseDestination(originalName, format) {
    const chosen = await electron.chooseTranscriptionDestination({ originalName, format });
    if (chosen.ok) return chosen;
    if (!chosen.canceled) showErrorToast(chosen.error || 'No se pudo elegir el destino.');
    return null;
  }

  async function deliver() {
    const saved = await electron.saveTranscription({ ticket: current.ticket, sourcePath: current.sourcePath });

    if (!saved.ok) {
      showStatus(`No se pudo guardar en esa carpeta: ${saved.error}\nLa transcripción se conserva.`, retrySaveBtn, closeBtn);
      return;
    }

    showStatus(`Transcripción guardada en:\n${saved.path}${vocabularySummary(current.vocabulary)}`, openBtn, closeBtn);
  }

  transcriptionBtn.addEventListener('click', () => {
    toolMenuPanel.classList.add('hidden');
    openPanel();
    if (!busy) refreshVocabulary();
  });

  cancelTranscriptionBtn.addEventListener('click', () => transcriptionModal.classList.add('hidden'));

  processTranscriptionBtn.addEventListener('click', async () => {
    const file = transcriptionAudioInput.files[0];

    if (!file) {
      showErrorToast('Selecciona un archivo de audio antes de continuar.');
      return;
    }

    if (busy) return;

    if (isChatBusy()) {
      showErrorToast('Espera a que el chat termine de responder antes de transcribir.');
      return;
    }

    busy = true;

    const mode = transcriptionMode.value;
    const format = transcriptionFormat.value;
    let blocked = false;

    try {
      let destination = null;

      if (electron) {
        destination = await chooseDestination(file.name, format);
        if (!destination) return;
      }

      current = { originalName: file.name, format, ticket: destination?.ticket };
      blocked = true;
      setChatBlocked(true);
      runAbort = new AbortController();
      showStatus('', abortBtn, hideBtn);
      renderProgress({ stage: 'preparing', percent: 0, remainingSeconds: null });
      startCountdown();

      const data = await transcribeAudio(file, {
        mode,
        format,
        signal: runAbort.signal,
        onProgress: renderProgress
      });

      if (!data.ok) {
        showStatus(data.error || 'No pude procesar el audio.', closeBtn);
        return;
      }

      current.sourcePath = data.transcription.filePath;
      current.fileUrl = data.transcription.fileUrl;
      current.vocabulary = data.transcription.vocabulary;

      if (electron) {
        await deliver();
      } else {
        showStatus(`Transcripción lista:\n${data.transcription.filename}${vocabularySummary(current.vocabulary)}`, openBtn, closeBtn);
      }
    } catch (error) {
      if (runAbort?.signal.aborted) {
        showStatus('Transcripción cancelada.', closeBtn);
        return;
      }

      console.error('[transcription]', error);
      showStatus('No pude procesar el audio. Verifica que el archivo sea válido y que Whisper esté funcionando.', closeBtn);
    } finally {
      busy = false;
      runAbort = null;
      stopCountdown();
      if (blocked) setChatBlocked(false);
    }
  });

  loadVocabularyBtn.addEventListener('click', () => vocabularyInput.click());

  vocabularyInput.addEventListener('change', async () => {
    const file = vocabularyInput.files[0];
    vocabularyInput.value = '';
    if (!file) return;

    try {
      const data = await saveVocabulary(await file.text());

      if (!data.ok) {
        showErrorToast(data.error || 'No se pudo cargar el vocabulario.');
        return;
      }

      await refreshVocabulary();
    } catch (error) {
      console.error('[transcription] vocabulario:', error);
      showErrorToast('No se pudo cargar el vocabulario.');
    }
  });

  downloadVocabularyBtn.addEventListener('click', () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([vocabularyText], { type: 'text/plain;charset=utf-8' }));
    link.download = 'vocabulario.txt';
    link.click();
    URL.revokeObjectURL(link.href);
  });

  removeVocabularyBtn.addEventListener('click', async () => {
    try {
      const data = await deleteVocabulary();
      if (!data.ok) showErrorToast(data.error || 'No se pudo quitar el vocabulario.');
      await refreshVocabulary();
    } catch (error) {
      console.error('[transcription] vocabulario:', error);
      showErrorToast('No se pudo quitar el vocabulario.');
    }
  });

  abortBtn.addEventListener('click', () => runAbort?.abort());

  hideBtn.addEventListener('click', () => {
    transcriptionModal.classList.add('hidden');
    chip.classList.remove('hidden');
  });

  chip.addEventListener('click', openPanel);

  retrySaveBtn.addEventListener('click', async () => {
    if (busy) return;
    busy = true;

    try {
      const destination = await chooseDestination(current.originalName, current.format);

      if (destination) {
        current.ticket = destination.ticket;
        await deliver();
      }
    } finally {
      busy = false;
    }
  });

  openBtn.addEventListener('click', async () => {
    if (!electron) {
      openFile(current.fileUrl);
      return;
    }

    const result = await electron.showTranscriptionInFolder({ ticket: current.ticket });
    if (!result.ok) showErrorToast(result.error);
  });

  closeBtn.addEventListener('click', () => {
    transcriptionModal.classList.add('hidden');
    status.classList.add('hidden');
    form.classList.remove('hidden');
    transcriptionAudioInput.value = '';
  });
}
