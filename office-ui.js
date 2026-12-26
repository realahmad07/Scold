let pendingOfficeContext = null;
let localOfficeFile = null;

function officeButton(label, action) {
  const button = document.createElement('button');
  button.type = 'button'; button.textContent = label; button.onclick = action; return button;
}
async function chooseOfficeFile(container, destination, run = null, local = false) {
  const panel = document.createElement('div'); panel.className = 'observation-preview office-picker'; panel.dataset.private = 'true';
  container.append(panel); panel.textContent = 'Finding open Office files…';
  try {
    const files = await window.fluffy.listOfficeDocuments();
    if (run?.stopped) { panel.remove(); return null; }
    panel.replaceChildren();
    if (!files.length) {
      panel.textContent = 'No open Word, Excel, or PowerPoint files were found. Open a file in Office and try again.';
      return null;
    }
    const select = document.createElement('select'); select.setAttribute('aria-label', 'Open Office file');
    let finish;
    select.append(new Option('Choose an open file…', ''));
    files.forEach(file => select.append(new Option(file.kind + ' · ' + file.name, file.id)));
    const preview = officeButton('Preview file', async () => {
      if (!select.value) return;
      preview.disabled = true;
      try {
        const file = await window.fluffy.previewOfficeDocument(select.value);
        if (run?.stopped) return finish(null);
        panel.replaceChildren();
        const label = document.createElement('p');
        label.textContent = file.kind + ' · ' + file.name + ' · ' + (local ? 'Use in your next request to ' : 'Send content to ') + destination + '.';
        const note = document.createElement('p'); note.textContent = file.complete ? 'Review the content below.' : 'Preview limited to the first 23,000 characters or the supported sheet and slide limits.';
        const text = document.createElement('pre'); text.textContent = file.text;
        panel.append(label, note, text, officeButton(local ? 'Use with next request' : 'Send content and continue', async () => {
          try {
            const selected = await window.fluffy.selectOfficeDocument(select.value);
            localOfficeFile = selected;
            showOfficeContext();
            finish({ ...file, ...selected });
          } catch (error) { toast(error.message); }
        }), officeButton('Cancel', () => finish(null)));
      } catch (error) { toast(error.message); preview.disabled = false; }
    });
    const cancel = officeButton('Cancel', () => finish(null));
    panel.append(select, preview, cancel);
    return await new Promise(resolve => {
      finish = value => {
        panel.remove();
        if (run && run.resolveChoice === finish) run.resolveChoice = null;
        resolve(value);
      };
      if (run) run.resolveChoice = finish;
    });
  } catch (error) { panel.textContent = error.message || 'Office files could not be listed.'; return null; }
}
function showOfficeContext() {
  const bar = $('#office-context');
  bar.hidden = !localOfficeFile;
  $('#office-context-label').textContent = pendingOfficeContext
    ? 'Next connected request · ' + pendingOfficeContext.kind + ' · ' + pendingOfficeContext.name
    : localOfficeFile ? 'Selected locally · ' + localOfficeFile.kind + ' · ' + localOfficeFile.name : '';
}
function isLocalOfficeCommand(text) { return /^\/office(?:\s|$)/i.test(text); }
function parseOfficeCommand(text, file) {
  if (!file) throw new Error('Choose an open file with Office first.');
  const command = text.replace(/^\/office\s*/i, '');
  if (/^save(?:\s+as)?$/i.test(command)) return { tool: 'save_office_document', args: { saveAs: /\s+as$/i.test(command) } };
  let match;
  if (file.kind === 'word' && (match = command.match(/^append\s+([\s\S]+)$/i)))
    return { tool: 'edit_office_document', args: { type: 'append_text', text: match[1] } };
  if (file.kind === 'word' && (match = command.match(/^replace\s+([\s\S]+?)\s+=>\s+([\s\S]*)$/i)))
    return { tool: 'edit_office_document', args: { type: 'replace_text', find: match[1], replacement: match[2] } };
  if (file.kind === 'excel' && (match = command.match(/^cell\s+(.+)!([A-Z]{1,3}[1-9]\d*)\s+=\s+([\s\S]+)$/i))) {
    const value = match[3], cell = { address: match[2].toUpperCase() };
    if (value.startsWith('=')) cell.formula = value;
    else cell.value = /^-?\d+(?:\.\d+)?$/.test(value) ? Number(value) : value;
    return { tool: 'edit_office_document', args: { type: 'set_cells', sheet: match[1], cells: [cell] } };
  }
  if (file.kind === 'excel' && (match = command.match(/^chart\s+(column|bar|line|pie)\s+([^!\r\n]{1,80})!([A-Z]{1,3}[1-9]\d{0,6}(?::[A-Z]{1,3}[1-9]\d{0,6})?)\s+=>\s+([\s\S]{1,160})$/i)))
    return { tool: 'edit_office_document', args: { type: 'create_chart', chartType: match[1].toLowerCase(), sheet: match[2].trim(), range: match[3].toUpperCase(), title: match[4].trim() } };
  if (file.kind === 'excel') {
    const pivot = parsePivotCommand(command);
    if (pivot) return { tool: 'edit_office_document', args: pivot };
  }
  if (file.kind === 'powerpoint' && (match = command.match(/^slide\s+([\s\S]+)$/i))) {
    const [title, ...bullets] = match[1].split('|').map(part => part.trim());
    return { tool: 'edit_office_document', args: { type: 'append_slide', title, bullets } };
  }
  throw new Error('Use /office append, replace, cell, chart, pivot, slide, save, or save as with a matching Office file.');
}
async function takeOfficeContext(local = false) {
  if (!pendingOfficeContext) return local ? localOfficeFile : null;
  const file = pendingOfficeContext;
  const destination = local ? file.destination : await window.fluffy.officeDestination();
  if (pendingOfficeContext !== file) return null;
  if (destination !== file.destination) {
    throw new Error('The model destination changed. Choose the Office file again before sending.');
  }
  pendingOfficeContext = null; showOfficeContext(); return file;
}
function initializeOfficePicker() {
  $('#office-open').onclick = async () => {
    if (activeAgentRun || activeScreenTask) { toast('Finish or stop the current task first.'); return; }
    $('#office-open').disabled = true;
    try {
      const destination = await window.fluffy.officeDestination();
      const answer = addMessage('assistant', 'Choose an open Office file.');
      const file = await chooseOfficeFile(answer, destination, null, true);
      if (!file) return;
      pendingOfficeContext = { ...file, destination };
      $('#task-method').value = 'tools'; $('#task-method').dispatchEvent(new Event('change'));
      showOfficeContext(); $('#agent-input').focus();
    } catch (error) { toast(error.message); }
    finally { $('#office-open').disabled = false; }
  };
  $('#office-context-remove').onclick = async () => {
    try {
      await window.fluffy.clearOfficeDocument();
      pendingOfficeContext = localOfficeFile = null; showOfficeContext();
    } catch (error) { toast(error.message); }
  };
}
async function runOfficeChange(stage, step, run) {
  const prepared = step.tool === 'save_office_document'
    ? await window.fluffy.prepareOfficeSave(step.args.saveAs === true)
    : await window.fluffy.prepareOfficeEdit(step.args);
  if (!prepared) { run.stopped = true; return null; }
  const panel = document.createElement('div'); panel.className = 'observation-preview'; panel.dataset.private = 'true';
  const label = document.createElement('p');
  label.textContent = step.tool === 'save_office_document'
    ? 'Save ' + prepared.name + ' to ' + prepared.target
    : prepared.description + ' · ' + prepared.name;
  panel.append(label);
  if (step.tool !== 'save_office_document') {
    if (prepared.before) {
      const before = document.createElement('pre'); before.textContent = 'Current content\n' + prepared.before; panel.append(before);
    }
    const after = document.createElement('pre'); after.textContent = 'Proposed change\n' + prepared.after; panel.append(after);
    const note = document.createElement('p'); note.textContent = 'This changes the open file in Office. Save separately when ready.'; panel.append(note);
  }
  stage.append(panel);
  try {
    if (run.stopped || !await chooseRunAction(panel, step.tool === 'save_office_document' ? 'Save file' : 'Apply edit', run)) return null;
    if (run.stopped) return null;
    const result = await window.fluffy.commitOfficeAction(prepared.id);
    if (localOfficeFile && localOfficeFile.name === prepared.name) {
      localOfficeFile = { ...localOfficeFile, name: result.name }; showOfficeContext();
    }
    if (result.verification?.sourceRange) {
      if (result.verification.pivotTableName) {
        return 'Created and verified PivotTable from ' + result.verification.sourceRange + ' in ' +
          result.verification.outputRange + ' using ' + result.verification.dataFields + ' value field(s).';
      }
      return 'Created and verified the ' + result.verification.title + ' chart from ' +
        result.verification.sourceRange + ' in ' + result.name + ' (' + result.verification.seriesCount + ' series).';
    }
    return (step.tool === 'save_office_document' ? 'Saved ' : 'Updated ') + result.name + '.';
  } finally { window.fluffy.discardOfficeAction(prepared.id); panel.remove(); }
}
