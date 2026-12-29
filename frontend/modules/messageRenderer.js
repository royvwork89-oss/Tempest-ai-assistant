import { renderCodeBlock } from './codeRenderer.js';
import { renderPatchBlock } from './patchRenderer.js';

const VIDEO_STAGES = {
  waiting: 'Preparando el video',
  text: 'Leyendo tu descripción',
  loading: 'Cargando el modelo de video',
  denoise: 'Generando el video',
  audio: 'Añadiendo el sonido',
  vae: 'Armando los fotogramas',
  encoding: 'Guardando el video'
};

export function progressLabel(progress) {
  if (progress?.kind === 'docs-compare') {
    return progress.index ? `Resumiendo documento ${progress.index} de ${progress.total}...` : 'Comparando...';
  }
  if (!progress || progress.kind !== 'video') return null;
  const stage = VIDEO_STAGES[progress.stage] || 'Generando el video';
  const step = progress.stage === 'denoise' && progress.steps ? ` (paso ${progress.step} de ${progress.steps})` : '';
  const seconds = Math.round((progress.elapsedMs || 0) / 1000);
  return `${stage}${step}... ${seconds} s`;
}

const ICONS = {
  copy: `<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  check: `<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`,
  edit: `<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`,
  share: `<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>`,
  retry: `<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 .49-3.63"/></svg>`,
  speak: `<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`,
  stop: `<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>`
};

function makeActionBtn(icon, tooltip, disabled = false) {
  const btn = document.createElement('button');
  btn.className = 'message-action-btn' + (disabled ? ' disabled-action' : '');
  btn.innerHTML = icon;
  btn.title = tooltip;
  btn.disabled = disabled;
  return btn;
}

let speakingBtn = null;

function speakableText(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[*_`#>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toggleSpeech(btn, text) {
  const wasSpeaking = speakingBtn;
  speechSynthesis.cancel();
  if (wasSpeaking) wasSpeaking.innerHTML = ICONS.speak;
  speakingBtn = null;
  if (wasSpeaking === btn) return;

  const utterance = new SpeechSynthesisUtterance(speakableText(text));
  const voices = speechSynthesis.getVoices();
  utterance.voice = voices.find((v) => v.lang === 'es-MX') || voices.find((v) => v.lang.startsWith('es')) || null;
  utterance.lang = utterance.voice?.lang || 'es-MX';
  utterance.onend = utterance.onerror = () => {
    if (speakingBtn !== btn) return;
    btn.innerHTML = ICONS.speak;
    speakingBtn = null;
  };
  speakingBtn = btn;
  btn.innerHTML = ICONS.stop;
  speechSynthesis.speak(utterance);
}

function makeMessageActionBtn(icon, tooltip, action, text) {
  const btn = makeActionBtn(icon, tooltip);
  btn.onclick = () => btn.dispatchEvent(new CustomEvent('message-action', {
    bubbles: true,
    detail: { action, text: String(text || '') }
  }));
  return btn;
}

export function renderMessageActions(sender, text) {
  const actions = document.createElement('div');
  actions.className = 'message-actions';

  const copyBtn = makeActionBtn(ICONS.copy, 'Copiar');
  copyBtn.onclick = async () => {
    try {
      await navigator.clipboard.writeText(String(text || ''));
      copyBtn.innerHTML = ICONS.check;
      setTimeout(() => { copyBtn.innerHTML = ICONS.copy; }, 1500);
    } catch (error) {
      console.error('No se pudo copiar el mensaje:', error);
    }
  };
  actions.appendChild(copyBtn);

  if (sender !== 'Tú' && window.speechSynthesis) {
    const speakBtn = makeActionBtn(ICONS.speak, 'Leer en voz alta');
    speakBtn.onclick = () => toggleSpeech(speakBtn, text);
    actions.appendChild(speakBtn);
  }

  if (sender === 'Tú') {
    actions.appendChild(makeMessageActionBtn(ICONS.edit, 'Editar', 'edit', text));
  } else {
    actions.appendChild(makeMessageActionBtn(ICONS.share, 'Compartir', 'share', text));
    actions.appendChild(makeMessageActionBtn(ICONS.retry, 'Intentarlo nuevamente', 'retry', text));
  }

  return actions;
}

function renderText(text) {
  const container = document.createElement('div');
  container.className = 'normal-text';

  // Links markdown [texto](url) — prioridad sobre URLs crudas
  const markdownLinkRegex = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  const parts = text.split(markdownLinkRegex);

  // split con grupos de captura intercala: [textoPlano, textoLink, url, textoPlano, ...]
  for (let i = 0; i < parts.length; i++) {
    if (i % 3 === 1) {
      // parts[i] = texto del link, parts[i+1] = url
      const link = document.createElement('a');
      link.href = parts[i + 1];
      link.textContent = parts[i];
      link.target = '_blank';
      link.rel = 'noopener noreferrer';

      // Forzar descarga real (no solo abrir) cuando el link dice "Descargar"
      if (/descargar/i.test(parts[i])) {
        const filename = parts[i + 1].split('/').pop();
        link.setAttribute('download', filename);
      }

      container.appendChild(link);
      const linkUrl = parts[i + 1];
      if (/\/outputs\/images\/[^\s/]+\/[^\s/]+\.png(\?|$)/i.test(linkUrl)) {
        const img = document.createElement('img');
        img.className = 'generated-image';
        img.alt = 'Imagen generada';
        import('./fileLinks.js').then(({ privateFileUrl }) => privateFileUrl(linkUrl))
          .then((src) => { if (src) img.src = src; else img.remove(); })
          .catch((err) => console.error('[imageGen] No se pudo mostrar la imagen:', err.message));
        container.appendChild(img);
      }
      if (/\/outputs\/videos\/[^\s/]+\/[^\s/]+\.mp4(\?|$)/i.test(linkUrl)) {
        const video = document.createElement('video');
        video.className = 'generated-video';
        video.controls = true;
        video.loop = true;
        video.playsInline = true;
        import('./fileLinks.js').then(({ privateBlobUrl }) => privateBlobUrl(linkUrl))
          .then((src) => { if (src) video.src = src; else video.remove(); })
          .catch((err) => console.error('[videoGen] No se pudo mostrar el video:', err.message));
        container.appendChild(video);
      }
      i++; // saltar la url ya consumida
    } else if (i % 3 === 0) {
      // texto plano — buscar URLs crudas dentro, excluyendo puntuación de cierre
      const rawUrlRegex = /(https?:\/\/[^\s)\]]+)/g;
      const subParts = parts[i].split(rawUrlRegex);
      subParts.forEach(sub => {
        if (sub.match(rawUrlRegex)) {
          const link = document.createElement('a');
          link.href = sub;
          link.textContent = sub;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          container.appendChild(link);
        } else if (sub) {
          container.appendChild(document.createTextNode(sub));
        }
      });
    }
  }

  return container;
}

const OCR_ERROR_PATTERNS = [
  /\[PDF escaneado:.*?\]/s,
  /\[No se puede extraer texto.*?\]/s,
  /\[Error al extraer texto del DOCX:.*?\]/s,
  /\[Error al extraer texto del Excel:.*?\]/s,
  /\[Error al leer el archivo:.*?\]/s,
  /\[Archivo no soportado:.*?\]/s,
];

function hasOcrError(text) {
  return OCR_ERROR_PATTERNS.some(p => p.test(text));
}

function renderOcrErrorBadge(text) {
  const wrapper = document.createElement('div');
  wrapper.className = 'ocr-error-badge';

  const icon = document.createElement('span');
  icon.className = 'ocr-error-icon';
  icon.textContent = '⚠️';

  const msg = document.createElement('span');
  msg.className = 'ocr-error-msg';

  // Extraer nombre del archivo del mensaje de error
  const match = text.match(/\[(?:PDF escaneado|Error al extraer texto del (?:DOCX|Excel)|Error al leer el archivo|Archivo no soportado):\s*([^\]]+)\]/);
  const filename = match ? match[1].split('.')[0] + '.' + match[1].split('.').pop() : 'archivo';

  if (/PDF escaneado/.test(text) && /Poppler/.test(text)) {
    msg.textContent = `No se pudo extraer texto de "${filename}" — PDF escaneado sin OCR disponible`;
  } else {
    msg.textContent = `No se pudo procesar "${filename}"`;
  }

  wrapper.appendChild(icon);
  wrapper.appendChild(msg);
  return wrapper;
}

export function renderMixedContent(container, text) {
  const lines = String(text || '').split('\n');

  let normalText = [];
  let codeLines = [];
  let insideCode = false;
  let language = 'código';
  let insideFileBlock = false;
  let fileBlockName = '';
  let fileBlockLines = [];

  function flushText() {
    const value = normalText.join('\n').trim();
    if (value) container.appendChild(renderText(value));
    normalText = [];
  }

  function flushCode() {
    const value = codeLines.join('\n').trim();
    if (!value) { codeLines = []; language = 'código'; return; }
    const segments = value.split(/(?=^(?:Archivo:\s*.+|[\w./\\-]+\.(js|ts|jsx|tsx|py|json|yaml|yml|css|html|sh|env|sql|md):)$)/m);
    if (segments.length > 1) {
      segments.forEach(segment => {
        const trimmed = segment.trim();
        if (!trimmed) return;
        const match = trimmed.match(/^Archivo:\s*(.+)\n([\s\S]*)$/);
        if (match) {
          const fileName = match[1].trim();
          const code = match[2].trim();
          const ext = fileName.split('.').pop().toLowerCase();
          container.appendChild(renderCodeBlock(code, ext || fileName));
        } else {
          container.appendChild(renderCodeBlock(trimmed, language));
        }
      });
    } else {
      container.appendChild(renderCodeBlock(value, language));
    }
    codeLines = [];
    language = 'código';
  }

  function flushFileBlock() {
    const value = fileBlockLines.join('\n').trim();
    if (value) {
      const ext = fileBlockName.split('.').pop().toLowerCase();
      container.appendChild(renderCodeBlock(value, ext || fileBlockName));
    }
    fileBlockLines = [];
    fileBlockName = '';
    insideFileBlock = false;
  }

  const patchBlockRegex = /(?:Archivo:\s*(.+?)\n)?(?:[^\n]*\n)*?<<<<<<<[^\n]*\n([\s\S]*?)\n=======\n([\s\S]*?)\n>>>>>>>[^\n]*/g;
  const patchLabelRegex = /(?:Archivo:\s*(.+?)\n)?SEARCH:\s*\r?\n(?:CÓDIGO\s*\r?\n)?```[^\n]*\r?\n([\s\S]*?)```[\s\S]*?REPLACE:\s*\r?\n(?:CÓDIGO\s*\r?\n)?```[^\n]*\r?\n([\s\S]*?)```/g;
  let patchMatch;
  let lastPatchIndex = 0;
  let hasPatch = false;
  const tempText = String(text || '');

  // Detectar errores OCR en el contenido
  if (hasOcrError(tempText)) {
    const lines = tempText.split('\n');
    lines.forEach(line => {
      if (hasOcrError(line)) {
        container.appendChild(renderOcrErrorBadge(line));
      } else if (line.trim()) {
        container.appendChild(renderText(line));
      }
    });
    return;
  }

  const groundingFilepath = container.dataset?.groundingFilepath || '';

  // Deduplicación de bloques idénticos dentro del MISMO mensaje. El modelo
  // repite el bloque SEARCH/REPLACE con frecuencia (a veces junto a las reglas
  // del prompt que se le filtran), y antes eso producía dos tarjetas idénticas
  // con dos botones "Aplicar" apuntando al mismo cambio. Caso real observado:
  // el usuario apretó los dos y la línea quedó insertada dos veces en el
  // archivo. Se renderiza sólo la primera aparición de cada combinación
  // archivo+search+replace. Ver DECISIONS.md.
  const seenPatches = new Set();
  const patchKey = (fp, s, r) => `${fp} ${s} ${r}`;

  while ((patchMatch = patchBlockRegex.exec(tempText)) !== null) {
    hasPatch = true;
    const before = tempText.slice(lastPatchIndex, patchMatch.index).trim();
    if (before) container.appendChild(renderText(before));
    const filepath = (patchMatch[1] || '').trim() || groundingFilepath;
    const key = patchKey(filepath, patchMatch[2], patchMatch[3]);
    if (!seenPatches.has(key)) {
      seenPatches.add(key);
      container.appendChild(renderPatchBlock(patchMatch[2], patchMatch[3], filepath));
    }
    lastPatchIndex = patchMatch.index + patchMatch[0].length;
  }

  if (!hasPatch) {
    // Recuperar filepath del grounding inyectado por buildPatchGrounding (guardado en dataset antes de limpiar)
    const groundingFilepath = container.dataset?.groundingFilepath || '';

    patchLabelRegex.lastIndex = 0;
    while ((patchMatch = patchLabelRegex.exec(tempText)) !== null) {
      hasPatch = true;
      const before = tempText.slice(lastPatchIndex, patchMatch.index).trim();
      if (before) container.appendChild(renderText(before));
      const filepath = (patchMatch[1] || '').trim() || groundingFilepath;
      const search = patchMatch[2].trim();
      const replace = patchMatch[3].trim();
      const key = patchKey(filepath, search, replace);
      if (!seenPatches.has(key)) {
        seenPatches.add(key);
        container.appendChild(renderPatchBlock(search, replace, filepath));
      }
      lastPatchIndex = patchMatch.index + patchMatch[0].length;
    }
  }

  if (hasPatch) {
    // Todo lo que viene después del primer bloque patch es ruido del modelo — se ignora
    return;
  }

  for (const line of lines) {
    const trimmed = line.trim();

    if (trimmed.startsWith('```')) {
      if (!insideCode) {
        if (insideFileBlock) flushFileBlock();
        flushText();
        insideCode = true;
        language = trimmed.replace(/```/g, '').trim() || 'código';
      } else {
        insideCode = false;
        flushCode();
      }
      continue;
    }

    if (insideCode) { codeLines.push(line); continue; }

    const fileMatch = trimmed.match(/^Archivo:\s*(.+)$/);
    if (fileMatch) {
      flushText();
      if (insideFileBlock) flushFileBlock();
      insideFileBlock = true;
      fileBlockName = fileMatch[1].trim();
      continue;
    }

    if (insideFileBlock) {
      fileBlockLines.push(line);
    } else {
      normalText.push(line);
    }
  }

  if (insideCode) flushCode();
  if (insideFileBlock) flushFileBlock();
  flushText();
  if (!container.hasChildNodes() && tempText.trim()) container.appendChild(renderText(tempText.trim()));
}