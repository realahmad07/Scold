'use strict';

const { spawn } = require('node:child_process');
const { McpBridgeClient, resolveMcpEndpoint } = require('./mcp-bridge');
const { connectStdioMcp } = require('./mcp-server');
const { resolveMcpAccessPath, readOrCreateMcpAccess } = require('./mcp-auth');

const appRoot = process.env.SCOLD_APP_PATH || __dirname;
const endpoint = resolveMcpEndpoint();
const access = readOrCreateMcpAccess(resolveMcpAccessPath());
const bridge = new McpBridgeClient({ endpoint, token: access.token, scopes: access.scopes, timeoutMs: 20000 });
let appChild = null, startError = null;
// Closing the MCP client's stdin must release its Scold pipe connection too.
// This lets a smoke-run app finish its already requested shutdown cleanly.
process.stdin.once('end', () => {
  bridge.close();
  setImmediate(() => process.exit(0));
});

function launchScold() {
  if (appChild && appChild.exitCode == null) return;
  let electronExecutable;
  try { electronExecutable = process.env.SCOLD_ELECTRON_EXE || require('electron'); }
  catch { throw new Error('Could not find Electron. Run this MCP host from a Scold source checkout with npm dependencies installed.'); }
  if (typeof electronExecutable !== 'string' || !electronExecutable)
    throw new Error('Set SCOLD_ELECTRON_EXE to the Scold Windows app executable.');
  const args = [appRoot];
  if (process.env.SCOLD_MCP_SMOKE_PROFILE) args.push('--scold-mcp-smoke-profile=' + process.env.SCOLD_MCP_SMOKE_PROFILE);
  appChild = spawn(electronExecutable, args, {
    cwd: appRoot, env: { ...process.env, SCOLD_MCP_PIPE_NAME: endpoint },
    stdio: 'ignore', windowsHide: false, detached: true
  });
  appChild.once('error', error => { startError = String(error.message || error); });
  appChild.unref();
}

async function ensureConnected() {
  try { await bridge.connect(); return; } catch {}
  if (!appChild) launchScold();
  const deadline = Date.now() + 30000;
  let lastError;
  while (Date.now() < deadline) {
    try { await bridge.connect(); return; }
    catch (error) { lastError = error; if (appChild?.exitCode != null) break; await new Promise(resolve => setTimeout(resolve, 200)); }
  }
  throw new Error('Could not connect to the Scold desktop bridge.' + (startError ? ' ' + startError : '') +
    (lastError ? ' ' + String(lastError.message || lastError).slice(0, 200) : ''));
}

const connectedBridge = { request: async (method, params = {}) => { await ensureConnected(); return bridge.request(method, params); } };

async function main() {
  await connectStdioMcp(connectedBridge);
}

main().catch(error => { process.stderr.write('Scold MCP host failed: ' + String(error.message || error).slice(0, 500) + '\n'); process.exitCode = 1; });
