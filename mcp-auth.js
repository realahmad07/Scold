'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const scopes = new Set(['read', 'task', 'capture']);
const defaultScopes = Object.freeze(['read', 'task']);

function defaultUserDataDirectory({ env = process.env, platform = process.platform, home = os.homedir() } = {}) {
  if (env.SCOLD_APP_USER_DATA) return String(env.SCOLD_APP_USER_DATA);
  if (platform === 'win32') return path.win32.join(env.APPDATA || path.win32.join(home, 'AppData', 'Roaming'), 'fluffy-scold');
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'fluffy-scold');
  return path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'fluffy-scold');
}

function resolveMcpAccessPath({ env = process.env, platform = process.platform, home = os.homedir(), appUserDataDir } = {}) {
  const pathApi = platform === 'win32' ? path.win32 : path;
  const explicit = String(env.SCOLD_MCP_ACCESS_FILE || '').trim();
  if (explicit) {
    if (!pathApi.isAbsolute(explicit) || explicit.length > 1024) throw new Error('The MCP access file path must be an absolute local path.');
    return pathApi.normalize(explicit);
  }
  const userData = appUserDataDir || defaultUserDataDirectory({ env, platform, home });
  if (!pathApi.isAbsolute(userData) || userData.length > 1024) throw new Error('The Scold user-data path must be absolute.');
  return pathApi.join(userData, 'mcp-access.json');
}

function parseAccessConfig(filePath) {
  let stat, raw;
  try {
    stat = fs.lstatSync(filePath);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('The MCP access file must be a regular file.');
    if (stat.size > 4096) throw new Error('The MCP access file is too large.');
    raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    if (error instanceof SyntaxError) throw new Error('The MCP access file is not valid JSON.');
    throw error;
  }
  if (!raw || raw.version !== 1 || typeof raw.token !== 'string' || !/^[A-Za-z0-9_-]{40,64}$/.test(raw.token) ||
      !Array.isArray(raw.scopes) || raw.scopes.length > scopes.size || raw.scopes.some(scope => !scopes.has(scope)) ||
      new Set(raw.scopes).size !== raw.scopes.length)
    throw new Error('The MCP access file has an invalid token or permission scope.');
  return { version: 1, token: raw.token, scopes: [...raw.scopes] };
}

function readOrCreateMcpAccess(filePath) {
  const existing = parseAccessConfig(filePath);
  if (existing) return existing;
  fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
  const created = { version: 1, token: crypto.randomBytes(32).toString('base64url'), scopes: [...defaultScopes] };
  try {
    fs.writeFileSync(filePath, JSON.stringify(created, null, 2) + '\n', { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  const saved = parseAccessConfig(filePath);
  if (!saved) throw new Error('The MCP access file could not be created.');
  return saved;
}

module.exports = { defaultScopes, defaultUserDataDirectory, resolveMcpAccessPath, readOrCreateMcpAccess };
