const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
let toastTimer, expanded = false;
function toast(message) {
  const element = $('#toast'); element.textContent = message; element.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => element.classList.remove('show'), 3000);
}
function setAgentMood(mood, label) { window.fluffy.setMascotState(mood, label); }
function addMessage(role, text) {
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
function persistAgentThread() {
  const messages = snapshotThread();
  try { localStorage.setItem('fluffy-conversation', JSON.stringify(messages)); } catch {}
}
function restoreThread() {
  let messages = [];
  try { messages = JSON.parse(localStorage.getItem('fluffy-conversation') || '[]'); } catch {}
  if (!Array.isArray(messages) || !messages.length) addMessage('assistant', 'Hi, I am Fluffy Scold. Tell me what you want done.');
  else messages.forEach(item => {
    const node = addMessage(item.role, String(item.content || ''));
    (item.artifacts || []).forEach(artifact => createArtifactCard(node, artifact));
  });
}
async function sendTask(text) {
  if (activeAgentRun || activeScreenTask) { toast('Finish or stop the current task first.'); return; }
  const history = $$('#agent-thread > [data-role]').slice(-12).map(node => ({
    role: node.dataset.role,
    content: messageText(node) + (node.fluffyArtifacts?.length ? '\nArtifacts: ' + JSON.stringify(node.fluffyArtifacts) : '')
  }));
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
    const windows = await window.fluffy.listDesktopWindows();
    select.replaceChildren(new Option('Choose a window…', ''), ...windows.map(item => new Option(item.name, item.id)));
    if (windows.some(item => item.id === previous)) select.value = previous;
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
$('#expand').onclick = async () => {
  expanded = !expanded; $('#expand').textContent = expanded ? 'Compact' : 'Expand';
  try { await window.fluffy.setExpanded(expanded); } catch (error) { toast(error.message); }
};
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
restoreThread();
loadVoicePreferences();
initializeSessions();
initializeOfficePicker();
