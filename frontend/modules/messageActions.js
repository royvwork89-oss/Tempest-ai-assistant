import { showErrorToast } from '../ui.js';
import { getChatState } from '../chatState.js';
import { setCreateMode, getCreateMode } from './createMode.js';

const MAX_QUOTE = 500;
const ATTACHMENT_ONLY_TEXT = 'Analiza los archivos adjuntos.';
const ATTACHMENT_MARK = '📎 Archivos adjuntos:';

let _deps = null;
let _popover = null;

function closePopover() {
  _popover?.remove();
  _popover = null;
}

function openPopover(className, rect) {
  closePopover();
  _popover = document.createElement('div');
  _popover.className = `message-popover ${className}`;
  _popover.addEventListener('mousedown', (event) => event.preventDefault());
  document.body.appendChild(_popover);
  requestAnimationFrame(() => {
    if (!_popover) return;
    const { offsetWidth, offsetHeight } = _popover;
    const left = Math.min(Math.max(8, rect.left), window.innerWidth - offsetWidth - 8);
    const above = rect.top - offsetHeight - 6;
    _popover.style.left = `${left}px`;
    _popover.style.top = `${above > 8 ? above : rect.bottom + 6}px`;
  });
  return _popover;
}

function addOption(popover, label, onClick) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = label;
  btn.addEventListener('click', () => {
    closePopover();
    onClick();
  });
  popover.appendChild(btn);
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch (error) {
    console.error('[messageActions] no se pudo copiar:', error);
    showErrorToast('No se pudo copiar.');
  }
}

function findQuestionRow(row) {
  let previous = row.previousElementSibling;
  while (previous) {
    if (previous.classList.contains('message-row') && previous.querySelector('.message')) {
      return previous.classList.contains('user') ? previous : null;
    }
    previous = previous.previousElementSibling;
  }
  return null;
}

function answerLinks(userRow) {
  let next = userRow.nextElementSibling;
  while (next && !next.classList.contains('user')) {
    const links = [...next.querySelectorAll('.message-content a')].map((a) => a.href);
    if (links.length) return links.join(' ');
    next = next.nextElementSibling;
  }
  return '';
}

function belongsToActiveChat(userRow) {
  const { projectId, chatId } = getChatState();
  return userRow.dataset.chatKey === `${projectId}/${chatId}`;
}

function questionInfo(userRow, answerText = '') {
  const text = userRow.dataset.sourceText || '';
  let createMode = userRow.dataset.createMode || '';
  if (!createMode && answerText.includes('/outputs/images/')) createMode = 'imageGen';
  if (!createMode && answerText.includes('/outputs/videos/')) createMode = 'videoGen';
  const hadFiles = userRow.dataset.hadFiles === '1'
    || text === ATTACHMENT_ONLY_TEXT
    || text.includes(ATTACHMENT_MARK);
  return { text: text.split(ATTACHMENT_MARK)[0].trim(), createMode, hadFiles };
}

function fillComposer({ text, createMode }) {
  const { userInput, getAttachedFiles, autoResizeUserInput } = _deps;
  if (userInput.value.trim() || getAttachedFiles().length || getCreateMode()) {
    showErrorToast('Envía o borra primero lo que estás escribiendo.');
    return false;
  }
  if (createMode) setCreateMode(createMode);
  userInput.value = text;
  autoResizeUserInput();
  userInput.focus();
  return true;
}

function editQuestion(userRow) {
  if (!belongsToActiveChat(userRow)) return showErrorToast('Ese mensaje no es de este chat.');
  const info = questionInfo(userRow, answerLinks(userRow));
  if (fillComposer(info) && info.hadFiles) showErrorToast('Vuelve a adjuntar los archivos antes de enviar.');
}

function retryAnswer(row, answerText) {
  const userRow = findQuestionRow(row);
  if (!userRow) return showErrorToast('No encontré la consulta de esta respuesta.');
  if (!belongsToActiveChat(userRow)) return showErrorToast('Ese mensaje no es de este chat.');
  const info = questionInfo(userRow, answerText);
  if (info.hadFiles) {
    if (fillComposer(info)) showErrorToast('Vuelve a adjuntar los archivos y pulsa Enviar.');
    return;
  }
  if (info.createMode) return fillComposer(info);
  _deps.resendMessage(info.text);
}

function conversationText(row, answerText) {
  const question = findQuestionRow(row)?.dataset.sourceText;
  if (!question) return answerText;
  return `**Tú:**\n\n${question}\n\n**Tempest:**\n\n${answerText}`;
}

function saveMarkdown(text) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  link.download = 'respuesta-tempest.md';
  link.click();
  URL.revokeObjectURL(link.href);
}

function openShareMenu(button, row, answerText) {
  const popover = openPopover('message-share-menu', button.getBoundingClientRect());
  addOption(popover, 'Copiar pregunta y respuesta', () => copyText(conversationText(row, answerText)));
  addOption(popover, 'Guardar .md', () => saveMarkdown(conversationText(row, answerText)));
  if (answerText.includes('/outputs/')) {
    const hint = document.createElement('p');
    hint.textContent = 'Los enlaces a archivos solo abren en este equipo.';
    popover.appendChild(hint);
  }
}

function quoteSelection(text) {
  const { userInput, autoResizeUserInput, isBusy } = _deps;
  if (isBusy()) return showErrorToast('Espera a que termine la respuesta.');
  const clipped = text.length > MAX_QUOTE ? `${text.slice(0, MAX_QUOTE)}…` : text;
  const quote = clipped.split('\n').map((line) => `> ${line}`).join('\n');
  const draft = userInput.value.trimEnd();
  userInput.value = `${draft ? `${draft}\n\n` : ''}${quote}\n\n`;
  autoResizeUserInput();
  userInput.focus();
}

function selectionContent(node) {
  const element = node?.nodeType === Node.TEXT_NODE ? node.parentElement : node;
  return element?.closest('.message-content') || null;
}

function showSelectionBar() {
  const selection = window.getSelection();
  const text = selection.toString().trim();
  if (!text || !selection.rangeCount) return;
  const content = selectionContent(selection.anchorNode);
  if (!content || content !== selectionContent(selection.focusNode)) return;
  const popover = openPopover('message-selection-bar', selection.getRangeAt(0).getBoundingClientRect());
  addOption(popover, 'Copiar', () => copyText(text));
  addOption(popover, 'Citar', () => quoteSelection(text));
}

export function initMessageActions(deps) {
  _deps = deps;
  const { chatBox, isBusy } = deps;

  chatBox.addEventListener('message-action', (event) => {
    const { action, text } = event.detail;
    const row = event.target.closest('.message-row');
    if (!row) return;
    if (action === 'share') return openShareMenu(event.target, row, text);
    if (isBusy()) return showErrorToast('Espera a que termine la respuesta.');
    if (action === 'edit') return editQuestion(row);
    if (action === 'retry') return retryAnswer(row, text);
  });

  chatBox.addEventListener('mouseup', () => setTimeout(showSelectionBar, 0));
  chatBox.addEventListener('scroll', closePopover);
  document.addEventListener('mousedown', (event) => {
    if (_popover && !_popover.contains(event.target)) closePopover();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closePopover();
  });
}
