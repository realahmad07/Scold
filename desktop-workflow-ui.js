'use strict';
// Windows demonstrations capture accessibility events only; unsupported apps keep the guided builder.
async function runDesktopWorkflow(workflow, supplied, answer, mode, run) {
  const w = ScoldDesktopWorkflow.validate(workflow);
  if (mode === 'plan') {
    const p = document.createElement('p');
    p.textContent = 'Windows workflow: ' + w.steps.map(s => s.type + ' ' + s.name).join(' → ') + '. Nothing was changed.';
    answer.append(p); return;
  }
  const targets = await window.fluffy.listDesktopTargets();
  const form = document.createElement('form'); form.className = 'observation-preview'; form.dataset.private = 'true';
  const label = document.createElement('label'); label.textContent = 'Select the Windows app window for this workflow';
  const select = document.createElement('select'); select.required = true;
  select.append(new Option('Choose a window…', ''));
  for (const item of targets.windows || []) select.append(new Option(item.name, item.id));
  const suggested = globalThis.ScoldWindowTargets?.suggestWindow(targets.windows || [], w.windowTitle);
  if (suggested) select.value = suggested;
  label.append(select); form.append(label);
  const values = { ...supplied }, inputs = [];
  for (const field of ScoldDesktopWorkflow.parameters(w)) {
    if (typeof values[field.name] === 'string' && values[field.name]) continue;
    const fieldLabel = document.createElement('label'), input = document.createElement('input');
    fieldLabel.textContent = field.label + ' (' + field.name + ')'; input.required = true; input.maxLength = 4000;
    fieldLabel.append(input); form.append(fieldLabel); inputs.push({ name:field.name, input });
  }
  const go = document.createElement('button'), stop = document.createElement('button');
  go.type = 'submit'; go.textContent = 'Preview selected window'; stop.type = 'button'; stop.textContent = 'Stop';
  form.append(go, stop); answer.append(form);
  const sourceId = await new Promise(resolve => {
    const finish = value => { form.remove(); if (run.resolveChoice === finish) run.resolveChoice = null; resolve(value); };
    run.resolveChoice = finish;
    stop.onclick = () => { run.stopped = true; finish(null); };
    form.onsubmit = e => { e.preventDefault(); inputs.forEach(({name,input}) => { values[name] = input.value; }); finish(select.value); };
  });
  if (!sourceId || run.stopped) return false;
  for (const step of w.steps) if (step.type === 'type') ScoldDesktopWorkflow.actionFor(step,
    [{ id:0, name:step.name, role:step.role, automationId:step.automationId }], values);
  let capture = await window.fluffy.captureDesktopWindow(sourceId);
  const refreshCapture = async () => {
    if (capture?.captureId) window.fluffy.discardDesktopPreview(capture.captureId);
    capture = null;
    capture = await window.fluffy.captureDesktopWindow(sourceId);
  };
  let expectedWasVisible = false;
  if (w.expected) {
    try { ScoldDesktopWorkflow.resolveControl(w.expected, capture.elements); expectedWasVisible = true; } catch {}
  }
  try {
    const preview = document.createElement('div'), img = document.createElement('img'), note = document.createElement('p');
    img.className = 'screen-preview-image'; img.src = capture.image; img.alt = 'Local preview of the selected window';
    note.textContent = 'Run this Windows workflow in ' + capture.name + ' in the background. The preview stays on this PC.';
    preview.append(note, img); answer.append(preview);
    if (!await chooseRunAction(preview, 'Run Windows workflow', run)) return;
    preview.remove();
    for (const step of w.steps) {
      if (run.stopped) break;
      const control = await ScoldDesktopWorkflow.waitForControl(step, () => capture.elements, refreshCapture, () => run.stopped);
      if (run.stopped) break;
      if (!control) throw Error('The workflow control did not appear: ' + step.name + '. Inspect the window before retrying.');
      const action = ScoldDesktopWorkflow.actionFor(step, capture.elements, values, true);
      const row = document.createElement('p'); row.textContent = step.type + ' ' + step.name; answer.append(row);
      if ((mode === 'ask' || ScoldDesktopWorkflow.needsReview(step)) && !await chooseRunAction(row, 'Approve ' + step.name, run)) break;
      if (run.stopped) break;
      await window.fluffy.executeDesktopActions({ sourceId, width:capture.width, height:capture.height,
        backgroundControl:true, strictBackground:true, actions:[action] });
      row.textContent += ' · action sent';
      await refreshCapture();
    }
    if (run.stopped) { answer.append(document.createTextNode(' Workflow stopped. Inspect the window before resuming.')); return false; }
    if (w.expected && !expectedWasVisible) {
      try {
        const indicator = await ScoldDesktopWorkflow.waitForControl(w.expected, () => capture.elements, refreshCapture, () => run.stopped);
        if (!indicator) throw Error('Completion indicator not found.');
        answer.append(document.createTextNode(' Verified new visible indicator: ' + w.expected.name + '.')); return true;
      } catch {}
    }
    answer.append(document.createTextNode(expectedWasVisible ? ' Actions finished, but the selected completion indicator was already visible before the workflow. Inspect the app before repeating.' : ' Actions finished, but the final result was not verified. Inspect the app before repeating.'));
    return false;
  } finally { if (capture?.captureId) window.fluffy.discardDesktopPreview(capture.captureId); }
}

(function installWindowsRecording() {
  const el = id => document.getElementById(id);
  let current = null, steps = [], controls = [], recordingSession = '', recordingWindowName = '', recordingStarting = false;
  const status = text => { el('agent-tools-status').textContent = text; };
  const handle = fn => async () => { try { await fn(); } catch (e) { status(e.message || 'Windows workflow recording failed.'); } };
  el('windows-record-list').onclick = handle(async () => {
    const targets = await window.fluffy.listDesktopTargets(), select = el('windows-record-window');
    select.replaceChildren(new Option('Choose a window…', ''));
    for (const item of targets.windows || []) select.append(new Option(item.name, item.id));
    status('Choose an app window, then inspect its controls.');
  });
  el('windows-record-demo').onclick = handle(async () => {
    const sourceId = el('windows-record-window').value, select = el('windows-record-window');
    if (!sourceId) throw Error('Choose a window first.');
    if (recordingStarting) return;
    if (recordingSession) throw Error('A Windows workflow demonstration is already recording.');
    if (el('skill-workflow').value.trim()) throw Error('Clear the current workflow draft before recording a new demonstration.');
    recordingWindowName = select.options[select.selectedIndex]?.textContent || '';
    recordingStarting = true;
    el('windows-record-demo').disabled = true;
    try {
      const started = await window.fluffy.startDesktopWorkflowRecording(sourceId);
      recordingSession = started.sessionId;
      recordingStarting = false;
      el('windows-record-finish').disabled = false;
      status('Recording accessibility actions in ' + recordingWindowName + '. Typed text and keystrokes are not captured. Finish when the demonstration is complete.');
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
    const workflow = ScoldDesktopWorkflow.recordedDesktopWorkflow(recordingWindowName, result.events);
    el('skill-workflow').value = JSON.stringify(workflow, null, 2);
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
    const parameter = el('windows-record-parameter').value.trim() || 'field_' + (steps.length + 1);
    const step = ScoldDesktopWorkflow.fromControl(controls[Number(index)], type, parameter);
    const existing = el('skill-workflow').value.trim();
    let draft = existing ? JSON.parse(existing) : null;
    if (draft && (draft.kind !== 'windows' || draft.windowTitle !== current)) throw Error('Clear the existing workflow before starting a different window.');
    steps = draft ? ScoldDesktopWorkflow.validate(draft).steps : [];
    steps.push(step);
    const result = ScoldDesktopWorkflow.validate({ kind:'windows', version:1, windowTitle:current, steps });
    el('skill-workflow').value = JSON.stringify(result, null, 2);
    if (!el('skill-text').value.trim()) el('skill-text').value = 'Run the guided Windows workflow in the selected app window.';
    status('Added ' + type + ' ' + step.name + '. Review and save the skill when finished.');
  };
  el('windows-record-check').onclick = handle(() => {
    const index = el('windows-record-control').value;
    if (index === '' || !current) throw Error('Inspect and choose a control first.');
    const draft = JSON.parse(el('skill-workflow').value || 'null');
    if (!draft || draft.kind !== 'windows' || draft.windowTitle !== current) throw Error('Add steps for this window first.');
    const control = controls[Number(index)];
    const result = ScoldDesktopWorkflow.validate({ ...draft, expected:{ name:control.name, role:control.role, automationId:control.automationId } });
    el('skill-workflow').value = JSON.stringify(result, null, 2);
    status('Final indicator set to ' + control.name + '.');
  });
  el('windows-record-click').onclick = handle(() => add('click'));
  el('windows-record-type').onclick = handle(() => add('type'));
})();
