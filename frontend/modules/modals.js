import { deleteChat, deleteProject, renameChat, renameProject } from '../api.js';
import { setActiveChat, leaveDeleted, renameActiveProject } from '../chatState.js';
import {
  setPendingDelete,
  setPendingBulkDelete,
  getPendingDelete,
  getPendingBulkDelete,
  clearSelection,
  getSendingState,
  setProjectExpanded,
  renameExpandedProject
} from './sidebar.js';
import { showErrorToast } from '../ui.js';
import { openProjectConfigModal } from './projectConfig.js';

function validateName(name) {
  if (!name || !name.trim()) return 'El nombre no puede estar vacío.';
  if (name.trim().length < 2) return 'El nombre debe tener al menos 2 caracteres.';
  if (/[\\/:*?"<>|]/.test(name)) return 'El nombre contiene caracteres no permitidos: \\ / : * ? " < > |';
  if (/^\./.test(name.trim())) return 'El nombre no puede empezar con un punto.';
  if (name.trim().length > 60) return 'El nombre es demasiado largo (máximo 60 caracteres).';
  return null;
}

const BUSY_TEXT = 'Espera a que termine la respuesta.';

async function succeeded(request) {
  try {
    return Boolean((await request())?.ok);
  } catch (error) {
    console.error('[modals] la operación falló:', error);
    return false;
  }
}

function moveVisibleQuestions(oldId, newId) {
  document.querySelectorAll('.message-row.user').forEach((row) => {
    const key = row.dataset.chatKey;
    if (key?.startsWith(`${oldId}/`)) row.dataset.chatKey = `${newId}${key.slice(oldId.length)}`;
  });
}

export function initModals(deps) {
  const {
    deleteConfirmModal,
    newProjectModal,
    newProjectNameInput,
    cancelDeleteBtn,
    confirmDeleteBtn,
    cancelNewProjectBtn,
    confirmNewProjectBtn,
    chatBox,
    fileInput,
    addFileBtn,
    toolMenuPanel,
    userInput,
    loadSidebar,
    getSidebarDeps,
    renderWelcomeScreen,
    setPendingAutoRename
  } = deps;

  // ── Modal confirmar eliminar ───────────────────────────────
  cancelDeleteBtn.onclick = () => {
    setPendingDelete(null);
    setPendingBulkDelete(null);
    deleteConfirmModal.classList.add('hidden');
  };

  const leaveActive = (target) => {
    if (!leaveDeleted(target)) return;
    setPendingAutoRename(null);
    renderWelcomeScreen();
  };

  confirmDeleteBtn.onclick = async () => {
    if (getSendingState()) {
      showErrorToast(BUSY_TEXT);
      return;
    }
    const bulk = getPendingBulkDelete();
    if (bulk) {
      const deleted = [];
      for (const chatId of bulk.chatIds) {
        if (await succeeded(() => deleteChat(chatId, bulk.projectId))) deleted.push(chatId);
      }
      setPendingBulkDelete(null);
      clearSelection();
      deleteConfirmModal.classList.add('hidden');
      if (deleted.length < bulk.chatIds.length) showErrorToast('No se pudieron eliminar todos los chats.');
      leaveActive({ projectId: bulk.projectId, chatIds: deleted });
      await loadSidebar(getSidebarDeps());
      return;
    }

    const pending = getPendingDelete();
    if (!pending) return;

    const isProject = pending.type === 'project';
    const done = await succeeded(() => (isProject ? deleteProject(pending.id) : deleteChat(pending.id, pending.projectId)));

    setPendingDelete(null);
    deleteConfirmModal.classList.add('hidden');
    if (!done) showErrorToast('No se pudo eliminar.');
    else if (isProject) {
      clearSelection();
      leaveActive({ projectId: pending.id });
    } else {
      leaveActive({ projectId: pending.projectId, chatIds: [pending.id] });
    }
    await loadSidebar(getSidebarDeps());
  };

  // ── Modal nuevo proyecto ──────────────────────────────────
  document.getElementById('newProjectBtn').onclick = () => {
    if (getSendingState()) return;
    newProjectNameInput.value = '';
    newProjectModal.classList.remove('hidden');
    newProjectNameInput.focus();
  };

  cancelNewProjectBtn.onclick = () => newProjectModal.classList.add('hidden');

  newProjectNameInput.addEventListener('input', () => {
    newProjectNameInput.setCustomValidity('');
  });

  confirmNewProjectBtn.onclick = async () => {
    const projectName = newProjectNameInput.value.trim();

    const invalidChars = /[\\/:*?"<>|]/;
    if (!projectName) {
      newProjectNameInput.setCustomValidity('El nombre no puede estar vacío.');
      newProjectNameInput.reportValidity();
      return;
    }
    if (projectName.length < 2) {
      newProjectNameInput.setCustomValidity('Mínimo 2 caracteres.');
      newProjectNameInput.reportValidity();
      return;
    }
    if (invalidChars.test(projectName)) {
      newProjectNameInput.setCustomValidity('Caracteres no permitidos: \\ / : * ? " < > |');
      newProjectNameInput.reportValidity();
      return;
    }
    if (projectName.length > 60) {
      newProjectNameInput.setCustomValidity('Máximo 60 caracteres.');
      newProjectNameInput.reportValidity();
      return;
    }
    newProjectNameInput.setCustomValidity('');

    const { createProject } = await import('../api.js');
    const result = await createProject(projectName);
    if (!result.ok) {
      newProjectNameInput.setCustomValidity(result.error || 'No se pudo crear el proyecto.');
      newProjectNameInput.reportValidity();
      return;
    }

    setProjectExpanded(projectName, true);
    setActiveChat({ projectId: projectName, chatId: null, mode: 'landing' });
    setPendingAutoRename(null);
    newProjectModal.classList.add('hidden');
    renderWelcomeScreen();
    await loadSidebar(getSidebarDeps());
    openProjectConfigModal(projectName);
  };
}

export function openRenameModal({ type, id, title, projectId, onLoadSidebar }) {
  const modal     = document.getElementById('renameModal');
  const label     = document.getElementById('renameModalLabel');
  const input     = document.getElementById('renameModalInput');
  const cancelBtn = document.getElementById('cancelRenameBtn');
  const confirmBtn = document.getElementById('confirmRenameBtn');

  label.textContent = type === 'project' ? 'Nuevo nombre del proyecto' : 'Nuevo nombre del chat';
  input.value = type === 'project' ? id : (title || id);
  modal.classList.remove('hidden');
  input.focus();
  input.select();

  const newCancel  = cancelBtn.cloneNode(true);
  const newConfirm = confirmBtn.cloneNode(true);
  cancelBtn.replaceWith(newCancel);
  confirmBtn.replaceWith(newConfirm);

  const close = () => modal.classList.add('hidden');

  newCancel.onclick = close;

  newConfirm.onclick = async () => {
    const newName = input.value.trim();
    const currentValue = type === 'project' ? id : (title || id);
    if (!newName || newName === currentValue) { close(); return; }

    const error = validateName(newName);
    if (error) {
      const errorEl = modal.querySelector('.rename-modal-error') || (() => {
        const el = document.createElement('p');
        el.className = 'rename-modal-error';
        input.insertAdjacentElement('afterend', el);
        return el;
      })();
      errorEl.textContent = error;
      return;
    }

    const errorEl = modal.querySelector('.rename-modal-error');
    if (errorEl) errorEl.remove();

    if (getSendingState()) {
      showErrorToast(BUSY_TEXT);
      return;
    }

    let result;
    try {
      result = type === 'chat'
        ? await renameChat(id, newName, projectId)
        : await renameProject(id, newName);
    } catch (err) {
      console.error('[modals] error al renombrar:', err);
    }
    if (!result?.ok) {
      showErrorToast(result?.error || 'No se pudo renombrar.');
      return;
    }
    if (type === 'project') {
      renameActiveProject(id, newName);
      renameExpandedProject(id, newName);
      moveVisibleQuestions(id, newName);
      clearSelection();
      window.dispatchEvent(new CustomEvent('project-renamed', { detail: { oldId: id, newId: newName } }));
    }
    close();
    await onLoadSidebar();
  };

  input.onkeydown = async (e) => {
    if (e.key === 'Enter') newConfirm.onclick();
    if (e.key === 'Escape') close();
  };
}