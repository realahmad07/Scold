'use strict';
const { ipcMain, safeStorage, app, net } = require('electron');
const { ProviderKeys } = require('./provider-keys');
const { MeetingMonitor } = require('./meeting-monitor');
const { listMeetingCalendars } = require('./meeting-calendar');
const names = ['gmail', 'gcalendar', 'gmeet', 'gdrive', 'outlook', 'onedrive', 'teams', 'slack', 'notion', 'dropbox'];
const registry = Object.fromEntries(names.map(name => [name, {}]));
const short = value => String(value || '').trim().slice(0, 2000);
function connectorRequest(name, action, args = {}) {
  if (!names.includes(name) || !['read', 'write'].includes(action)) throw new Error('Unknown connector operation.');
  const query = short(args.query), enc = encodeURIComponent;
  const required = (value, label) => { const text = short(value); if (!text) throw new Error(label + ' is required.'); return text; };
  const id = (value, label) => { const text = required(value, label); if (!/^[\w.-]{1,200}$/.test(text)) throw new Error('Invalid ' + label + '.'); return text; };
  const body = value => ({ method: 'POST', body: JSON.stringify(value) });
  if (name === 'gmeet') {
    if (action !== 'read') throw new Error('Google Meet transcript access is read-only.');
    const resource = String(args.query || 'conferenceRecords').trim();
    const segments = resource.split('/');
    if (resource.length > 256 || segments[0] !== 'conferenceRecords' || segments.length > 5 ||
      segments.slice(1).some((part, index) => index === 1 ? part !== 'transcripts' : index === 3 ? part !== 'entries' : !/^[\w-]{1,128}$/.test(part)))
      throw new Error('Use a Google Meet conference record or transcript resource name.');
    let path;
    let pageSize = 10;
    if (segments.length === 1) path = '/conferenceRecords';
    else if (segments.length === 2) path = '/conferenceRecords/' + encodeURIComponent(segments[1]) + '/transcripts';
    else if (segments.length === 3 && segments[2] === 'transcripts')
      path = '/conferenceRecords/' + encodeURIComponent(segments[1]) + '/transcripts';
    else if (segments.length === 4 && segments[2] === 'transcripts') {
      path = '/conferenceRecords/' + encodeURIComponent(segments[1]) + '/transcripts/' + encodeURIComponent(segments[3]) + '/entries';
      pageSize = 40;
    } else if (segments.length === 5 && segments[2] === 'transcripts' && segments[4] === 'entries') {
      path = '/conferenceRecords/' + encodeURIComponent(segments[1]) + '/transcripts/' + encodeURIComponent(segments[3]) + '/entries';
      pageSize = 40;
    } else throw new Error('Use a Google Meet conference record or transcript resource name.');
    const pageToken = String(args.pageToken || '').trim();
    if (pageToken && (pageToken.length > 2000 || !/^[A-Za-z0-9_./+=-]+$/.test(pageToken)))
      throw new Error('Invalid Google Meet page token.');
    return { url: 'https://meet.googleapis.com/v2' + path + '?pageSize=' + pageSize +
      (pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : '') };
  }
  if (name === 'teams' && action === 'read') {
    if (args.joinUrl) {
      let meetingUrl;
      try { meetingUrl = new URL(String(args.joinUrl)); } catch { throw new Error('Provide a valid Teams meeting URL.'); }
      if (meetingUrl.protocol !== 'https:' || !/(^|\.)teams\.microsoft\.com$/i.test(meetingUrl.hostname))
        throw new Error('Use an HTTPS Teams meeting URL.');
      const encoded = encodeURIComponent(meetingUrl.href).replace(/'/g, '%27');
      return { url: 'https://graph.microsoft.com/v1.0/me/onlineMeetings?$filter=JoinWebUrl%20eq%20%27' + encoded + '%27&$top=1' };
    }
    if (args.meetingId) {
      const meetingId = String(args.meetingId).trim();
      if (meetingId.length > 1800 || /[\u0000-\u001f\u007f/\\]/.test(meetingId) || meetingId === '.' || meetingId === '..')
        throw new Error('Invalid Teams meeting ID.');
      const meetingPath = '/me/onlineMeetings/' + encodeURIComponent(meetingId);
      if (args.transcriptId) {
        const transcriptId = String(args.transcriptId).trim();
        if (!transcriptId || transcriptId.length > 500 || /[\u0000-\u001f\u007f/\\]/.test(transcriptId))
          throw new Error('Invalid Teams transcript ID.');
        return { url: 'https://graph.microsoft.com/v1.0' + meetingPath + '/transcripts/' +
          encodeURIComponent(transcriptId) + '/content', headers: { Accept: 'text/vtt' } };
      }
      return { url: 'https://graph.microsoft.com/v1.0' + meetingPath + '/transcripts?$top=10' };
    }
    if (args.transcriptId) throw new Error('Provide the Teams meeting ID with its transcript ID.');
  }
  if (action === 'read') {
    switch (name) {
      case 'gmail': return { url: 'https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=10' + (query ? '&q=' + enc(query) : '') };
      case 'gcalendar': return { url: 'https://www.googleapis.com/calendar/v3/calendars/primary/events?maxResults=20&singleEvents=true&orderBy=startTime&timeMin=' + enc(new Date().toISOString()) + (query ? '&q=' + enc(query) : '') };
      case 'gdrive': return { url: 'https://www.googleapis.com/drive/v3/files?pageSize=20&fields=' + enc('files(id,name,mimeType,modifiedTime,webViewLink)') + (query ? '&q=' + enc("name contains '" + query.replace(/'/g, "\\'") + "' and trashed = false") : '') };
      case 'outlook': return { url: 'https://graph.microsoft.com/v1.0/me/messages?$top=20' + (query ? '&$search=' + enc('"' + query + '"') : '') };
      case 'onedrive': return { url: query ? "https://graph.microsoft.com/v1.0/me/drive/root/search(q='" + enc(query.replace(/'/g, "''")) + "')" : 'https://graph.microsoft.com/v1.0/me/drive/root/children?$top=20' };
      case 'teams': return { url: args.teamId ? 'https://graph.microsoft.com/v1.0/teams/' + id(args.teamId, 'team ID') + '/channels' : 'https://graph.microsoft.com/v1.0/me/joinedTeams' };
      case 'slack': return { url: 'https://slack.com/api/search.messages?count=20&query=' + enc(required(query, 'Search query')) };
      case 'notion': return { url: 'https://api.notion.com/v1/search', ...body({ query, page_size: 20 }), headers: { 'Notion-Version': '2022-06-28' } };
      case 'dropbox': return { url: 'https://api.dropboxapi.com/2/files/search_v2', ...body({ query: required(query, 'Search query'), options: { max_results: 20 } }) };
    }
  }
  if (name === 'gmail') {
    const to = required(args.to, 'Recipient'), subject = required(args.subject, 'Subject'), text = required(args.text, 'Body');
    if (/[\r\n]/.test(to + subject) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new Error('Use one valid recipient and a single-line subject.');
    const raw = Buffer.from('To: ' + to + '\r\nSubject: =?UTF-8?B?' + Buffer.from(subject).toString('base64') +
      '?=\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n' + text).toString('base64url');
    return { url: 'https://gmail.googleapis.com/gmail/v1/users/me/drafts', ...body({ message: { raw } }) };
  }
  if (name === 'gcalendar') {
    const title = required(args.title, 'Event title'), start = required(args.start, 'Start'), end = required(args.end, 'End');
    if (!/T.*(?:Z|[+-]\d\d:\d\d)$/.test(start) || !/T.*(?:Z|[+-]\d\d:\d\d)$/.test(end) ||
      !Number.isFinite(Date.parse(start)) || Date.parse(end) <= Date.parse(start) || !Number.isFinite(Date.parse(end)))
      throw new Error('Use valid start and end times with time zones.');
    return { url: 'https://www.googleapis.com/calendar/v3/calendars/primary/events', ...body({
      summary: title, start: { dateTime: start }, end: { dateTime: end }, description: short(args.text) }) };
  }
  if (name === 'gdrive') {
    const filename = required(args.filename, 'File name'), text = required(args.text, 'File content');
    const boundary = 'scold_' + require('node:crypto').randomUUID();
    const content = '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify({ name: filename, mimeType: 'text/plain' }) + '\r\n--' + boundary +
      '\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n' + text + '\r\n--' + boundary + '--';
    return { url: 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', method: 'POST',
      headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body: content };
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
function registerConnectors(directory, openExternal = async () => {}, meetingSettings = {}) {
  const keys = new ProviderKeys(directory, safeStorage, registry);
  const monitor = new MeetingMonitor({ configured: name => keys.configured(name), discover: listMeetingCalendars,
    getSelections: meetingSettings.getSelections, saveSelections: meetingSettings.saveSelections,
    fetchPage: async (name, request, signal) => {
      const token = await keys.read(name);
      const fetcher = app.isReady() ? net.fetch.bind(net) : fetch;
      const response = await fetcher(request.url, { headers: { Authorization: 'Bearer ' + token, ...request.headers },
        signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]) });
      if (!response.ok) throw new Error('Calendar request failed.');
      return response.json();
    } });
  ipcMain.handle('fluffy:meetings:status', () => monitor.status());
  ipcMain.handle('fluffy:meetings:start', () => monitor.start());
  ipcMain.handle('fluffy:meetings:stop', () => monitor.stop());
  ipcMain.handle('fluffy:meetings:refresh', () => monitor.refresh());
  ipcMain.handle('fluffy:meetings:calendars', () => monitor.calendarOptions());
  ipcMain.handle('fluffy:meetings:select-calendars', (_event, selection) => monitor.selectCalendars(selection));
  ipcMain.handle('fluffy:meetings:open', async (_event, id) => {
    const meeting = monitor.getJoinTarget(id);
    if (!meeting) throw new Error('This meeting is not in its join window. Refresh the calendar and try again.');
    const { meetingProvider } = require('./meeting-candidates');
    if (meetingProvider(meeting.joinUrl) !== meeting.provider) throw new Error('This meeting link is not supported.');
    await openExternal(meeting.joinUrl);
    return { opened: true, provider: meeting.provider };
  });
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
    if (name === 'gmeet' && action === 'read' && Array.isArray(result?.transcriptEntries)) {
      let remaining = 10000, truncated = false;
      const entries = result.transcriptEntries.slice(0, 40).map(item => {
        const source = String(item?.text || '');
        const content = source.slice(0, Math.min(4000, remaining));
        remaining -= content.length;
        if (content.length < source.length) truncated = true;
        return {
          participant: String(item?.participant || '').slice(0, 160),
          text: content,
          languageCode: String(item?.languageCode || '').slice(0, 40),
          startTime: String(item?.startTime || '').slice(0, 40),
          endTime: String(item?.endTime || '').slice(0, 40)
        };
      });
      if (result.transcriptEntries.length > entries.length) truncated = true;
      return JSON.stringify({ entries, nextPageToken: result.nextPageToken || null, truncated });
    }
    if (name === 'teams' && action === 'read' && args?.meetingId && args?.transcriptId && typeof result === 'string') {
      const transcript = result.slice(0, 16000);
      return JSON.stringify({ contentType: 'text/vtt', transcript, truncated: transcript.length < result.length });
    }
    if (name === 'gmail' && action === 'read' && !args?.summaryOnly && Array.isArray(result.messages)) {
      const messages = await Promise.all(result.messages.slice(0, 10).map(async item => {
        const detail = await fetcher('https://gmail.googleapis.com/gmail/v1/users/me/messages/' + encodeURIComponent(item.id) + '?format=full',
          { headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(30000) });
        if (!detail.ok) return { id: item.id, error: 'Message unavailable' };
        return detail.json();
      }));
      result = { messages };
    }
    return JSON.stringify(result).slice(0, 20000);
  });
  return () => names.filter(name => keys.configured(name));
}
module.exports = { names, connectorRequest, registerConnectors };
