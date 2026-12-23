let activeAgentRun = null;
function parseAgentPlan(raw) {
  const plan = JSON.parse(String(raw || '').trim().replace(/^\x60{3}(?:json)?\s*/i, '').replace(/\s*\x60{3}$/, ''));
  const allowed = ['create_artifact', 'pick_file', 'pick_folder', 'read_folder_file', 'write_folder_file', 'create_folder_artifact', 'read_clipboard', 'write_clipboard', 'pick_office_document', 'read_office_document', 'edit_office_document', 'save_office_document', 'open_app', 'open_url'];
  if (!Array.isArray(plan.steps) || plan.steps.length > 5 || plan.steps.some(step => !allowed.includes(step.tool) || !step.args || typeof step.args !== 'object')) {
    throw new Error('The model returned an unusable plan. Try again.');
  }
  return plan;
}
function describeAgentStep(step) {
  const a = step.args;
  return ({
    create_artifact: 'Create ' + (a.kind || 'document') + ': ' + (a.title || 'Untitled'),
    pick_file: 'Choose a file to read', pick_folder: 'Choose a folder to list',
    read_folder_file: 'Read ' + (a.name || 'selected file'), open_app: 'Open ' + (a.name || 'application'),
    write_folder_file: 'Write ' + (a.name || 'text file'),
    create_folder_artifact: 'Create file ' + (a.name || 'artifact'),
    read_clipboard: 'Read clipboard text', write_clipboard: 'Copy text to clipboard',
    pick_office_document: 'Choose an open Office file', read_office_document: 'Read the selected Office file',
    edit_office_document: 'Edit the selected Office file', save_office_document: 'Save the selected Office file',
    open_url: 'Open ' + (a.url || 'web page')
  })[step.tool];
}
function chooseRunAction(container, label, run) {
  const actions = document.createElement('div'); actions.className = 'artifact-controls'; actions.dataset.private = 'true';
  const go = document.createElement('button'), stop = document.createElement('button');
  go.type = stop.type = 'button'; go.className = 'primary'; go.textContent = label; stop.textContent = 'Stop';
  actions.append(go, stop); container.append(actions);
  return new Promise(resolve => {
    const finish = value => { actions.remove(); if (run.resolveChoice === finish) run.resolveChoice = null; resolve(value); };
    run.resolveChoice = finish; go.onclick = () => finish(true); stop.onclick = () => { run.stopped = true; finish(false); };
  });
}
function stopAgentRun() {
  if (!activeAgentRun) return;
  activeAgentRun.stopped = true; activeAgentRun.resolveChoice?.(false);
}
async function reviewObservation(answer, value, provider, run) {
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
    return (result.replaced ? 'Replaced ' : 'Created ') + result.name + '.';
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
async function runAgentTask(text, history, answer, mode, officeContext = null) {
  if (activeAgentRun) { answer.textContent = 'A task is already running. Stop it before starting another.'; return; }
  const run = { stopped: false, resolveChoice: null }; activeAgentRun = run;
  const observations = officeContext ? ['Selected Office file (' + officeContext.kind + '): ' + officeContext.name + '\n' + officeContext.text] : [];
  const stop = document.createElement('button'); stop.type = 'button'; stop.textContent = 'Stop task'; stop.onclick = stopAgentRun; stop.dataset.private = 'true';
  answer.replaceChildren();
  try {
    if (isLocalOfficeCommand(text)) {
      const step = parseOfficeCommand(text, officeContext);
      const stage = document.createElement('div'); stage.textContent = describeAgentStep(step); answer.append(stage, stop);
      if (mode === 'plan') { stage.textContent += ' · Plan only. Nothing was changed.'; return; }
      const result = await runOfficeChange(stage, step, run);
      stage.textContent = result || 'Office action stopped.';
      return;
    }
    for (let round = 0; round < 5 && !run.stopped; round++) {
      setAgentMood('planning', 'Planning your task');
      const stage = document.createElement('div'); stage.textContent = 'Planning…'; answer.append(stage);
      answer.append(stop);
      const response = await window.fluffy.planTask({ prompt: text, history, observations });
      if (run.stopped) break;
      const plan = parseAgentPlan(response.output);
      stage.replaceChildren();
      const summary = document.createElement('p'); summary.textContent = String(plan.reply || 'Here is the plan.'); stage.append(summary);
      if (!plan.steps.length) { speakAgentReply(summary.textContent); setAgentMood('happy', 'Reply ready'); return; }
      const list = document.createElement('ol'); list.className = 'step-list';
      plan.steps.forEach(step => { const item = document.createElement('li'); item.textContent = describeAgentStep(step); list.append(item); });
      stage.append(list);
      if (mode === 'plan') { summary.textContent += ' · Plan only. Nothing was run.'; return; }
      if (mode === 'ask' && !await chooseRunAction(stage, 'Run these steps', run)) break;
      answer.append(stop);
      for (const [index, step] of plan.steps.entries()) {
        if (run.stopped) break;
        list.children[index].classList.add('running'); setAgentMood('working', 'Running a step');
        let result;
        if (step.tool === 'create_artifact') {
          createArtifactCard(answer, step.args); result = 'Created editable ' + step.args.kind + ' in the conversation.';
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
          const file = await window.fluffy.readFolderFile(step.args.name);
          const content = 'File: ' + file.name + '\n' + file.text;
          if (!await reviewObservation(answer, content, response.provider, run)) { run.stopped = true; break; }
          result = content;
        } else if (step.tool === 'open_app') result = JSON.stringify(await window.fluffy.openApp(step.args.name));
        else result = JSON.stringify(await window.fluffy.openUrl(step.args.url));
        list.children[index].classList.remove('running'); list.children[index].classList.add('done');
        observations.push(describeAgentStep(step) + ': ' + result);
      }
      stop.remove();
      if (run.stopped || !plan.continue) { setAgentMood(run.stopped ? 'idle' : 'happy', run.stopped ? 'Stopped' : 'Task complete'); return; }
    }
    answer.append(document.createTextNode(run.stopped ? ' Task stopped.' : ' Step limit reached. Continue in a new request.'));
  } catch (error) {
    answer.append(document.createTextNode(' ' + (error.message || 'The task could not continue.')));
    setAgentMood('sad', 'Needs attention');
  } finally { stop.remove(); activeAgentRun = null; persistAgentThread(); }
}
