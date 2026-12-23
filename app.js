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
function persistAgentThread() {
  const messages = $$('#agent-thread > [data-role]').slice(-40).map(node => ({ role: node.dataset.role, content: node.textContent.slice(0, 20000) }));
  try { localStorage.setItem('fluffy-conversation', JSON.stringify(messages)); } catch {}
}
function restoreThread() {
  let messages = [];
  try { messages = JSON.parse(localStorage.getItem('fluffy-conversation') || '[]'); } catch {}
  if (!Array.isArray(messages) || !messages.length) addMessage('assistant', 'Hi, I am Fluffy Scold. Tell me what you want done.');
  else messages.forEach(item => addMessage(item.role, String(item.content || '')));
}
async function sendTask(text) {
  const history = $$('#agent-thread > [data-role]').slice(-12).map(node => ({ role: node.dataset.role, content: node.textContent }));
  addMessage('user', text); const answer = addMessage('assistant', 'Thinking…');
  setAgentMood('thinking', 'Thinking…');
  try { answer.textContent = await window.fluffy.ask({ prompt: text, history }); speakAgentReply(answer.textContent); setAgentMood('happy', 'Reply ready'); }
  catch (error) { answer.textContent = error.message || 'The request could not be completed.'; setAgentMood('sad', 'Needs attention'); }
  persistAgentThread();
}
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
let settings;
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
    settings = await window.fluffy.getSettings(); speakReplies = settings.speakReplies === true;
    $('#provider').replaceChildren(...Object.keys(settings.providers).map(id => new Option(id, id)));
    $('#provider').value = settings.provider; $('#model').value = settings.model; $('#api-base').value = settings.apiBase;
    $('#api-key').value = ''; $('#personality').value = settings.personality; $('#speak-replies').checked = speakReplies;
    $('#settings-error').textContent = ''; populateProvider(); dialog.showModal();
  } catch (error) { toast(error.message); }
};
$('#provider').onchange = () => populateProvider(true);
$('#settings-close').onclick = () => dialog.close();
$('#settings-form').onsubmit = async event => {
  event.preventDefault(); const id = $('#provider').value;
  try {
    await window.fluffy.saveSettings({ provider: id, model: $('#model').value, apiBase: $('#api-base').value, apiMode: settings.providers[id].mode, apiKey: $('#api-key').value, personality: $('#personality').value, speakReplies: $('#speak-replies').checked });
    speakReplies = $('#speak-replies').checked; dialog.close(); toast('Settings saved.');
  } catch (error) { $('#settings-error').textContent = error.message; }
};
window.fluffy.onAssistantFocus(() => $('#agent-input').focus());
window.fluffy.onVoiceShortcut(() => { $('#agent-input').focus(); toggleLocalDictation($('#mic'), $('#agent-input')); });
restoreThread();
loadVoicePreferences();
