'use strict';
(() => {
  const el = id => document.getElementById('note-' + id);
  const panel = document.getElementById('meeting-notes-panel');
  let editing = '', source = 'manual', provider = '', sequence = 0, fetchSequence = 0, drafting = false, notes = [];
  const status = text => { el('status').textContent = text; };
  const button = (text, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.onclick = fn; return b; };
  const handle = fn => async () => { try { await fn(); } catch (error) { status(error.message || 'Meeting notes could not be updated.'); } };
  function addAction(item = {}) {
    if (el('actions').children.length >= 30) { status('A note can contain up to 30 action items.'); return; }
    const row = document.createElement('div'); row.className = 'note-action';
    for (const [key, label, max] of [['task','Action',500],['owner','Owner',160],['due','Due',100]]) {
      const wrapper = document.createElement('label'), input = document.createElement('input');
      wrapper.textContent = label; input.maxLength = max; input.value = item[key] || ''; input.dataset.field = key;
      wrapper.append(input); row.append(wrapper);
    }
    row.append(button('Remove action', () => row.remove())); el('actions').append(row);
  }
  function fill(note = {}) {
    el('title').value = note.title || ''; el('summary').value = note.summary || '';
    el('decisions').value = (note.decisions || []).join('\n'); el('followup').value = note.followUp || '';
    el('actions').replaceChildren(); (note.actions || []).forEach(addAction);
  }
  function render() {
    const query = el('search').value.trim().toLowerCase(); el('list').replaceChildren();
    for (const note of notes.filter(n => !query || JSON.stringify(n).toLowerCase().includes(query))) {
      const row = document.createElement('p'); row.textContent = note.title + ' · ' + new Date(note.updatedAt).toLocaleDateString() + ' ';
      row.append(button('Edit', () => { reset(); editing = note.id; source = note.source; fill(note); status('Editing saved notes.'); }));
      const remove = button('Delete', () => {
        if (remove.textContent !== 'Confirm delete') { remove.textContent = 'Confirm delete'; return; }
        void handle(async () => { await window.fluffy.agentState('remove', 'meetingNotes', note.id); if (editing === note.id) reset(); await load(); status('Meeting notes deleted.'); })();
      });
      row.append(remove); el('list').append(row);
    }
  }
  async function load() { notes = (await window.fluffy.agentState('list')).meetingNotes || []; render(); }
  function cancel() {
    if (!drafting) return;
    sequence++; drafting = false; el('draft').disabled = false; el('cancel').disabled = true;
    void window.fluffy.meetings('notes-cancel').catch(() => {});
  }
  function reset() {
    cancel(); fetchSequence++; editing = ''; source = 'manual'; fill(); el('source').value = 'manual'; el('source-fields').hidden = true;
    el('transcript').value = ''; el('record-id').value = ''; el('transcript-id').value = ''; el('consent').checked = false;
  }
  panel.ontoggle = handle(async () => {
    if (!panel.open) { cancel(); fetchSequence++; return; }
    provider = await window.fluffy.meetings('notes-provider'); el('provider').textContent = provider; await load();
  });
  panel.addEventListener('input', () => { if (drafting) { cancel(); status('Draft cancelled because the notes changed.'); } });
  el('source').onchange = () => {
    fetchSequence++; source = 'manual'; el('source-fields').hidden = el('source').value === 'manual';
    el('transcript').value = ''; el('consent').checked = false;
  };
  el('transcript').oninput = () => { fetchSequence++; source = 'manual'; el('consent').checked = false; };
  el('record-id').oninput = el('transcript-id').oninput = () => { fetchSequence++; };
  el('title').oninput = () => { el('consent').checked = false; };
  el('fetch').onclick = handle(async () => {
    const kind = el('source').value, record = el('record-id').value.trim(), transcript = el('transcript-id').value.trim();
    if (!['google-meet','teams'].includes(kind)) throw Error('Choose a connected transcript source.');
    const valid = kind === 'teams' ? /^[A-Za-z0-9_+=.-]{1,180}$/ : /^[\w-]{1,128}$/;
    if (!valid.test(record) || !valid.test(transcript) || ['.', '..'].includes(record) || ['.', '..'].includes(transcript)) throw Error('Enter valid meeting and transcript IDs.');
    const current = ++fetchSequence;
    el('fetch').disabled = true;
    try {
      const args = kind === 'teams' ? { meetingId: record, transcriptId: transcript }
        : { query: 'conferenceRecords/' + record + '/transcripts/' + transcript };
      const raw = await window.fluffy.connectors('run', kind === 'teams' ? 'teams' : 'gmeet', 'read', args);
      if (current !== fetchSequence) return;
      const result = JSON.parse(raw);
      const text = kind === 'teams' ? result.transcript : (result.entries || []).map(entry =>
        (entry.participant ? entry.participant + ': ' : '') + entry.text).join('\n');
      if (!text) throw Error('No transcript text was returned. Check the IDs and account permissions.');
      if (text.length > 24000) throw Error('Transcript exceeds 24,000 characters. Paste a relevant section instead.');
      el('transcript').value = text; el('consent').checked = false; source = kind;
      status(result.truncated || result.nextPageToken ? 'Retrieved a partial transcript. Review it before drafting.' : 'Transcript retrieved. Review it before drafting.');
    } finally { el('fetch').disabled = false; }
  });
  el('draft').onclick = handle(async () => {
    if (!el('consent').checked || !provider) throw Error('Confirm the model destination before drafting.');
    const payload = { title: el('title').value, transcript: el('transcript').value, source, provider, consent: true };
    if (!payload.title.trim() || !payload.transcript.trim()) throw Error('Enter a title and transcript first.');
    const current = ++sequence; drafting = true; el('draft').disabled = true; el('cancel').disabled = false; el('consent').checked = false;
    status('Drafting notes…');
    try {
      const result = await window.fluffy.meetings('notes-draft', payload);
      if (sequence !== current) return;
      fill(result); status('Draft ready. Review and edit it before saving.');
    } finally { if (sequence === current) { drafting = false; el('draft').disabled = false; el('cancel').disabled = true; } }
  });
  el('cancel').onclick = () => { cancel(); status('Draft cancelled.'); };
  el('add-action').onclick = () => addAction();
  el('save').onclick = handle(async () => {
    cancel(); fetchSequence++;
    const actions = [...el('actions').children].map(row => Object.fromEntries([...row.querySelectorAll('input')].map(i => [i.dataset.field, i.value])));
    const note = { id: editing || undefined, title: el('title').value, summary: el('summary').value,
      decisions: el('decisions').value.split('\n').map(x => x.trim()).filter(Boolean), actions, followUp: el('followup').value, source };
    const saved = await window.fluffy.agentState('save', 'meetingNotes', note); editing = saved.id;
    el('transcript').value = ''; el('consent').checked = false; await load(); status('Reviewed notes saved locally. Transcript was not saved.');
  });
  el('new').onclick = () => { reset(); status('Ready for new notes.'); };
  el('search').oninput = render;
})();
