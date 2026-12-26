'use strict';
// Windows demonstrations capture accessibility events only; unsupported apps keep the guided builder.
async function runDesktopWorkflow(workflow, supplied, answer, mode, run, inputSchema) {
  const w = ScoldDesktopWorkflow.validate(workflow);
  if (mode === 'plan') {
    const p = document.createElement('p');
    p.textContent = 'Windows workflow: ' + w.steps.map(s => s.type === 'repeat'
      ? 'repeat ' + s.count + '× (' + s.steps.map(a => a.type + ' ' + a.name + (a.optional ? ' if present' : '')).join(', ') + ')'
      : s.type + ' ' + s.name + (s.optional ? ' (if present)' : '')).join(' → ') + '. Nothing was changed.';
    answer.append(p); return;
  }
  const targets = await window.fluffy.listDesktopTargets();
  const form = document.createElement('form'); form.className = 'observation-preview'; form.dataset.private = 'true';
  const selectors = [];
  for (const target of ScoldDesktopWorkflow.windowList(w)) {
    const label = document.createElement('label'); label.textContent = 'Select window for ' + target.title;
    const select = document.createElement('select'); select.required = true;
    select.append(new Option('Choose a window…', ''));
    for (const item of targets.windows || []) {
      const duplicate=(targets.windows || []).filter(w=>w.name===item.name).length>1;
      select.append(new Option(item.name + (duplicate ? ' · ' + item.id : ''), item.id));
    }
    const suggested = globalThis.ScoldWindowTargets?.suggestWindow(targets.windows || [], target.title);
    if (suggested) select.value = suggested;
    label.append(select); form.append(label); selectors.push({id:target.id,select});
  }
  const fields = ScoldDesktopWorkflow.parameters(w), resolved = ScoldSkillInputs.resolveInputs(fields, inputSchema, supplied);
  const values = { ...resolved.values }, inputs = [];
  for (const field of resolved.missing) {
    const fieldLabel = document.createElement('label'), input = ScoldSkillInputs.inputControl(field);
    fieldLabel.textContent = field.label + ' (' + field.name + ')';
    fieldLabel.append(input); form.append(fieldLabel); inputs.push({ name:field.name, input });
  }
  const error = document.createElement('p'); error.setAttribute('role', 'alert'); form.append(error);
  const go = document.createElement('button'), stop = document.createElement('button');
  go.type = 'submit'; go.textContent = 'Preview selected windows'; stop.type = 'button'; stop.textContent = 'Stop';
  form.append(go, stop); answer.append(form);
  const sources = await new Promise(resolve => {
    const finish = value => { form.remove(); if (run.resolveChoice === finish) run.resolveChoice = null; resolve(value); };
    run.resolveChoice = finish;
    stop.onclick = () => { run.stopped = true; finish(null); };
    form.onsubmit = e => {
      e.preventDefault();
      const selected = new Map(selectors.map(({id,select})=>[id,select.value]));
      if (new Set(selected.values()).size !== selected.size) { alert('Choose a distinct app window for each recorded window.'); return; }
      try {
        const entered = Object.fromEntries(inputs.map(({name,input}) => [name,input.value]));
        Object.assign(values, ScoldSkillInputs.resolveInputs(fields, inputSchema, { ...values, ...entered }).values);
        finish(selected);
      } catch (failure) { error.textContent = failure.message; }
    };
  });
  if (!sources || run.stopped) return false;
  for (const step of ScoldDesktopWorkflow.actionSteps(w.steps)) if (step.type === 'type' && values[step.parameter]) ScoldDesktopWorkflow.actionFor(step,
    [{ id:0, name:step.name, role:step.role, automationId:step.automationId }], values);
  const captures = new Map();
  const refreshCapture = async id => {
    const previous = captures.get(id);
    if (previous?.captureId) window.fluffy.discardDesktopPreview(previous.captureId);
    captures.delete(id);
    captures.set(id, await window.fluffy.captureDesktopWindow(sources.get(id)));
  };
  const primaryId = ScoldDesktopWorkflow.windowList(w)[0].id;
  const expectedId = w.expected?.windowId || primaryId;
  let expectedWasVisible = false;
  try {
    for (const id of sources.keys()) await refreshCapture(id);
    if (w.expected) {
      try { ScoldDesktopWorkflow.resolveControl(w.expected, captures.get(expectedId).elements); expectedWasVisible = true; } catch {}
    }
    const preview = document.createElement('div');
    for (const [id,capture] of captures) {
      const img = document.createElement('img'), note = document.createElement('p');
      img.className = 'screen-preview-image'; img.src = capture.image; img.alt = 'Local preview of ' + capture.name;
      note.textContent = 'Run in ' + capture.name + ' in the background. This preview stays on this PC.';
      preview.append(note, img);
    }
    answer.append(preview);
    if (!await chooseRunAction(preview, 'Run Windows workflow', run)) return;
    preview.remove();
    for (const step of ScoldDesktopWorkflow.executionSteps(w)) {
      if (run.stopped) break;
      if (step.type === 'type' && !values[step.parameter]) continue;
      const id = step.windowId || primaryId, sourceId = sources.get(id);
      await refreshCapture(id);
      const control = await ScoldDesktopWorkflow.waitForControl(step, () => captures.get(id).elements, () => refreshCapture(id), () => run.stopped);
      if (run.stopped) break;
      if (ScoldDesktopWorkflow.shouldSkipMissing(step, control)) {
        const row = document.createElement('p'); row.textContent = 'Skipped optional step' + (step.repeatCount ? ' · repeat ' + step.repeatIndex + '/' + step.repeatCount : '') + ' because the control was not present: ' + step.name + '.';
        answer.append(row); continue;
      }
      if (!control) throw Error('The workflow control did not appear: ' + step.name + '. Inspect the window before retrying.');
      const capture = captures.get(id);
      const action = ScoldDesktopWorkflow.actionFor(step, capture.elements, values, true);
      const row = document.createElement('p'); row.textContent = (step.repeatCount ? 'Repeat ' + step.repeatIndex + '/' + step.repeatCount + ' · ' : '') + step.type + ' ' + step.name; answer.append(row);
      if ((mode === 'ask' || ScoldDesktopWorkflow.needsReview(step)) && !await chooseRunAction(row, 'Approve ' + step.name, run)) {
        answer.append(document.createTextNode(' Workflow stopped before the requested action. Inspect the window before restarting.'));
        return false;
      }
      if (run.stopped) break;
      await window.fluffy.executeDesktopActions({ sourceId, width:capture.width, height:capture.height,
        backgroundControl:true, strictBackground:true, actions:[action] });
      row.textContent += ' · action sent';
    }
    if (run.stopped) { answer.append(document.createTextNode(' Workflow stopped. Inspect the window before resuming.')); return false; }
    if (w.expected && !expectedWasVisible) {
      try {
        await refreshCapture(expectedId);
        const indicator = await ScoldDesktopWorkflow.waitForControl(w.expected, () => captures.get(expectedId).elements, () => refreshCapture(expectedId), () => run.stopped);
        if (!indicator) throw Error('Completion indicator not found.');
        answer.append(document.createTextNode(' Verified new visible indicator: ' + w.expected.name + '.')); return true;
      } catch {}
    }
    answer.append(document.createTextNode(expectedWasVisible ? ' Actions finished, but the selected completion indicator was already visible before the workflow. Inspect the app before repeating.' : ' Actions finished, but the final result was not verified. Inspect the app before repeating.'));
    return false;
  } finally { for (const capture of captures.values()) if (capture?.captureId) window.fluffy.discardDesktopPreview(capture.captureId); }
}

(function installWindowsRecording() {
  const el = id => document.getElementById(id);
  let current = null, steps = [], controls = [], recordingSession = '', recordingWindowName = '', recordingStarting = false;
  let windowNames=new Map();
  const status = text => { el('agent-tools-status').textContent = text; };
  const handle = fn => async () => { try { await fn(); } catch (e) { status(e.message || 'Windows workflow recording failed.'); } };
  function destinationOptions() {
    const select=el('windows-record-destination'), previous=select.value;
    select.replaceChildren(new Option('Match title automatically','auto'),new Option('Add a distinct window','new'));
    try {
      const draft=JSON.parse(el('skill-workflow').value || 'null');
      if (draft?.kind==='windows') for (const w of ScoldDesktopWorkflow.windowList(draft))
        select.append(new Option(w.id+' · '+w.title,w.id));
    } catch {}
    if ([...select.options].some(o=>o.value===previous)) select.value=previous;
  }
  function appendOptions() {
    const value=el('windows-record-destination').value;
    return value==='new' ? {newWindow:true} : value && value!=='auto' ? {targetWindowId:value} : {};
  }
  function updateDestinationsAfterAppend(draft) {
    const select=el('windows-record-destination'), wasNew=select.value==='new';
    destinationOptions();
    if (wasNew) select.value=ScoldDesktopWorkflow.windowList(draft).at(-1).id;
  }
  el('skill-workflow').addEventListener('input',destinationOptions);
  el('windows-record-window').addEventListener('change',()=>{
    el('windows-record-destination').value='auto'; destinationOptions();
  });
  el('windows-record-list').onclick = handle(async () => {
    const targets = await window.fluffy.listDesktopTargets(), select = el('windows-record-window');
    select.replaceChildren(new Option('Choose a window…', ''));
    windowNames=new Map((targets.windows || []).map(item=>[item.id,item.name]));
    for (const item of targets.windows || []) {
      const duplicate=[...windowNames.values()].filter(name=>name===item.name).length>1;
      select.append(new Option(item.name+(duplicate ? ' · '+item.id : ''),item.id));
    }
    status('Choose an app window, then inspect its controls.');
  });
  el('windows-record-demo').onclick = handle(async () => {
    const sourceId = el('windows-record-window').value, select = el('windows-record-window');
    if (!sourceId) throw Error('Choose a window first.');
    if (recordingStarting) return;
    if (recordingSession) throw Error('A Windows workflow demonstration is already recording.');
    const draft = el('skill-workflow').value.trim();
    if (draft) ScoldDesktopWorkflow.validate(JSON.parse(draft));
    recordingWindowName = windowNames.get(sourceId) || select.options[select.selectedIndex]?.textContent || '';
    recordingStarting = true;
    el('windows-record-demo').disabled = true;
    try {
      const started = await window.fluffy.startDesktopWorkflowRecording(sourceId);
      recordingSession = started.sessionId;
      recordingStarting = false;
      el('windows-record-finish').disabled = false;
      status('Recording accessibility actions in ' + recordingWindowName + '. Finish to append this segment. Typed text and keystrokes are not captured.');
    } catch (error) {
      recordingStarting = false;
      el('windows-record-demo').disabled = false;
      throw error;
    }
  });
  el('windows-record-finish').onclick = handle(async () => {
    if (!recordingSession) throw Error('Start a Windows demonstration first.');
    const id = recordingSession; recordingSession = '';
    recordingStarting = false;
    el('windows-record-demo').disabled = false;
    el('windows-record-finish').disabled = true;
    const result = await window.fluffy.stopDesktopWorkflowRecording(id);
    const segment = ScoldDesktopWorkflow.recordedDesktopWorkflow(recordingWindowName, result.events);
    const raw = el('skill-workflow').value.trim();
    const workflow = ScoldDesktopWorkflow.appendWorkflow(raw ? JSON.parse(raw) : null, segment, appendOptions());
    el('skill-workflow').value = JSON.stringify(workflow, null, 2);
    updateDestinationsAfterAppend(workflow);
    steps = workflow.steps; current = recordingWindowName;
    if (!el('skill-text').value.trim()) el('skill-text').value = 'Replay the recorded Windows demonstration. Supply the requested field parameters.';
    const limit = result.limit ? ' The 40-step recording limit was reached.' : '';
    const error = result.error ? ' Recorder note: ' + result.error : '';
    status('Recorded ' + workflow.steps.length + ' supported Windows actions. Review the generated steps and save the skill.' + limit + error);
  });
  el('windows-record-capture').onclick = handle(async () => {
    const sourceId = el('windows-record-window').value;
    if (!sourceId) throw Error('Choose a window first.');
    const capture = await window.fluffy.captureDesktopWindow(sourceId);
    try {
      current = capture.name; controls = (capture.elements || []).filter(e => e.enabled !== false);
      const select = el('windows-record-control'); select.replaceChildren(new Option('Choose a control…', ''));
      controls.forEach((e,i) => select.append(new Option(e.role + ' · ' + e.name, String(i))));
      status('Controls refreshed locally. Interact with the app and refresh again for the next step.');
    } finally { window.fluffy.discardDesktopPreview(capture.captureId); }
  });
  const add = type => {
    const index = el('windows-record-control').value;
    if (index === '' || !current) throw Error('Inspect and choose a control first.');
    const existing = el('skill-workflow').value.trim();
    const draft = existing ? ScoldDesktopWorkflow.validate(JSON.parse(existing)) : null;
    const parameter = el('windows-record-parameter').value.trim() || 'field_' + ((draft?.steps.length || 0) + 1);
    const step = ScoldDesktopWorkflow.fromControl(controls[Number(index)], type, parameter);
    const segment = { kind:'windows', version:1, windowTitle:current, steps:[step] };
    const result = ScoldDesktopWorkflow.appendWorkflow(draft, segment, {reuseParameters:true,...appendOptions()});
    el('skill-workflow').value = JSON.stringify(result, null, 2);
    updateDestinationsAfterAppend(result);
    if (!el('skill-text').value.trim()) el('skill-text').value = 'Run the guided Windows workflow in the selected app window.';
    status('Added ' + type + ' ' + step.name + '. Review and save the skill when finished.');
  };
  el('windows-record-check').onclick = handle(() => {
    const index = el('windows-record-control').value;
    if (index === '' || !current) throw Error('Inspect and choose a control first.');
    const draft = JSON.parse(el('skill-workflow').value || 'null');
    if (!draft || draft.kind !== 'windows') throw Error('Add steps for this window first.');
    const chosen=el('windows-record-destination').value;
    const matches=ScoldDesktopWorkflow.windowList(draft).filter(w=>chosen && !['auto','new'].includes(chosen) ? w.id===chosen : w.title===current);
    if (matches.length>1) throw Error('Choose the recorded window for this indicator.');
    const target = matches[0];
    if (!target) throw Error('Add steps for this window first.');
    const control = controls[Number(index)];
    const result = ScoldDesktopWorkflow.validate({ ...draft, expected:{ name:control.name, role:control.role, automationId:control.automationId,
      ...(draft.version===2 ? {windowId:target.id} : {}) } });
    el('skill-workflow').value = JSON.stringify(result, null, 2);
    status('Final indicator set to ' + control.name + '.');
  });
  el('windows-record-click').onclick = handle(() => add('click'));
  el('windows-record-type').onclick = handle(() => add('type'));
})();
