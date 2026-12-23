function readArchives() {
  try { const value = JSON.parse(localStorage.getItem('fluffy-archives') || '[]'); return Array.isArray(value) ? value : []; }
  catch { return []; }
}
function archiveCurrentConversation() {
  const messages = snapshotThread();
  if (!messages.some(item => item.role === 'user')) return true;
  const archives = readArchives();
  const first = messages.find(item => item.role === 'user');
  archives.unshift({
    id: String(Date.now()),
    title: first.content.slice(0, 70),
    savedAt: Date.now(),
    spaceId: typeof activeSpaceId === 'string' ? activeSpaceId : 'personal',
    spaceName: typeof activeSpace === 'function' ? activeSpace().name : 'Personal',
    messages
  });
  try { localStorage.setItem('fluffy-archives', JSON.stringify(archives.slice(0, 10))); return true; }
  catch { toast('Conversation history is full. Save important files before starting another conversation.'); return false; }
}
function loadConversation(messages) {
  $('#agent-thread').replaceChildren();
  localStorage.setItem(conversationStorageKey(), JSON.stringify(messages));
  restoreThread(); persistAgentThread();
}

function startNewConversation() {
  if (activeAgentRun || activeScreenTask) {
    toast('Finish or stop the current task first.');
    return false;
  }
  if (!archiveCurrentConversation()) return false;
  loadConversation([]);
  const input = $('#agent-input');
  if (input) {
    input.value = '';
    input.style.height = '';
    input.focus();
  }
  const dialog = $('#history-dialog');
  if (dialog?.open) dialog.close();
  if (typeof setAgentMood === 'function') setAgentMood('idle', 'Ready');
  toast('New chat started.');
  return true;
}

function clearAllChatHistory() {
  if (activeAgentRun || activeScreenTask) {
    toast('Finish or stop the current task before clearing chat history.');
    return false;
  }
  const confirmed = window.confirm(
    'Clear all chats saved on this device? This removes current conversations and archived chats. Spaces, settings, and files will stay.'
  );
  if (!confirmed) return false;

  try {
    const conversationKeys = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (key === 'fluffy-conversation' || key?.startsWith('fluffy-conversation:')) {
        conversationKeys.push(key);
      }
    }
    conversationKeys.forEach(key => localStorage.removeItem(key));
    localStorage.removeItem('fluffy-archives');
    localStorage.setItem(conversationStorageKey(), '[]');

    $('#agent-thread').replaceChildren();
    $('#welcome-panel')?.classList.remove('hidden');
    const list = $('#history-list');
    if (list) {
      list.replaceChildren();
      const empty = document.createElement('p');
      empty.className = 'sidebar-empty';
      empty.textContent = 'No archived conversations yet.';
      list.append(empty);
    }
    $('#history-dialog')?.close();
    if (typeof setAgentMood === 'function') setAgentMood('idle', 'Ready');
    toast('All chat history cleared.');
    return true;
  } catch (error) {
    toast('Chat history could not be cleared: ' + (error.message || 'storage error'));
    return false;
  }
}
function initializeSessions() {
  const dialog = $('#history-dialog');
  $('#history-open').onclick = () => {
    if (activeAgentRun || activeScreenTask) { toast('Finish or stop the current task first.'); return; }
    const list = $('#history-list'); list.replaceChildren();
    const archives = readArchives();
    if (!archives.length) { const empty = document.createElement('p'); empty.textContent = 'No archived conversations yet.'; list.append(empty); }
    archives.forEach(item => {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'history-item';
      button.textContent = item.title + ' · ' + (item.spaceName || 'Personal') + ' · ' + new Date(item.savedAt).toLocaleString();
      button.onclick = () => {
        if (!archiveCurrentConversation()) return;
        const remaining = readArchives().filter(entry => entry.id !== item.id);
        localStorage.setItem('fluffy-archives', JSON.stringify(remaining));
        if (typeof spaces !== 'undefined' && spaces.some(space => space.id === item.spaceId)) {
          activeSpaceId = item.spaceId;
          saveSpaces();
        } else if (item.spaceId) {
          activeSpaceId = 'personal';
          saveSpaces();
        }
        loadConversation(item.messages); dialog.close();
      };
      list.append(button);
    });
    dialog.showModal();
  };
  $('#history-close').onclick = () => dialog.close();
  $('#new-conversation').onclick = () => startNewConversation();
  $('#clear-all-chats').onclick = () => clearAllChatHistory();
}
