'use strict';

const { McpServer } = require('@modelcontextprotocol/server');
const { StdioServerTransport } = require('@modelcontextprotocol/server/stdio');
const { z } = require('zod');

function toolResult(value) {
  return { content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value };
}

function toolError(error, code = 'SCOLD_OPERATION_FAILED') {
  const value = { code: /^[A-Z_]{3,48}$/.test(String(error?.code || '')) ? error.code : code,
    message: String(error?.message || error || 'Scold MCP request failed.').slice(0, 1000),
    retryable: error?.retryable === true };
  if (error?.details && typeof error.details === 'object' && !Array.isArray(error.details)) value.details = error.details;
  return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: value }) }], structuredContent: { error: value } };
}

async function bridgeToolResult(bridge, method, params) {
  try { return toolResult(await bridge.request(method, params)); }
  catch (error) { return toolError(error); }
}

function registerScoldMcpTools(server, bridge) {
  if (!bridge || typeof bridge.request !== 'function') throw new Error('A Scold bridge client is required.');
  server.registerTool('scold_submit_task', {
    title: 'Submit a Scold task',
    description: 'Send a natural-language task to Scold’s visible Windows agent. Ask first is the default and keeps Scold’s action, screen-sharing and sensitive-action approvals. Plan only prepares a plan without running it.',
    inputSchema: z.object({ prompt: z.string().trim().min(1).max(8000), mode: z.enum(['ask', 'plan']).default('ask') }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  }, async ({ prompt, mode = 'ask' }) => bridgeToolResult(bridge, 'tasks.submit', { prompt, mode }));

  function taskTool(name, title, description, schema, buildPrompt) {
    server.registerTool(name, { title, description, inputSchema: schema,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } },
    async input => bridgeToolResult(bridge, 'tasks.submit', { prompt: buildPrompt(input), mode: input.mode || 'ask' }));
  }
  taskTool('scold_open_app', 'Open a Windows app with Scold',
    'Ask the visible Scold agent to find and open an installed app. Ambiguous app matches are surfaced for selection.',
    z.object({ app: z.string().trim().min(1).max(120), mode: z.enum(['ask', 'plan']).default('ask') }),
    input => 'Open ' + input.app + ' on Windows.');
  taskTool('scold_browser_task', 'Use Scold’s managed browser',
    'Ask Scold to search, navigate, read or interact with its managed Chrome or Edge session. Scold applies its normal task and approval rules.',
    z.object({ request: z.string().trim().min(1).max(4000), mode: z.enum(['ask', 'plan']).default('ask') }),
    input => 'Use the managed browser to ' + input.request);
  taskTool('scold_file_task', 'Work with files through Scold',
    'Ask Scold to find, read, summarize, create or edit files using its selected folder and document tools. File replacement and Office changes keep their normal review.',
    z.object({ request: z.string().trim().min(1).max(4000), mode: z.enum(['ask', 'plan']).default('ask') }),
    input => input.request);
  taskTool('scold_desktop_task', 'Control an app or display through Scold',
    'Ask Scold to operate an app window or display. The Scold window prompts for a target and asks before sharing a preview. User approval and sensitive-action rules remain active.',
    z.object({ request: z.string().trim().min(1).max(4000), mode: z.enum(['ask', 'plan']).default('ask') }),
    input => 'Use the Windows desktop to ' + input.request);
  taskTool('scold_observe_desktop', 'Observe a selected app or display',
    'Ask Scold to inspect a selected app window or display and report what is visible. Scold asks the user to choose the target and approve preview sharing before a screenshot is sent to the model.',
    z.object({ request: z.string().trim().min(1).max(2000), mode: z.enum(['ask', 'plan']).default('ask') }),
    input => 'Use the Windows desktop to find and report ' + input.request + ' in the selected app window or display.');

  server.registerTool('scold_get_task_status', {
    title: 'Get Scold task status', description: 'Read the current state or final reply for a task submitted through MCP.',
    inputSchema: z.object({ taskId: z.string().min(8).max(100) }),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }, async ({ taskId }) => bridgeToolResult(bridge, 'tasks.get', { taskId }));

  server.registerTool('scold_list_tasks', {
    title: 'List recent Scold tasks', description: 'List recent MCP task IDs, states and results without returning saved prompts or chat history.',
    inputSchema: z.object({ limit: z.number().int().min(1).max(50).default(20) }),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }, async ({ limit }) => bridgeToolResult(bridge, 'tasks.list', { limit }).then(result =>
    result.isError ? result : toolResult({ tasks: result.structuredContent })));

  server.registerTool('scold_cancel_task', {
    title: 'Cancel a Scold task', description: 'Request cancellation of an active task. Scold records interrupted work and keeps its recovery checks.',
    inputSchema: z.object({ taskId: z.string().min(8).max(100) }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }, async ({ taskId }) => bridgeToolResult(bridge, 'tasks.cancel', { taskId }));

  server.registerTool('scold_list_skills', {
    title: 'Discover saved Scold skills', description: 'List reusable skill names and types. Private skill instructions and execution history are not returned.',
    inputSchema: z.object({}),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }, async () => bridgeToolResult(bridge, 'skills.list', {}).then(result =>
    result.isError ? result : toolResult({ skills: result.structuredContent })));

  server.registerTool('scold_run_skill', {
    title: 'Run a saved Scold skill', description: 'Run a named saved workflow through the same visible Scold task runner. Ask first is the default.',
    inputSchema: z.object({ name: z.string().trim().min(1).max(80), inputs: z.record(z.string(), z.unknown()).default({}), mode: z.enum(['ask', 'plan']).default('ask') }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  }, async ({ name, inputs = {}, mode = 'ask' }) => bridgeToolResult(bridge, 'skills.run', { name, inputs, mode }));

  server.registerTool('scold_search_apps', {
    title: 'Search installed Windows apps', description: 'Find installed app names and identifiers. Launching or operating an app goes through a Scold task and its normal permissions.',
    inputSchema: z.object({ query: z.string().trim().min(1).max(120) }),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }, async ({ query }) => bridgeToolResult(bridge, 'apps.search', { query }).then(result =>
    result.isError ? result : toolResult({ apps: result.structuredContent })));

  server.registerTool('scold_list_windows', {
    title: 'Discover open Windows', description: 'List visible application window titles and source IDs. This does not capture or share screenshots.',
    inputSchema: z.object({}),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
  }, async () => bridgeToolResult(bridge, 'desktop.windows', {}).then(result =>
    result.isError ? result : toolResult({ windows: result.structuredContent })));

  server.registerTool('scold_capture_screenshot', {
    title: 'Capture and share an app screenshot',
    description: 'Capture a fresh screenshot of one exact open app window and return it to this MCP client. Requires the optional capture permission scope. Scold shows the window title and asks for explicit approval before capturing or sharing the image.',
    inputSchema: z.object({ windowId: z.string().trim().min(1).max(200) }),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: false, openWorldHint: false }
  }, async ({ windowId }) => {
    let capture;
    try { capture = await bridge.request('desktop.capture-window', { windowId }); }
    catch (error) { return toolError(error); }
    if (capture?.cancelled) return toolResult({ cancelled: true, reason: 'The user did not approve sharing the screenshot.' });
    if (capture?.mimeType !== 'image/jpeg' || typeof capture.data !== 'string' || capture.data.length > 6 * 1024 * 1024)
      return toolError(new Error('Scold did not return a supported screenshot.'), 'INVALID_TOOL_RESULT');
    return { content: [
      { type: 'text', text: 'User-approved screenshot of ' + String(capture.name || 'selected window') +
        ' (' + Number(capture.width || 0) + ' × ' + Number(capture.height || 0) + ').' },
      { type: 'image', mimeType: 'image/jpeg', data: capture.data }
    ], structuredContent: { name: String(capture.name || '').slice(0, 180), width: capture.width, height: capture.height,
      capturedAt: capture.capturedAt, approved: true } };
  });
  return server;
}

function createScoldMcpServer(bridge) {
  const server = new McpServer({ name: 'fluffy-scold', version: require('./package.json').version }, { capabilities: { tools: {} } });
  return registerScoldMcpTools(server, bridge);
}

async function connectStdioMcp(bridge) {
  const server = createScoldMcpServer(bridge), transport = new StdioServerTransport();
  await server.connect(transport);
  return { server, transport };
}

module.exports = { createScoldMcpServer, registerScoldMcpTools, connectStdioMcp, toolResult, toolError };
