const chatState = {
  userId: 'local-user',
  projectId: 'general',
  chatId: null,
  mode: 'landing'
};

export function getChatState() {
  return { ...chatState };
}

export function setActiveChat({ projectId, chatId, mode = 'chat' }) {
  chatState.projectId = projectId || 'general';
  chatState.chatId = chatId || null;
  chatState.mode = mode;
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('active-chat-changed'));
}

export function renameActiveProject(oldId, newId) {
  if (chatState.projectId === oldId) chatState.projectId = newId;
}

export function leaveDeleted({ projectId, chatIds }) {
  if (chatState.projectId !== projectId) return false;
  if (chatIds && !chatIds.includes(chatState.chatId)) return false;
  setActiveChat({ projectId: chatIds ? projectId : 'general', chatId: null, mode: 'landing' });
  return true;
}

export function getMemoryPayload() {
  return {
    userId: chatState.userId,
    projectId: chatState.projectId,
    chatId: chatState.chatId || 'default'
  };
}

export function getMemoryQuery() {
  const params = new URLSearchParams({
    userId: chatState.userId,
    projectId: chatState.projectId,
    chatId: chatState.chatId || 'default'
  });

  return params.toString();
}