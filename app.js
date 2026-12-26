const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
let toastTimer;
let threadPersistenceTimer = null;
let storageWarningShown = false;
let lastPersistedThread = null;
let isSubmittingTask = false;
let submissionCancelled = false;
let submittingPrompt = '';
function toast(message) {
  const element = $('#toast'); element.textContent = message; element.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => element.classList.remove('show'), 3000);
}
function setAgentMood(mood, label) {
  const status = $('#workspace-status');
  if (status) {
    const names = { idle: 'Ready', happy: 'Ready', thinking: 'Thinking', planning: 'Planning',
      waiting: 'Waiting', working: 'Working', analyzing: 'Analyzing', reading: 'Reading',
      researching: 'Researching', writing: 'Writing', listening: 'Listening', paused: 'Paused', sad: 'Needs attention' };
    const name = names[mood] || 'Working';
    if (status.querySelector('b').textContent !== name) status.querySelector('b').textContent = name;
    status.title = label || name;
    status.dataset.mood = mood;
  }
  window.fluffy.setMascotState(mood, label);
}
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
function composerDraftKey() {
  return 'fluffy-draft:' + String(activeSpaceId || 'personal');
}
function saveComposerDraft(value) {
  try {
    const draft = String(value || '');
    if (draft) localStorage.setItem(composerDraftKey(), draft);
    else localStorage.removeItem(composerDraftKey());
    return true;
  } catch (error) {
    if (!storageWarningShown) {
      toast('Scold could not save your draft locally. Check storage space and permissions.');
      storageWarningShown = true;
    }
    return false;
  }
}
function restoreComposerDraft(value) {
  const input = $('#agent-input');
  if (!input) return;
  let draft = '';
  try {
    draft = arguments.length ? String(value || '') : (localStorage.getItem(composerDraftKey()) || '');
    if (arguments.length) saveComposerDraft(draft);
  } catch { draft = ''; }
  input.value = draft;
  autoSizeComposer();
}
function readComposerDraft() {
  try { return localStorage.getItem(composerDraftKey()) || ''; }
  catch { return ''; }
}
function persistAgentThread() {
  const messages = snapshotThread();
  try {
    const spaceId = String(activeSpaceId || 'personal');
    const fingerprint = spaceId + '\n' + JSON.stringify(messages);
    if (fingerprint !== lastPersistedThread) {
      if (messages.length) chatStorage('setConversation', spaceId, messages);
      else chatStorage('deleteConversation', spaceId);
      lastPersistedThread = fingerprint;
    }
    storageWarningShown = false;
    return true;
  } catch (error) {
    if (!storageWarningShown) {
      toast('Scold could not save this conversation locally. Your current messages may not survive a restart.');
      storageWarningShown = true;
    }
    return false;
  }
}
function scheduleThreadPersistence() {
  if (threadPersistenceTimer) clearTimeout(threadPersistenceTimer);
  threadPersistenceTimer = setTimeout(() => {
    threadPersistenceTimer = null;
    persistAgentThread();
  }, 250);
}
function initializeThreadPersistence() {
  const thread = $('#agent-thread');
  if (!thread || typeof MutationObserver === 'undefined') return;
  const observer = new MutationObserver(scheduleThreadPersistence);
  observer.observe(thread, { childList: true, subtree: true, characterData: true });
  window.addEventListener('beforeunload', () => {
    if (threadPersistenceTimer) clearTimeout(threadPersistenceTimer);
    threadPersistenceTimer = null;
    persistAgentThread();
  });
}
function restoreThread() {
  let messages = [];
  try {
    messages = chatStorage('getConversation', String(activeSpaceId || 'personal')) || [];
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
    restoreComposerDraft();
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
      persistAgentThread();
      const id = 'space-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
      spaces.push({ id, name, instructions, description: instructions.slice(0, 110) });
      activeSpaceId = id;
    }
    saveSpaces();
    if (!editingId) {
      $('#agent-thread').replaceChildren();
      restoreThread();
      restoreComposerDraft();
    }
    dialog.close();
    toast('Space saved on this device.');
  };
  $('#space-delete').onclick = () => {
    const id = dialog.dataset.editingId;
    if (!id || id === 'personal') return;
    try { chatStorage('deleteConversation', id); } catch (error) { return toast(error.message); }
    spaces = spaces.filter(item => item.id !== id);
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
function initializeWindowControls() {
  const agent = $('.agent');
  const sidebar = $('#sidebar');
  const toggle = $('#sidebar-toggle');
  const wideWorkspace = window.matchMedia('(min-width: 851px)');
  setSidebarOpen(wideWorkspace.matches);
  wideWorkspace.addEventListener('change', event => setSidebarOpen(event.matches));

  toggle.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    setSidebarOpen(agent.classList.contains('sidebar-collapsed'));
  });

  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !agent.classList.contains('sidebar-collapsed')) {
      setSidebarOpen(false);
      toggle.focus();
    }
  });
}
function initializeChatChrome() {
  const startChat = () => startNewConversation();
  $('#new-chat').onclick = startChat;
  const input = $('#agent-input');
  restoreComposerDraft();
  input.addEventListener('input', () => {
    autoSizeComposer();
    saveComposerDraft(input.value);
  });
  window.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      startNewConversation();
    }
  });
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      $('#agent-form').requestSubmit();
    }
  });
  $$('.suggestion-card').forEach(button => button.addEventListener('click', () => {
    input.value = button.dataset.prompt || '';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.focus();
  }));
}

// Bind frameless window controls before the rest of startup initialization.
initializeWindowControls();

// Simple requests run in one step without waiting for a model. If one cannot
// run here, the planner takes over as usual.
let lastInstantCommand = null;
function matchInstantCommand(text) {
  const command = globalThis.ScoldLocalCommands?.parseInstantCommand?.(text, { previous: lastInstantCommand });
  const chosenWindow = !!document.querySelector('#screen-window-select')?.value;
  const mode = $('#task-mode')?.value;
  // With an app window selected, "scroll down" means that window, not the browser.
  if (!command || command.type !== 'reply' && (mode !== 'act' || command.type === 'browser' && chosenWindow)) { lastInstantCommand = null; return null; }
  return command;
}
async function runInstantCommand(text, command) {
  isSubmittingTask = true; submissionCancelled = false;
  let result = '';
  try {
    if (command.type === 'reply') result = command.text;
    else if (command.type === 'open') {
      const opened = await window.fluffy.openApp(command.name);
      result = opened?.launchRequested || opened?.opened ? 'Opened ' + opened.opened + '.' : '';
    } else {
      const outcome = await runBrowserAction({ ...command.payload, reuseOnly: command.payload.type !== 'navigate' });
      result = outcome?.changed === false && command.payload.type === 'scroll' ? 'The page cannot scroll further.'
        : outcome?.blocked || command.payload.type === 'media' && command.payload.action === 'play' && !outcome?.verified ? '' : command.label;
    }
  } catch { result = ''; }
  finally { isSubmittingTask = false; }
  lastInstantCommand = result && command.repeatable ? command : null;
  if (!result) return submissionCancelled;
  addMessage('user', text);
  addMessage('assistant', result);
  recordActivity(text); persistAgentThread();
  speakAgentReply(result); setAgentMood('happy', 'Done');
  if (typeof drainVoiceDirection === 'function') drainVoiceDirection();
  return true;
}
async function sendTask(text, voicePlan = null, resumeCheckpoint = null) {
  text = String(text || '').trim();
  const instant = !resumeCheckpoint && !isSubmittingTask && !activeAgentRun && !activeScreenTask &&
    typeof matchInstantCommand === 'function' && matchInstantCommand(text);
  if (instant && await runInstantCommand(text, instant)) return true;
  const localCommand = globalThis.ScoldLocalCommands?.parseLocalCommand(text);
  if (localCommand && !isSubmittingTask && !activeAgentRun && !activeScreenTask) {
    addMessage('user', text);
    const answer = addMessage('assistant', 'Running locally…');
    try {
      const result = localCommand.type === 'clipboard' ? await window.fluffy.readClipboard()
        : localCommand.type === 'open' ? 'Opened ' + (await window.fluffy.openApp(localCommand.name)).opened + '.'
          : localCommand.text;
      answer.textContent = result || 'The local command completed.';
      setAgentMood('happy', 'Local command complete');
    } catch (error) { answer.textContent = error.message || 'The local command failed.'; setAgentMood('sad', 'Needs attention'); }
    persistAgentThread();
    return true;
  }
  if (isSubmittingTask || activeAgentRun || activeScreenTask) {
    toast('Finish or stop the current task first.');
    return false;
  }
  isSubmittingTask = true;
  submissionCancelled = false;
  submittingPrompt = text;
  let answer = null;
  try {
    const history = $$('#agent-thread > [data-role]').slice(-12).map(node => ({
      role: node.dataset.role,
      content: messageText(node) + (node.fluffyArtifacts?.length ? '\nArtifacts: ' + JSON.stringify(node.fluffyArtifacts) : '')
    }));
    recordActivity(text);
    addMessage('user', text);
    answer = addMessage('assistant', 'Thinking…');
    persistAgentThread();
    setAgentMood('thinking', 'Understanding your request');

    const mode = resumeCheckpoint?.mode || $('#task-mode').value;
    const officeContext = resumeCheckpoint ? null : await takeOfficeContext(isLocalOfficeCommand(text));
    if (submissionCancelled) {
      answer.textContent = 'Task stopped before planning.';
      setAgentMood('paused', 'Task stopped');
      return false;
    }
    await runAgentTask(text, history, answer, mode, officeContext, resumeCheckpoint, voicePlan);
  } catch (error) {
    if (answer) answer.textContent = error.message || 'The request could not be completed.';
    try { setAgentMood('sad', 'Needs attention'); } catch {}
  } finally {
    isSubmittingTask = false;
    submittingPrompt = '';
    persistAgentThread();
    if (typeof drainVoiceDirection === 'function') drainVoiceDirection();
  }
  return true;
}

async function startDesktopRoute(text, answer, mode, decisionSummary = '', options = {}) {
  const method = $('#task-method'), panel = $('#screen-panel'), select = $('#screen-window-select');
  let chosenTarget = options.resumeTask ? '' : selectedDesktopTargetByUser;
  selectedDesktopTargetByUser = '';
  // "Click Save", then "click Close": keep using the window chosen moments ago.
  const recent = !options.resumeTask && Date.now() - recentDesktopTarget.at < 120000 && globalThis.ScoldDirect?.parseDirect(text) ? recentDesktopTarget.id : '';
  desktopScope = null;
  updateScopeButtons();
  method.value = 'screen'; panel.hidden = false;
  await refreshWindows();
  if (isSubmittingTask && submissionCancelled) {
    answer.textContent = 'Task stopped before desktop control started.'; return;
  }
  const targetApp = String(options.targetApp || '').trim().slice(0,100);
  if (options.mcpTaskId) void window.fluffy.updateMcpTask({ taskId: options.mcpTaskId,
    status: 'waiting_for_approval', result: 'Waiting for you to choose an app window or display in Scold.' }).catch(() => {});
  const choices = [...select.options].map(option => ({ id: option.value, name: option.textContent }));
  chosenTarget ||= recent;
  const validChosenTarget = chosenTarget && choices.some(choice => choice.id === chosenTarget);
  select.value = validChosenTarget ? chosenTarget
    : globalThis.ScoldWindowTargets?.suggestWindow(choices, targetApp) || '';
  if (mode === 'act' && !validChosenTarget) select.value = '';
  answer.replaceChildren();
  const note = document.createElement('p');
  note.textContent = (decisionSummary ? decisionSummary + ' ' : '') +
    (targetApp ? 'Select the window for ' + targetApp + (mode === 'act' ? ' to start automatically.' : ' and start the desktop task.') :
      'Choose the display or app window Scold should control.');
  const refresh = document.createElement('button'); refresh.type = 'button'; refresh.className = 'secondary-button';
  refresh.textContent = 'Refresh desktop targets';
  refresh.onclick = async () => { refresh.disabled = true; await refreshWindows(); refresh.disabled = false; };
  const start = document.createElement('button'); start.type = 'button'; start.className = 'primary-button';
  start.textContent = 'Start desktop task';
  let contextChoice = null;
  start.onclick = async () => {
    if (!select.value) { toast('Choose a display or app window first.'); select.focus(); return; }
    select.onchange = null;
    start.disabled = true;
    recentDesktopTarget = { id: select.value, at: Date.now() };
    if (options.resumeTask) {
      if (contextChoice && !contextChoice.checked) {
        options.resumeTask.handoffContext = '';
        options.resumeTask.progress = (options.resumeTask.progress || []).filter(x => !String(x).startsWith('Prior tool result:'));
      }
      await resumeScreenOnTarget(options.resumeTask, select.value);
    } else {
      const observations = contextChoice && !contextChoice.checked ? [] : options.observations || [];
      await analyzeScreenTask(text, $('#agent-thread'), answer, mode, observations,
        contextChoice?.checked ? carriedContext : '', options.mcpTaskId || '');
    }
  };
  answer.append(note, refresh);
  const carriedContext = String(options.resumeTask?.handoffContext || (options.observations || []).join('\n')).slice(-6000);
  if (carriedContext) {
    const details = document.createElement('details'), title = document.createElement('summary');
    const content = document.createElement('pre'), label = document.createElement('label');
    title.textContent = 'Context carried from previous windows';
    content.textContent = carriedContext;
    contextChoice = document.createElement('input'); contextChoice.type = 'checkbox'; contextChoice.checked = true;
    label.append(contextChoice, document.createTextNode(' Include this context with the next window task'));
    details.append(title, content, label); answer.append(details);
  }
  if (targetApp && mode !== 'plan' && !select.value) {
    const open = document.createElement('button'); open.type = 'button'; open.className = 'secondary-button';
    open.textContent = 'Open ' + targetApp;
    open.onclick = async () => {
      open.disabled = true;
      try {
        await window.fluffy.openApp(targetApp);
        for (let i=0;i<4;i++) {
          await new Promise(resolve => setTimeout(resolve, 750)); await refreshWindows();
          const items = [...select.options].map(option => ({id:option.value,name:option.textContent}));
          const suggested = globalThis.ScoldWindowTargets?.suggestWindow(items,targetApp);
          if (suggested) { if (mode !== 'act') select.value = suggested; break; }
        }
      } catch (error) { note.textContent = error.message || 'The application could not be opened.'; }
      finally { open.disabled = false; }
    };
    answer.append(open);
  }
  if (options.resumeTask) {
    const stop = document.createElement('button'); stop.type = 'button'; stop.textContent = 'Stop task';
    stop.onclick = () => { options.resumeTask.stopped = true; finishScreenTask(options.resumeTask, 'Task stopped at the window handoff.'); };
    answer.append(stop);
  }
  if (mode === 'act') {
    select.onchange = () => { if (select.value) void start.onclick(); };
    if (validChosenTarget && select.value) queueMicrotask(() => { void start.onclick(); });
  } else answer.append(start);
  select.focus();
}
let desktopScope = null;
let desktopRefreshSequence = 0;
let selectedDesktopTargetByUser = '';
let recentDesktopTarget = { id: '', at: 0 };
$('#screen-window-select').addEventListener('change', event => { selectedDesktopTargetByUser = event.target.value; });
function updateScopeButtons() {
  $('#scope-window').setAttribute('aria-pressed', String(desktopScope === 'window'));
  $('#scope-display').setAttribute('aria-pressed', String(desktopScope === 'display'));
}
function chooseDesktopScope(scope) {
  selectedDesktopTargetByUser = '';
  desktopScope = scope;
  updateScopeButtons();
  $('#task-method').value = 'screen';
  $('#screen-panel').hidden = false;
  void refreshWindows();
}
$('#scope-window').onclick = () => chooseDesktopScope('window');
$('#scope-display').onclick = () => chooseDesktopScope('display');
$('#screen-panel-close').onclick = () => {
  if (activeScreenTask) { toast('Stop the desktop task before closing these controls.'); return; }
  $('#task-method').value = 'tools';
  $('#task-method').dispatchEvent(new Event('change'));
};
async function refreshWindows() {
  const sequence = ++desktopRefreshSequence;
  const select = $('#screen-window-select'), previous = select.value;
  const status = $('#screen-target-status');
  try {
    const targets = await window.fluffy.listDesktopTargets();
    if (sequence !== desktopRefreshSequence) return;
    const prompt = desktopScope === 'window' ? 'Choose an open app window…'
      : desktopScope === 'display' ? 'Choose an entire display…' : 'Choose an entire display (full screen) or one app window…';
    const options = [new Option(prompt, '')];
    if (desktopScope !== 'window' && targets.displays?.length) {
      const group = document.createElement('optgroup'); group.label = 'Full screen · entire display';
      targets.displays.forEach(item => group.append(new Option(item.name, 'screen:' + item.displayId)));
      options.push(group);
    }
    if (desktopScope !== 'display' && targets.windows?.length) {
      const group = document.createElement('optgroup'); group.label = 'App window · one app';
      targets.windows.forEach(item => group.append(new Option(item.name, item.id)));
      options.push(group);
    }
    select.replaceChildren(...options);
    if ([...select.options].some(item => item.value === previous)) select.value = previous;

    const displayCount = targets.displays?.length || 0;
    const windowCount = targets.windows?.length || 0;
    const unmappedCount = targets.unmappedDisplays || 0;
    if (status) {
      if (desktopScope === 'window') {
        status.textContent = windowCount ? 'Choose the app window Scold may view and control.' : 'No app windows found. Open an app and refresh.';
      } else if (desktopScope === 'display') {
        status.textContent = displayCount ? 'Choose the display Scold may view and control across apps.' : 'No display could be safely matched. Refresh or choose a window.';
      } else if (displayCount) {
        status.textContent = 'Full-screen control is available for ' + displayCount +
          ' display' + (displayCount === 1 ? '' : 's') + '. Choose an entire display to work across apps.' +
          (unmappedCount ? ' ' + unmappedCount + ' additional screen source(s) could not be matched safely.' : '');
      } else if (unmappedCount) {
        status.textContent = 'Windows returned screen sources, but Scold could not safely match them to a monitor. Refresh the list or choose an app window; Scold will not guess which monitor to control.';
      } else if (windowCount) {
        status.textContent = 'No full-screen display was matched. App-window control is available for the open apps listed above.';
      } else {
        status.textContent = 'No displays or app windows were found. Check Windows display availability, then refresh.';
      }
    }
    if (!displayCount && !windowCount && !unmappedCount) toast('No displays or app windows were found.');
  } catch (error) {
    if (sequence !== desktopRefreshSequence) return;
    if (status) status.textContent = error.message || 'Desktop targets could not be refreshed.';
    toast(error.message);
  }
}
$('#task-method').onchange = () => {
  selectedDesktopTargetByUser = '';
  desktopScope = null;
  updateScopeButtons();
  const screen = $('#task-method').value === 'screen';
  $('#screen-panel').hidden = !screen;
  if (screen) refreshWindows(); else stopScreenTaskOnNavigation();
};
$('#refresh-screen').onclick = refreshWindows;
$('#agent-form').addEventListener('submit', event => {
  event.preventDefault();
  const input = $('#agent-input');
  const text = input.value.trim();
  if (!text) return;
  if (isSubmittingTask || activeAgentRun || activeScreenTask) {
    if (typeof routeVoiceDirection === 'function' && voiceConversationActive() && routeVoiceDirection(text)) {
      input.value = ''; saveComposerDraft(''); return;
    }
    toast('Finish or stop the current task first. Your draft has been kept.');
    return;
  }
  stopActiveDictation();
  void sendTask(text);
  input.value = '';
  input.style.height = '';
  saveComposerDraft('');
});
$('#mic').onclick = () => activeLocalDictation ? finishLocalDictation() : withSpeechChoice(toggleVoiceConversation);
$('#agent-input').addEventListener('input', () => window.fluffy.warmModel?.());
try { $('#voice-wake').checked = localStorage.getItem('scold-voice-wake') === 'on'; } catch {}
$('#voice-wake').onchange = event => { try { localStorage.setItem('scold-voice-wake', event.target.checked ? 'on' : 'off'); } catch {} };
$('#voice-dictation').onclick = () => withSpeechChoice(() => toggleLocalDictation($('#mic'), $('#agent-input')));
$('#voice-conversation').onclick = () => withSpeechChoice(toggleVoiceConversation);
$('#read-reply').onclick = readLastAgentReply;
// The frameless chat controls are wired in initializeChatChrome().
const dialog = $('#settings-dialog');
let settings, pendingCompanionImage;
let keyEditingProvider = '';
const keySaves = new Map();
function flushProviderKey() {
  const provider = keyEditingProvider, input = $('#api-key'), key = input.value.trim();
  if (!provider || provider === 'local' || !key) return Promise.resolve();
  const existing = keySaves.get(provider);
  if (existing?.key === key) return existing.promise;
  const promise = window.fluffy.saveProviderKey(provider, key).then(() => {
    if (settings && !settings.configuredProviders.includes(provider)) settings.configuredProviders.push(provider);
    if (keyEditingProvider === provider && input.value.trim() === key) {
      $('#key-status').textContent = 'API key saved on this PC. Save settings to activate provider or model changes.';
    }
  }).catch(error => {
    $('#settings-error').textContent = 'Could not save API key: ' + error.message;
    throw error;
  }).finally(() => {
    if (keySaves.get(provider)?.promise === promise) keySaves.delete(provider);
  });
  keySaves.set(provider, { key, promise });
  return promise;
}
function saveKeyInBackground() {
  flushProviderKey().catch(error => toast('Could not save API key: ' + error.message));
}
const REQUIRED_PROVIDER_PRESETS = {
  groq: {
    base: 'https://api.groq.com/openai/v1',
    mode: 'chat-completions',
    model: 'qwen/qwen3.8-27b'
  }
};
function ensureProviderRegistry(savedSettings) {
  const registry = savedSettings?.providers && typeof savedSettings.providers === 'object'
    ? { ...savedSettings.providers }
    : {};
  for (const [id, preset] of Object.entries(REQUIRED_PROVIDER_PRESETS)) {
    if (!registry[id]) registry[id] = { ...preset };
  }
  savedSettings.providers = registry;
  return registry;
}
const providerLabels = {
  openai: 'OpenAI',
  anthropic: 'Anthropic',
  gemini: 'Google Gemini',
  groq: 'Groq',
  compatible: 'OpenAI-compatible',
  local: 'Local model'
};
const providerHelp = {
  openai: 'Connect to the OpenAI API. Add your project API key to enable model requests.',
  anthropic: 'Connect to Anthropic Claude. Your key is saved separately from other providers.',
  gemini: 'Connect to Google Gemini. Your key is saved separately from other providers.',
  groq: 'Groq uses its OpenAI-compatible Chat Completions API. Default model: qwen/qwen3.8-27b. Paste your Groq key beginning with gsk_.',
  compatible: 'Use an OpenAI-compatible provider such as OpenRouter. Set the endpoint and model supported by that service.',
  local: 'Connect to a local OpenAI-compatible server. No API key is required.'
};
function describeSwitching() {
  const ready = (settings.configuredProviders || []).filter(id => ['gemini', 'groq', 'openai', 'anthropic'].includes(id)).map(id => providerLabels[id]);
  $('#auto-switch-note').textContent = 'When a model is busy or out of quota, Scold uses another one from your saved keys. ' +
    (ready.length ? 'Ready: ' + ready.join(', ') + '. ' : '') + 'To add one, choose it under Provider and paste its key. ' +
    'Your requests, screenshots and voice may then go to any of these services, and paid ones may bill you.';
}
function populateProvider(changed = false) {
  describeSwitching();
  const id = $('#provider').value, preset = settings.providers[id];
  keyEditingProvider = id;
  $('#fast-model').value = settings.roleModels?.[id]?.fast || '';
  $('#deep-model').value = settings.roleModels?.[id]?.deep || '';
  $('#vision-model').value = settings.roleModels?.[id]?.vision || '';
  if (!preset) return;
  $('#groq-keys-link').hidden = id !== 'groq';
  const keyInput = $('#api-key');
  if (changed) {
    $('#model').value = preset.model;
    $('#api-base').value = preset.base;
    keyInput.value = '';
    keyInput.type = 'password';
    $('#api-key-toggle').textContent = 'Show';
    $('#api-key-toggle').setAttribute('aria-pressed', 'false');
  }
  keyInput.disabled = id === 'local';
  $('#api-key-toggle').disabled = id === 'local';
  keyInput.placeholder = id === 'groq' ? 'gsk_…' : id === 'local' ? 'Not required for a local model' : 'Paste your provider API key';
  $('#api-base').readOnly = ['anthropic', 'gemini'].includes(id);
  $('#key-status').textContent = id === 'local'
    ? 'Local provider · no API key required'
    : settings.configuredProviders.includes(id)
      ? 'A key is saved for ' + (providerLabels[id] || id) + '. Leave blank to keep it.'
      : 'No key saved for ' + (providerLabels[id] || id) + '.';
  $('#provider-help').textContent = providerHelp[id] || 'Configure the model endpoint and API credentials for this provider.';
}
$('#groq-keys-link').addEventListener('click', event => {
  event.preventDefault();
  window.fluffy.openUrl('https://console.groq.com/keys').catch(error => toast(error.message || 'Could not open Groq Console.'));
});
$('#settings-open').onclick = async () => {
  try {
    const [savedSettings, appearance] = await Promise.all([
      window.fluffy.getSettings(), window.fluffy.getCompanionAppearance()
    ]);
    settings = savedSettings || {};
    ensureProviderRegistry(settings);
    settings.configuredProviders = Array.isArray(settings.configuredProviders) ? settings.configuredProviders : [];
    speakReplies = settings.speakReplies === true;
    pendingCompanionImage = undefined;
    $('#companion-preview').src = appearance.image || 'assets/fluffy-cloud.gif';
    $('#companion-size').value = appearance.size;
    $('#companion-motion').checked = appearance.motion;
    $('#companion-label').checked = appearance.label;
    $('#provider').replaceChildren(...Object.keys(settings.providers).map(id => new Option(providerLabels[id] || id, id)));
    $('#fallback-provider').replaceChildren(new Option('No fallback', ''),
      ...Object.keys(settings.providers).filter(id => id !== 'local').map(id => new Option(providerLabels[id] || id, id)));
    $('#provider').value = settings.provider; $('#model').value = settings.model; $('#api-base').value = settings.apiBase;
    $('#fallback-provider').value = settings.fallbackProvider || '';
    $('#auto-switch').checked = settings.autoSwitch === true;
    $('#api-key').value = ''; $('#api-key').type = 'password'; $('#api-key-toggle').textContent = 'Show'; $('#api-key-toggle').setAttribute('aria-pressed', 'false'); $('#personality').value = settings.personality; $('#speak-replies').checked = speakReplies;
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
$('#provider').onchange = () => {
  saveKeyInBackground();
  populateProvider(true);
};
$('#api-key').addEventListener('input', event => {
  if ($('#api-key').value.trim()) {
    $('#key-status').textContent = 'API key will be saved on this PC.';
    if (event.inputType === 'insertFromPaste') saveKeyInBackground();
  }
});
$('#api-key').addEventListener('blur', saveKeyInBackground);
$('#api-key-toggle').onclick = () => {
  const input = $('#api-key'), reveal = input.type === 'password';
  input.type = reveal ? 'text' : 'password';
  $('#api-key-toggle').textContent = reveal ? 'Hide' : 'Show';
  $('#api-key-toggle').setAttribute('aria-pressed', String(reveal));
  $('#api-key-toggle').setAttribute('aria-label', reveal ? 'Hide API key' : 'Show API key');
  input.focus();
};
$('#settings-history-open').onclick = async () => {
  try { await flushProviderKey(); } catch { return; }
  dialog.close();
  $('#history-open').click();
};
$('#settings-close').onclick = () => {
  dialog.close();
  saveKeyInBackground();
};
dialog.addEventListener('cancel', event => {
  event.preventDefault();
  flushProviderKey().then(() => dialog.close()).catch(() => {});
});
$('#settings-form').onsubmit = async event => {
  event.preventDefault();
  const id = $('#provider').value;
  const saveButton = event.currentTarget.querySelector('button[type="submit"]');
  saveButton.disabled = true;
  saveButton.textContent = 'Saving…';
  $('#settings-error').textContent = '';
  try {
    await flushProviderKey();
    $('#api-key').value = '';
    await window.fluffy.saveSettings({
      provider: id, autoSwitch: $('#auto-switch').checked, fallbackProvider: $('#fallback-provider').value,
      model: $('#model').value.trim(), apiBase: $('#api-base').value, apiMode: settings.providers[id].mode,
    fastModel: $('#fast-model').value, visionModel: $('#vision-model').value, deepModel: $('#deep-model').value,
      apiKey: $('#api-key').value, personality: $('#personality').value, speakReplies: $('#speak-replies').checked,
      companionAppearance: { size: $('#companion-size').value, motion: $('#companion-motion').checked, label: $('#companion-label').checked },
      companionImage: pendingCompanionImage
    });
    speakReplies = $('#speak-replies').checked;
    dialog.close();
    toast('Settings saved.');
  } catch (error) {
    $('#settings-error').textContent = error.message;
  } finally {
    saveButton.disabled = false;
    saveButton.textContent = 'Save settings';
  }
};
window.fluffy.onAssistantFocus(() => $('#agent-input').focus());
window.fluffy.onUpdateStatus?.(update => {
  $('#update-status').textContent = update.text || 'Update status changed.';
  $('#update-download').hidden = !update.available;
  $('#update-install').hidden = !update.downloaded;
});
$('#update-check').onclick = async () => {
  $('#update-check').disabled = true;
  try { const result = await window.fluffy.checkForUpdate(); $('#update-status').textContent = result.text; }
  catch (error) { $('#update-status').textContent = error.message; }
  finally { $('#update-check').disabled = false; }
};
$('#update-download').onclick = async () => {
  try { await window.fluffy.downloadUpdate(); $('#update-status').textContent = 'Update download started.'; }
  catch (error) { $('#update-status').textContent = error.message; }
};
$('#update-install').onclick = () => window.fluffy.installUpdate();
window.fluffy.onVoiceShortcut(() => { $('#agent-input').focus(); toggleLocalDictation($('#mic'), $('#agent-input')); });
function stopEverything() {
  if (isSubmittingTask && !activeAgentRun && !activeScreenTask) submissionCancelled = true;
  stopAgentRun();
  stopScreenTaskOnNavigation();
  if (typeof cancelStreamingAgentReply === 'function') cancelStreamingAgentReply();
  setAgentMood('idle', 'Stopped');
  toast('Stop requested.');
}
window.fluffy.onStopShortcut(stopEverything);
// Escape twice also works inside Scold's own window on every platform.
let lastEscapeAt = 0;
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || event.repeat) return;
  const now = Date.now(), busy = isSubmittingTask || activeAgentRun || activeScreenTask || speechPlaying();
  if (busy && now - lastEscapeAt <= 1000) { lastEscapeAt = 0; stopEverything(); } else lastEscapeAt = now;
}, true);
// Windows watches for Escape twice in other apps only while something is running.
let guardActive = false;
setInterval(() => {
  const active = !!(isSubmittingTask || activeAgentRun || activeScreenTask);
  if (active !== guardActive) { guardActive = active; window.fluffy.setTaskActive?.(active); }
}, 300);
function initializeTaskMode() {
  const mode = $('#task-mode');
  if (!mode) return;
  try {
    const saved = localStorage.getItem('fluffy-task-mode');
    if (['act', 'ask', 'plan'].includes(saved)) mode.value = saved;
  } catch {}
  mode.addEventListener('change', () => {
    try { localStorage.setItem('fluffy-task-mode', mode.value); } catch {}
  });
}
loadVoicePreferences();
initializeTaskMode();
initializeChatStorage();
initializeSessions();
initializeOfficePicker();
initializeSpaces();
initializeThreadPersistence();
restoreThread();
renderActivity();
initializeChatChrome();
restoreAgentTaskCheckpoint();
restoreScreenTaskCheckpoint();
