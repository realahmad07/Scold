function chatWorkIsActive() {
  return (typeof isSubmittingTask !== 'undefined' && isSubmittingTask) || !!activeAgentRun || !!activeScreenTask;
}
function readArchives() {
  try { const value = JSON.parse(localStorage.getItem('fluffy-archives') || '[]'); return Array.isArray(value) ? value : []; }
  catch { return []; }
}
function archiveCurrentConversation() {
  const messages = snapshotThread();
  const draft = typeof readComposerDraft === 'function' ? readComposerDraft() : '';
  const first = messages.find(item => item.role === 'user');
  if (!first && !draft) return true;
  const archives = readArchives();
  archives.unshift({
    id: String(Date.now()) + '-' + Math.random().toString(36).slice(2, 7),
    title: (first?.content || ('Draft: ' + draft)).slice(0, 70),
    savedAt: Date.now(),
    spaceId: typeof activeSpaceId === 'string' ? activeSpaceId : 'personal',
    spaceName: typeof activeSpace === 'function' ? activeSpace().name : 'Personal',
    draft,
    messages
  });
  try { localStorage.setItem('fluffy-archives', JSON.stringify(archives.slice(0, 10))); return true; }
  catch { toast('Conversation history is full. Save important files before starting another conversation.'); return false; }
}
function loadConversation(messages) {
  try {
    localStorage.setItem(conversationStorageKey(), JSON.stringify(messages));
  } catch (error) {
    toast('Could not create this chat locally: ' + (error.message || 'storage error'));
    return false;
  }
  $('#agent-thread').replaceChildren();
  restoreThread();
  persistAgentThread();
  return true;
}

function startNewConversation() {
  if (chatWorkIsActive()) {
    toast('Finish or stop the current task first.');
    return false;
  }
  if (!archiveCurrentConversation()) return false;
  if (!loadConversation([])) return false;
  if (typeof restoreComposerDraft === 'function') restoreComposerDraft('');
  const dialog = $('#history-dialog');
  if (dialog?.open) dialog.close();
  const input = $('#agent-input');
  if (input) input.focus();
  if (typeof setAgentMood === 'function') setAgentMood('idle', 'Ready');
  toast('New chat started. Your previous draft is saved in History.');
  return true;
}

function clearAllChatHistory() {
  if (chatWorkIsActive()) {
    toast('Finish or stop the current task before clearing chat history.');
    return false;
  }

  try {
    const exactKeys = new Set([
      'fluffy-conversation',
      'fluffy-archives',
      'fluffy-activity'
    ]);
    const prefixes = [
      'fluffy-conversation:',
      'fluffy-draft:',
      'fluffy-task-checkpoint:',
      'fluffy-screen-task:',
      'fluffy-activity:'
    ];
    const keysToRemove = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      if (exactKeys.has(key) || prefixes.some(prefix => key?.startsWith(prefix))) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach(key => localStorage.removeItem(key));

    $('#agent-thread').replaceChildren();
    $('#welcome-panel')?.classList.remove('hidden');
    const input = $('#agent-input');
    if (input) { input.value = ''; input.style.height = ''; }
    const historyList = $('#history-list');
    if (historyList) {
      historyList.hidden = false;
      historyList.replaceChildren();
      const empty = document.createElement('p');
      empty.className = 'sidebar-empty';
      empty.textContent = 'No archived conversations yet.';
      historyList.append(empty);
    }
    const historyActions = $('#history-actions');
    if (historyActions) historyActions.hidden = false;
    const confirmPanel = $('#clear-history-confirmation');
    if (confirmPanel) confirmPanel.hidden = true;
    const dialog = $('#history-dialog');
    if (dialog?.open) dialog.close();
    if (typeof renderActivity === 'function') renderActivity();
    if (typeof setAgentMood === 'function') setAgentMood('idle', 'Ready');
    toast('All chat history, drafts, and saved task checkpoints cleared.');
    return true;
  } catch (error) {
    toast('Chat history could not be cleared completely: ' + (error.message || 'storage error'));
    return false;
  }
}
function initializeSessions() {
  const dialog = $('#history-dialog');
  $('#history-open').onclick = () => {
    if (chatWorkIsActive()) { toast('Finish or stop the current task first.'); return; }
    $('#history-actions').hidden = false;
    $('#clear-history-confirmation').hidden = true;
    const list = $('#history-list');
    list.hidden = false;
    list.replaceChildren();
    const archives = readArchives();
    if (!archives.length) { const empty = document.createElement('p'); empty.textContent = 'No archived conversations yet.'; list.append(empty); }
    archives.forEach(item => {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'history-item';
      button.textContent = item.title + ' · ' + (item.spaceName || 'Personal') + ' · ' + new Date(item.savedAt).toLocaleString();
      button.onclick = () => {
        if (!archiveCurrentConversation()) return;
        const previousSpaceId = activeSpaceId;
        if (typeof spaces !== 'undefined' && spaces.some(space => space.id === item.spaceId)) {
          activeSpaceId = item.spaceId;
          saveSpaces();
        } else if (item.spaceId) {
          activeSpaceId = 'personal';
          saveSpaces();
        }
        if (!loadConversation(item.messages)) {
          activeSpaceId = previousSpaceId;
          saveSpaces();
          return;
        }
        if (typeof restoreComposerDraft === 'function') restoreComposerDraft(item.draft || '');
        const remaining = readArchives().filter(entry => entry.id !== item.id);
        try { localStorage.setItem('fluffy-archives', JSON.stringify(remaining)); }
        catch { toast('Chat restored, but its archive entry could not be removed.'); }
        dialog.close();
      };
      list.append(button);
    });
    dialog.showModal();
  };
  $('#history-close').onclick = () => dialog.close();
  $('#new-conversation').onclick = () => startNewConversation();
  const historyActions = $('#history-actions');
  const clearConfirmation = $('#clear-history-confirmation');
  $('#clear-all-chats').onclick = () => {
    if (chatWorkIsActive()) {
      toast('Finish or stop the current task before clearing chat history.');
      return;
    }
    historyActions.hidden = true;
    $('#history-list').hidden = true;
    clearConfirmation.hidden = false;
    $('#clear-chats-cancel').focus();
  };
  $('#clear-chats-cancel').onclick = () => {
    clearConfirmation.hidden = true;
    historyActions.hidden = false;
    $('#history-list').hidden = false;
    $('#clear-all-chats').focus();
  };
  $('#clear-chats-confirm').onclick = () => {
    clearAllChatHistory();
  };
}
