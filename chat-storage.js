// Renderer bridge for the main-process SQLite chat store.
let chatStorageReady = false;
function chatStorage(action, ...args) {
  if (!chatStorageReady) throw new Error('SQLite chat storage is unavailable.');
  return window.fluffy.chatStore(action, ...args);
}
function legacyChatKeys() {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key === 'fluffy-conversation' || key === 'fluffy-archives' || key?.startsWith('fluffy-conversation:')) keys.push(key);
  }
  return keys;
}
function initializeChatStorage() {
  try {
    const keys = legacyChatKeys();
    if (!window.fluffy.chatStore('legacyImported')) {
      const conversations = [];
      for (const key of keys.filter(key => key.startsWith('fluffy-conversation:'))) {
        conversations.push({ spaceId: key.slice('fluffy-conversation:'.length), messages: JSON.parse(localStorage.getItem(key)) });
      }
      if (!conversations.some(item => item.spaceId === 'personal') && keys.includes('fluffy-conversation')) {
        conversations.push({ spaceId: 'personal', messages: JSON.parse(localStorage.getItem('fluffy-conversation')) });
      }
      const archives = keys.includes('fluffy-archives') ? JSON.parse(localStorage.getItem('fluffy-archives')) : [];
      window.fluffy.chatStore('importLegacy', { conversations, archives });
    }
    // Remove legacy copies only after SQLite commits successfully.
    keys.forEach(key => localStorage.removeItem(key));
    window.fluffy.chatStore('markLegacyCleaned');
    chatStorageReady = true;
  } catch (error) {
    chatStorageReady = false;
    toast('Chat storage could not be opened. Existing local chat data was kept. ' + (error.message || ''));
  }
}
