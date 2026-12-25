'use strict';
const fs = require('node:fs');
const path = require('node:path');
const NAME = /^[a-z][a-z0-9_]{1,48}\.[a-z][a-z0-9_]{1,48}$/;
function defineTool(spec) {
  if (!spec || !NAME.test(spec.name) || typeof spec.description !== 'string' ||
      !spec.description.trim() || typeof spec.run !== 'function' || !spec.input || typeof spec.input !== 'object')
    throw new Error('Invalid plugin tool definition.');
  for (const field of Object.values(spec.input)) {
    if (!field || !['string','number','boolean'].includes(field.type)) throw new Error('Unsupported plugin input type.');
  }
  return Object.freeze({ ...spec, description: spec.description.slice(0,500) });
}
function validateInput(tool, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Plugin arguments must be an object.');
  for (const name of Object.keys(args)) if (!Object.hasOwn(tool.input, name)) throw new Error('Unknown plugin argument: ' + name);
  const result = {};
  for (const [name, field] of Object.entries(tool.input)) {
    const value = args[name];
    if (value == null && !field.required) continue;
    if (typeof value !== field.type || (field.type === 'number' && !Number.isFinite(value)) ||
        (field.type === 'string' && value.length > (field.maxLength || 16000)) ||
        (field.enum && !field.enum.includes(value))) throw new Error('Invalid plugin argument: ' + name);
    result[name] = value;
  }
  return result;
}
class PluginRegistry {
  constructor(tools = []) {
    this.tools = new Map();
    for (const spec of tools) {
      const tool = defineTool(spec);
      if (this.tools.has(tool.name)) throw new Error('Duplicate plugin tool: ' + tool.name);
      this.tools.set(tool.name, tool);
    }
  }
  list() {
    return [...this.tools.values()].map(({name, description, input, effect}) => ({
      name, description, input, effect: effect === 'write' ? 'write' : 'read'
    }));
  }
  async run(name, args, signal) {
    const tool = this.tools.get(name);
    if (!tool) throw new Error('Unknown plugin tool.');
    if (signal?.aborted) throw new Error('Request cancelled.');
    const result = await tool.run(validateInput(tool, args), { signal });
    if (signal?.aborted) throw new Error('Request cancelled.');
    const serialized = JSON.stringify(result ?? null);
    if (serialized.length > 24000) throw new Error('Plugin result exceeds the output limit.');
    return result;
  }
}
function loadBundledPlugins(directory = path.join(__dirname, 'plugins')) {
  const files = fs.readdirSync(directory).filter(name => name.endsWith('.js')).sort();
  return new PluginRegistry(files.flatMap(name => {
    const exported = require(path.join(directory, name));
    return Array.isArray(exported) ? exported : [exported];
  }));
}
function registerPlugins(ipcMain, registry) {
  const running = new Map();
  ipcMain.handle('fluffy:plugins:run', async (event, payload) => {
    const id = event.sender.id + ':' + String(payload?.taskId || '');
    if (!payload?.taskId || running.has(id)) throw new Error('A unique task ID is required.');
    const controller = new AbortController();
    running.set(id, controller);
    try { return await registry.run(payload.name, payload.args, controller.signal); }
    finally { running.delete(id); }
  });
  ipcMain.on('fluffy:agent:cancel', (event, taskId) => running.get(event.sender.id + ':' + String(taskId))?.abort());
}
module.exports = { defineTool, validateInput, PluginRegistry, loadBundledPlugins, registerPlugins };
