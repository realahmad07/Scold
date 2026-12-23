const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
let toastTimer;
function toast(message) {
  const element = $('#toast'); element.textContent = message; element.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => element.classList.remove('show'), 3000);
}
function setAgentMood(mood, label) { window.fluffy.setMascotState(mood, label); }
function addMessage(role, text) {
  if (role === 'user') $('#welcome-panel')?.classList.add('hidden');
  const node = document.createElement('div');
  node.className = role === 'user' ? 'user-message' : 'assistant-message';
  node.dataset.role = role; node.textContent = text;
  $('#agent-thread').append(node); $('#agent-thread').scrollTop = $('#agent-thread').scrollHeight;
  return node;
}
function messageText(node) {
  const copy = node.cloneNode(true);
  copy.querySelectorAll('[data-private], button, select, textarea').forEach(element => element.remove());
  return copy.textContent.trim();
}
function snapshotThread() {
  return $$('#agent-thread > [data-role]').slice(-40).map(node => ({
    role: node.dataset.role, content: messageText(node).slice(0, 20000), artifacts: node.fluffyArtifacts || []
  }));
}
function conversationStorageKey() {
  return 'fluffy-conversation:' + String(activeSpaceId || 'personal');
}
function persistAgentThread() {
  const messages = snapshotThread();
  try { localStorage.setItem(conversationStorageKey(), JSON.stringify(messages)); } catch {}
}
function restoreThread() {
  let messages = [];
  try {
    let stored = localStorage.getItem(conversationStorageKey());
    // Migrate the pre-Spaces conversation into the Personal Space once.
    if (stored === null && activeSpaceId === 'personal') {
      stored = localStorage.getItem('fluffy-conversation');
      if (stored !== null) localStorage.setItem(conversationStorageKey(), stored);
    }
    messages = JSON.parse(stored || '[]');
  } catch {}
  if (!Array.isArray(messages) || !messages.length) $('#welcome-panel')?.classList.remove('hidden');
  else {
    $('#welcome-panel')?.classList.add('hidden');
    messages.forEach(item => {
    const node = addMessage(item.role, String(item.content || ''));
    (item.artifacts || []).forEach(artifact => createArtifactCard(node, artifact));
    });
  }
}
const DEFAULT_SPACE = { id: 'personal', name: 'Personal', instructions: 'Use this Space for everyday tasks. Prefer clear, practical answers and ask before actions that have external consequences.' };
let spaces = [];
let activeSpaceId = 'personal';

function readSpaces() {
  try {
    const stored = JSON.parse(localStorage.getItem('fluffy-spaces') || '[]');
    return Array.isArray(stored) ? stored.filter(item =>
      item && typeof item.id === 'string' && typeof item.name === 'string'
    ).slice(0, 20) : [];
  } catch { return []; }
}
function activeSpace() {
  return spaces.find(item => item.id === activeSpaceId) || DEFAULT_SPACE;
}
function getActiveSpaceContext() {
  const space = activeSpace();
  const instructions = String(space.instructions || '').trim().slice(0, 4000);
  return 'Active Space: ' + space.name + (instructions ? '\nSpace instructions: ' + instructions : '');
}
function saveSpaces() {
  localStorage.setItem('fluffy-spaces', JSON.stringify(spaces.slice(0, 20)));
  localStorage.setItem('fluffy-active-space', activeSpaceId);
  renderSpaces();
}
function renderSpaces() {
  const select = $('#space-select');
  if (!select) return;
  select.replaceChildren(...spaces.map(space => new Option(space.name, space.id)));
  if (!spaces.some(space => space.id === activeSpaceId)) activeSpaceId = 'personal';
  select.value = activeSpaceId;
  const space = activeSpace();
  $('#space-description').textContent = String(space.description || (space.id === 'personal' ? 'A flexible space for everyday work.' : 'Your saved project context is active.')).slice(0, 110);
  $('#header-space-label').textContent = space.name;
  $('#space-manage').disabled = space.id === 'personal';
}
function initializeSpaces() {
  spaces = readSpaces();
  if (!spaces.some(space => space.id === 'personal')) spaces.unshift(DEFAULT_SPACE);
  activeSpaceId = localStorage.getItem('fluffy-active-space') || 'personal';
  if (!spaces.some(space => space.id === activeSpaceId)) activeSpaceId = 'personal';
  renderSpaces();
  $('#space-select').onchange = () => {
    if (activeAgentRun || activeScreenTask) {
      $('#space-select').value = activeSpaceId;
      toast('Stop the active task before switching Spaces.');
      return;
    }
    persistAgentThread();
    activeSpaceId = $('#space-select').value || 'personal';
    saveSpaces();
    $('#agent-thread').replaceChildren();
    restoreThread();
    restoreAgentTaskCheckpoint();
    restoreScreenTaskCheckpoint();
    toast('Switched to ' + activeSpace().name + '.');
  };
  const dialog = $('#space-dialog');
  function openSpaceEditor(space, create = false) {
    $('#space-dialog-title').textContent = create ? 'Create a Space' : 'Edit Space';
    $('#space-name').value = create ? '' : space.name;
    $('#space-instructions').value = create ? '' : String(space.instructions || '');
    $('#space-delete').hidden = create || space.id === 'personal';
    dialog.dataset.editingId = create ? '' : space.id;
    dialog.showModal();
    $('#space-name').focus();
  }
  $('#space-new').onclick = () => {
    if (spaces.length >= 20) return toast('You can keep up to 20 Spaces on this device.');
    openSpaceEditor(null, true);
  };
  $('#space-manage').onclick = () => openSpaceEditor(activeSpace(), false);
  $('#space-close').onclick = () => dialog.close();
  $('#space-form').onsubmit = event => {
    event.preventDefault();
    const name = $('#space-name').value.trim().slice(0, 48);
    if (!name) return;
    const instructions = $('#space-instructions').value.trim().slice(0, 4000);
    const editingId = dialog.dataset.editingId;
    if (editingId) {
      const target = spaces.find(item => item.id === editingId);
      if (target) { target.name = name; target.instructions = instructions; target.description = instructions.slice(0, 110); }
    } else {
      const id = 'space-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
      spaces.push({ id, name, instructions, description: instructions.slice(0, 110) });
      activeSpaceId = id;
    }
    saveSpaces();
    dialog.close();
    toast('Space saved on this device.');
  };
  $('#space-delete').onclick = () => {
    const id = dialog.dataset.editingId;
    if (!id || id === 'personal') return;
    spaces = spaces.filter(item => item.id !== id);
    try { localStorage.removeItem('fluffy-conversation:' + id); } catch {}
    activeSpaceId = 'personal';
    saveSpaces();
    $('#agent-thread').replaceChildren();
    restoreThread();
    dialog.close();
    toast('Space deleted from this device.');
  };
}

function readActivity() {
  try {
    const items = JSON.parse(localStorage.getItem('fluffy-activity') || '[]');
    return Array.isArray(items) ? items.slice(0, 12) : [];
  } catch { return []; }
}
function renderActivity() {
  const list = $('#activity-list');
  if (!list) return;
  const items = readActivity();
  list.replaceChildren();
  if (!items.length) {
    const empty = document.createElement('p');
    empty.className = 'sidebar-empty';
    empty.textContent = 'Your recent tasks will appear here.';
    list.append(empty);
    return;
  }
  for (const item of items) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'activity-item';
    const title = document.createElement('strong');
    title.textContent = item.text;
    const time = document.createElement('small');
    time.textContent = (item.space ? item.space + ' · ' : '') + new Date(item.time).toLocaleString();
    button.append(title, time);
    button.onclick = () => {
      $('#agent-input').value = 'Continue working on: ' + item.text;
      $('#agent-input').focus();
      $('#agent-input').dispatchEvent(new Event('input'));
    };
    list.append(button);
  }
}
function recordActivity(text) {
  const items = readActivity();
  items.unshift({ text: String(text || '').trim().slice(0, 160), space: activeSpace().name, time: Date.now() });
  try { localStorage.setItem('fluffy-activity', JSON.stringify(items.slice(0, 12))); } catch {}
  renderActivity();
}
function autoSizeComposer() {
  const input = $('#agent-input');
  if (!input) return;
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight, 140) + 'px';
}
function setSidebarOpen(open) {
  const isOpen = Boolean(open);
  const sidebar = $('#sidebar'), toggle = $('#sidebar-toggle');
  $('.agent').classList.toggle('sidebar-collapsed', !isOpen);
  sidebar.setAttribute('aria-hidden', String(!isOpen));
  sidebar.inert = !isOpen;
  toggle.setAttribute('aria-expanded', String(isOpen));
  toggle.setAttribute('aria-label', isOpen ? 'Close workspace menu' : 'Open workspace menu');
  toggle.title = isOpen ? 'Close workspace menu' : 'Open workspace menu';
}
function updateMaximizeControl(state) {
  const maximized = state?.maximized === true;
  const button = $('#expand');
  const icon = button.querySelector('svg');
  if (icon) {
    icon.innerHTML = maximized
      ? '<rect x="6.5" y="3.5" width="10" height="10" rx="1"/><path d="M13.5 6.5v-2a1 1 0 0 0-1-1h-9a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h2"/>'
      : '<rect x="4.5" y="4.5" width="11" height="11" rx="1"/>';
  }
  button.dataset.maximized = String(maximized);
  button.title = maximized ? 'Restore window' : 'Maximize window';
  button.setAttribute('aria-label', maximized ? 'Restore window' : 'Maximize window');
  button.setAttribute('aria-pressed', String(maximized));
  $('.agent').classList.toggle('is-maximized', maximized);
}

function initializeWindowControls() {
  setSidebarOpen(!$('.agent').classList.contains('sidebar-collapsed'));

  $('#sidebar-toggle').addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    setSidebarOpen($('.agent').classList.contains('sidebar-collapsed'));
  });

  $('#expand').addEventListener('click', async event => {
    event.preventDefault();
    event.stopPropagation();
    try {
      updateMaximizeControl(await window.fluffy.toggleMaximize());
    } catch (error) {
      toast(error.message || 'The window could not be maximized.');
    }
  });

  const bindWindowAction = (selector, action, fallbackMessage) => {
    $(selector).addEventListener('click', async event => {
      event.preventDefault();
      event.stopPropagation();
      try { await action(); }
      catch (error) { toast(error.message || fallbackMessage); }
    });
  };
  bindWindowAction('#window-minimize', () => window.fluffy.minimizeAgent(), 'The window could not be minimized.');
  bindWindowAction('#window-hide', () => window.fluffy.hideAgent(), 'The window could not be closed.');

  window.fluffy.onWindowState(updateMaximizeControl);
  window.fluffy.getWindowState().then(updateMaximizeControl).catch(() => {});
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !$('.agent').classList.contains('sidebar-collapsed')) {
      setSidebarOpen(false);
    }
  });
}

function initializeChatChrome() {
  $('#new-chat').onclick = () => {
    if (activeAgentRun || activeScreenTask) { toast('Finish or stop the current task first.'); return; }
    $('#history-open').click();
    $('#new-conversation').click();
  };
  $('#agent-input').addEventListener('input', autoSizeComposer);
  window.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      $('#new-chat').click();
    }
  });
  $('#agent-input').addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      $('#agent-form').requestSubmit();
    }
  });
  $('.suggestion-card').forEach(button => button.addEventListener('click', () => {
    $('#agent-input').value = button.dataset.prompt || '';
    autoSizeComposer();
    $('#agent-input').focus();
  }));
}

// Bind frameless window controls before the rest of startup initialization.
initializeWindowControls();

async function sendTask(text) {
  if (activeAgentRun || activeScreenTask) { toast('Finish or stop the current task first.'); return; }
  const history = $$('#agent-thread > [data-role]').slice(-12).map(node => ({
    role: node.dataset.role,
    content: messageText(node) + (node.fluffyArtifacts?.length ? '\nArtifacts: ' + JSON.stringify(node.fluffyArtifacts) : '')
  }));
  recordActivity(text);
  addMessage('user', text); const answer = addMessage('assistant', 'Thinking…');
  setAgentMood('thinking', 'Thinking…');
  try {
    const mode = $('#task-mode').value;
    if ($('#task-method').value === 'screen') await analyzeScreenTask(text, $('#agent-thread'), answer, mode);
    else await runAgentTask(text, history, answer, mode, await takeOfficeContext(isLocalOfficeCommand(text)));
  }
  catch (error) { answer.textContent = error.message || 'The request could not be completed.'; setAgentMood('sad', 'Needs attention'); }
  persistAgentThread();
}
async function refreshWindows() {
  const select = $('#screen-window-select'), previous = select.value;
  try {
    const targets = await window.fluffy.listDesktopTargets();
    const options = [new Option('Choose a display or app…', '')];
    if (targets.displays?.length) {
      const group = document.createElement('optgroup'); group.label = 'Displays';
      targets.displays.forEach(item => group.append(new Option(item.name, 'screen:' + item.displayId)));
      options.push(group);
    }
    if (targets.windows?.length) {
      const group = document.createElement('optgroup'); group.label = 'App windows';
      targets.windows.forEach(item => group.append(new Option(item.name, item.id)));
      options.push(group);
    }
    select.replaceChildren(...options);
    if ([...select.options].some(item => item.value === previous)) select.value = previous;
    if (!targets.displays?.length && !targets.windows?.length) toast('No displays or app windows were found.');
  } catch (error) { toast(error.message); }
}
$('#task-method').onchange = () => {
  const screen = $('#task-method').value === 'screen';
  $('#screen-panel').hidden = !screen;
  if (screen) refreshWindows(); else stopScreenTaskOnNavigation();
};
$('#refresh-screen').onclick = refreshWindows;
$('#agent-form').addEventListener('submit', event => {
  event.preventDefault(); const input = $('#agent-input'), text = input.value.trim();
  if (!text) return; stopActiveDictation(); input.value = ''; sendTask(text);
});
$('#mic').onclick = event => toggleLocalDictation(event.currentTarget, $('#agent-input'));
$('#read-reply').onclick = readLastAgentReply;
// The frameless chat controls are wired in initializeChatChrome().
const dialog = $('#settings-dialog');
let settings, pendingCompanionImage;
function populateProvider(changed = false) {
  const id = $('#provider').value, preset = settings.providers[id];
  if (!preset) return;
  if (changed) { $('#model').value = preset.model; $('#api-base').value = preset.base; $('#api-key').value = ''; }
  $('#api-key').disabled = id === 'local';
  $('#api-base').readOnly = ['anthropic', 'gemini'].includes(id);
  $('#key-status').textContent = id === 'local' ? 'Local provider · no API key required' : settings.configuredProviders.includes(id) ? 'A key is saved for this provider.' : 'No key saved for this provider.';
}
$('#settings-open').onclick = async () => {
  try {
    const [savedSettings, appearance] = await Promise.all([
      window.fluffy.getSettings(), window.fluffy.getCompanionAppearance()
    ]);
    settings = savedSettings; speakReplies = settings.speakReplies === true;
    pendingCompanionImage = undefined;
    $('#companion-preview').src = appearance.image || 'assets/fluffy-cloud.gif';
    $('#companion-size').value = appearance.size;
    $('#companion-motion').checked = appearance.motion;
    $('#companion-label').checked = appearance.label;
    $('#provider').replaceChildren(...Object.keys(settings.providers).map(id => new Option(id, id)));
    $('#provider').value = settings.provider; $('#model').value = settings.model; $('#api-base').value = settings.apiBase;
    $('#api-key').value = ''; $('#personality').value = settings.personality; $('#speak-replies').checked = speakReplies;
    $('#settings-error').textContent = ''; populateProvider(); dialog.showModal();
  } catch (error) { toast(error.message); }
};
$('#companion-image-pick').onclick = async () => {
  try {
    const image = await window.fluffy.pickCompanionImage();
    if (!image) return;
    await new Promise((resolve, reject) => {
      const preview = new Image();
      preview.onload = resolve;
      preview.onerror = () => reject(new Error('The selected image could not be displayed.'));
      preview.src = image;
    });
    pendingCompanionImage = image; $('#companion-preview').src = image;
  } catch (error) { $('#settings-error').textContent = error.message; }
};
$('#companion-image-default').onclick = () => {
  pendingCompanionImage = null; $('#companion-preview').src = 'assets/fluffy-cloud.gif';
  $('#settings-error').textContent = '';
};
$('#provider').onchange = () => populateProvider(true);
$('#settings-close').onclick = () => dialog.close();
$('#settings-form').onsubmit = async event => {
  event.preventDefault(); const id = $('#provider').value;
  try {
    await window.fluffy.saveSettings({
      provider: id, model: $('#model').value, apiBase: $('#api-base').value, apiMode: settings.providers[id].mode,
      apiKey: $('#api-key').value, personality: $('#personality').value, speakReplies: $('#speak-replies').checked,
      companionAppearance: { size: $('#companion-size').value, motion: $('#companion-motion').checked, label: $('#companion-label').checked },
      companionImage: pendingCompanionImage
    });
    speakReplies = $('#speak-replies').checked; dialog.close(); toast('Settings saved.');
  } catch (error) { $('#settings-error').textContent = error.message; }
};
window.fluffy.onAssistantFocus(() => $('#agent-input').focus());
window.fluffy.onVoiceShortcut(() => { $('#agent-input').focus(); toggleLocalDictation($('#mic'), $('#agent-input')); });
window.fluffy.onStopShortcut(() => {
  stopAgentRun();
  stopScreenTaskOnNavigation();
  setAgentMood('idle', 'Stopped');
  toast('Stop requested.');
});
loadVoicePreferences();
initializeSessions();
initializeOfficePicker();
initializeSpaces();
restoreThread();
renderActivity();
initializeChatChrome();
restoreAgentTaskCheckpoint();
restoreScreenTaskCheckpoint();
