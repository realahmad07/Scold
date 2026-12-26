'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { ipcMain } = require('electron');
const { renameSyncWithRetry } = require('./rename-retry');
const { validateWorkflow } = require('./workflow');
const desktopWorkflow = require('./desktop-workflow');
const { cleanLedger } = require('./decision-policy');
const { cleanTaskMetric } = require('./quality-metrics');

const cleanText = (value, max) => String(value || '').trim().slice(0, max);
class AgentState {
  constructor(file) {
    this.file = file;
    this.data = { memory: [], jobs: [], metrics: [], taskMetrics: [], mcpTasks: [], skills: [], schedules: [], preferences: {}, suggestions: [] };
    this.metricTimer = null; this.metricsDirty = false;
    try { Object.assign(this.data, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch (error) {
      if (error.code !== 'ENOENT') throw new Error('Could not read agent state. The existing file was preserved.');
    }
  }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const temporary = this.file + '.tmp';
    fs.writeFileSync(temporary, JSON.stringify(this.data, null, 2), 'utf8');
    renameSyncWithRetry(temporary, this.file);
    this.metricsDirty = false;
    if (this.metricTimer) { clearTimeout(this.metricTimer); this.metricTimer = null; }
  }
  recordMetric(metric) {
    this.data.metrics.unshift({ ...metric, id: randomUUID(), updatedAt: Date.now() });
    this.data.metrics.length = Math.min(this.data.metrics.length, 500);
    this.metricsDirty = true;
    if (!this.metricTimer) {
      this.metricTimer = setTimeout(() => { this.metricTimer = null; try { this.flushMetrics(); } catch {} }, 1000);
      this.metricTimer.unref?.();
    }
  }
  flushMetrics() { if (this.metricsDirty) this.save(); }
  put(collection, item, max = 100) {
    if (!Array.isArray(this.data[collection])) throw new Error('Unknown collection.');
    const id = cleanText(item.id, 100) || randomUUID();
    const value = { ...item, id, updatedAt: Date.now() };
    this.data[collection] = [value, ...this.data[collection].filter(row => row.id !== id)].slice(0, max);
    this.save();
    return value;
  }
  remove(collection, id) {
    if (!['memory', 'jobs', 'skills', 'schedules', 'suggestions'].includes(collection)) throw new Error('Unknown collection.');
    this.data[collection] = this.data[collection].filter(row => row.id !== id);
    this.save();
  }
  context() {
    const memory = this.data.memory.filter(row => row.enabled !== false).slice(0, 30).map(row => cleanText(row.text, 600));
    const writing = cleanText(this.data.preferences.writing, 2000);
    return [memory.length ? 'User-managed memory:\n' + memory.join('\n') : '', writing ? 'Writing preferences:\n' + writing : ''].filter(Boolean).join('\n\n');
  }
}
function registerAgentState(file) {
  const state = new AgentState(file);
  ipcMain.handle('fluffy:state:list', () => structuredClone(state.data));
  ipcMain.handle('fluffy:state:save', (_event, collection, item) => {
    if (!item || typeof item !== 'object') throw new Error('Invalid item.');
    if (collection === 'memory') {
      const text = cleanText(item.text, 600);
      if (!text) throw new Error('Enter a memory.');
      const kind = ['preference', 'correction', 'workflow'].includes(item.kind) ? item.kind : 'note';
      return state.put('memory', { id: item.id, text, kind, enabled: item.enabled !== false }, 50);
    }
    if (collection === 'skills') {
      const name = cleanText(item.name, 80), prompt = cleanText(item.prompt, 4000);
      if (!name || !prompt) throw new Error('A skill needs a name and instructions.');
      const workflow = item.workflow ? (item.workflow.kind === 'windows' ? desktopWorkflow.validate(item.workflow) : validateWorkflow(item.workflow)) : null;
      return state.put('skills', { id: item.id, name, prompt, ...(workflow ? { workflow } : {}) }, 50);
    }
    if (collection === 'jobs') {
      const prompt = cleanText(item.prompt, 16000);
      if (!prompt) throw new Error('A task needs a goal.');
      return state.put('jobs', { id: item.id, prompt, state: cleanText(item.state, 30), kind: item.kind === 'desktop' ? 'desktop' : 'task',
        ...(item.kind === 'desktop' && item.desktop ? { desktop: {
          version: 1, taskId: cleanText(item.id, 100), startedAt: Number(item.desktop.startedAt) || Date.now(), firstActionMs: typeof item.desktop.firstActionMs === 'number' ? Math.max(0,item.desktop.firstActionMs) : null, waitAttempts: Math.max(0,Number(item.desktop.waitAttempts) || 0), text: prompt.slice(0, 8000), mode: cleanText(item.mode, 20),
          handoffs: Math.max(0, Number(item.desktop.handoffs) || 0), nextApp: cleanText(item.desktop.nextApp,100), handoffContext: cleanText(item.desktop.handoffContext,6000),
          fullDesktop: item.desktop.fullDesktop === true, displayId: cleanText(item.desktop.displayId, 100),
          sourceId: cleanText(item.desktop.sourceId, 200), spaceId: cleanText(item.spaceId, 100),
          progress: (item.desktop.progress || []).slice(-40).map(x => cleanText(x, 600)),
          pendingDirections: (item.desktop.pendingDirections || []).slice(-8).map(x => cleanText(x, 600)),
          currentAction: cleanText(item.currentStep, 240), state: cleanText(item.state, 30), updatedAt: Date.now()
        } } : {}),
        currentStep: cleanText(item.currentStep, 240), spaceId: cleanText(item.spaceId, 100),
        mode: cleanText(item.mode, 20), workspaceContext: cleanText(item.workspaceContext, 6000),
        history: (Array.isArray(item.history) ? item.history : []).slice(-12).map(row => ({
          role: row.role === 'assistant' ? 'assistant' : 'user', content: cleanText(row.content, 4000) })),
        round: Number(item.round) || 0, ledger: cleanLedger(item.ledger), startedAt: Number(item.startedAt) || Date.now(), firstActionMs: typeof item.firstActionMs === 'number' ? Math.max(0,item.firstActionMs) : null, observations: (item.observations || []).slice(-10).map(x => cleanText(x, 2000)) }, 100);
    }
    if (collection === 'taskMetrics') {
      const metric = cleanTaskMetric(item);
      const calls = state.data.metrics.filter(row => row.taskId === metric.id);
      const known = calls.map(row => row.cost).filter(value => typeof value === 'number' && value >= 0);
      return state.put('taskMetrics', { ...metric, calls: calls.reduce((n,row) => n + (row.calls || 1), 0),
        retries: metric.retries + calls.reduce((n,row) => n + (row.retries || 0), 0),
        cost: known.length ? known.reduce((a,b) => a+b,0) : null }, 500);
    }
    if (collection === 'metrics') return state.put('metrics', {
      provider: cleanText(item.provider, 60), task: cleanText(item.task, 50),
      ms: Math.max(0, Number(item.ms) || 0), success: item.success === true,
      retries: Math.max(0, Number(item.retries) || 0), cost: item.cost == null ? null : Math.max(0, Number(item.cost) || 0)
    }, 500);
    if (collection === 'suggestions') {
      const id = cleanText(item.id, 100), text = cleanText(item.text, 300), prompt = cleanText(item.prompt, 1000);
      if (!id || !text || !prompt) throw new Error('Invalid suggestion.');
      return state.put('suggestions', { id, text, prompt, fingerprint: cleanText(item.fingerprint, 2000), dismissed: item.dismissed === true }, 30);
    }
    if (collection === 'preferences') {
      if (Object.hasOwn(item, 'writing')) state.data.preferences.writing = cleanText(item.writing, 2000);
      if (typeof item.cursorOverlay === 'boolean') state.data.preferences.cursorOverlay = item.cursorOverlay;
      if (typeof item.proactive === 'boolean') state.data.preferences.proactive = item.proactive;
      state.save(); return state.data.preferences;
    }
    throw new Error('Unknown collection.');
  });
  ipcMain.handle('fluffy:state:remove', (_event, collection, id) => state.remove(collection, id));
  return state;
}
module.exports = { AgentState, registerAgentState };
