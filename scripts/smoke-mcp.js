'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { LATEST_PROTOCOL_VERSION } = require('@modelcontextprotocol/server');
const { McpBridgeClient } = require('../mcp-bridge');
const { resolveMcpAccessPath, readOrCreateMcpAccess } = require('../mcp-auth');

const root = path.resolve(__dirname, '..');
const work = path.join(root, 'work');
const hostPath = path.join(root, 'mcp-host.js');
const timeoutMs = 45000;

function startHost(profile, endpoint) {
  const child = spawn(process.execPath, [hostPath], {
    cwd: root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, SCOLD_APP_PATH: root, SCOLD_MCP_PIPE_NAME: endpoint,
      SCOLD_MCP_SMOKE_PROFILE: profile, SCOLD_APP_USER_DATA: profile, SCOLD_MCP_SHUTDOWN_APP_ON_EXIT: '1' }
  });
  const pending = new Map();
  let buffer = '', stderr = '', spawnError = '';
  child.stderr.setEncoding('utf8'); child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
  child.on('error', error => { spawnError = String(error.message || error); });
  child.on('exit', (code, signal) => {
    for (const [id, item] of pending) {
      clearTimeout(item.timer); pending.delete(id);
      item.reject(new Error('Scold MCP host exited (' + (signal || code) + '). ' + stderr + spawnError));
    }
  });
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    buffer += chunk;
    for (;;) {
      const newline = buffer.indexOf('\n'); if (newline < 0) break;
      const line = buffer.slice(0, newline).trim(); buffer = buffer.slice(newline + 1);
      if (!line) continue;
      let message; try { message = JSON.parse(line); } catch { continue; }
      if (message.id != null) pending.get(message.id)?.resolve(message);
    }
  });
  return { child, pending, get stderr() { return stderr + spawnError; } };
}

function request(host, id, method, params = {}) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { host.pending.delete(id); reject(new Error('MCP ' + method + ' timed out. ' + host.stderr)); }, timeoutMs);
    host.pending.set(id, { timer, reject, resolve: value => { clearTimeout(timer); host.pending.delete(id); resolve(value); } });
    try { host.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); }
    catch (error) { clearTimeout(timer); host.pending.delete(id); reject(error); }
  });
}

async function closeHost(host) {
  if (!host || host.child.exitCode != null || host.child.signalCode != null) return;
  host.child.stdin.end();
  await new Promise(resolve => {
    const timer = setTimeout(() => { host.child.kill(); resolve(); }, 12000);
    host.child.once('exit', () => { clearTimeout(timer); resolve(); });
  });
}

async function waitForBridgeClose(endpoint, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const probe = new McpBridgeClient({ endpoint, timeoutMs: 400 });
    try { await probe.connect(); probe.close(); }
    catch { return; }
    await new Promise(resolve => setTimeout(resolve, 150));
  }
  throw new Error('The isolated Scold smoke app did not close its named-pipe bridge.');
}

async function main() {
  if (process.platform !== 'win32') throw new Error('The live Scold MCP smoke check requires Windows.');
  fs.mkdirSync(work, { recursive: true });
  const profile = fs.mkdtempSync(path.join(work, 'scold-mcp-smoke-'));
  const endpoint = `\\\\.\\pipe\\scold-mcp-smoke-${randomUUID()}`;
  const workRoot = path.resolve(work), target = path.resolve(profile);
  let host, provider, shutdownBridge;
  try {
    const access = readOrCreateMcpAccess(resolveMcpAccessPath({ appUserDataDir: profile }));
    let modelCalls = 0;
    provider = http.createServer((request, response) => {
      if (request.method !== 'POST' || request.url !== '/v1/chat/completions') {
        response.writeHead(404); response.end(); return;
      }
      modelCalls++;
      let body = '';
      request.on('data', chunk => { body += chunk; });
      request.on('end', () => {
        let prompt = '', streamed = false;
        try { const parsed = JSON.parse(body); prompt = JSON.stringify(parsed.messages || []); streamed = parsed.stream === true; } catch {}
        if (!prompt.includes('MCP smoke fixture task')) {
          response.writeHead(400, { 'content-type': 'application/json' }); response.end(JSON.stringify({ error: { message: 'Unexpected smoke request.' } })); return;
        }
        const content = JSON.stringify({ route: 'chat',
          reply: 'MCP task completed through the Scold renderer using the local smoke provider.', steps: [], continue: false });
        if (streamed) {
          response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
          response.end('data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\ndata: [DONE]\n\n');
        } else {
          response.writeHead(200, { 'content-type': 'application/json' });
          response.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }));
        }
      });
    });
    await new Promise((resolve, reject) => { provider.once('error', reject); provider.listen(0, '127.0.0.1', resolve); });
    const port = provider.address().port;
    fs.writeFileSync(path.join(target, 'settings.json'), JSON.stringify({ provider: 'local', apiBase: `http://127.0.0.1:${port}/v1`,
      apiMode: 'chat-completions', model: 'scold-mcp-smoke-fixture', personality: 'focused', speakReplies: false }), 'utf8');
    host = startHost(target, endpoint);
    const initialized = await request(host, 1, 'initialize', { protocolVersion: LATEST_PROTOCOL_VERSION,
      capabilities: {}, clientInfo: { name: 'scold-mcp-smoke', version: '1.0.0' } });
    if (initialized.error) throw new Error('MCP initialize failed: ' + initialized.error.message);
    host.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    const listed = await request(host, 2, 'tools/list');
    const names = (listed.result?.tools || []).map(tool => tool.name);
    for (const name of ['scold_submit_task', 'scold_get_task_status', 'scold_list_tasks', 'scold_cancel_task',
      'scold_open_app', 'scold_browser_task', 'scold_file_task', 'scold_desktop_task', 'scold_observe_desktop',
      'scold_capture_screenshot', 'scold_list_skills', 'scold_run_skill', 'scold_search_apps', 'scold_list_windows'])
      if (!names.includes(name)) throw new Error('MCP tool was not advertised: ' + name);
    const windows = await request(host, 3, 'tools/call', { name: 'scold_list_windows', arguments: {} });
    if (windows.error || !Array.isArray(windows.result?.structuredContent?.windows))
      throw new Error('Open-window discovery did not return a structured result.');
    const submitted = await request(host, 4, 'tools/call', { name: 'scold_submit_task',
      arguments: { prompt: 'MCP smoke fixture task', mode: 'plan' } });
    if (submitted.error || !submitted.result?.structuredContent?.taskId)
      throw new Error('Scold did not accept a plan-only MCP task.');
    let task, id = 5;
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const current = await request(host, id++, 'tools/call', { name: 'scold_get_task_status',
        arguments: { taskId: submitted.result.structuredContent.taskId } });
      task = current.result?.structuredContent;
      if (['completed', 'planned'].includes(task?.status)) break;
      if (['failed', 'paused', 'interrupted'].includes(task?.status)) throw new Error('Scold smoke task ended in ' + task.status + ': ' + (task.result || 'no result'));
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (task?.status !== 'planned' || !String(task.result || '').includes('local smoke provider') || modelCalls !== 1)
      throw new Error('Plan-only MCP task did not complete once through the isolated local provider: ' +
        JSON.stringify({ status: task?.status || null, result: String(task?.result || '').slice(0, 300), modelCalls }));
    shutdownBridge = new McpBridgeClient({ endpoint, token: access.token, scopes: access.scopes, timeoutMs: 10000 });
    await shutdownBridge.request('app.shutdown');
    shutdownBridge.close(); shutdownBridge = null;
    await closeHost(host); host = null;
    await waitForBridgeClose(endpoint);
    await new Promise(resolve => setTimeout(resolve, 500));
    console.log(JSON.stringify({ passed: true, scope: 'Node MCP stdio handshake, Electron launch, Windows named-pipe bridge, tool discovery, open-window call and plan-only renderer task', tools: names,
      windowCount: windows.result.structuredContent.windows.length, localProviderCalls: modelCalls, taskStatus: task.status }));
  } finally {
    if (shutdownBridge) {
      try { await shutdownBridge.request('app.shutdown'); } catch {}
      shutdownBridge.close(); shutdownBridge = null;
    } else if (host && host.child.exitCode == null) {
      const access = readOrCreateMcpAccess(resolveMcpAccessPath({ appUserDataDir: profile }));
      const client = new McpBridgeClient({ endpoint, token: access.token, scopes: access.scopes, timeoutMs: 3000 });
      try { await client.request('app.shutdown'); } catch {}
      client.close();
    }
    await closeHost(host);
    if (!shutdownBridge) {
      try { await waitForBridgeClose(endpoint, 3000); } catch {}
    }
    if (provider?.listening) await new Promise(resolve => provider.close(resolve));
    const relative = path.relative(workRoot, target);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative) || !path.basename(target).startsWith('scold-mcp-smoke-'))
      throw new Error('Refusing to remove a path outside the MCP smoke fixture.');
    try { fs.rmSync(target, { recursive: true, force: true, maxRetries: 40, retryDelay: 250 }); }
    catch (error) {
      // Keep the actual smoke assertion visible if Windows is still releasing
      // a Chromium profile handle. A later run may remove this isolated folder.
      process.stderr.write('MCP smoke fixture cleanup deferred: ' + String(error.message || error).slice(0, 240) + '\n');
    }
  }
}

main().catch(error => { console.error(String(error.message || error).slice(0, 2000)); process.exitCode = 1; });
