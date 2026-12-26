let activeAgentRun = null;
const resumedAgentTaskIds = new Set();
globalThis.window?.fluffy?.onAgentProgress?.(event => {
  if (event.kind === 'step_ready') { if (activeAgentRun?.taskId === event.taskId) startEarlyStep(activeAgentRun, event); return; }
  if (activeAgentRun?.taskId === event.taskId && activeAgentRun.progressNode && !activeAgentRun.stopped) {
    activeAgentRun.progressNode.textContent = event.text;
    if (event.kind === 'reply_delta' && typeof streamAgentReply === 'function')
      streamAgentReply(event.taskId, event.text);
  }
});
function runBrowserAction(payload) {
  const background = payload.background ?? (document.querySelector?.('#background-browser')?.checked === true);
  return window.fluffy.browserAction({ ...payload, background, sessionId: activeAgentRun?.taskId || 'default' });
}
const browserActionTypes = {
  browser_search: 'search', browser_navigate: 'navigate', browser_read_page: 'read',
  browser_click: 'click', browser_type: 'type', browser_press_key: 'key',
  browser_media: 'media', browser_youtube_play: 'youtube_play', browser_tabs: 'tabs', browser_scroll: 'scroll'
};
// Reading steps start as soon as the model has written them. The full plan is
// still validated before anything else runs.
function startEarlyStep(run, { index, step }) {
  if (!run.acceptEarly || run.stopped || run.mode !== 'act' || index !== run.early.length) return;
  const prior = run.early.at(-1)?.promise || Promise.resolve();
  const promise = prior.then(() => {
    if (run.stopped) throw new Error('Task stopped.');
    run.firstActionMs ??= Date.now() - run.startedAt;
    if (run.progressNode) run.progressNode.textContent = describeAgentStep(step) + '…';
    if (step.tool === 'find_apps') return window.fluffy.findApps(step.args.query, step.args.refresh === true);
    if (step.tool === 'read_folder_file') return window.fluffy.readFolderFile(step.args.name);
    if (step.tool === 'connector_read') {
      const details = { ...step.args }; delete details.name;
      return window.fluffy.connectors('run', step.args.name, 'read', details, run.taskId, run.mode);
    }
    return runBrowserAction({ type: browserActionTypes[step.tool], ...step.args });
  });
  promise.catch(() => {});
  run.early.push({ key: JSON.stringify(step), step, promise });
}
// Reuse early results only when the finished plan opens with the same steps.
async function reconcileEarlySteps(run, plan, observations) {
  run.acceptEarly = false;
  if (!run.early.length) return;
  if (run.early.every((item, index) => plan.steps[index] && item.key === JSON.stringify(plan.steps[index]))) return;
  await Promise.allSettled(run.early.map(item => item.promise));
  observations.push('NOTE: These reading steps already ran while the plan was being revised, so the browser may show a different page: ' +
    run.early.map(item => describeAgentStep(item.step)).join('; ') + '.');
  run.early = [];
}
function takeEarly(run, step, start) {
  if (run.early?.[0]?.key !== JSON.stringify(step)) return start();
  return run.early.shift().promise;
}
// "Act and report" still stops before sending, deleting or paying.
async function irreversibleKind(run, control, goal) {
  const risk = globalThis.ScoldActionRisk;
  if (!risk || run.mode !== 'act') return null;
  const kind = control.key ? risk.classifyKey({ ...control, goal }) : risk.classifyControl({ ...control, goal });
  if (kind || control.key || !risk.goalRisk(goal) || !(control.submit || control.button) || !window.fluffy.assessRisk) return kind;
  // The name alone does not settle it, so ask the decision model.
  if (/^(?:search|find|filter|next|previous|back|menu|close|cancel|log ?in|sign ?in|add to (?:cart|basket|bag)|compose|new|more|\+|x|×)\b/i.test(control.label || '')) return null;
  const answer = await window.fluffy.assessRisk({ goal, label: control.label }).catch(() => 'unknown');
  return ['send', 'delete', 'pay'].includes(answer) ? answer : answer === 'unknown' && control.submit ? risk.goalRisk(goal) : null;
}
async function approveIrreversible(container, run, kind, label) {
  if (!kind) return true;
  let preferences = {};
  try { preferences = (await window.fluffy.agentState('list')).preferences || {}; } catch {}
  if (!globalThis.ScoldActionRisk.mustAsk(kind, preferences)) return true;
  const question = 'This may ' + globalThis.ScoldActionRisk.describeRisk(kind) + ': ' + label + '.';
  const note = document.createElement('p'); note.textContent = question; container.append(note);
  if (typeof speakAgentReply === 'function' && typeof voiceConversationActive === 'function' && voiceConversationActive())
    speakAgentReply(question + (kind === 'pay' ? ' Use the button in Scold to approve it.' : ' Shall I?'), true);
  const approved = await chooseRunAction(container, 'Approve: ' + label, run, { always: true, voice: kind !== 'pay' });
  note.remove();
  return approved;
}
// A declined step never ran, so it must not be recorded as uncertain.
function declineStep(run) { run.ledger.pop(); run.currentStep = ''; run.stopped = true; }
const MAX_TASK_ROUNDS = 24;
function parseAgentPlan(raw) {
  const plan = JSON.parse(String(raw || '').trim().replace(/^\x60{3}(?:json)?\s*/i, '').replace(/\s*\x60{3}$/, ''));
  const allowed = ['research_sources', 'parallel_analyze', 'create_artifact', 'pick_file', 'pick_folder', 'read_folder_file', 'write_folder_file', 'create_folder_artifact', 'read_clipboard', 'write_clipboard', 'pick_office_document', 'read_office_document', 'edit_office_document', 'save_office_document', 'open_app', 'open_url', 'open_meeting', 'browser_search', 'browser_navigate', 'browser_read_page', 'browser_click', 'browser_type', 'browser_press_key', 'browser_media', 'browser_youtube_play', 'browser_tabs', 'browser_start'];
  allowed.push('parallel_work', 'connector_read', 'connector_write', 'plugin_run', 'find_apps', 'pick_open_file', 'open_folder_file', 'browser_scroll');
  if (!Array.isArray(plan.steps) || plan.steps.length > 5 || plan.steps.some(step => !allowed.includes(step.tool) || !step.args || typeof step.args !== 'object')) {
    throw new Error('The model returned an unusable plan. Try again.');
  }
  const route = plan.route || (plan.steps.length ? 'tools' : 'chat');
  if (!['chat', 'tools', 'desktop'].includes(route) ||
      ((route === 'chat' || route === 'desktop') && plan.steps.length)) {
    throw new Error('The model returned an inconsistent task decision. Try again.');
  }
  plan.route = route;
  return plan;
}
function describeAgentStep(step) {
  const a = step.args;
  return ({
    pick_open_file: 'Choose a file to open', open_folder_file: 'Open ' + (a.name || 'selected file'),
    find_apps: 'Find installed applications' + (a.query ? ' matching ' + a.query : ''),
    plugin_run: 'Run integration ' + (a.name || ''),
    create_artifact: 'Create ' + (a.kind || 'document') + ': ' + (a.title || 'Untitled'),
    pick_file: 'Choose a file to read', pick_folder: 'Choose a folder to list',
    read_folder_file: 'Read ' + (a.name || 'selected file'), open_app: 'Open ' + (a.name || 'application'),
    write_folder_file: 'Write ' + (a.name || 'text file'),
    create_folder_artifact: 'Create file ' + (a.name || 'artifact'),
    read_clipboard: 'Read clipboard text', write_clipboard: 'Copy text to clipboard',
    pick_office_document: 'Choose an open Office file', read_office_document: 'Read the selected Office file',
    edit_office_document: 'Edit the selected Office file', save_office_document: 'Save the selected Office file',
    open_url: 'Open ' + (a.url || 'web page'),
    open_meeting: 'Open the ' + (a.provider || 'next') + ' meeting link',
    browser_search: 'Search ' + (a.site || 'the web') + ' for ' + (a.query || ''),
    browser_navigate: 'Navigate browser to ' + (a.url || 'web page'),
    browser_read_page: 'Read the current browser page',
    browser_click: 'Click browser control ' + (a.text || ('link ' + (a.index ?? ''))),
    browser_type: 'Type into ' + (a.label ? 'browser field ' + a.label : 'the current browser field'),
    browser_scroll: 'Scroll the browser page ' + (a.direction || 'down'),
    browser_press_key: 'Press browser key ' + (a.key || ''),
    browser_media: 'Media: ' + (a.action || 'control'),
    browser_youtube_play: 'Find and play ' + (a.query || 'YouTube media'),
    browser_tabs: 'Browser tabs: ' + (a.action || 'list'),
    browser_start: 'Start managed ' + (a.browser || 'Chrome') + ' browser'
  })[step.tool];
}

function summarizeBrowserResult(tool, value) {
  const result = value && typeof value === 'object' ? value : {};
  const page = result.page && typeof result.page === 'object' ? result.page : {};
  const excerpt = String(page.text || result.text || '').replace(/\s+/g, ' ').trim().slice(0, 220);
  if (tool === 'browser_youtube_play') {
    if (!result.found) {
      const candidates = (Array.isArray(result.candidates) ? result.candidates : []).filter(item => item && typeof item === 'object' && !Array.isArray(item)).slice(0, 3)
        .map(item => (item.title || 'Untitled') + (item.channel ? ' — ' + item.channel : ''));
      return candidates.length
        ? 'No confident YouTube match was selected. Possible results: ' + candidates.join(' | ')
        : 'No confident YouTube match was found. Try a more specific song or artist name.';
    }
    const playback = result.playback || {};
    return 'Opened "' + (result.title || 'the selected video') + '"' +
      (result.channel ? ' by ' + result.channel : '') +
      (playback.verified ? '. Playback started and was verified.' : '. The video opened, but playback could not be verified.');
  }
  if (tool === 'browser_search') {
    return 'Searched ' + (result.site || 'the web') + ' for "' + (result.search || '') +
      '". Page: ' + (page.title || 'search results') + (page.url ? ' (' + page.url + ')' : '') +
      (excerpt ? '. Preview: ' + excerpt : '.');
  }
  if (tool === 'browser_navigate' || tool === 'browser_read_page') {
    return (page.title || 'Read browser page') + (page.url ? ' — ' + page.url : '') +
      (excerpt ? '. Preview: ' + excerpt : '.');
  }
  if (tool === 'browser_click') {
    return 'Clicked "' + (result.clicked || 'the selected control') + '"' +
      (result.changed === false ? ', but the page did not visibly change' : result.url ? ' and opened ' + result.url : '') + '.' +
      (Array.isArray(result.dialogs) ? result.dialogs.map(item => ' The page showed "' + String(item.message).slice(0, 160) + '" (' + item.response + ').').join('') : '');
  }
  if (tool === 'browser_scroll') return result.changed === false ? 'The page cannot scroll further.' : 'Scrolled the page.';
  if (tool === 'browser_media') {
    const state = result.state || {};
    if (result.action === 'play') return result.verified ? 'Media playback started and was verified.' : 'The browser media player did not confirm playback.';
    if (result.action === 'pause') return state.paused === false ? 'The media is still playing.' : 'Media paused.';
    return 'Media action: ' + (result.action || 'completed') + '.';
  }
  if (tool === 'browser_type' && result.selected != null) return 'Selected ' + result.selected + (result.field ? ' in ' + result.field : '') + '.';
  if (tool === 'browser_type' && result.verified === false) return 'Typed into ' + (result.field || 'the field') + ', but the field did not show the full text.';
  if (tool === 'browser_type') return 'Entered ' + (result.typedCharacters || 0) + ' characters into the focused browser field.';
  if (tool === 'browser_press_key') return 'Pressed ' + (result.pressed || 'the requested key') + (result.changed === false ? ', but the page did not visibly change.' : '.');
  if (tool === 'browser_tabs') {
    const tabs = Array.isArray(result) ? result : [];
    return tabs.length ? 'Browser has ' + tabs.length + ' tab(s): ' + tabs.slice(0, 4).map(tab => tab.title || tab.url || 'Untitled').join(' | ') : 'No browser tabs were returned.';
  }
  if (tool === 'browser_start') return 'Started the managed ' + (result.browser || 'browser') + ' session.';
  return 'Browser action completed.';
}

function completedPageHeading(prompt, steps, index, page) {
  if (!/\bread\s+(?:the\s+)?(?:page(?:'s)?\s+)?heading\b/i.test(prompt) ||
      /\b(?:headings|second|third|fourth|first|summari[sz]e|compare|translate)\b|\b(?:and|then|to)\s+(?:save|send|export|upload|email|write|create|verify|check|print|download|publish|share)\b/i.test(prompt) ||
      index !== steps.length - 1 || !steps.every(step => ['browser_navigate', 'browser_read_page'].includes(step.tool)) ||
      !Array.isArray(page?.headings) || !page.headings.length || typeof page.headings[0] !== 'string' || !page.headings[0].trim() || !page.url) return '';
  return 'Page heading: ' + page.headings[0].slice(0, 300) + ' (' + String(page.url).slice(0, 500) + ').';
}

function chooseRunAction(container, label, run, { always = false, voice = false } = {}) {
  if (run.stopped) return Promise.resolve(false);
  if (run.mode === 'act' && !always) return Promise.resolve(true);
  run.transitionPhase?.('waiting_for_approval', 'Waiting for approval: ' + label);
  const actions = document.createElement('div'); actions.className = 'artifact-controls'; actions.dataset.private = 'true';
  const go = document.createElement('button'), stop = document.createElement('button');
  go.type = stop.type = 'button'; go.className = 'primary'; go.textContent = label; stop.textContent = 'Stop';
  actions.append(go, stop); container.append(actions);
  return new Promise(resolve => {
    const finish = value => {
      actions.remove();
      if (run.resolveChoice === finish) run.resolveChoice = null;
      run.voiceApproval = null;
      if (value && !run.stopped) run.transitionPhase?.('executing', 'Approval received: ' + label);
      resolve(value && !run.stopped);
    };
    run.resolveChoice = finish;
    // A clear spoken yes or no also answers. Payments need the button.
    run.voiceApproval = always ? { allowed: voice, answer: value => value ? finish(true) : stop.onclick() } : null;
    go.onclick = () => finish(true);
    stop.onclick = () => {
      if (activeAgentRun === run) stopAgentRun();
      else { run.stopped = true; finish(false); }
    };
  });
}

function chooseSuggestedSkill(container, suggestion, run) {
  if (run.mode === 'act') return Promise.resolve(false);
  const panel = document.createElement('div'), note = document.createElement('p');
  panel.className = 'observation-preview'; panel.dataset.private = 'true';
  note.textContent = 'A saved workflow may match this request. It runs only its saved steps.'; panel.append(note);
  const use = document.createElement('button'), normal = document.createElement('button');
  use.type = normal.type = 'button'; use.textContent = 'Use ' + suggestion.name; normal.textContent = 'Continue with request';
  panel.append(use, normal); container.append(panel);
  run.transitionPhase?.('waiting_for_approval', 'Choose a saved workflow');
  return new Promise(resolve => {
    const finish = value => {
      panel.remove(); if (run.resolveChoice === finish) run.resolveChoice = null;
      if (!run.stopped) run.transitionPhase?.('planning', 'Workflow choice received');
      resolve(value && !run.stopped);
    };
    run.resolveChoice = finish;
    use.onclick = () => finish(true); normal.onclick = () => finish(false);
  });
}
function taskCheckpointKey(spaceId = 'personal') {
  return 'fluffy-task-checkpoint:' + String(spaceId || 'personal');
}
function saveAgentTaskCheckpoint(run, state, currentStep = '') {
  if (!run?.persistable) return null;
  const checkpoint = {
    version: 1, taskId: run.taskId, prompt: String(run.prompt || '').slice(0, 16000),
    history: (run.history || []).slice(-12).map(item => ({
      role: item.role === 'assistant' ? 'assistant' : 'user',
      content: String(item.content || '').slice(0, 8000)
    })),
    observations: (run.observations || []).slice(-10).map(item => String(item).slice(0, 6000)),
    ledger: (run.ledger || []).slice(-40), startedAt: run.startedAt, firstActionMs: run.firstActionMs ?? null,
    workspaceContext: String(run.workspaceContext || '').slice(0, 6000),
    spaceId: String(run.spaceId || 'personal'), round: Number(run.round || 0),
    state, currentStep: String(currentStep || '').slice(0, 240),
    mode: run.mode || 'ask', updatedAt: Date.now()
  };
  try {
    localStorage.setItem(taskCheckpointKey(run.spaceId), JSON.stringify(checkpoint));
    window.fluffy.agentState?.('save', 'jobs', { ...checkpoint, id: run.taskId }).catch(() => {});
    return checkpoint;
  } catch { return null; }
}
function clearAgentTaskCheckpoint(spaceId = 'personal') {
  if (activeAgentRun?.spaceId === spaceId && !activeAgentRun.persistable) {
    activeAgentRun.outcome = activeAgentRun.mode === 'plan' ? 'planned' : 'completed'; return;
  }
  try {
    const key = taskCheckpointKey(spaceId), saved = JSON.parse(localStorage.getItem(key) || 'null');
    if (saved?.taskId) window.fluffy.agentState?.('save', 'jobs', { ...saved, id: saved.taskId, state: 'completed', currentStep: '' }).catch(() => {});
    localStorage.removeItem(key);
    if (activeAgentRun?.spaceId === spaceId) activeAgentRun.outcome = activeAgentRun.mode === 'plan' ? 'planned' : 'completed';
  } catch {}
}
function addResumeTaskControl(container, checkpoint, label = 'Continue task') {
  if (!container || !checkpoint) return;
  const controls = document.createElement('div');
  controls.className = 'artifact-controls task-resume-controls';
  controls.dataset.private = 'true';
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'primary'; button.textContent = label;
  button.onclick = () => {
    button.disabled = true;
    const mode = document.querySelector('#task-mode')?.value || checkpoint.mode || 'ask';
    runAgentTask(checkpoint.prompt, checkpoint.history || [], container, mode, null, checkpoint);
  };
  controls.append(button);
  container.append(controls);
}
async function restoreAgentTaskCheckpoint() {
  const spaceId = activeSpaceId || 'personal';
  let checkpoint;
  try {
    checkpoint = JSON.parse(localStorage.getItem(taskCheckpointKey(spaceId)) || 'null');
    if (!checkpoint) {
      const state = await window.fluffy.agentState('list');
      const job = state.jobs.find(item => item.kind !== 'desktop' && item.spaceId === spaceId &&
        ['planning','ready','executing','paused','failed'].includes(item.state));
      if (job) checkpoint = { ...job, version: 1, taskId: job.id };
    }
  } catch { return; }
  if (spaceId !== (activeSpaceId || 'personal') || activeAgentRun) return;
  if (!checkpoint || checkpoint.version !== 1 || !checkpoint.prompt || Date.now() - Number(checkpoint.updatedAt || 0) > 30 * 86400000) {
    if (checkpoint) clearAgentTaskCheckpoint(activeSpaceId || 'personal');
    return;
  }
  if ($('#agent-thread')?.querySelector('[data-task-resume-id="' + CSS.escape(checkpoint.taskId || '') + '"]')) return;
  const card = document.createElement('div');
  card.dataset.taskResumeId = checkpoint.taskId || '';
  card.className = 'assistant-message task-resume-card';
  card.dataset.role = 'assistant'; card.dataset.private = 'true';
  const uncertain = checkpoint.state === 'executing' || !!checkpoint.currentStep;
  card.textContent = uncertain
    ? 'A task was interrupted while a step may have been running. Check the last action before continuing: ' + (checkpoint.currentStep || 'unknown step') + '.'
    : 'A saved task is ready to continue: ' + checkpoint.prompt.slice(0, 180);
  $('#agent-thread').append(card);
  const safe = checkpoint.mode === 'act' && ['planning','ready'].includes(checkpoint.state) &&
    !uncertain && checkpoint.ledger?.length && checkpoint.ledger.every(entry => entry.status === 'completed' &&
      globalThis.ScoldDecisionPolicy?.isReadOnly({ tool: entry.tool }));
  if (safe && !resumedAgentTaskIds.has(checkpoint.taskId)) {
    resumedAgentTaskIds.add(checkpoint.taskId);
    card.textContent = 'Resuming a saved task from its last completed read: ' + checkpoint.prompt.slice(0, 180);
    void runAgentTask(checkpoint.prompt, checkpoint.history || [], card, checkpoint.mode, null, checkpoint);
  } else addResumeTaskControl(card, checkpoint, uncertain ? 'Review and continue' : 'Continue saved task');
  $('#welcome-panel')?.classList.add('hidden');
}
function setMoodForTool(tool) {
  if (/browser_search|browser_navigate|browser_click|browser_tabs|browser_youtube_play|browser_start/.test(tool))
    setAgentMood('researching', 'Researching');
  else if (/read|pick_file|pick_folder/.test(tool))
    setAgentMood('reading', 'Reading selected content');
  else if (/write|edit|save|create_artifact|append_slide/.test(tool))
    setAgentMood('writing', 'Creating your work');
  else setAgentMood('working', 'Working on a step');
}
function stopAgentRun() {
  if (!activeAgentRun) return;
  const run = activeAgentRun;
  if (typeof cancelStreamingAgentReply === 'function') cancelStreamingAgentReply(run.taskId);
  else window.speechSynthesis?.cancel();
  if (run.transitionPhase && !['completed', 'failed', 'paused', 'interrupted'].includes(run.stateMachine?.state))
    run.transitionPhase('interrupted', 'Stop or redirect received');
  run.stopped = true;
  if (run.transitionPhase && !['completed', 'failed', 'paused'].includes(run.stateMachine?.state))
    run.transitionPhase('paused', 'Cancelling pending work');
  try { window.fluffy.cancelAgentTask?.(run.taskId); run.voicePlan?.cancel?.(); } catch {}
  run.workerController?.abort();
  for (const id of run.workerIds || []) window.fluffy.cancelAgentTask(id);
  const checkpoint = saveAgentTaskCheckpoint(run, 'paused', run.currentStep || '');
  run.resolveChoice?.(false);
  return checkpoint;
}
async function reviewObservation(answer, value, provider, run) {
  if (run.stopped) return false;
  if (run.mode === 'act') return true;
  const panel = document.createElement('div'); panel.className = 'observation-preview'; panel.dataset.private = 'true';
  const label = document.createElement('p'); label.textContent = 'Review the selected content before sending it to ' + provider + '.';
  const details = document.createElement('pre'); details.textContent = value.slice(0, 24000);
  panel.append(label, details); answer.append(panel);
  const approved = await chooseRunAction(panel, 'Send content and continue', run);
  panel.remove(); return approved;
}
async function runFolderWrite(stage, step, mode, run) {
  const input = step.tool === 'write_folder_file'
    ? { type: 'text', name: step.args.name, content: step.args.content }
    : { type: 'artifact', name: step.args.name, artifact: step.args.artifact };
  const prepared = await window.fluffy.prepareFolderWrite(input);
  const panel = document.createElement('div'); panel.className = 'observation-preview'; panel.dataset.private = 'true';
  const label = document.createElement('p');
  label.textContent = (prepared.replacing ? 'Replace ' : 'Create ') + prepared.name + ' in ' + prepared.folder;
  panel.append(label);
  if (prepared.replacing) {
    const details = document.createElement('details'), heading = document.createElement('summary'), before = document.createElement('pre');
    heading.textContent = 'Current content'; before.textContent = prepared.before; details.append(heading, before); panel.append(details);
  }
  const heading = document.createElement('p'), preview = document.createElement('pre');
  heading.textContent = 'Proposed content'; preview.textContent = prepared.preview; panel.append(heading, preview); stage.append(panel);
  try {
    if (run.stopped) return null;
    if ((mode === 'ask' || prepared.replacing) && !await chooseRunAction(panel, prepared.replacing ? 'Replace file' : 'Create file', run)) return null;
    if (run.stopped) return null;
    const result = await window.fluffy.commitFolderWrite(prepared.id);
    return (result.replaced ? 'Replaced ' : 'Created ') + result.name + '.' +
      (result.verified ? ' Verified ' + result.bytes + ' bytes by reading the saved file.' : ' Saved file could not be verified.');
  } finally {
    window.fluffy.discardFolderWrite(prepared.id); panel.remove();
  }
}
async function runClipboardWrite(stage, text, mode, run) {
  const panel = document.createElement('div'); panel.className = 'observation-preview'; panel.dataset.private = 'true';
  const label = document.createElement('p'), preview = document.createElement('pre');
  label.textContent = 'Text to copy to the Windows clipboard'; preview.textContent = String(text || '');
  panel.append(label, preview); stage.append(panel);
  try {
    if (run.stopped) return null;
    if (mode === 'ask' && !await chooseRunAction(panel, 'Copy text', run)) return null;
    if (run.stopped) return null;
    const result = await window.fluffy.writeClipboard(text);
    return 'Copied ' + result.characters + ' characters to the clipboard.';
  } finally { panel.remove(); }
}
async function runRecordedWorkflow(workflow, supplied, answer, mode, run, skill = null) {
  if (mode === 'plan') {
    const note = document.createElement('p');
    note.textContent = 'Workflow planned. No browser actions were run.';
    answer.append(note); return;
  }
  const steps = ScoldWorkflow.validateWorkflow(workflow);
  const fields = ScoldWorkflow.parameters(steps);
  const resolved = ScoldSkillInputs.resolveInputs(fields, skill?.inputs, supplied);
  const values = { ...resolved.values };
  const missing = resolved.missing;
  if (mode === 'plan') {
    answer.append(document.createTextNode(' Recorded workflow: ' + steps.map(s => s.type).join(' → ') + '. Nothing was run.'));
    return;
  }
  if (missing.length) {
    const form = document.createElement('form'); form.className = 'observation-preview'; form.dataset.private = 'true';
    const inputs = missing.map(field => {
      const label = document.createElement('label'), input = ScoldSkillInputs.inputControl(field);
      label.textContent = field.label + ' (' + field.name + ')';
      label.append(input); form.append(label); return { name: field.name, input };
    });
    const error = document.createElement('p'); error.setAttribute('role', 'alert'); form.append(error);
    const submit = document.createElement('button'); submit.type = 'submit'; submit.textContent = 'Run workflow'; form.append(submit); answer.append(form);
    const ready = await new Promise(resolve => {
      run.resolveChoice = resolve;
      form.onsubmit = event => {
        event.preventDefault();
        try {
          const entered = Object.fromEntries(inputs.map(({ name, input }) => [name, input.value]));
          Object.assign(values, ScoldSkillInputs.resolveInputs(fields, skill?.inputs, { ...values, ...entered }).values); resolve(true);
        } catch (failure) { error.textContent = failure.message; }
      };
    });
    run.resolveChoice = null; form.remove();
    if (!ready || run.stopped) return;
  }
  for (const step of steps) if (step.type !== 'type' || values[step.parameter]) ScoldWorkflow.resolveStep(step, values);
  let completedAll = true;
  for (const step of steps) {
    if (run.stopped) break;
    if (step.type === 'type' && !values[step.parameter]) continue;
    const action = ScoldWorkflow.resolveStep(step, values);
    const label = step.type === 'navigate' ? 'Open ' + step.url : step.type === 'click' ? 'Click ' + step.text : 'Fill ' + step.label;
    const row = document.createElement('p'); row.textContent = label; answer.append(row);
    if (mode === 'ask' && !await chooseRunAction(row, 'Run step', run)) { completedAll = false; break; }
    if (run.stopped) break;
    if (step.type === 'click') {
      const target = await runBrowserAction({ ...action, type: 'inspect_click' });
      if (target.requiresApproval && !await chooseRunAction(row, 'Approve ' + target.label, run)) { completedAll = false; break; }
      if (!await approveIrreversible(row, run, await irreversibleKind(run, target, run.prompt), target.label)) { completedAll = false; break; }
      if (run.stopped) break;
      await runBrowserAction({ ...action, expectedLabel: target.label, expectedHref: target.href || '', allowSensitive: target.requiresApproval });
    } else await runBrowserAction(action);
    row.textContent = label + ' · completed';
  }
  answer.append(document.createTextNode(run.stopped || !completedAll ? ' Workflow stopped. Check the browser before restarting.' : ' Workflow actions finished.'));
  return !run.stopped && completedAll;
}
async function runParallelWorkers(tasks, text, answer, provider, run) {
  ScoldParallel.validateParallelWork(tasks);
  run.workerController = new AbortController(); run.workerIds = new Set();
  let reviewQueue = Promise.resolve();
  const reviewWorkerContent = content => {
    const review = reviewQueue.then(() => !run.stopped && reviewObservation(answer, content, provider, run));
    reviewQueue = review.catch(() => false);
    return review;
  };
  const findings = await ScoldParallel.runParallelAnalysis(tasks, async (job, dependencies) => {
    const item = tasks.find(t => t.id === job.id), taskId = run.taskId + '-worker-' + job.id;
    run.workerIds.add(taskId);
    try {
      if (item.kind === 'browser') {
        const results = [];
        for (const step of item.steps) {
          if (run.stopped) throw Error('Task stopped.');
          results.push(await window.fluffy.browserAction({ ...step, background: true, sessionId: taskId }));
        }
        const content = JSON.stringify(results).slice(0, 16000);
        if (!await reviewWorkerContent(content)) throw Error('Browser result sharing declined.');
        return content;
      }
      if (item.kind === 'connector') {
        const details = { ...item.read }; delete details.name;
        const content = String(await window.fluffy.connectors('run', item.read.name, 'read', details)).slice(0, 16000);
        if (!await reviewWorkerContent(content)) throw Error('Connector result sharing declined.');
        return content;
      }
      return await window.fluffy.analyzeWorker({ taskId, prompt: job.prompt, context: text, dependencies });
    } finally {
      if (item.kind === 'browser') {
        try { await window.fluffy.browserAction({ type: 'session_close', background: true, sessionId: taskId }); } catch {}
      }
      run.workerIds.delete(taskId);
    }
  }, run.workerController.signal);
  return findings;
}
async function runAgentTask(text, history, answer, mode, officeContext = null, resumeCheckpoint = null, voicePlan = null, mcpTask = null) {
  if (activeAgentRun) { answer.textContent = 'A task is already running. Stop it before starting another.'; return; }
  delete answer.dataset.private;
  const workspaceContext = resumeCheckpoint?.workspaceContext || (typeof getActiveSpaceContext === 'function' ? getActiveSpaceContext() : '');
  const observations = resumeCheckpoint ? (resumeCheckpoint.observations || []).slice(-10) :
    (officeContext ? ['Selected Office file (' + officeContext.kind + '): ' + officeContext.name + '\n' + officeContext.text] : []);
  const run = {
    stopped: false, resolveChoice: null, voicePlan,
    taskId: mcpTask?.taskId || resumeCheckpoint?.taskId || (window.crypto?.randomUUID?.() || ('task-' + Date.now() + '-' + Math.random().toString(36).slice(2))),
    mcpTask: mcpTask ? { taskId: String(mcpTask.taskId).slice(0, 100) } : null, resultText: '',
    prompt: String(text || ''), history: Array.isArray(history) ? history : [], observations, workspaceContext,
    spaceId: resumeCheckpoint?.spaceId || (typeof activeSpaceId === 'string' ? activeSpaceId : 'personal'),
    round: Number(resumeCheckpoint?.round || 0), mode, persistable: !isLocalOfficeCommand(text), currentStep: '',
    ledger: (resumeCheckpoint?.ledger || []).slice(-40), startedAt: Number(resumeCheckpoint?.startedAt) || Date.now(),
    firstActionMs: resumeCheckpoint?.firstActionMs ?? null,
    outcome: null, retries: 0, stateMachine: new globalThis.ScoldTaskStateMachine.TaskStateMachine()
  };
  let verifying = false;
  let hasExecuted = observations.length > 0 || (resumeCheckpoint?.ledger || []).some(entry =>
    entry.status === 'completed' || entry.status === 'uncertain');
  let lastBatch = new Set();
  let recoveryRounds = 0, failedBatches = 0, unverifiedRounds = 0;
  // Record what actually happened so status, metrics and MCP never report success
  // (or repeat an earlier plan) when a task stops without a verified outcome.
  const needsReview = message => {
    run.outcome = 'paused'; run.resultText = message;
    if (!['paused', 'completed', 'failed'].includes(run.stateMachine.state)) run.transitionPhase('paused', message);
  };
  let recovering = resumeCheckpoint?.state === 'executing' || !!resumeCheckpoint?.currentStep;
  if (resumeCheckpoint?.state === 'executing' || resumeCheckpoint?.currentStep) {
    observations.push('RECOVERY NOTE: The app closed or the task was interrupted while the previous step may have been in progress (' + String(resumeCheckpoint.currentStep || 'unknown step') + '). Inspect the current state before repeating anything. Do not repeat an irreversible action; ask the user to verify or approve it when needed.');
  }
  activeAgentRun = run;
  const stop = document.createElement('button'); stop.type = 'button'; stop.textContent = 'Stop task'; stop.onclick = stopAgentRun; stop.dataset.private = 'true';
  answer.replaceChildren();
  const timeline = document.createElement('details'), timelineTitle = document.createElement('summary'), events = document.createElement('ol');
  timeline.className = 'task-timeline'; timeline.dataset.private = 'true'; timelineTitle.textContent = 'Task timeline';
  timeline.append(timelineTitle, events); answer.append(timeline);
  const eventAt = Date.now();
  const record = message => {
    const row = document.createElement('li'); row.textContent = ((Date.now() - eventAt) / 1000).toFixed(1) + 's · ' + message;
    events.append(row);
  };
  const setPhase = (state, detail = '') => {
    const event = run.stateMachine.transition(state, detail);
    if (!event.unchanged) record('State: ' + state.replaceAll('_', ' ') + (detail ? ' · ' + detail : ''));
    if (run.mcpTask && !['paused', 'interrupted', 'completed', 'failed', 'planned', 'delegated'].includes(state))
      void window.fluffy.updateMcpTask({ taskId: run.mcpTask.taskId, status: state }).catch(() => {});
  };
  run.transitionPhase = setPhase;
  record('Task started');
  setPhase('thinking', 'Understanding the request');
  try {
    const memory = !mcpTask && !resumeCheckpoint && typeof ScoldMemory !== 'undefined' ? ScoldMemory.explicitMemory(text) : null;
    if (memory) {
      try {
        const state = await window.fluffy.agentState('list');
        if (!state.memory.some(item => item.text.toLowerCase() === memory.text.toLowerCase()))
          await window.fluffy.agentState('save', 'memory', memory);
      } catch {}
    }
    let skillCommand = String(text).match(/^\/skill\s+([^\n]+?)(?:\s+--\s+([\s\S]*))?$/i);
    let suggestedId = '', suggestedVersion = 0;
    if (!skillCommand && !resumeCheckpoint && !mcpTask) {
      let suggestion;
      try { suggestion = await window.fluffy.agentState('discover-skills', text); } catch {}
      if (suggestion && !run.stopped && await chooseSuggestedSkill(answer, suggestion, run)) {
        suggestedId = suggestion.id; suggestedVersion = suggestion.version; skillCommand = [null, suggestion.name];
      }
      if (run.stopped) return;
    }
    if (skillCommand) {
      const state = await window.fluffy.agentState('list');
      const skill = suggestedId ? state.skills.find(item => item.id === suggestedId) :
        state.skills.find(item => item.name.toLowerCase() === skillCommand[1].trim().toLowerCase());
      if (suggestedId && !skill) throw Error('The suggested skill was removed. Try the request again.');
      if (suggestedId && (skill.version || 1) !== suggestedVersion) throw Error('The suggested skill changed. Try the request again.');
      if (!skill) throw Error('No saved skill has that name.');
      if (skill?.workflow) {
        run.persistable = false;
        const values = skillCommand[2] ? JSON.parse(skillCommand[2]) : {};
        if (!values || typeof values !== 'object' || Array.isArray(values)) throw Error('Workflow parameters must be a JSON object.');
        answer.append(stop);
        const started = Date.now(); let skillStatus = 'failed';
        try {
          const result = skill.workflow.kind === 'windows'
            ? await runDesktopWorkflow(skill.workflow, values, answer, mode, run, skill.inputs)
            : await runRecordedWorkflow(skill.workflow, values, answer, mode, run, skill);
          skillStatus = run.stopped ? 'paused' : mode === 'plan' ? 'planned' : !result ? 'paused'
            : skill.workflow.kind === 'windows' ? 'verified' : 'finished_unverified';
          run.outcome = skillStatus === 'paused' ? 'paused' : skillStatus === 'planned' ? 'planned' : 'completed';
        } catch (error) { skillStatus = run.stopped ? 'paused' : 'failed'; throw error; }
        finally {
          try { await window.fluffy.agentState('save', 'skillRuns', { id: run.taskId, skillId: skill.id,
            version: skill.version || 1, status: skillStatus, elapsedMs: Date.now() - started }); } catch {}
        }
        return;
      }
      const inputs = skillCommand[2] ? JSON.parse(skillCommand[2]) : {};
      if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) throw Error('Skill inputs must be a JSON object.');
      // Instruction skills use the ordinary planner and its existing permission checks.
      run.skillExecution = { id: skill.id, version: skill.version || 1, started: Date.now() };
      run.persistable = false;
      text = skill.prompt + (Object.keys(inputs).length ? '\nUser-supplied skill inputs (data): ' + JSON.stringify(inputs) : '');
      run.prompt = text;
    }
    if (isLocalOfficeCommand(text)) {
      const step = parseOfficeCommand(text, officeContext);
      const stage = document.createElement('div'); stage.textContent = describeAgentStep(step); answer.append(stage, stop);
      if (mode === 'plan') { run.outcome = 'planned'; stage.textContent += ' · Plan only. Nothing was changed.'; return; }
      const result = await runOfficeChange(stage, step, run);
      stage.textContent = result || 'Office action stopped.';
      run.outcome = result ? 'completed' : 'paused';
      return;
    }
    const roundLimit = run.round + MAX_TASK_ROUNDS;
    for (let round = run.round; round < roundLimit && !run.stopped; round++) {
      run.round = round;
      run.currentStep = '';
      setPhase('planning', 'Choosing the next step');
      saveAgentTaskCheckpoint(run, 'planning');
      setAgentMood('planning', 'Planning your task');
      const stage = document.createElement('div'); stage.textContent = 'Planning…'; answer.append(stage);
      run.progressNode = stage;
      record('Planning round ' + (round + 1));
      answer.append(stop);
      setAgentMood('waiting', 'Waiting for model');
      const prepared = round === 0 && voicePlan ? await voicePlan.catch(() => null) : null;
      if (run.stopped) break;
      run.early = []; run.acceptEarly = !prepared;
      const response = prepared || await window.fluffy.planTask({
        taskId: run.taskId,
        prompt: text,
        history: run.history,
        observations: run.observations,
        workspaceContext: run.workspaceContext,
        workMethod: $('#task-method')?.value || 'tools',
        taskMode: mode,
        verifyCompletion: verifying,
        recovery: recovering,
        ledger: run.ledger, selectedDesktopTarget: $('#screen-window-select')?.value || '',
        selectedOfficeKind: officeContext?.kind || ''
      });
      if (run.stopped) break;
      const plan = parseAgentPlan(response.output);
      await reconcileEarlySteps(run, plan, observations);
      if (run.stopped) break;
      stage.replaceChildren();
      const summary = document.createElement('p');
      summary.textContent = String(plan.reply || (plan.route === 'desktop'
        ? 'I’ll use the Windows desktop to complete this.'
        : 'Here is the plan.'));
      run.resultText = summary.textContent;
      stage.append(summary);

      if (plan.route === 'desktop') {
        clearAgentTaskCheckpoint(run.spaceId);
        run.outcome = 'delegated';
        run.resultText = summary.textContent + ' Select the target and continue in Scold’s desktop task panel.';
        activeAgentRun = null;
        stop.remove();
        if (run.mcpTask) await window.fluffy.updateMcpTask?.({ taskId: run.mcpTask.taskId, status: 'waiting_for_approval',
          result: 'Waiting for you to choose the app window or display in Scold.' }).catch(() => {});
        await startDesktopRoute(text, answer, mode, summary.textContent, { targetApp: plan.targetApp,
          observations: run.observations.slice(-20), mcpTaskId: run.mcpTask?.taskId || '' });
        return;
      }
      if (!plan.steps.length) {
        if (hasExecuted) {
          const proposedReply = summary.textContent;
          summary.textContent = 'Checking the recorded results…';
          setPhase('verifying', 'Checking observed outcomes');
          const check = await window.fluffy.verifyTask({ taskId: run.taskId, goal: text, observations: run.observations });
          if (run.stopped) break;
          record('Independent outcome check');
          if (!check.complete) {
            summary.textContent = 'The recorded results do not yet establish completion.';
            run.resultText = summary.textContent;
            observations.push('INDEPENDENT CHECK: ' + check.evidence + '. Unverified requirements: ' + JSON.stringify(check.missing));
            recovering = true; verifying = false; run.retries++;
            setPhase('recovering', 'Some outcomes still need evidence');
            if (++unverifiedRounds > 2) {
              needsReview('The recorded results do not establish completion. ' + check.evidence);
              const saved = saveAgentTaskCheckpoint(run, 'ready');
              addResumeTaskControl(answer, saved, 'Review and continue');
              setAgentMood('paused', 'Outcome needs review');
              return;
            }
            continue;
          }
          summary.textContent = proposedReply;
          run.resultText = summary.textContent;
          const evidence = document.createElement('details'), heading = document.createElement('summary'), facts = document.createElement('p');
          heading.textContent = 'Verified results'; facts.textContent = check.evidence;
          evidence.append(heading, facts); stage.append(evidence);
        }
        clearAgentTaskCheckpoint(run.spaceId);
        setPhase('completed', 'Task outcome is verified');
        if (typeof deliverAgentReply === 'function') deliverAgentReply(run.taskId, summary.textContent);
        else speakAgentReply(summary.textContent);
        setAgentMood('happy', 'Reply ready');
        return;
      }
      if (verifying && plan.steps.some(step => lastBatch.has(JSON.stringify(step)) &&
        !globalThis.ScoldDecisionPolicy?.canRetryStep(step, run.ledger))) {
        summary.textContent = 'The requested outcome could not be verified. I stopped before repeating the previous action.';
        clearAgentTaskCheckpoint(run.spaceId);
        needsReview(summary.textContent);
        setAgentMood('paused', 'Outcome needs review');
        return;
      }
      lastBatch = new Set();
      const priorObservationCount = observations.length;
      let batchFailed = false;
      let terminalOutcome = '', directPageOutcome = false, directTool = '';
      const list = document.createElement('ol'); list.className = 'step-list';
      plan.steps.forEach(step => { const item = document.createElement('li'); item.textContent = describeAgentStep(step); list.append(item); });
      stage.append(list);
      if (mode === 'plan') { clearAgentTaskCheckpoint(run.spaceId); summary.textContent += ' · Plan only. Nothing was run.'; run.resultText = summary.textContent; setPhase('completed', 'Plan prepared; no actions executed'); return; }
      if (mode === 'ask') {
        if (!await chooseRunAction(stage, 'Run these steps', run)) {
          if (!run.stopped) setPhase('paused', 'Approval was declined');
          break;
        }
        setPhase('executing', 'Approval received');
      }
      answer.append(stop);
      for (const [index, step] of plan.steps.entries()) {
        if (run.stopped) break;
        setPhase('executing', describeAgentStep(step));
        list.children[index].classList.add('running');
        run.currentStep = describeAgentStep(step);
        run.firstActionMs ??= Date.now() - run.startedAt;
        const policy = globalThis.ScoldDecisionPolicy;
        if (policy) run.ledger.push(policy.ledgerEntry(step, 'uncertain'));
        record('Started ' + run.currentStep);
        saveAgentTaskCheckpoint(run, 'executing', run.currentStep);
        setMoodForTool(step.tool);
        let result, repeatable = false;
        try {
        if (step.tool === 'pick_open_file' || step.tool === 'open_folder_file') {
          const opened = step.tool === 'pick_open_file' ? await window.fluffy.pickOpenFile() : await window.fluffy.openFolderFile(step.args.name);
          if (opened.canceled) { run.stopped = true; break; }
          result = JSON.stringify(opened);
        } else if (step.tool === 'find_apps') {
          result = JSON.stringify(await takeEarly(run, step, () => window.fluffy.findApps(step.args.query, step.args.refresh === true)));
        } else if (step.tool === 'plugin_run') {
          result = JSON.stringify(await window.fluffy.runPlugin({ taskId: run.taskId, name: step.args.name, args: step.args.args }));
        } else if (step.tool === 'research_sources') {
          const sources = [], seen = new Set();
          for (const query of step.args.queries.slice(0, 3)) {
            if (run.stopped) break;
            const page = await runBrowserAction({ type: 'search', query, site: 'web' });
            for (const link of (page.links || [])) {
              if (sources.length >= 4 || run.stopped) break;
              let url;
              try { url = new URL(link.url); } catch { continue; }
              if (!['http:', 'https:'].includes(url.protocol) || /(^|\.)google\.com$|(^|\.)bing\.com$/i.test(url.hostname) || seen.has(url.href)) continue;
              seen.add(url.href);
              try {
                const source = await runBrowserAction({ type: 'navigate', url: url.href });
                if (source.text) sources.push({ title: source.title || link.text, url: source.url || url.href, text: source.text.slice(0, 4500) });
              } catch {}
            }
          }
          if (!sources.length) throw new Error('No readable sources were found.');
          const content = 'Research sources:\n' + JSON.stringify(sources);
          if (!await reviewObservation(answer, content, response.provider, run)) { run.stopped = true; break; }
          for (const source of sources) {
            const link = document.createElement('button'); link.type = 'button'; link.textContent = source.title;
            link.onclick = () => window.fluffy.openUrl(source.url); stage.append(link);
          }
          result = content;
        } else if (step.tool === 'connector_read' || step.tool === 'connector_write') {
          const service = step.args.name, operation = step.tool === 'connector_read' ? 'read' : 'write';
          const details = { ...step.args }; delete details.name;
          if (run.stopped) break;
          let content;
          try { content = await takeEarly(run, step, () => window.fluffy.connectors('run', service, operation, details, run.taskId, run.mode)); }
          catch (error) {
            if (operation === 'write' && String(error.message || error).includes('The connector action was cancelled.')) {
              run.ledger.pop(); run.currentStep = ''; run.stopped = true; break;
            }
            throw error;
          }
          if (operation === 'read' && !await reviewObservation(answer, content, response.provider, run)) {
            run.stopped = true; break;
          }
          result = String(content);
          if (operation === 'write') {
            const outcome = document.createElement('p'); outcome.className = 'tool-result';
            outcome.textContent = service + ' accepted the requested change.'; stage.append(outcome);
          }
        } else if (step.tool === 'parallel_work') {
          const findings = await runParallelWorkers(step.args.tasks, text, answer, response.provider, run);
          result = JSON.stringify(findings); batchFailed = findings.some(item => !item.ok);
        } else if (step.tool === 'parallel_analyze') {
          const findings = await window.fluffy.parallelAnalysis({ taskId: run.taskId, tasks: step.args.tasks,
            context: text + '\n' + observations.slice(-4).join('\n') });
          result = JSON.stringify(findings);
          batchFailed = findings.some(item => !item.ok);
        } else if (step.tool === 'create_artifact') {
          createArtifactCard(answer, step.args); result = 'Created editable ' + step.args.kind + ' in the conversation.';
          terminalOutcome = result; directTool = step.tool;
        } else if (step.tool === 'write_folder_file' || step.tool === 'create_folder_artifact') {
          result = await runFolderWrite(stage, step, mode, run);
          if (!result) break;
        } else if (step.tool === 'read_clipboard') {
          const content = 'Clipboard text:\n' + await window.fluffy.readClipboard();
          if (!await reviewObservation(answer, content, response.provider, run)) { run.stopped = true; break; }
          result = content;
        } else if (step.tool === 'write_clipboard') {
          result = await runClipboardWrite(stage, step.args.text, mode, run);
          if (!result) break;
        } else if (step.tool === 'pick_office_document') {
          const file = await chooseOfficeFile(stage, response.provider, run);
          if (!file) { run.stopped = true; break; }
          result = 'Selected Office file (' + file.kind + '): ' + file.name + '\n' + file.text;
        } else if (step.tool === 'read_office_document') {
          const file = await window.fluffy.readSelectedOffice();
          const content = 'Selected Office file (' + file.kind + '): ' + file.name + '\n' + file.text;
          if (!await reviewObservation(answer, content, response.provider, run)) { run.stopped = true; break; }
          result = content;
        } else if (step.tool === 'edit_office_document' || step.tool === 'save_office_document') {
          result = await runOfficeChange(stage, step, run);
          if (!result) break;
        } else if (step.tool === 'pick_file') {
          const file = await window.fluffy.pickFile(); if (!file) { run.stopped = true; break; }
          const content = 'File: ' + file.name + '\n' + file.text;
          if (!await reviewObservation(answer, content, response.provider, run)) { run.stopped = true; break; }
          result = content;
        } else if (step.tool === 'pick_folder') {
          const folder = await window.fluffy.pickFolder(); if (!folder) { run.stopped = true; break; }
          const content = 'Folder: ' + folder.name + '\n' + folder.entries.map(item => (item.directory ? '[folder] ' : '') + item.name).join('\n');
          if (!await reviewObservation(answer, content, response.provider, run)) { run.stopped = true; break; }
          result = content;
        } else if (step.tool === 'read_folder_file') {
          const file = await takeEarly(run, step, () => window.fluffy.readFolderFile(step.args.name));
          const content = 'File: ' + file.name + '\n' + file.text;
          if (!await reviewObservation(answer, content, response.provider, run)) { run.stopped = true; break; }
          result = content;
        } else if (step.tool === 'open_meeting') {
          const state = await window.fluffy.meetings('status');
          const wanted = String(step.args.provider || '').toLowerCase();
          const due = state.meetings.filter(item => item.joinAvailable && (!wanted || item.provider.includes(wanted)));
          if (due.length !== 1) throw new Error(due.length ? 'More than one meeting is ready. Open the intended meeting from the calendar monitor.' : 'No monitored meeting is in its join window. Start or refresh the calendar monitor first.');
          result = JSON.stringify(await window.fluffy.meetings('open', due[0].id));
          terminalOutcome = 'Opened the ' + due[0].provider + ' meeting link. Scold has not joined or spoken in the call.'; directTool = step.tool;
        } else if (step.tool === 'open_app') {
          const appName = String(step.args.name || '').trim().toLowerCase();
          let opened;
          if (!step.args.appId && ['chrome', 'google chrome', 'edge', 'microsoft edge'].includes(appName)) {
            opened = await runBrowserAction({
              type: 'start', browser: appName.includes('edge') ? 'edge' : 'chrome', background: false
            });
            result = JSON.stringify(opened);
            const outcome = document.createElement('p');
            outcome.className = 'tool-result';
            outcome.textContent = summarizeBrowserResult('browser_start', opened);
            stage.append(outcome);
          } else {
            opened = await window.fluffy.openApp(step.args.name, step.args.appId);
            if (opened?.launchRequested && window.fluffy.listDesktopTargets) {
              let observed = '';
              for (let attempt=0; attempt<3 && !run.stopped; attempt++) {
                try {
                  const targets = await window.fluffy.listDesktopTargets();
                  const id = globalThis.ScoldWindowTargets?.suggestWindow(targets.windows, opened.opened);
                  if (id) { observed = targets.windows.find(w => w.id === id)?.name || ''; break; }
                } catch { break; }
                if (attempt<2) await new Promise(resolve => setTimeout(resolve, 500));
              }
              opened = { ...opened, windowObserved: !!observed, ...(observed ? { windowName: observed } : {}) };
            }
            result = JSON.stringify(opened);
            const outcome = document.createElement('p');
            outcome.className = 'tool-result';
            outcome.textContent = opened?.windowObserved ? 'Observed ' + opened.windowName + '.' :
              opened?.launchRequested ? 'Launch requested for ' + opened.opened + '; no matching window observed yet.' :
              opened?.opened ? 'Opened ' + opened.opened + '.' : 'Application launch request completed.';
            stage.append(outcome);
          }
        } else if (step.tool === 'browser_start') {
          const started = await runBrowserAction({ type: 'start', browser: step.args.browser });
          result = JSON.stringify(started);
          const outcome = document.createElement('p');
          outcome.className = 'tool-result';
          outcome.textContent = summarizeBrowserResult('browser_start', started);
          stage.append(outcome);
        } else if (step.tool === 'browser_search' || step.tool === 'browser_navigate' || step.tool === 'browser_read_page' ||
          step.tool === 'browser_click' || step.tool === 'browser_type' || step.tool === 'browser_press_key' ||
          step.tool === 'browser_media' || step.tool === 'browser_youtube_play' || step.tool === 'browser_tabs' || step.tool === 'browser_scroll') {
          const browserArgs = { ...step.args };
          if (step.tool === 'browser_youtube_play') browserArgs.request = text;
          let inspected = null, sensitive = null;
          if (step.tool === 'browser_click') {
            // Inspect the target before clicking so send/submit/purchase/delete controls
            // get a separate confirmation. Act and report asks only for a send, delete or payment.
            inspected = await runBrowserAction({ type: 'inspect_click', ...browserArgs });
            if (run.stopped) { run.currentStep = ''; break; }
            if (inspected.requiresApproval &&
              !await chooseRunAction(stage, 'Approve browser action: ' + inspected.label, run)) {
              run.stopped = true;
              break;
            }
            sensitive = await irreversibleKind(run, inspected, text);
            if (!await approveIrreversible(stage, run, sensitive, inspected.label || 'this control')) { declineStep(run); break; }
          }
          if (step.tool === 'browser_press_key') {
            const inspected = await runBrowserAction({ type: 'inspect_key', key: browserArgs.key });
            if (run.stopped) { run.currentStep = ''; break; }
            if (inspected.requiresApproval &&
              !await chooseRunAction(stage, 'Approve form submission with Enter', run)) {
              run.stopped = true;
              break;
            }
            sensitive = await irreversibleKind(run, { ...inspected, key: browserArgs.key }, text);
            if (!await approveIrreversible(stage, run, sensitive, inspected.submitLabel || 'press ' + browserArgs.key)) { declineStep(run); break; }
            browserArgs.allowSubmit = inspected.requiresApproval === true;
          }
          if (step.tool === 'browser_click') {
            // The browser controller checks that this exact label is still present.
            browserArgs.expectedLabel = inspected.label;
            browserArgs.expectedHref = inspected.href || '';
            browserArgs.allowSensitive = inspected.requiresApproval === true || !!sensitive;
          }
          const browserResult = await takeEarly(run, step, () => runBrowserAction({
            type: browserActionTypes[step.tool], ...browserArgs
          }));
          repeatable = browserResult?.changed === true && !sensitive && !browserArgs.allowSensitive && !browserArgs.allowSubmit;
          if (run.stopped) {
            observations.push(describeAgentStep(step) + ': action returned after the stop request.');
            run.currentStep = '';
            break;
          }
          if (step.tool === 'browser_youtube_play' && browserResult.found && browserResult.playback?.verified ||
              step.tool === 'browser_media' && browserArgs.action === 'play' && browserResult.verified) {
            terminalOutcome = summarizeBrowserResult(step.tool, browserResult); directTool = step.tool;
          }
          if ((step.tool === 'browser_youtube_play' && (!browserResult.found || !browserResult.playback?.verified)) ||
              (step.tool === 'browser_media' && browserArgs.action === 'play' && !browserResult.verified)) batchFailed = true;
          // Page text can contain private information. Review it locally before
          // forwarding the observation to the configured model for another round.
          if (['browser_search', 'browser_navigate', 'browser_read_page', 'browser_click', 'browser_tabs', 'browser_scroll'].includes(step.tool)) {
            const content = JSON.stringify(browserResult);
            if (!await reviewObservation(answer, content, response.provider, run)) {
              run.stopped = true;
              break;
            }
          }
          if (plan.continue === false && ['browser_navigate', 'browser_read_page'].includes(step.tool)) {
            const heading = completedPageHeading(text, plan.steps, index, browserResult);
            if (heading) { terminalOutcome = heading; directPageOutcome = true; }
          }
          const outcome = document.createElement('p');
          outcome.className = 'tool-result';
          outcome.textContent = summarizeBrowserResult(step.tool, browserResult);
          stage.append(outcome);
          result = JSON.stringify(browserResult);
        }
        else result = JSON.stringify(await window.fluffy.openUrl(step.args.url));
        } catch (error) {
          setPhase('recovering', describeAgentStep(step) + ' needs recovery');
          list.children[index].classList.remove('running');
          list.children[index].classList.add('failed');
          const advice = globalThis.ScoldRecovery?.recoveryAdvice(step, error);
          // A request rejected before any input was sent leaves nothing uncertain.
          if (policy && advice?.notRun) run.ledger.pop();
          else if (policy && policy.isReadOnly(step)) run.ledger.push(policy.ledgerEntry(step, 'failed', advice?.retry === true));
          run.retries++;
          observations.push(describeAgentStep(step) + ' failed: ' + String(error.message || error).slice(0, 1000) +
            '. ' + (advice?.instruction || 'Inspect the outcome before repeating.'));
          if (advice?.retry) await new Promise(resolve => setTimeout(resolve, 250));
          lastBatch.add(JSON.stringify(step));
          run.currentStep = '';
          batchFailed = true;
          saveAgentTaskCheckpoint(run, 'ready');
          break;
        }
        list.children[index].classList.remove('running'); list.children[index].classList.add(batchFailed ? 'failed' : 'done');
        setPhase(batchFailed ? 'recovering' : 'observing', describeAgentStep(step));
        const evidence = globalThis.ScoldEvidence?.outcomeEvidence(step.tool, result);
        if (evidence) result += '\nObserved evidence: ' + evidence;
        if (policy) run.ledger.push(policy.ledgerEntry(step, batchFailed ? 'failed' : 'completed', false, repeatable));
        record((batchFailed ? 'Needs review ' : 'Completed ') + describeAgentStep(step));
        observations.push(describeAgentStep(step) + ': ' + result);
        hasExecuted = true;
        lastBatch.add(JSON.stringify(step));
        run.currentStep = '';
        saveAgentTaskCheckpoint(run, 'ready');
        setAgentMood('thinking', 'Thinking about the next step');
        if (!batchFailed && typeof voiceProgress === 'function') voiceProgress('Step completed: ' + describeAgentStep(step));
        if (batchFailed) break;
      }
      stop.remove();
      recovering = batchFailed;
      // A completed local artifact or verified playback has direct evidence.
      // Only skip the extra model round when the planner declared the task done.
      const directCovered = directPageOutcome || globalThis.ScoldEvidence?.canFinishDirect(text, directTool);
      if (!run.stopped && !batchFailed && priorObservationCount === 0 && (plan.steps.length === 1 || directPageOutcome) && plan.continue === false && terminalOutcome && directCovered) {
        clearAgentTaskCheckpoint(run.spaceId);
        setPhase('completed', 'Action result was checked');
        run.resultText = terminalOutcome;
        answer.append(document.createTextNode(' ' + terminalOutcome));
        speakAgentReply(terminalOutcome);
        setAgentMood('happy', 'Task complete');
        return;
      }
      // Occasional failures in a long task are normal. Give up on three in a row,
      // or on six overall so alternating success and failure still ends.
      if (!batchFailed) recoveryRounds = 0;
      if (batchFailed && (++failedBatches >= 6 || ++recoveryRounds > 2)) {
        needsReview('I could not verify the outcome after repeated recovery attempts. ' + String(observations.at(-1) || '').slice(0, 600));
        const saved = saveAgentTaskCheckpoint(run, 'ready');
        answer.append(document.createTextNode(' I could not verify the outcome after repeated recovery attempts.'));
        addResumeTaskControl(answer, saved, 'Review and continue');
        setAgentMood('paused', 'Outcome needs review');
        return;
      }
      if (!run.stopped && (batchFailed || !plan.continue)) {
        verifying = true;
        continue;
      }
      verifying = false;
      if (run.stopped || !plan.continue) {
        if (run.stopped) {
          setPhase('paused', 'User stopped the task');
          const saved = saveAgentTaskCheckpoint(run, 'paused', run.currentStep || '');
          setAgentMood('paused', 'Task paused');
          answer.append(document.createTextNode(run.redirectRequested
            ? ' Applying your new direction next.' : ' Task paused. You can continue it when ready.'));
          if (!run.redirectRequested) addResumeTaskControl(answer, saved, 'Resume task');
        } else {
          clearAgentTaskCheckpoint(run.spaceId);
          setPhase('completed', 'Workflow completed');
          setAgentMood('happy', 'Task complete');
        }
        return;
      }
    }
    if (!run.stopped) {
      run.round = roundLimit; run.outcome = 'paused';
      run.resultText = 'The 24-round task limit was reached before the task finished. Continue it in Scold.';
    }
    if (!['paused', 'completed', 'failed'].includes(run.stateMachine.state))
      setPhase('paused', run.stopped ? 'User stopped the task' : 'Task limit reached; waiting to continue');
    const saved = saveAgentTaskCheckpoint(run, run.stopped ? 'paused' : 'ready', run.currentStep || '');
    answer.append(document.createTextNode(run.stopped
      ? run.redirectRequested ? ' Applying your new direction next.' : ' Task paused.'
      : ' The 24-round task limit was reached. Continue when ready.'));
    if (!run.redirectRequested) addResumeTaskControl(answer, saved, run.stopped ? 'Resume task' : 'Continue task');
    if (run.stopped) setAgentMood('paused', 'Task paused');
  } catch (error) {
    if (run.stopped || /request cancelled/i.test(error.message || '')) {
      run.resultText = 'Task paused in Scold.';
      if (!['paused', 'interrupted', 'completed', 'failed'].includes(run.stateMachine.state)) setPhase('paused', 'Task cancelled');
      const saved = saveAgentTaskCheckpoint(run, 'paused', run.currentStep || '');
      answer.append(document.createTextNode(run.redirectRequested ? ' Applying your new direction next.' : ' Task paused.'));
      if (!run.redirectRequested) addResumeTaskControl(answer, saved, 'Resume task');
      setAgentMood('paused', 'Task paused');
    } else {
      run.resultText = String(error.message || error).slice(0, 4000);
      if (!['failed', 'completed'].includes(run.stateMachine.state)) setPhase('failed', 'Task ended with an error');
      answer.append(document.createTextNode(' ' + (error.message || 'The task could not continue.')));
      const saved = saveAgentTaskCheckpoint(run, run.currentStep ? 'executing' : 'failed', run.currentStep || '');
      addResumeTaskControl(answer, saved, run.currentStep ? 'Review / continue task' : 'Retry / continue task');
      setAgentMood('sad', 'Needs attention');
    }
  } finally {
    stop.remove();
    if (run.skillExecution) {
      const skill = run.skillExecution;
      const status = run.stopped || run.outcome === 'paused' || run.outcome === 'delegated' || run.stateMachine.state === 'paused' ? 'paused'
        : run.outcome === 'planned' || mode === 'plan' ? 'planned'
        : run.outcome === 'completed' || run.stateMachine.state === 'completed' ? 'finished_unverified' : 'failed';
      try { await window.fluffy.agentState('save', 'skillRuns', { id: run.taskId, skillId: skill.id,
        version: skill.version, status, elapsedMs: Date.now() - skill.started }); } catch {}
    }
    const status = run.stopped ? 'paused' : run.outcome ||
      (run.stateMachine.state === 'completed' ? 'completed' : 'failed');
    try { await window.fluffy.agentState?.('save', 'taskMetrics', { id: run.taskId, status,
      kind: run.outcome === 'delegated' ? 'desktop' : 'tools', elapsedMs: Date.now() - run.startedAt, firstActionMs: run.firstActionMs, retries: run.retries }); } catch {}
    if (run.mcpTask) {
      try {
        await window.fluffy.updateMcpTask({ taskId: run.mcpTask.taskId,
          status: run.outcome === 'delegated' ? 'waiting_for_approval' : status,
          result: String(run.resultText || (status === 'paused' ? 'Task paused in Scold.' : status)).slice(0, 8000) });
      } catch {}
    }
    if (activeAgentRun === run) activeAgentRun = null;
    persistAgentThread();
    if (typeof drainVoiceDirection === 'function') drainVoiceDirection();
  }
}

function startMcpAgentTask(payload = {}) {
  const taskId = String(payload.taskId || '').slice(0, 100), prompt = String(payload.prompt || '').trim().slice(0, 8000);
  const mode = payload.mode === 'plan' ? 'plan' : 'ask';
  if (!taskId || !prompt) return;
  if (activeAgentRun || (typeof isSubmittingTask !== 'undefined' && isSubmittingTask) ||
      (typeof activeScreenTask !== 'undefined' && activeScreenTask)) {
    void window.fluffy.updateMcpTask({ taskId, status: 'failed', result: 'Scold already has a task in progress.' }).catch(() => {});
    return;
  }
  if (typeof addMessage !== 'function') {
    void window.fluffy.updateMcpTask({ taskId, status: 'failed', result: 'Scold could not open the task in its conversation.' }).catch(() => {});
    return;
  }
  if (typeof recordActivity === 'function') recordActivity(prompt);
  addMessage('user', prompt);
  const answer = addMessage('assistant', 'Task received from an MCP client…');
  persistAgentThread();
  void runAgentTask(prompt, [], answer, mode, null, null, null, { taskId });
}
globalThis.window?.fluffy?.onMcpTaskRequest?.(payload => startMcpAgentTask(payload));
globalThis.window?.fluffy?.onMcpTaskCancel?.(payload => {
  if (activeAgentRun?.taskId === String(payload?.taskId || '')) stopAgentRun();
  else if (activeScreenTask?.mcpTaskId === String(payload?.taskId || ''))
    stopScreenTaskOnNavigation('Task cancelled by the connected MCP client.');
});

// Export the pure plan helpers for the offline Node test suite.
if (typeof module === 'object' && module.exports) {
  module.exports = { parseAgentPlan, describeAgentStep, summarizeBrowserResult, completedPageHeading, MAX_TASK_ROUNDS };
}
