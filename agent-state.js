'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { ipcMain } = require('electron');
const { renameSyncWithRetry } = require('./rename-retry');
const { validateWorkflow } = require('./workflow');
const desktopWorkflow = require('./desktop-workflow');
const { cleanLedger } = require('./decision-policy');
const { cleanTaskMetric, taskModelUsage } = require('./quality-metrics');
const { reviseSkill, restoreSkill } = require('./skill-revisions');
const { suggestSkill } = require('./skill-discovery');
const skillInputs = require('./skill-inputs');
const { normalizeMeetingNote } = require('./meeting-notes');
const { memoryFields, retentionDays, expiredMemory, relevantMemories } = require('./memory-policy');

const cleanText = (value, max) => String(value || '').trim().slice(0, max);
class AgentState {
  constructor(file) {
    this.file = file;
    this.data = { memory: [], jobs: [], metrics: [], taskMetrics: [], mcpTasks: [], skills: [], skillRuns: [], meetingNotes: [], schedules: [], preferences: {}, suggestions: [] };
    this.metricTimer = null; this.metricsDirty = false;
    this.damagedCopy = '';
    this.load();
    this.pruneMemory();
  }
  load() {
    let raw;
    try { raw = fs.readFileSync(this.file, 'utf8'); } catch (error) {
      if (error.code === 'ENOENT') return;
      // The file may be intact but locked. Never replace what could not be read.
      throw new Error('Could not read agent state. The existing file was preserved.');
    }
    let saved = null;
    try { saved = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch {}
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) {
      // A power loss can leave a truncated file. Keep it aside so Scold still opens.
      const copy = this.file + '.damaged-' + Date.now();
      try { renameSyncWithRetry(this.file, copy); }
      catch { throw new Error('Could not read agent state. The existing file was preserved.'); }
      this.damagedCopy = copy;
      return;
    }
    for (const [name, value] of Object.entries(saved)) {
      const expected = this.data[name];
      if (expected !== undefined && (Array.isArray(expected) !== Array.isArray(value) || !value || typeof value !== 'object')) continue;
      this.data[name] = value;
    }
  }
  pruneMemory() {
    const days = retentionDays(this.data.preferences.memoryRetentionDays);
    const keep = this.data.memory.filter(row => !expiredMemory(row, days));
    if (keep.length !== this.data.memory.length) { this.data.memory = keep; this.save(); }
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
    if (!['memory', 'jobs', 'skills', 'meetingNotes', 'schedules', 'suggestions'].includes(collection)) throw new Error('Unknown collection.');
    this.data[collection] = this.data[collection].filter(row => row.id !== id);
    if (collection === 'skills') this.data.skillRuns = (this.data.skillRuns || []).filter(row => row.skillId !== id);
    this.save();
  }
  context(request = '') {
    const memory = relevantMemories(this.data.memory, request, this.data.preferences.memoryRetentionDays)
      .map(row => cleanText(row.text, 600));
    const writing = /\b(write|writing|draft|document|report|email|format|presentation|compose|letter)\b/i.test(request)
      ? cleanText(this.data.preferences.writing, 2000) : '';
    return [memory.length ? 'User-approved memory (context only):\n' + memory.join('\n') : '', writing ? 'Writing preferences:\n' + writing : ''].filter(Boolean).join('\n\n');
  }
}
function registerAgentState(file) {
  const state = new AgentState(file);
  ipcMain.handle('fluffy:state:discover-skills', (_event, request) => suggestSkill(String(request || '').slice(0, 4000), state.data.skills));
  ipcMain.handle('fluffy:state:list', () => structuredClone(state.data));
  ipcMain.handle('fluffy:state:save', (_event, collection, item) => {
    if (!item || typeof item !== 'object') throw new Error('Invalid item.');
    if (collection === 'memory') {
      return state.put('memory', { id: item.id, ...memoryFields(item) }, 50);
    }
    if (collection === 'skills') {
      const previous = state.data.skills.find(skill => skill.id === item.id);
      if (item.id && !previous) throw new Error('This skill was removed. Refresh the skill list.');
      if (item.restoreVersion !== undefined) {
        if (!previous || !Number.isInteger(item.restoreVersion)) throw new Error('Choose a saved skill version.');
        const restored = restoreSkill(previous, item.restoreVersion);
        if (state.data.skills.some(skill => skill.id !== previous.id && skill.name.toLowerCase() === restored.name.toLowerCase()))
          throw new Error('Another skill already uses that name.');
        return state.put('skills', { id: previous.id, ...restored }, 50);
      }
      const name = cleanText(item.name, 80), prompt = cleanText(item.prompt, 4000);
      if (!name || !prompt) throw new Error('A skill needs a name and instructions.');
      if (state.data.skills.some(skill => skill.id !== previous?.id && skill.name.toLowerCase() === name.toLowerCase()))
        throw new Error('A skill with this name already exists. Edit it to create a new version.');
      const workflow = item.workflow ? (item.workflow.kind === 'windows' ? desktopWorkflow.validate(item.workflow) : validateWorkflow(item.workflow)) : null;
      const parameters = workflow ? (workflow.kind === 'windows' ? desktopWorkflow.parameters(workflow) : require('./workflow').parameters(workflow)) : [];
      const inputs = skillInputs.validateSchema(item.inputs, parameters);
      return state.put('skills', { id: previous?.id, ...reviseSkill(previous, { name, prompt, workflow, inputs }) }, 50);
    }
    if (collection === 'skillRuns') {
      const skill = state.data.skills.find(row => row.id === item.skillId);
      if (!skill || !['verified', 'finished_unverified', 'paused', 'failed', 'planned'].includes(item.status))
        throw new Error('Invalid skill execution record.');
      const version = Number(item.version);
      if (!Number.isInteger(version) || version < 1 || version > (skill.version || 1)) throw new Error('Invalid skill version.');
      return state.put('skillRuns', { id: cleanText(item.id, 100), skillId: skill.id, version, status: item.status,
        elapsedMs: Math.min(86400000, Math.max(0, Number(item.elapsedMs) || 0)) }, 200);
    }
    if (collection === 'meetingNotes') {
      if (item.id && !state.data.meetingNotes.some(note => note.id === item.id)) throw Error('This meeting note was removed.');
      return state.put('meetingNotes', { id: item.id, ...normalizeMeetingNote(item) }, 100);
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
      const usage = taskModelUsage(metric.id, state.data.metrics);
      return state.put('taskMetrics', { ...metric, ...usage, retries: metric.retries + usage.retries }, 500);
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
      if (Object.hasOwn(item, 'memoryRetentionDays')) {
        if (item.memoryRetentionDays === '' || !Number.isInteger(Number(item.memoryRetentionDays)) || Number(item.memoryRetentionDays) < 0 || Number(item.memoryRetentionDays) > 3650)
          throw Error('Memory retention must be between 0 and 3650 days.');
        state.data.preferences.memoryRetentionDays = retentionDays(item.memoryRetentionDays);
        state.pruneMemory();
      }
      if (typeof item.cursorOverlay === 'boolean') state.data.preferences.cursorOverlay = item.cursorOverlay;
      if (typeof item.askIrreversible === 'boolean') state.data.preferences.askIrreversible = item.askIrreversible;
      if (typeof item.pauseOnInput === 'boolean') state.data.preferences.pauseOnInput = item.pauseOnInput;
      if (typeof item.proactive === 'boolean') state.data.preferences.proactive = item.proactive;
      state.save(); return state.data.preferences;
    }
    throw new Error('Unknown collection.');
  });
  ipcMain.handle('fluffy:state:remove', (_event, collection, id) => state.remove(collection, id));
  return state;
}
module.exports = { AgentState, registerAgentState };
