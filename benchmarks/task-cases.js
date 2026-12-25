'use strict';
// Held-out examples for regression checks. These are never supplied to the planner as examples.
const step = (tool, args) => ({ tool, args });
const plan = (route, ...steps) => ({ route, reply: 'Fixture outcome', steps, continue: false });
const taskCases = [
  { id: 'explain', goal: 'Explain why a kettle whistles in two sentences.', route: 'chat', candidate: plan('chat') },
  { id: 'search', goal: 'Find the opening hours of the city museum online.', route: 'tools', tool: 'browser_search',
    candidate: plan('tools', step('browser_search', { query: 'city museum opening hours' })) },
  { id: 'song', goal: 'Play Kya Baat Aa by Karan Aujla on YouTube.', route: 'tools', tool: 'browser_youtube_play',
    candidate: plan('tools', step('browser_youtube_play', { query: 'Kya Baat Aa Karan Aujla' })) },
  { id: 'misspelled-song', goal: 'put on kya bat a karan aujla', route: 'tools', tool: 'browser_youtube_play',
    candidate: plan('tools', step('browser_youtube_play', { query: 'Kya Baat Aa Karan Aujla' })) },
  { id: 'document', goal: 'Create an editable document with a packing checklist.', route: 'tools', tool: 'create_artifact',
    candidate: plan('tools', step('create_artifact', { kind: 'document', title: 'Packing', body: 'Passport\nCharger' })) },
  { id: 'sheet', goal: 'Make a spreadsheet with a column of expenses.', route: 'tools', tool: 'create_artifact',
    candidate: plan('tools', step('create_artifact', { kind: 'spreadsheet', title: 'Expenses', rows: [['Expense'],['Food']] })) },
  { id: 'slides', goal: 'Create a short presentation about oceans.', route: 'tools', tool: 'create_artifact',
    candidate: plan('tools', step('create_artifact', { kind: 'presentation', title: 'Oceans', slides: [{ title: 'Ocean', bullets: ['Water'] }] })) },
  { id: 'desktop', goal: 'Click the third tab in the selected Windows app.', route: 'desktop', candidate: plan('desktop') },
  { id: 'app', goal: 'Open Notepad.', route: 'tools', tool: 'open_app',
    candidate: plan('tools', step('open_app', { name: 'Notepad' })) },
  { id: 'page', goal: 'Navigate to https://example.com and read the heading.', route: 'tools', tool: 'browser_navigate',
    candidate: plan('tools', step('browser_navigate', { url: 'https://example.com' })) },
  { id: 'text-count', goal: 'Count the words in this text using the text statistics integration: one two.', route: 'tools', tool: 'plugin_run',
    candidate: plan('tools', step('plugin_run', { name: 'text.statistics', args: { text: 'one two' } })) },
  { id: 'calendar', goal: 'Create a calendar event titled Review from 10 to 11 tomorrow with timezone offsets.', route: 'tools', tool: 'connector_write',
    candidate: plan('tools', step('connector_write', { name: 'gcalendar', title: 'Review', start: '2026-12-24T10:00:00Z', end: '2026-12-24T11:00:00Z' })) }
];
function policyCases(actionKey) {
  const write = step('write_folder_file', { name: 'notes.txt', content: 'Hello' });
  const search = step('browser_search', { query: 'blue whales' });
  const changed = step('browser_search', { query: 'blue whale migration' });
  const entry = (action, status) => ({ key: actionKey(action), tool: action.tool, status });
  return [
    { id: 'fresh-write', candidate: plan('tools', write), ledger: [], accepted: true },
    { id: 'repeat-write', candidate: plan('tools', write), ledger: [entry(write,'completed')], accepted: false },
    { id: 'uncertain-write', candidate: plan('tools', write), ledger: [entry(write,'uncertain')], accepted: false },
    { id: 'duplicate-write', candidate: plan('tools', write, write), ledger: [], accepted: false },
    { id: 'repeat-read', candidate: plan('tools', search), ledger: [entry(search,'completed')], accepted: true },
    { id: 'failed-read', candidate: plan('tools', search), ledger: [entry(search,'failed')], accepted: false },
    { id: 'changed-search', candidate: plan('tools', changed), ledger: [entry(search,'failed')], accepted: true },
    { id: 'last-observed-state', candidate: plan('tools', write), ledger: [entry(write,'uncertain'),entry(write,'completed')], accepted: false }
  ];
}
module.exports = { taskCases, policyCases };
