'use strict';
const { ipcMain, safeStorage, app, net } = require('electron');
const { ProviderKeys } = require('./provider-keys');
const names = ['outlook', 'onedrive', 'teams', 'slack', 'notion', 'dropbox'];
const registry = Object.fromEntries(names.map(name => [name, {}]));
const short = value => String(value || '').trim().slice(0, 2000);
function connectorRequest(name, action, args = {}) {
  if (!names.includes(name) || !['read', 'write'].includes(action)) throw new Error('Unknown connector operation.');
  const query = short(args.query), enc = encodeURIComponent;
  const required = (value, label) => { const text = short(value); if (!text) throw new Error(label + ' is required.'); return text; };
  const id = (value, label) => { const text = required(value, label); if (!/^[\w.-]{1,200}$/.test(text)) throw new Error('Invalid ' + label + '.'); return text; };
  const body = value => ({ method: 'POST', body: JSON.stringify(value) });
  if (action === 'read') {
    switch (name) {
      case 'outlook': return { url: 'https://graph.microsoft.com/v1.0/me/messages?$top=20' + (query ? '&$search=' + enc('"' + query + '"') : '') };
      case 'onedrive': return { url: query ? "https://graph.microsoft.com/v1.0/me/drive/root/search(q='" + enc(query.replace(/'/g, "''")) + "')" : 'https://graph.microsoft.com/v1.0/me/drive/root/children?$top=20' };
      case 'teams': return { url: args.teamId ? 'https://graph.microsoft.com/v1.0/teams/' + id(args.teamId, 'team ID') + '/channels' : 'https://graph.microsoft.com/v1.0/me/joinedTeams' };
      case 'slack': return { url: 'https://slack.com/api/search.messages?count=20&query=' + enc(required(query, 'Search query')) };
      case 'notion': return { url: 'https://api.notion.com/v1/search', ...body({ query, page_size: 20 }), headers: { 'Notion-Version': '2022-06-28' } };
      case 'dropbox': return { url: 'https://api.dropboxapi.com/2/files/search_v2', ...body({ query: required(query, 'Search query'), options: { max_results: 20 } }) };
    }
  }
  if (name === 'outlook') return { url: 'https://graph.microsoft.com/v1.0/me/messages', ...body({
    subject: required(args.subject, 'Subject'), body: { contentType: 'Text', content: required(args.text, 'Body') },
    toRecipients: [{ emailAddress: { address: required(args.to, 'Recipient') } }] }) };
  if (name === 'slack') return { url: 'https://slack.com/api/chat.postMessage', ...body({ channel: id(args.channelId, 'channel ID'), text: required(args.text, 'Message') }) };
  if (name === 'teams') return { url: 'https://graph.microsoft.com/v1.0/teams/' + id(args.teamId, 'team ID') + '/channels/' + id(args.channelId, 'channel ID') + '/messages',
    ...body({ body: { content: required(args.text, 'Message') } }) };
  if (name === 'notion') return { url: 'https://api.notion.com/v1/pages', headers: { 'Notion-Version': '2022-06-28' },
    ...body({ parent: { database_id: id(args.databaseId, 'database ID') }, properties: { title: { type: 'title', title: [{ type: 'text', text: { content: required(args.title, 'Title') } }] } } }) };
  const filename = required(args.filename, 'File name');
  if (!/^[\w .-]{1,100}\.txt$/i.test(filename)) throw new Error('Use a simple .txt file name.');
  if (name === 'onedrive') return { url: 'https://graph.microsoft.com/v1.0/me/drive/root:/' + enc(filename) + ':/content',
    method: 'PUT', body: required(args.text, 'File content'), headers: { 'Content-Type': 'text/plain' } };
  if (name === 'dropbox') return { url: 'https://content.dropboxapi.com/2/files/upload', method: 'POST',
    body: required(args.text, 'File content'), headers: { 'Content-Type': 'application/octet-stream',
      'Dropbox-API-Arg': JSON.stringify({ path: '/' + filename, mode: 'add', autorename: false }) } };
  throw new Error('Unsupported connector operation.');
}
function registerConnectors(directory) {
  const keys = new ProviderKeys(directory, safeStorage, registry);
  ipcMain.handle('fluffy:connectors:list', () => names.filter(name => keys.configured(name)));
  ipcMain.handle('fluffy:connectors:save', async (_event, name, token) => { await keys.save(name, token); return true; });
  ipcMain.handle('fluffy:connectors:run', async (_event, name, action, args) => {
    const request = connectorRequest(name, action, args), token = await keys.read(name);
    const fetcher = app.isReady() ? net.fetch.bind(net) : fetch;
    const response = await fetcher(request.url, { method: request.method || 'GET', headers: {
      Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...request.headers
    }, ...(request.body !== undefined ? { body: request.body } : {}), signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(name + ' returned HTTP ' + response.status + '. Check the connector in Settings.');
    const text = await response.text();
    let result; try { result = JSON.parse(text); } catch { result = text; }
    if (result?.ok === false) throw new Error(name + ' could not complete the request.');
    return JSON.stringify(result).slice(0, 20000);
  });
  return () => names.filter(name => keys.configured(name));
}
module.exports = { names, connectorRequest, registerConnectors };
