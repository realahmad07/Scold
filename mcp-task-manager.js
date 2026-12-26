'use strict';

const { randomUUID } = require('node:crypto');

const states = new Set(['queued', 'thinking', 'planning', 'executing', 'waiting_for_approval', 'observing',
  'verifying', 'recovering', 'paused', 'interrupted', 'completed', 'failed', 'planned', 'delegated', 'cancel_requested']);
const terminal = new Set(['paused', 'interrupted', 'completed', 'failed', 'planned', 'delegated']);

class McpTaskManager {
  constructor({ start, cancel = () => {}, now = Date.now, maxTasks = 100, initialTasks = [], onChange = null } = {}) {
    if (typeof start !== 'function') throw new Error('MCP task start callback is required.');
    this.start = start;
    this.cancelTask = cancel;
    this.now = now;
    this.maxTasks = Math.max(10, Math.min(500, Number(maxTasks) || 100));
    this.onChange = typeof onChange === 'function' ? onChange : null;
    this.tasks = new Map();
    this.restore(initialTasks);
  }

  restore(records) {
    const rows = Array.isArray(records) ? records.slice(-this.maxTasks) : [];
    let interrupted = false;
    for (const row of rows) {
      const taskId = String(row?.taskId || '');
      const status = String(row?.status || '');
      if (!/^mcp-[0-9a-f-]{36}$/i.test(taskId) || !states.has(status) || this.tasks.has(taskId)) continue;
      const recoveredStatus = terminal.has(status) ? status : 'interrupted';
      const result = recoveredStatus === 'interrupted' && status !== 'interrupted'
        ? 'Scold restarted while this task was running.' : String(row.result || '').slice(0, 8000);
      this.tasks.set(taskId, {
        taskId, status: recoveredStatus, mode: row.mode === 'plan' ? 'plan' : 'ask',
        createdAt: Number.isFinite(Number(row.createdAt)) ? Number(row.createdAt) : this.now(),
        updatedAt: Number.isFinite(Number(row.updatedAt)) ? Number(row.updatedAt) : this.now(), result
      });
      interrupted ||= recoveredStatus !== status;
    }
    this.prune();
    if (interrupted) this.persist();
  }

  persist() {
    if (!this.onChange) return;
    this.onChange([...this.tasks.values()].map(task => this.publicTask(task)));
  }

  submit(prompt, mode = 'ask') {
    const text = String(prompt || '').trim();
    if (!text || text.length > 8000) throw new Error('Enter a task between 1 and 8,000 characters.');
    if (!['ask', 'plan'].includes(mode)) throw new Error('MCP tasks can use Ask first or Plan only.');
    if ([...this.tasks.values()].some(task => !terminal.has(task.status)))
      throw new Error('Scold already has an MCP task in progress. Check its status or stop it first.');
    this.prune();
    const task = { taskId: 'mcp-' + randomUUID(), status: 'queued', mode, createdAt: this.now(), updatedAt: this.now(), result: '' };
    this.tasks.set(task.taskId, task);
    try { this.persist(); } catch (error) { this.tasks.delete(task.taskId); throw error; }
    try {
      if (this.start({ taskId: task.taskId, prompt: text, mode }) === false)
        throw new Error('The Scold agent window is not ready.');
    } catch (error) {
      task.status = 'failed'; task.result = String(error.message || error).slice(0, 1000); task.updatedAt = this.now();
      this.persist();
      throw error;
    }
    return this.publicTask(task);
  }

  update(payload = {}) {
    const task = this.tasks.get(String(payload.taskId || ''));
    if (!task) throw new Error('Unknown MCP task.');
    const status = String(payload.status || '');
    if (!states.has(status)) throw new Error('Unknown MCP task status.');
    if (terminal.has(task.status)) return this.publicTask(task);
    if (task.status === 'cancel_requested' && !terminal.has(status)) return this.publicTask(task);
    task.status = status;
    if (typeof payload.result === 'string' && payload.result.trim()) task.result = payload.result.trim().slice(0, 8000);
    task.updatedAt = this.now();
    this.persist();
    return this.publicTask(task);
  }

  get(taskId) {
    const task = this.tasks.get(String(taskId || ''));
    return task ? this.publicTask(task) : null;
  }

  list(limit = 20) {
    const count = Math.max(1, Math.min(50, Number(limit) || 20));
    return [...this.tasks.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, count).map(task => this.publicTask(task));
  }

  cancel(taskId) {
    const task = this.tasks.get(String(taskId || ''));
    if (!task) return null;
    if (terminal.has(task.status) || task.status === 'cancel_requested') return this.publicTask(task);
    this.cancelTask(task.taskId);
    task.status = 'cancel_requested'; task.updatedAt = this.now();
    this.persist();
    return this.publicTask(task);
  }

  publicTask(task) {
    return { taskId: task.taskId, status: task.status, mode: task.mode,
      createdAt: task.createdAt, updatedAt: task.updatedAt, ...(task.result ? { result: task.result } : {}) };
  }

  prune() {
    if (this.tasks.size < this.maxTasks) return;
    let changed = false;
    for (const [taskId, task] of this.tasks) {
      if (terminal.has(task.status)) { this.tasks.delete(taskId); changed = true; }
      if (this.tasks.size < this.maxTasks) return;
    }
    if (changed) this.persist();
  }
}

module.exports = { McpTaskManager, mcpTaskStates: [...states] };
