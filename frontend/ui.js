import { renderMixedContent, renderMessageActions } from './modules/messageRenderer.js';
import { getChatState } from './chatState.js';

export function addMessage(chatBox, sender, text) {
  const row = document.createElement('div');
  row.className = `message-row ${sender === 'Tú' ? 'user' : 'bot'}`;

  const bubble = document.createElement('div');
  bubble.className = `message ${sender === 'Tú' ? 'user' : 'bot'}`;

  const label = document.createElement('div');
  label.className = 'message-label';
  label.textContent = sender;

  const content = document.createElement('div');
  content.className = 'message-content';

  renderMixedContent(content, text);

  const actions = renderMessageActions(sender, text);

  bubble.appendChild(label);
  bubble.appendChild(content);
  bubble.appendChild(actions);

  row.appendChild(bubble);
  if (sender === 'Tú') {
    const { projectId, chatId } = getChatState();
    row.dataset.chatKey = `${projectId}/${chatId}`;
    row.dataset.sourceText = String(text || '');
  }
  chatBox.appendChild(row);

  chatBox.scrollTo({
    top: chatBox.scrollHeight,
    behavior: 'smooth'
  });
  return row;
}

// ─── Aviso: análisis de imágenes no disponible ──────────────────────────────
// Se dibuja acá, en el frontend, y NO se le pide al modelo de chat que lo diga.
// Dos razones, las dos aprendidas probando: (1) el texto llegaba como contenido
// del adjunto y el modelo lo parafraseaba — uno de 3B resume y se come justo la
// parte accionable; (2) un hipervínculo no sobrevive a ninguna paráfrasis. Acá
// el texto es exacto siempre y el enlace es un enlace de verdad.
//
// El `target="_blank"` es lo que hace que Electron lo abra en el navegador del
// sistema en vez de navegar la ventana de la app: shell/main.js intercepta con
// setWindowOpenHandler → shell.openExternal. Sin eso, el usuario terminaría con
// la web de Ollama adentro de Tempest y sin forma de volver.
// UN solo mensaje para cualquier combinación de requisitos faltantes: la app de
// Ollama, los pesos, el complemento de visión, el registro, o varios a la vez.
//
// Hubo una versión con un texto distinto por caso. Se descartó por pedido del
// usuario, y tenía razón: el texto único ya lleva a donde hay que ir
// (Configuración → Modelos) y ahí el panel muestra con precisión qué falta y
// qué botón apretar. Tres mensajes casi iguales no aportaban nada que el panel
// no dijera mejor, y multiplicaban el texto a mantener por tres.
//
// El backend igual sigue distinguiendo cuál falta — queda en el log y en el
// trace del request, que es donde sirve para diagnosticar.
export function addVisionUnavailableCard(chatBox, offProfile = null, missing = null) {
  const row = document.createElement('div');
  row.className = 'message-row bot';

  const bubble = document.createElement('div');
  bubble.className = 'message bot';

  const label = document.createElement('div');
  label.className = 'message-label';
  label.textContent = 'Tempest';

  const card = document.createElement('div');
  card.className = 'vision-notice-card';

  const title = document.createElement('h3');
  title.textContent = 'Análisis de imágenes no disponible';
  card.appendChild(title);

  const addP = (text, cls) => {
    const p = document.createElement('p');
    if (cls) p.className = cls;
    p.textContent = text;
    card.appendChild(p);
  };

  if (offProfile || missing === 'python' || missing === 'failed' || missing === 'registration' || missing === 'files') {
    if (offProfile) {
      title.textContent = 'El lector de imagen está deshabilitado';
      addP(`El lector de imagen está deshabilitado en el perfil «${offProfile}». Activa «Imagen» en Configuración → Modelos para analizar imágenes.`);
    } else if (missing === 'registration') {
      title.textContent = 'Falta registrar el modelo de imagen en Ollama';
      addP('Ollama está instalado, pero el modelo de imagen de este perfil todavía no está registrado en Ollama. Regístralo una vez con el botón «Registrar en Ollama» (Configuración → Modelos → Perfiles, en el bloque Visión del perfil activo) y vuelve a enviar la imagen.');
    } else if (missing === 'files') {
      title.textContent = 'Faltan archivos del modelo de imagen';
      addP('El perfil activo apunta a un modelo de imagen o a su mmproj que no están en el disco. Revisa en Configuración → Modelos que el modelo y el mmproj existan y vuelve a elegirlos en el perfil.');
    } else if (missing === 'failed') {
      title.textContent = 'No se pudo analizar la imagen';
      addP('El motor de imagen falló esta vez. Tempest no responde sin ver la imagen, para no inventar su contenido. Vuelve a intentarlo; si se repite, revisa el motor de imagen en Configuración → Modelos.');
    } else {
      title.textContent = 'El motor Python no está instalado';
      addP('El perfil activo analiza las imágenes con el motor Python y todavía no está instalado. Un administrador puede instalarlo en Configuración → Modelos → Motores.');
    }
    bubble.appendChild(label);
    bubble.appendChild(card);
    row.appendChild(bubble);
    chatBox.appendChild(row);
    chatBox.scrollTo({ top: chatBox.scrollHeight, behavior: 'smooth' });
    return row;
  }

  addP('Para analizar imágenes, el perfil activo necesita un modelo de imagen (Configuración → Modelos) y Ollama instalado.');
  addP('Si Ollama no está instalado, puedes descargarlo aquí:');

  const link = document.createElement('a');
  link.className = 'vision-notice-link';
  link.textContent = 'Descargar Ollama';
  link.href = 'https://ollama.com/download';
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  card.appendChild(link);

  addP('Después de instalarlo, Tempest lo detectará automáticamente. ' +
       'Luego podrás configurar el modelo de visión desde Configuración → Modelos.');

  addP('El análisis de imágenes es opcional. Puedes seguir usando normalmente ' +
       'el resto de las funciones de Tempest sin instalarlo.', 'vision-notice-footnote');

  bubble.appendChild(label);
  bubble.appendChild(card);
  row.appendChild(bubble);
  chatBox.appendChild(row);

  chatBox.scrollTo({ top: chatBox.scrollHeight, behavior: 'smooth' });
  return row;
}

// ─── Avisos del sistema sobre el adjunto y la respuesta ──────────────────
// No son mensajes de Tempest: son notas de la aplicación sobre lo que pasó con
// el pedido. Por eso no llevan burbuja ni la etiqueta "Tempest" — si las
// llevaran, el usuario las leería como algo que dijo el modelo.
//
// El dato lo calcula el backend y viaja en el evento [DONE] (ver
// chat.controller.js). Antes solo quedaba en el log, así que una respuesta
// basada en una fracción del archivo se veía igual que una completa.

function formatChars(n) {
  return n.toLocaleString('es-MX');
}

function buildNoticeRow(variant) {
  const row = document.createElement('div');
  row.className = variant ? `system-notice system-notice-${variant}` : 'system-notice';
  return row;
}

function appendNoticeLine(row, text, cls) {
  const p = document.createElement('p');
  if (cls) p.className = cls;
  p.textContent = text;
  row.appendChild(p);
  return p;
}

// beforeEl: la burbuja de la respuesta. El aviso se inserta ANTES para que se
// lea junto con la respuesta y no después de haberla dado por buena. Si la
// burbuja ya no está en el DOM (stream abortado), cae al final del chat.
function placeNotice(chatBox, row, beforeEl) {
  if (beforeEl && beforeEl.isConnected && beforeEl.parentNode === chatBox) {
    chatBox.insertBefore(row, beforeEl);
  } else {
    chatBox.appendChild(row);
  }
}

const ATTACHMENT_SCOPE_TEXT =
  'Los archivos adjuntos valen solo para este mensaje. Para preguntar por ellos otra vez, vuelve a adjuntarlos.';

export function addAttachmentTruncatedNotice(chatBox, items, beforeEl) {
  if (!Array.isArray(items) || items.length === 0) return;

  const row = buildNoticeRow('warn');

  appendNoticeLine(
    row,
    items.length === 1
      ? 'El archivo se envió recortado'
      : `${items.length} archivos se enviaron recortados`,
    'system-notice-title'
  );

  // Tope de 3 para que el aviso no crezca sin control con muchos adjuntos.
  items.slice(0, 3).forEach((item) => {
    const name = item?.name || 'archivo';
    const sent = typeof item?.sent === 'number' ? item.sent : null;
    const total = typeof item?.total === 'number' ? item.total : null;

    if (sent !== null && total !== null && total > 0) {
      const pct = Math.max(1, Math.round((sent / total) * 100));
      appendNoticeLine(row, `${name}: llegaron ${formatChars(sent)} de ${formatChars(total)} caracteres (${pct} %).`);
    } else {
      appendNoticeLine(row, `${name}: llegó solo una parte del contenido.`);
    }
  });

  if (items.length > 3) {
    appendNoticeLine(row, `y ${items.length - 3} archivo(s) más.`);
  }

  appendNoticeLine(
    row,
    'En documentos se conserva el principio y el final: la parte del medio no llegó al modelo, así que la respuesta puede estar incompleta.',
    'system-notice-foot'
  );

  // El alcance va en la misma nota y no como aviso aparte: dos barras
  // seguidas se leen como dos problemas distintos cuando son el mismo pedido.
  appendNoticeLine(row, ATTACHMENT_SCOPE_TEXT, 'system-notice-foot');

  placeNotice(chatBox, row, beforeEl);
}

// Los adjuntos se limpian después de cada envío (ver chat.js). La conversación
// sigue abierta, así que sin este aviso el usuario pregunta por el documento en
// el turno siguiente y el modelo responde sin tenerlo, a veces sin decirlo.
export function addAttachmentScopeNotice(chatBox, beforeEl) {
  const row = buildNoticeRow(null);
  appendNoticeLine(row, ATTACHMENT_SCOPE_TEXT, 'system-notice-foot');
  placeNotice(chatBox, row, beforeEl);
}

// Aviso de los documentos del chat (v3.1.0). Lo que dice sale SOLO del campo
// `documents` del evento [DONE], que arma el backend con lo que realmente envió
// al modelo; la interfaz no lo deduce. Si no hay nada que avisar, no dibuja nada
// (un turno normal con documentos ya cargados no debe ensuciar el chat).
const OMITTED_REASON_TEXT = {
  budget_exceeded: 'no cabía en el contexto de este mensaje',
  not_selected: 'en este mensaje se usó otro documento; para usar este, quita los demás en la barra de documentos',
  missing: 'el archivo guardado ya no existe',
};

export function addChatDocumentsNotice(chatBox, documents, beforeEl) {
  if (!documents || typeof documents !== 'object') return;

  const saved = [];
  const warnLines = [];

  (documents.attachedNow || []).forEach((d) => {
    if (d.reactivated) saved.push(`"${d.name}" estaba quitado y se reactivó en este chat.`);
    else if (d.reused) saved.push(`"${d.name}" ya estaba guardado en este chat.`);
    else saved.push(`"${d.name}" quedó guardado en este chat: seguirá disponible en los siguientes mensajes mientras esté activo. Puedes quitarlo en la barra de documentos.`);
  });

  (documents.used || []).forEach((u) => {
    if (u.completeness === 'fragments') {
      const absentText = Array.isArray(u.absentWords) && u.absentWords.length > 0
        ? ` Palabras de tu pregunta que no aparecen en el documento: ${u.absentWords.map((w) => `"${w}"`).join(', ')}.`
        : '';
      warnLines.push(
        `${u.name}: es largo, así que al modelo le llegaron ${u.fragmentCount} de ${u.totalFragments} fragmentos ` +
        `(${formatChars(u.sentChars)} de ${formatChars(u.originalChars)} caracteres), ` +
        `${u.source === 'previous' ? 'los mismos del mensaje anterior' : 'los que coinciden con tu pregunta'}. ` +
        'Si la respuesta no está en esas partes, pregunta con palabras del texto o menciona el tema.' + absentText
      );
      return;
    }
    if (u.completeness !== 'partial') return;
    const pct = u.originalChars > 0 ? Math.max(1, Math.round((u.sentChars / u.originalChars) * 100)) : null;
    warnLines.push(
      `${u.name}: al modelo le llegaron ${formatChars(u.sentChars)} de ${formatChars(u.originalChars)} caracteres${pct ? ` (${pct} %)` : ''}, ` +
      (u.sampling === 'outline'
        ? `más la lista de sus ${u.headings} apartados. Vio el índice completo y solo el comienzo de cada apartado, así que la respuesta es superficial.`
        : u.sampling === 'spread' && Array.isArray(u.ranges)
        ? `en ${u.ranges.length} partes repartidas por todo el documento. Lo que hay entre ellas no lo vio, así que la respuesta puede estar incompleta.`
        : 'el principio y el final. La parte del medio no la vio, así que la respuesta puede estar incompleta.')
    );
  });

  (documents.omitted || []).forEach((o) => {
    warnLines.push(`${o.name}: no se envió al modelo (${OMITTED_REASON_TEXT[o.reason] || 'no se pudo incluir'}).`);
  });

  (documents.rejected || []).forEach((r) => {
    warnLines.push(`${r.name}: no se guardó porque el chat ya tiene el máximo de documentos activos. Quita alguno para poder añadirlo.`);
  });

  (documents.errors || []).forEach((e) => {
    warnLines.push(`${e.name}: no se pudo leer${e.detail ? ` (${e.detail})` : ''}.`);
  });

  (documents.warnings || []).forEach((w) => {
    if (w.kind === 'storage_truncated') {
      warnLines.push(`${w.name}: es muy largo; se guardaron ${formatChars(w.stored)} de ${formatChars(w.total)} caracteres.`);
    } else if (w.kind === 'context_legacy') {
      warnLines.push(`${w.name}: se guardó recortado con una versión anterior. ${w.source === 'upload' ? 'Vuelve a subirlo en «Archivos de contexto»' : 'Pulsa «Escanear carpeta» en «Archivos de contexto»'} para usarlo completo.`);
    } else if (w.kind === 'extractor_limit') {
      warnLines.push(`${w.name}: solo se pudo leer una parte (el lector de documentos escaneados tiene un tope de páginas o imágenes). El resto no está disponible para el modelo.`);
    }
  });

  if (saved.length === 0 && warnLines.length === 0) return;

  const row = buildNoticeRow(warnLines.length > 0 ? 'warn' : null);
  if (warnLines.length > 0) {
    appendNoticeLine(row, 'Sobre los documentos de este mensaje', 'system-notice-title');
    warnLines.slice(0, 6).forEach((line) => appendNoticeLine(row, line));
    if (warnLines.length > 6) appendNoticeLine(row, `y ${warnLines.length - 6} aviso(s) más.`);
  }
  saved.slice(0, 4).forEach((line) => appendNoticeLine(row, line, 'system-notice-foot'));
  if (saved.length > 4) appendNoticeLine(row, `y ${saved.length - 4} documento(s) más guardados.`, 'system-notice-foot');

  placeNotice(chatBox, row, beforeEl);
}

export function addOutputTruncatedNotice(chatBox) {
  const row = buildNoticeRow('warn');
  appendNoticeLine(
    row,
    'La respuesta se cortó al llegar al límite de longitud. Pide que continúe para ver el resto.',
    'system-notice-foot'
  );
  chatBox.appendChild(row);
}

export function addRouteNotice(chatBox, route) {
  const row = buildNoticeRow(null);
  const why = route.trigger ? ` · por «${route.trigger}»` : '';
  appendNoticeLine(row, route.off ? `${route.label} está apagada: respondió General${why}` : `Función usada: ${route.label}${route.engine ? ` · ${route.engine}` : ''}${why}`, 'system-notice-foot');
  chatBox.appendChild(row);
}

export function addResidencyNotice(chatBox, text) {
  const row = buildNoticeRow('warn');
  appendNoticeLine(row, text, 'system-notice-foot');
  chatBox.appendChild(row);
}

export function addDocumentCard(chatBox, documentData) {
  const row = document.createElement('div');
  row.className = 'message-row bot';

  const bubble = document.createElement('div');
  bubble.className = 'message bot';

  const label = document.createElement('div');
  label.className = 'message-label';
  label.textContent = 'Tempest';

  const card = document.createElement('div');
  card.className = 'document-card';

  const title = document.createElement('h3');
  title.textContent = '📄 Documento generado';

  const info = document.createElement('p');
  info.textContent = `${documentData.title || 'Documento'} · ${String(documentData.format || '').toUpperCase()}`;

  const preview = document.createElement('div');
  preview.className = 'document-preview';

  const previewText = String(documentData.previewText || '').trim();

  preview.textContent = previewText.length > 700
    ? previewText.slice(0, 700) + '...'
    : previewText;

  const actions = document.createElement('div');
  actions.className = 'document-actions';

  const viewBtn = document.createElement('a');
  viewBtn.textContent = 'Ver documento';
  viewBtn.className = 'document-btn';
  viewBtn.href = documentData.fileUrl;
  viewBtn.target = '_blank';
  viewBtn.rel = 'noopener noreferrer';

  const downloadBtn = document.createElement('a');
  downloadBtn.textContent = 'Descargar';
  downloadBtn.className = 'document-btn primary';
  downloadBtn.href = documentData.downloadUrl || documentData.fileUrl;
  downloadBtn.target = '_blank';
  downloadBtn.rel = 'noopener noreferrer';

  if (documentData.filename) {
    downloadBtn.setAttribute('download', documentData.filename);
  }

  actions.appendChild(viewBtn);
  actions.appendChild(downloadBtn);

  card.appendChild(title);
  card.appendChild(info);

  if (previewText) {
    card.appendChild(preview);
  }

  card.appendChild(actions);

  bubble.appendChild(label);
  bubble.appendChild(card);
  row.appendChild(bubble);
  chatBox.appendChild(row);

  chatBox.scrollTo({
    top: chatBox.scrollHeight,
    behavior: 'smooth'
  });
  return row;
}

/**
 * Toast de error temporal en esquina superior derecha.
 * Para errores de sistema: sin conexión, LocalAI caído, etc.
 */
export function showErrorToast(message, duration = 4000) {
  const existing = document.getElementById('tempest-error-toast');
  if (existing) existing.remove();

  const toast = document.createElement('div');
  toast.id = 'tempest-error-toast';
  toast.className = 'error-toast';
  toast.innerHTML = `
    <span class="error-toast-icon">⚠️</span>
    <span class="error-toast-text">${message}</span>
    <button class="error-toast-close" aria-label="Cerrar">✕</button>
  `;

  document.body.appendChild(toast);
  toast.getBoundingClientRect();
  toast.classList.add('error-toast--visible');

  const dismiss = () => {
    toast.classList.remove('error-toast--visible');
    setTimeout(() => toast.remove(), 300);
  };

  toast.querySelector('.error-toast-close').addEventListener('click', dismiss);
  setTimeout(dismiss, duration);
}

/**
 * Burbuja de error dentro del chat.
 * Para errores contextuales: fallo al generar respuesta, etc.
 */
export function addErrorMessage(chatBox, message) {
  const row = document.createElement('div');
  row.className = 'message-row bot';

  const bubble = document.createElement('div');
  bubble.className = 'message bot message--error';

  const label = document.createElement('div');
  label.className = 'message-label';
  label.textContent = 'Tempest';

  const content = document.createElement('div');
  content.className = 'message-content error-message-content';
  content.innerHTML = `<span class="error-msg-icon">⚠️</span> ${message}`;

  bubble.appendChild(label);
  bubble.appendChild(content);
  row.appendChild(bubble);
  chatBox.appendChild(row);

  chatBox.scrollTo({ top: chatBox.scrollHeight, behavior: 'smooth' });
}