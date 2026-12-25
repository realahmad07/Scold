'use strict';
(() => {
  const el = id => document.getElementById(id);
  const api = (action, ...args) => window.fluffy.agentState(action, ...args);
  let editingMemory = '', editingSkill = '';
  const status = message => { el('agent-tools-status').textContent = message; };
  const button = (label, handler) => {
    const node = document.createElement('button'); node.type = 'button'; node.textContent = label; node.onclick = handler; return node;
  };
  async function refresh() {
    const state = await api('list');
    const connectors = await window.fluffy.connectors('list');
    el('connector-status').textContent = connectors.length ? 'Configured: ' + connectors.join(', ') : 'No services configured.';
    for (const id of ['memory-list', 'skill-list', 'job-list', 'metric-list']) el(id).replaceChildren();
    el('writing-text').value = state.preferences.writing || '';
    for (const item of state.memory) {
      const row = document.createElement('p'); row.textContent = item.text + ' ';
      row.append(button('Edit', () => { editingMemory = item.id; el('memory-text').value = item.text; el('memory-text').focus(); }),
        button(item.enabled ? 'Disable' : 'Enable', async () => { await api('save', 'memory', { ...item, enabled: !item.enabled }); await refresh(); }),
        button('Remove', async () => { await api('remove', 'memory', item.id); await refresh(); }));
      el('memory-list').append(row);
    }
    for (const item of state.skills) {
      const row = document.createElement('p'); row.textContent = '/skill ' + item.name + ' ';
      row.append(button('Edit', () => { editingSkill = item.id; el('skill-name').value = item.name; el('skill-text').value = item.prompt; }),
        button('Remove', async () => { await api('remove', 'skills', item.id); await refresh(); }));
      el('skill-list').append(row);
    }
    for (const job of state.jobs.slice(0, 20)) {
      const row = document.createElement('p'); row.textContent = job.state + ' · ' + job.prompt.slice(0, 100) + ' ';
      if (job.state !== 'completed') row.append(button('Resume', () => {
        if (typeof chatWorkIsActive === 'function' && chatWorkIsActive()) return status('Stop the active task first.');
        el('agent-tools-dialog').close();
        const card = document.createElement('div'); card.className = 'assistant-message'; card.dataset.role = 'assistant';
        el('agent-thread').append(card);
        runAgentTask(job.prompt, job.history || [], card, el('task-mode').value, null, { ...job, taskId: job.id, version: 1 });
      }), button('Remove', async () => { await api('remove', 'jobs', job.id); await refresh(); }));
      el('job-list').append(row);
    }
    const groups = new Map();
    for (const m of state.metrics) {
      const key = m.provider + ' / ' + m.task;
      const group = groups.get(key) || { count: 0, ok: 0, ms: 0 };
      group.count++; group.ok += Number(m.success); group.ms += m.ms; groups.set(key, group);
    }
    for (const [key, g] of groups) {
      const row = document.createElement('p'); row.textContent = key + ' · ' + g.ok + '/' + g.count +
        ' successful · ' + Math.round(g.ms / g.count) + ' ms average';
      el('metric-list').append(row);
    }
  }
  const handle = fn => async event => {
    event?.preventDefault();
    try { await fn(event); } catch (error) { status(error.message || 'Could not update agent data.'); }
  };
  el('agent-tools-open').onclick = handle(async () => { await refresh(); status(''); el('agent-tools-dialog').showModal(); });
  el('agent-tools-close').onclick = () => el('agent-tools-dialog').close();
  el('memory-form').onsubmit = handle(async () => {
    await api('save', 'memory', { id: editingMemory, text: el('memory-text').value });
    editingMemory = ''; el('memory-text').value = ''; await refresh(); status('Memory saved.');
  });
  el('writing-form').onsubmit = handle(async () => {
    await api('save', 'preferences', { writing: el('writing-text').value }); status('Preferences saved.');
  });
  el('connector-form').onsubmit = handle(async () => {
    const token = el('connector-token').value;
    await window.fluffy.connectors('save', el('connector-name').value, token);
    el('connector-token').value = ''; await refresh(); status('Connector token saved.');
  });
  el('skill-form').onsubmit = handle(async () => {
    await api('save', 'skills', { id: editingSkill, name: el('skill-name').value, prompt: el('skill-text').value });
    editingSkill = ''; el('skill-name').value = ''; el('skill-text').value = ''; await refresh(); status('Skill saved. Use /skill name -- parameters.');
  });
  el('skills-export').onclick = handle(async () => {
    const state = await api('list');
    const contents = JSON.stringify({ schema: 'scold.skills.v1', skills: state.skills.map(({ name, prompt }) => ({ name, prompt })) }, null, 2);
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
      normalized.push({ name, prompt, id: existing.skills.find(item => item.name.toLocaleLowerCase() === key)?.id });
    }
    const newNames = normalized.filter(item => !item.id).length;
    if (existing.skills.length + newNames > 50) throw new Error('Remove a few saved skills before importing this file. Scold stores up to 50 skills.');
    for (const skill of normalized) await api('save', 'skills', skill);
    const imported = normalized.length;
    await refresh(); status(imported + ' skill' + (imported === 1 ? '' : 's') + ' imported.');
  });
  const record = type => window.fluffy.browserAction({ type, background: false, sessionId: 'workflow-recording', browser: 'chrome' });
  el('record-start').onclick = handle(async () => {
    await record('record_start'); el('record-start').disabled = true; el('record-stop').disabled = false;
    status('Recording browser clicks and page addresses. Finish here when ready.');
  });
  el('record-stop').onclick = handle(async () => {
    const result = await record('record_stop');
    el('record-start').disabled = false; el('record-stop').disabled = true;
    el('skill-text').value = 'Follow these browser steps. Supply any missing text from the user.\n' +
      result.steps.map((step, i) => (i + 1) + '. ' + (step.type === 'navigate' ? 'Open ' + step.url : 'Click ' + step.text)).join('\n');
    status('Recording copied to workflow instructions. Review and save it.');
  });
})();
