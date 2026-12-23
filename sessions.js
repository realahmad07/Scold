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
          renderSpaces();
        } else if (item.spaceId) {
          activeSpaceId = 'personal';
          renderSpaces();
        }
        loadConversation(item.messages); dialog.close();
      };
      list.append(button);
    });
    dialog.showModal();
  };
  $('#history-close').onclick = () => dialog.close();
  $('#new-conversation').onclick = () => {
    if (!archiveCurrentConversation()) return;
    loadConversation([]); dialog.close(); $('#agent-input').focus();
  };
}
