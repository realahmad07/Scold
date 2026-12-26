'use strict';
// Runs one phase of the fresh-profile smoke test inside Electron.
const { app, BrowserWindow, globalShortcut, ipcMain } = require('electron');
const path = require('node:path');
const profile = process.argv.find(arg => arg.startsWith('--profile='))?.slice(10);
const phase = process.argv.find(arg => arg.startsWith('--phase='))?.slice(8);
if (!profile || !path.isAbsolute(profile) || !['first', 'restart'].includes(phase)) app.exit(1);
else {
  app.setPath('userData', profile);
  // Keep the test window out of the user's desktop and avoid registering shortcuts.
  app.on('browser-window-created', (_event, window) => {
    window.hide(); window.show = () => {}; window.showInactive = () => {};
  });
  globalShortcut.register = () => false;
  require('../main');
  const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
  app.whenReady().then(async () => {
    ipcMain.emit('fluffy:agent:show');
    const deadline = Date.now() + 30000;
    let window;
    while (Date.now() < deadline) {
      window = BrowserWindow.getAllWindows().find(w => w.getTitle() === 'Scold' && !w.webContents.isLoading());
      if (window) break;
      await delay(100);
    }
    if (!window) throw Error('Scold window did not load.');
    const result = await window.webContents.executeJavaScript(`(async () => {
      const settings = await window.fluffy.getSettings();
      const before = window.fluffy.chatStore('getConversation', 'smoke-profile');
      if (${JSON.stringify(phase)} === 'first') {
        window.fluffy.chatStore('setConversation', 'smoke-profile', [{role:'user',content:'Profile smoke fixture'}]);
        await window.fluffy.agentState('save', 'taskMetrics', { id:'smoke-complete', status:'completed', elapsedMs:100 });
        await window.fluffy.agentState('save', 'taskMetrics', { id:'smoke-failed', status:'failed', elapsedMs:200 });
        await window.fluffy.agentState('save', 'memory', { text:'North Meadow uses navy', kind:'project', scope:'project', label:'North Meadow' });
        await window.fluffy.agentState('save', 'meetingNotes', { title:'Project sync', summary:'Review the plan.',
          decisions:['Proceed'], actions:[{task:'Send plan', owner:'Alex', due:'Friday'}], transcript:'Do not retain' });
        const skill = await window.fluffy.agentState('save', 'skills', { name:'Weekly report', prompt:'Prepare the weekly report',
          workflow:[{ type:'navigate', url:'https://example.com/' }, { type:'type', selector:'#count', parameter:'count' }],
          inputs:{ count:{type:'number',required:false,default:2} } });
        await window.fluffy.agentState('save', 'skills', { id:skill.id, name:skill.name, prompt:'Updated report instructions', workflow:skill.workflow, inputs:skill.inputs });
        const restored = await window.fluffy.agentState('save', 'skills', { id:skill.id, restoreVersion:1 });
        await window.fluffy.agentState('save', 'skillRuns', { id:'fixture-run', skillId:skill.id, version:restored.version, status:'planned', elapsedMs:10 });
        const card = document.createElement('div'); document.body.append(card);
        const pending = runAgentTask('Prepare weekly report', [], card, 'plan');
        let use;
        for (let i = 0; i < 100 && !use; i++) {
          use = [...card.querySelectorAll('button')].find(button => button.textContent === 'Use Weekly report');
          if (!use) await new Promise(r => setTimeout(r, 50));
        }
        if (!use) throw Error('Skill suggestion did not appear.');
        use.click(); await pending; card.remove();
      }
      const state = await window.fluffy.agentState('list');
      const suggestion = await window.fluffy.agentState('discover-skills', 'Prepare weekly report');
      document.querySelector('#agent-tools-open').click();
      for (let i = 0; i < 100 && !document.querySelector('#agent-tools-dialog').open; i++) await new Promise(r => setTimeout(r, 50));
      const chartPoints = document.querySelectorAll('.task-duration-chart circle').length;
      const memoryVisible = document.querySelector('#memory-list').textContent.includes('project: North Meadow');
      const notesPanel = document.querySelector('#meeting-notes-panel'); notesPanel.open = true;
      for (let i = 0; i < 100 && !document.querySelector('#note-list button'); i++) await new Promise(r => setTimeout(r, 50));
      const noteVisible = document.querySelector('#note-list').textContent.includes('Project sync');
      document.querySelector('#note-list button')?.click();
      const noteEditable = document.querySelector('#note-summary').value === 'Review the plan.';
      document.querySelector('#agent-tools-dialog').close();
      const after = window.fluffy.chatStore('getConversation', 'smoke-profile');
      return { provider: settings.provider, configuredProviders: settings.configuredProviders.length,
        setupHintVisible: !document.querySelector('#setup-hint').hidden,
        before: before?.[0]?.content || null, after: after?.[0]?.content || null, chartPoints, noteVisible, noteEditable, memoryVisible,
        noteCount: state.meetingNotes.length, transcriptRetained: 'transcript' in (state.meetingNotes[0] || {}),
        skillVersion: state.skills[0]?.version, revisionCount: state.skills[0]?.revisions?.length,
        skillRuns: state.skillRuns?.length, suggested: suggestion?.name, inputType: state.skills[0]?.inputs?.count?.type };
    })()`);
    if (result.provider !== 'groq' || result.configuredProviders !== 0 || !result.setupHintVisible || result.chartPoints !== 2 ||
      !result.noteVisible || !result.noteEditable || !result.memoryVisible || result.noteCount !== 1 || result.transcriptRetained ||
      result.skillVersion !== 3 || result.revisionCount !== 3 || result.skillRuns !== 2 || result.suggested !== 'Weekly report' || result.inputType !== 'number' ||
      result.after !== 'Profile smoke fixture' || (phase === 'first' ? result.before !== null : result.before !== 'Profile smoke fixture'))
      throw Error('Fresh profile state did not match expectations.');
    console.log('SCOLD_PROFILE_RESULT ' + JSON.stringify({ phase, ...result }));
    app.quit();
  }).catch(error => { console.error(String(error.message).slice(0, 180)); app.exit(1); });
}
