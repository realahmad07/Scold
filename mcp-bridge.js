'use strict';

const crypto = require('node:crypto');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

class McpBridgeError extends Error {
  constructor(code, message, { retryable = false, details = null } = {}) {
    super(String(message || 'Scold MCP request failed.').slice(0, 1000));
    this.name = 'McpBridgeError';
    this.code = /^[A-Z_]{3,48}$/.test(String(code || '')) ? String(code) : 'OPERATION_FAILED';
    this.retryable = retryable === true;
    this.details = details && typeof details === 'object' ? details : null;
  }
}

function serializeBridgeError(error) {
  const value = error instanceof McpBridgeError ? error : new McpBridgeError('OPERATION_FAILED', error?.message || error);
  return { code: value.code, message: value.message, retryable: value.retryable, ...(value.details ? { details: value.details } : {}) };
}

function defaultMcpEndpoint({ platform = process.platform, username = os.userInfo().username, home = os.homedir() } = {}) {
  const suffix = crypto.createHash('sha256').update(String(username) + '\0' + String(home)).digest('hex').slice(0, 24);
  return platform === 'win32' ? `\\\\.\\pipe\\fluffy-scold-mcp-${suffix}` : path.join(os.tmpdir(), `fluffy-scold-mcp-${suffix}.sock`);
}

function resolveMcpEndpoint({ env = process.env, platform = process.platform } = {}) {
  const provided = String(env.SCOLD_MCP_PIPE_NAME || '').trim();
  if (!provided) return defaultMcpEndpoint({ platform });
  if (platform === 'win32' && /^\\\\\.\\pipe\\[a-zA-Z0-9._-]{1,100}$/.test(provided)) return provided;
  if (platform !== 'win32' && path.isAbsolute(provided) && provided.length <= 180) return provided;
  throw new Error('The Scold MCP pipe name is invalid.');
}

const methodScopes = Object.freeze({
  'tasks.submit': 'task', 'tasks.get': 'read', 'tasks.list': 'read', 'tasks.cancel': 'task',
  'skills.list': 'read', 'skills.run': 'task', 'apps.search': 'read', 'desktop.windows': 'read',
  'desktop.capture-window': 'capture', 'app.shutdown': 'task'
});

function tokenMatches(expected, supplied) {
  if (typeof expected !== 'string' || typeof supplied !== 'string') return false;
  const a = Buffer.from(expected, 'utf8'), b = Buffer.from(supplied, 'utf8');
  return a.length === b.length && a.length >= 40 && crypto.timingSafeEqual(a, b);
}

function createMcpBridgeServer({ endpoint = resolveMcpEndpoint(), dispatch, token, allowedScopes = [], netModule = net, maxLineBytes = 8 * 1024 * 1024 } = {}) {
  if (typeof dispatch !== 'function') throw new Error('MCP bridge dispatch is required.');
  if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{40,64}$/.test(token)) throw new Error('A valid MCP authentication token is required.');
  const knownScopes = new Set(['read', 'task', 'capture']);
  if (!Array.isArray(allowedScopes) || allowedScopes.some(scope => !knownScopes.has(scope)))
    throw new Error('The MCP bridge permission scopes are invalid.');
  const allowed = new Set(allowedScopes);
  const server = netModule.createServer(socket => {
    socket.setNoDelay?.(true);
    let buffer = Buffer.alloc(0), closed = false;
    const respond = (id, result, error) => {
      if (closed || socket.destroyed) return;
      const payload = error ? { id, error: serializeBridgeError(error) } : { id, result };
      const line = Buffer.from(JSON.stringify(payload) + '\n', 'utf8');
      if (line.length > maxLineBytes) return socket.destroy();
      socket.write(line);
    };
    socket.on('data', chunk => {
      if (closed) return;
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length > maxLineBytes && buffer.indexOf(10) < 0) { socket.destroy(); return; }
      for (;;) {
        const newline = buffer.indexOf(10);
        if (newline < 0) break;
        const line = buffer.subarray(0, newline).toString('utf8').trim();
        buffer = buffer.subarray(newline + 1);
        if (!line) continue;
        let request;
        try { request = JSON.parse(line); } catch { respond(null, null, new McpBridgeError('INVALID_REQUEST', 'Invalid bridge request JSON.')); continue; }
        if (!request || (typeof request.id !== 'string' && typeof request.id !== 'number') ||
            typeof request.method !== 'string' || request.method.length > 80) {
          respond(request?.id ?? null, null, new McpBridgeError('INVALID_REQUEST', 'Invalid bridge request.')); continue;
        }
        Promise.resolve().then(() => {
          if (!tokenMatches(token, request.token)) throw new McpBridgeError('AUTHENTICATION_FAILED', 'MCP authentication failed.');
          const required = methodScopes[request.method];
          if (!required) throw new McpBridgeError('UNKNOWN_OPERATION', 'Unknown Scold bridge operation.');
          const requested = Array.isArray(request.scopes) ? new Set(request.scopes) : new Set();
          if ([...requested].some(scope => !allowed.has(scope)) || !allowed.has(required) || !requested.has(required))
            throw new McpBridgeError('PERMISSION_DENIED', 'MCP permission denied: the required ' + required + ' scope is not enabled.',
              { details: { requiredScope: required } });
          return dispatch(request.method, request.params || {});
        })
          .then(result => respond(request.id, result), error => respond(request.id, null, error));
      }
      if (buffer.length > maxLineBytes) socket.destroy();
    });
    socket.on('close', () => { closed = true; });
    socket.on('error', () => { closed = true; });
  });
  return {
    endpoint,
    listen: () => new Promise((resolve, reject) => {
      const onError = error => { server.off('listening', onListening); reject(error); };
      const onListening = () => { server.off('error', onError); resolve(endpoint); };
      server.once('error', onError); server.once('listening', onListening); server.listen(endpoint);
    }),
    close: () => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  };
}

class McpBridgeClient {
  constructor({ endpoint = resolveMcpEndpoint(), token = '', scopes = [], netModule = net, timeoutMs = 120000, maxMessageBytes = 8 * 1024 * 1024 } = {}) {
    this.endpoint = endpoint; this.netModule = netModule; this.timeoutMs = timeoutMs; this.maxMessageBytes = maxMessageBytes;
    this.token = String(token || ''); this.scopes = Array.isArray(scopes) ? [...scopes] : [];
    this.socket = null; this.connecting = null; this.nextId = 1; this.pending = new Map(); this.buffer = '';
  }
  async connect() {
    if (this.socket && !this.socket.destroyed) return this.socket;
    if (this.connecting) return this.connecting;
    this.connecting = new Promise((resolve, reject) => {
      const socket = this.netModule.createConnection(this.endpoint);
      let settled = false;
      const fail = error => { if (settled) return; settled = true; socket.destroy(); reject(error); };
      socket.once('connect', () => {
        settled = true; this.socket = socket; socket.setNoDelay?.(true); socket.setEncoding('utf8');
        socket.on('data', chunk => this.onData(chunk));
        socket.on('error', error => this.onClose(error));
        socket.on('close', () => this.onClose(new Error('Scold MCP bridge disconnected.')));
        resolve(socket);
      });
      socket.once('error', fail);
    }).finally(() => { this.connecting = null; });
    return this.connecting;
  }
  onData(chunk) {
    this.buffer += chunk;
    if (Buffer.byteLength(this.buffer, 'utf8') > this.maxMessageBytes && !this.buffer.includes('\n')) {
      this.onClose(new Error('Scold MCP bridge response was too large.')); this.socket?.destroy(); return;
    }
    for (;;) {
      const newline = this.buffer.indexOf('\n');
      if (newline < 0) break;
      const line = this.buffer.slice(0, newline).trim(); this.buffer = this.buffer.slice(newline + 1);
      if (!line) continue;
      let response; try { response = JSON.parse(line); } catch { continue; }
      const pending = this.pending.get(response.id);
      if (!pending) continue;
      this.pending.delete(response.id); clearTimeout(pending.timer);
      if (response.error) {
        const error = typeof response.error === 'string'
          ? new McpBridgeError('OPERATION_FAILED', response.error)
          : new McpBridgeError(response.error.code, response.error.message,
            { retryable: response.error.retryable, details: response.error.details });
        pending.reject(error);
      }
      else pending.resolve(response.result);
    }
  }
  onClose(error) {
    this.socket = null; this.buffer = '';
    for (const pending of this.pending.values()) { clearTimeout(pending.timer); pending.reject(error); }
    this.pending.clear();
  }
  async request(method, params = {}) {
    await this.connect();
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.pending.delete(id);
        reject(new McpBridgeError('REQUEST_TIMEOUT', 'Scold bridge request timed out.', { retryable: true })); }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try { this.socket.write(JSON.stringify({ id, method, params, token: this.token, scopes: this.scopes }) + '\n'); }
      catch (error) { clearTimeout(timer); this.pending.delete(id); reject(error); }
    });
  }
  close() { const socket = this.socket; this.onClose(new Error('Scold MCP bridge closed.')); socket?.destroy(); }
}

module.exports = { defaultMcpEndpoint, resolveMcpEndpoint, createMcpBridgeServer, McpBridgeClient, McpBridgeError, methodScopes };
