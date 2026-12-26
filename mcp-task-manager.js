'use strict';

const { randomUUID } = require('node:crypto');

const states = new Set(['queued', 'thinking', 'planning', 'executing', 'waiting_for_approval', 'observing',
  'verifying', 'recovering', 'paused', 'interrupted', 'completed', 'failed', 'planned', 'delegated', 'cancel_requested']);
const terminal = new Set(['paused', 'interrupted', 'completed', 'failed', 'planned', 'delegated']);

class McpTaskManager {
  constructor({ start, cancel = () => {}, now = Date.now, maxTasks = 100 } = {}) {
    if (typeof start !== 'function') throw new Error('MCP task start callback is required.');
    this.start = start;
    this.cancelTask = cancel;
    this.now = now;
    this.maxTasks = Math.max(10, Math.min(500, Number(maxTasks) || 100));
    this.tasks = new Map();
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
    try {
      if (this.start({ taskId: task.taskId, prompt: text, mode }) === false)
        throw new Error('The Scold agent window is not ready.');
    } catch (error) {
      task.status = 'failed'; task.result = String(error.message || error).slice(0, 1000); task.updatedAt = this.now();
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
    return this.publicTask(task);
  }

  publicTask(task) {
    return { taskId: task.taskId, status: task.status, mode: task.mode,
      createdAt: task.createdAt, updatedAt: task.updatedAt, ...(task.result ? { result: task.result } : {}) };
  }

  prune() {
    if (this.tasks.size < this.maxTasks) return;
    for (const [taskId, task] of this.tasks) {
      if (terminal.has(task.status)) this.tasks.delete(taskId);
      if (this.tasks.size < this.maxTasks) return;
    }
  }
}

module.exports = { McpTaskManager, mcpTaskStates: [...states] };
