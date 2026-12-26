'use strict';
(() => {
  const el = id => document.getElementById(id);
  const api = (action, ...args) => window.fluffy.agentState(action, ...args);
  let editingMemory = '', editingMemoryEnabled = true, editingSkill = '', configuredConnectors = [];
  function showConnectorStatus() {
    const name = el('connector-name').value;
    el('connector-status').textContent = configuredConnectors.includes(name)
      ? 'A token is saved for this service. Test the saved connection to check access.'
      : 'No token is saved for this service yet.';
    el('connector-test').disabled = !configuredConnectors.includes(name);
  }
  const status = message => { el('agent-tools-status').textContent = message; };
  function updateMemoryScope() {
    const scoped = ['project', 'application', 'folder'].includes(el('memory-scope').value);
    el('memory-label').disabled = !scoped; el('memory-label').required = scoped;
  }
  function resetMemory() {
    editingMemory = ''; editingMemoryEnabled = true; el('memory-text').value = ''; el('memory-label').value = '';
    el('memory-kind').value = 'note'; el('memory-scope').value = 'topic'; updateMemoryScope();
  }
  el('memory-scope').onchange = updateMemoryScope;
  el('memory-reset').onclick = resetMemory;
  const button = (label, handler) => {
    const node = document.createElement('button'); node.type = 'button'; node.textContent = label; node.onclick = handler; return node;
  };
  function taskDurationChart(rows) {
    const { points, maxMs } = ScoldQuality.taskDurationSeries(rows);
    if (!points.length) return null;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 320 92'); svg.setAttribute('class', 'task-duration-chart');
    svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Recent task durations, oldest to newest. Green completed, red failed.');
    const line = document.createElementNS(ns, 'path'); line.setAttribute('d', 'M 8 6 V 82 H 312');
    line.setAttribute('class', 'task-chart-axis'); svg.append(line);
    for (const point of points) {
      const dot = document.createElementNS(ns, 'circle');
      dot.setAttribute('cx', String(12 + point.x * 296)); dot.setAttribute('cy', String(8 + point.y * 70));
      dot.setAttribute('r', '3'); dot.setAttribute('class', 'task-chart-' + point.status);
      const title = document.createElementNS(ns, 'title');
      title.textContent = (point.at ? new Date(point.at).toLocaleString() + ' · ' : '') + point.status + ' · ' + Math.round(point.elapsedMs) + ' ms';
      dot.append(title); svg.append(dot);
    }
    const figure = document.createElement('figure'); figure.className = 'task-chart'; figure.append(svg);
    const caption = document.createElement('figcaption');
    caption.textContent = 'Last ' + points.length + ' finished tasks · oldest to newest · scale 0–' + Math.round(maxMs) + ' ms · green completed, red failed';
    figure.append(caption); return figure;
  }
  async function refresh() {
    const state = await api('list');
    configuredConnectors = await window.fluffy.connectors('list');
    showConnectorStatus();
    for (const id of ['memory-list', 'skill-list', 'job-list', 'metric-list', 'task-metric-list']) el(id).replaceChildren();
    el('writing-text').value = state.preferences.writing || '';
    el('memory-retention').value = state.preferences.memoryRetentionDays || 0;
    el('cursor-overlay-enabled').checked = state.preferences.cursorOverlay !== false;
    el('ask-irreversible').checked = state.preferences.askIrreversible !== false;
    el('pause-on-input').checked = state.preferences.pauseOnInput !== false;
    el('proactive-enabled').checked = state.preferences.proactive === true;
    renderSuggestions(state.suggestions || []);
    for (const item of state.memory) {
      const scope = item.scope || (item.kind === 'preference' ? 'global' : 'topic');
      const row = document.createElement('p'); row.textContent = (item.kind || 'note') + ' · ' + scope + (item.label ? ': ' + item.label : '') + ' · ' + item.text + ' ';
      row.append(button('Edit', () => { editingMemory = item.id; editingMemoryEnabled = item.enabled !== false; el('memory-text').value = item.text; el('memory-kind').value = item.kind || 'note';
        el('memory-scope').value = scope; el('memory-label').value = item.label || ''; updateMemoryScope(); el('memory-text').focus(); }),
        button(item.enabled ? 'Disable' : 'Enable', async () => { await api('save', 'memory', { ...item, enabled: !item.enabled }); await refresh(); }),
        button('Remove', async () => { await api('remove', 'memory', item.id); await refresh(); }));
      el('memory-list').append(row);
    }
    for (const item of state.skills) {
      const row = document.createElement('div'); row.textContent = '/skill ' + item.name + ' · version ' + (item.version || 1) + ' ';
      row.append(button('Edit', () => { editingSkill = item.id; el('skill-name').value = item.name; el('skill-text').value = item.prompt;
        el('skill-workflow').value = item.workflow ? JSON.stringify(item.workflow, null, 2) : '';
        el('skill-inputs').value = item.inputs ? JSON.stringify(item.inputs, null, 2) : ''; }),
        button('Remove', async () => { await api('remove', 'skills', item.id); await refresh(); }));
      const history = document.createElement('details'), title = document.createElement('summary');
      title.textContent = 'Versions and runs'; history.append(title);
      for (const revision of [...(item.revisions || [])].reverse()) {
        const detail = document.createElement('details'), label = document.createElement('summary'), content = document.createElement('pre');
        label.textContent = 'Version ' + revision.version + (revision.version === item.version ? ' · current' : '') + ' · ' + new Date(revision.at).toLocaleString();
        content.textContent = JSON.stringify({ name: revision.name, prompt: revision.prompt, workflow: revision.workflow, inputs: revision.inputs }, null, 2);
        detail.append(label, content);
        if (revision.version !== item.version) detail.append(button('Restore as new version', handle(async () => {
          await api('save', 'skills', { id: item.id, restoreVersion: revision.version }); await refresh(); status('Skill version restored.');
        })));
        history.append(detail);
      }
      const runs = (state.skillRuns || []).filter(run => run.skillId === item.id).slice(0, 10);
      if (!runs.length) { const note = document.createElement('p'); note.textContent = 'No recorded runs yet.'; history.append(note); }
      for (const run of runs) {
        const note = document.createElement('p'); note.textContent = new Date(run.updatedAt).toLocaleString() + ' · v' + run.version +
          ' · ' + run.status.replaceAll('_', ' ') + ' · ' + Math.round(run.elapsedMs / 1000) + 's'; history.append(note);
      }
      row.append(history);
      el('skill-list').append(row);
    }
    for (const job of state.jobs.slice(0, 20)) {
      const row = document.createElement('p'); row.textContent = job.state + ' · ' + job.prompt.slice(0, 100) + ' ';
      if (job.state !== 'completed') row.append(button('Resume', () => {
        if (typeof chatWorkIsActive === 'function' && chatWorkIsActive()) return status('Stop the active task first.');
        if (job.kind === 'desktop') {
          if (job.spaceId !== (activeSpaceId || 'personal')) return status('Switch to the task’s Space before resuming.');
          if (!job.desktop) return status('This desktop checkpoint is unavailable.');
          el('agent-tools-dialog').close(); restoreScreenTaskCheckpoint(job.desktop); return;
        }
        el('agent-tools-dialog').close();
        const card = document.createElement('div'); card.className = 'assistant-message'; card.dataset.role = 'assistant';
        el('agent-thread').append(card);
        runAgentTask(job.prompt, job.history || [], card, el('task-mode').value, null, { ...job, taskId: job.id, version: 1 });
      }), button('Remove', async () => { await api('remove', 'jobs', job.id); await refresh(); }));
      el('job-list').append(row);
    }
    const summary = ScoldQuality.summarizeTasks(state.taskMetrics || []);
    const taskRow = document.createElement('p');
    const ms = value => value == null ? '—' : Math.round(value) + ' ms';
    taskRow.textContent = summary.completed + ' completed · ' + summary.failed + ' failed · ' +
      (summary.successRate == null ? '—' : Math.round(summary.successRate * 100) + '% success') +
      ' · median ' + ms(summary.medianMs) + ' · p95 ' + ms(summary.p95Ms) + ' · ' + summary.retries + ' retries' +
      ' · first action median ' + ms(summary.firstActionMedianMs) + ' / p95 ' + ms(summary.firstActionP95Ms) + ' (' + summary.firstActionCount + ' measured)' +
      ' · ' + summary.calls + ' model calls' +
      ' · reported cost ' + (summary.cost == null ? 'unavailable' : summary.cost.toFixed(4) + ' (' + summary.costKnown + ' tasks with cost data)') +
      ' · cost per success ' + (summary.costPerSuccess == null ? 'unavailable' : summary.costPerSuccess.toFixed(4));
    el('task-metric-list').append(taskRow);
    const chart = taskDurationChart(state.taskMetrics || []);
    if (chart) el('task-metric-list').append(chart);
    const groups = new Map();
    for (const m of state.metrics) {
      const key = m.provider + ' / ' + m.task;
      const group = groups.get(key) || { count: 0, ok: 0, times: [] };
      group.count++; group.ok += Number(m.success); group.times.push(m.ms); groups.set(key, group);
    }
    for (const [key, g] of groups) {
      const row = document.createElement('p'); row.textContent = key + ' · ' + g.ok + '/' + g.count +
        ' successful · median ' + ms(ScoldQuality.percentile(g.times,.5)) + ' · p95 ' + ms(ScoldQuality.percentile(g.times,.95));
      el('metric-list').append(row);
    }
  }
  const handle = fn => async event => {
    event?.preventDefault();
    try { await fn(event); } catch (error) { status(error.message || 'Could not update agent data.'); }
  };
  function renderMeetings(result) {
    el('meeting-status').textContent = (result.running ? 'Monitoring while Scold is open.' : 'Monitoring stopped.') +
      (result.checkedAt ? ' Last checked ' + new Date(result.checkedAt).toLocaleTimeString() + '.' : '') +
      (result.errors.length ? ' ' + result.errors.join(' ') : '');
    const list = el('meeting-list'); list.replaceChildren();
    for (const meeting of result.meetings) {
      const row = document.createElement('p');
      row.textContent = new Date(meeting.startsAt).toLocaleString() + ' · ' + meeting.title + ' · ' + meeting.provider + ' · ' + meeting.state;
      if (meeting.joinAvailable) row.append(' ', button('Open meeting', async () => {
        const result = await window.fluffy.meetings('open', meeting.id);
        status(result.opened ? 'Opened the ' + result.provider + ' meeting. Scold has not joined or spoken in the call.' : 'Meeting could not be opened.');
      }));
      list.append(row);
    }
  }
  el('meeting-select-calendars').onclick = handle(async () => {
    const providers = await window.fluffy.meetings('calendars');
    const area = el('meeting-calendar-choices'); area.replaceChildren();
    const names = { gcalendar: 'Google Calendar', outlook: 'Outlook calendar' };
    if (!providers.length) {
      area.textContent = 'Connect Google Calendar or Outlook first.';
      return;
    }
    for (const provider of providers) {
      const group = document.createElement('fieldset'), legend = document.createElement('legend');
      legend.textContent = names[provider.provider] || provider.provider; group.append(legend);
      if (provider.error) { const note = document.createElement('p'); note.textContent = provider.error; group.append(note); }
      for (const calendar of provider.calendars) {
        const label = document.createElement('label'), input = document.createElement('input');
        input.type = 'checkbox'; input.checked = calendar.selected; input.value = calendar.id;
        input.dataset.meetingCalendarProvider = provider.provider;
        label.append(input, document.createTextNode(' ' + calendar.name + (calendar.primary ? ' · Primary' : '')));
        group.append(label);
      }
      area.append(group);
    }
    area.append(button('Save calendar selection', handle(async () => {
      const selection = {};
      for (const provider of providers) if (!provider.error)
        selection[provider.provider] = [...area.querySelectorAll('input[data-meeting-calendar-provider="' + provider.provider + '"]:checked')].map(input => input.value);
      await window.fluffy.meetings('select-calendars', selection);
      area.replaceChildren();
      status('Calendar selection saved.');
      renderMeetings(await window.fluffy.meetings('status'));
    })));
  });
  for (const action of ['start', 'stop', 'refresh']) {
    el('meeting-' + action).onclick = handle(async () => renderMeetings(await window.fluffy.meetings(action)));
  }
  setInterval(async () => {
    if (!el('agent-tools-dialog').open) return;
    try { renderMeetings(await window.fluffy.meetings('status')); } catch {}
  }, 15000);
  let scanning = false;
  function renderSuggestions(items) {
    const list = el('suggestions-list'); list.replaceChildren();
    for (const item of items.filter(item => !item.dismissed)) {
      const row = document.createElement('p'); row.textContent = item.text + ' ';
      row.append(button('Start task', () => {
        if (typeof chatWorkIsActive === 'function' && chatWorkIsActive()) return status('Stop the active task first.');
        el('agent-tools-dialog').close(); void sendTask(item.prompt);
      }), button('Dismiss', async () => { await api('save', 'suggestions', { ...item, dismissed: true }); await refresh(); }));
      list.append(row);
    }
  }
  async function scanActivity() {
    if (scanning) return;
    scanning = true;
    try {
      const names = await window.fluffy.connectors('list');
      const previous = (await api('list')).suggestions || [];
      let checked = 0, failed = 0;
      for (const name of names.filter(n => ScoldSuggestions.sources[n])) {
        try {
          const raw = await window.fluffy.connectors('run', name, 'read', { query: ScoldSuggestions.sources[name].query || '', summaryOnly: true });
          checked++;
          const suggestion = ScoldSuggestions.makeSuggestion(name, raw);
          const old = previous.find(item => item.id === 'activity-' + name);
          if (suggestion && !(old?.dismissed && old.fingerprint === suggestion.fingerprint)) await api('save', 'suggestions', suggestion);
          if (!suggestion && old) await api('remove', 'suggestions', old.id);
        } catch { failed++; }
      }
      renderSuggestions((await api('list')).suggestions || []);
      status('Checked ' + checked + ' connection(s).' + (failed ? ' ' + failed + ' could not be checked.' : ''));
    } finally { scanning = false; }
  }
  el('ask-irreversible').onchange = handle(async () => api('save', 'preferences', { askIrreversible: el('ask-irreversible').checked }));
  el('pause-on-input').onchange = handle(async () => api('save', 'preferences', { pauseOnInput: el('pause-on-input').checked }));
  el('cursor-overlay-enabled').onchange = handle(async () => api('save', 'preferences', { cursorOverlay: el('cursor-overlay-enabled').checked }));
  el('proactive-enabled').onchange = handle(async () => {
    await api('save', 'preferences', { proactive: el('proactive-enabled').checked });
    if (el('proactive-enabled').checked) await scanActivity();
  });
  el('suggestions-scan').onclick = handle(scanActivity);
  setInterval(async () => {
    try { const state = await api('list'); if (state.preferences.proactive) await scanActivity(); } catch {}
  }, 15 * 60 * 1000);
  el('agent-tools-open').onclick = handle(async () => {
    await refresh(); renderMeetings(await window.fluffy.meetings('status')); status(''); el('agent-tools-dialog').showModal();
  });
  el('agent-tools-close').onclick = () => el('agent-tools-dialog').close();
  async function openConnectors() {
    if (el('agent-tools-dialog').open) el('agent-tools-dialog').close();
    el('connectors-dialog').showModal();
    el('connector-status').textContent = 'Checking saved connections…';
    try { configuredConnectors = await window.fluffy.connectors('list'); showConnectorStatus(); }
    catch (error) { el('connector-status').textContent = error.message || 'Could not load connections.'; }
  }
  el('connectors-open').onclick = openConnectors;
  el('connectors-open-tools').onclick = openConnectors;
  el('connectors-close').onclick = () => el('connectors-dialog').close();
  el('connectors-dialog').addEventListener('close', () => { el('connector-token').value = ''; });
  el('memory-form').onsubmit = handle(async () => {
    await api('save', 'memory', { id: editingMemory, text: el('memory-text').value, kind: el('memory-kind').value,
      scope: el('memory-scope').value, label: el('memory-label').value, enabled: editingMemoryEnabled });
    resetMemory(); await refresh(); status('Memory saved.');
  });
  el('memory-retention-form').onsubmit = handle(async () => {
    await api('save', 'preferences', { memoryRetentionDays: Number(el('memory-retention').value) });
    await refresh(); status('Retention saved. Expired memories were removed.');
  });
  el('writing-form').onsubmit = handle(async () => {
    await api('save', 'preferences', { writing: el('writing-text').value }); status('Preferences saved.');
  });
  el('connector-name').onchange = () => { el('connector-token').value = ''; showConnectorStatus(); };
  el('connector-form').onsubmit = async event => {
    event.preventDefault();
    const name = el('connector-name').value, token = el('connector-token').value, button = el('connector-save');
    button.disabled = true; el('connector-status').textContent = 'Saving the selected service token…';
    try {
      await window.fluffy.connectors('save', name, token);
      if (el('connector-name').value === name && el('connector-token').value === token) el('connector-token').value = '';
      await refresh();
      if (el('connector-name').value === name) el('connector-status').textContent = 'Token saved. Test the connection to check access.';
    } catch (error) {
      if (el('connector-name').value === name) el('connector-status').textContent = error.message || 'Could not save the token.';
    } finally { button.disabled = false; }
  };
  el('connector-test').onclick = async () => {
    const name = el('connector-name').value, button = el('connector-test');
    button.disabled = true; el('connector-status').textContent = 'Testing the saved connection…';
    try {
      const query = name === 'slack' || name === 'dropbox' ? 'test' : name === 'gmeet' ? 'conferenceRecords' : '';
      await window.fluffy.connectors('run', name, 'read', { query });
      if (el('connector-name').value === name) el('connector-status').textContent = 'The saved connection responded successfully.';
    } catch (error) {
      if (el('connector-name').value === name) el('connector-status').textContent = error.message || 'Connection test failed.';
    } finally { button.disabled = !configuredConnectors.includes(el('connector-name').value); }
  };
  el('skill-form').onsubmit = handle(async () => {
    const raw = el('skill-workflow').value.trim();
    const workflow = raw ? normalizeSkillWorkflow(JSON.parse(raw)) : null;
    const rawInputs = el('skill-inputs').value.trim(), inputs = rawInputs ? JSON.parse(rawInputs) : undefined;
    await api('save', 'skills', { id: editingSkill, name: el('skill-name').value, prompt: el('skill-text').value, workflow, inputs });
    editingSkill = ''; el('skill-name').value = ''; el('skill-text').value = ''; el('skill-workflow').value = ''; el('skill-inputs').value = ''; await refresh(); status('Skill saved. Use /skill name -- parameters.');
  });
  el('skills-export').onclick = handle(async () => {
    const state = await api('list');
    const contents = JSON.stringify({ schema: 'scold.skills.v1', skills: state.skills.map(({ name, prompt, workflow, inputs }) => ({ name, prompt, ...(workflow ? { workflow } : {}), ...(inputs ? { inputs } : {}) })) }, null, 2);
    const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'scold-skills.json'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status('Skills exported. Keep the file somewhere you can find it.');
  });
  el('skills-import-button').onclick = () => el('skills-import-file').click();
  el('skills-import-file').onchange = handle(async event => {
    const file = event.target.files?.[0];
    if (!file) return;
    event.target.value = '';
    if (file.size > 512000) throw new Error('That skills file is larger than 500 KB.');
    const data = JSON.parse(await file.text());
    const skills = Array.isArray(data) ? data : data?.schema === 'scold.skills.v1' ? data.skills : null;
    if (!Array.isArray(skills) || skills.length > 50) throw new Error('Choose a valid Scold skills file with at most 50 skills.');
    const existing = await api('list'), normalized = [], names = new Set();
    for (const skill of skills) {
      const name = String(skill?.name || '').trim(), prompt = String(skill?.prompt || '').trim();
      if (!name || name.length > 80 || !prompt || prompt.length > 4000)
        throw new Error('Every skill needs a name of up to 80 characters and instructions of up to 4,000 characters.');
      const key = name.toLocaleLowerCase();
      if (names.has(key)) throw new Error('The file contains duplicate skill names.');
      names.add(key);
      normalized.push({ name, prompt, ...(skill.workflow ? { workflow: normalizeSkillWorkflow(skill.workflow) } : {}), ...(skill.inputs ? { inputs: skill.inputs } : {}),
        id: existing.skills.find(item => item.name.toLocaleLowerCase() === key)?.id });
    }
    const newNames = normalized.filter(item => !item.id).length;
    if (existing.skills.length + newNames > 50) throw new Error('Remove a few saved skills before importing this file. Scold stores up to 50 skills.');
    for (const skill of normalized) await api('save', 'skills', skill);
    const imported = normalized.length;
    await refresh(); status(imported + ' skill' + (imported === 1 ? '' : 's') + ' imported.');
  });
  function normalizeSkillWorkflow(value) {
    return value?.kind === 'windows' ? ScoldDesktopWorkflow.validate(value) : ScoldWorkflow.validateWorkflow(value);
  }
  const record = type => window.fluffy.browserAction({ type, background: false, sessionId: 'workflow-recording', browser: 'chrome' });
  el('record-start').onclick = handle(async () => {
    await record('record_start'); el('record-start').disabled = true; el('record-stop').disabled = false;
    status('Recording browser clicks and page addresses. Finish here when ready.');
  });
  el('record-stop').onclick = handle(async () => {
    const result = await record('record_stop');
    el('record-start').disabled = false; el('record-stop').disabled = true;
    const workflow = ScoldWorkflow.recordedWorkflow(result.steps);
    el('skill-workflow').value = JSON.stringify(workflow, null, 2);
    el('skill-text').value = 'Replay the recorded browser workflow. Supply the requested field parameters.';
    el('skill-name').focus();
    status('Recording ready. Name the skill, review the steps and save it.');
  });
})();
