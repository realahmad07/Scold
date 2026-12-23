let activeAgentRun = null;
function parseAgentPlan(raw) {
  const plan = JSON.parse(String(raw || '').trim().replace(/^\x60{3}(?:json)?\s*/i, '').replace(/\s*\x60{3}$/, ''));
  const allowed = ['create_artifact', 'pick_file', 'pick_folder', 'read_folder_file', 'open_app', 'open_url'];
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
async function runAgentTask(text, history, answer, mode) {
  if (activeAgentRun) { answer.textContent = 'A task is already running. Stop it before starting another.'; return; }
  const run = { stopped: false, resolveChoice: null }; activeAgentRun = run;
  const observations = [];
  const stop = document.createElement('button'); stop.type = 'button'; stop.textContent = 'Stop task'; stop.onclick = stopAgentRun; stop.dataset.private = 'true';
  answer.replaceChildren();
  try {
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
