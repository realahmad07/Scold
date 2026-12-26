'use strict';
const { ipcMain, safeStorage, app, net, dialog, BrowserWindow } = require('electron');
const { ProviderKeys } = require('./provider-keys');
const { MeetingMonitor } = require('./meeting-monitor');
const { listMeetingCalendars } = require('./meeting-calendar');
const { connectorRisk, mustAsk } = require('./action-risk');
const names = ['gmail', 'gcalendar', 'gmeet', 'gdrive', 'outlook', 'onedrive', 'teams', 'slack', 'notion', 'dropbox'];
const registry = Object.fromEntries(names.map(name => [name, {}]));
const short = value => String(value || '').trim().slice(0, 2000);
const bounded = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : '';
function connectorWritePreview(name, args = {}) {
  const fields = {
    gmail: ['to', 'subject', 'text'], outlook: ['to', 'subject', 'text'],
    gcalendar: ['title', 'start', 'end', 'text'], gdrive: ['filename', 'text'],
    onedrive: ['filename', 'text'], dropbox: ['filename', 'text'],
    slack: ['channelId', 'text'], teams: ['teamId', 'channelId', 'text'], notion: ['databaseId', 'title']
  }[name];
  if (!fields) throw new Error('This connector does not support changes.');
  const action = { gmail: 'Create Gmail draft', outlook: 'Create Outlook draft', gcalendar: 'Create calendar event',
    gdrive: 'Create Drive file', onedrive: 'Upload OneDrive file', dropbox: 'Upload Dropbox file',
    slack: 'Post Slack message', teams: 'Post Teams message', notion: 'Create Notion page' }[name];
  return { action, fields: fields.map(field => field + ':\n' + short(args[field])).join('\n\n') };
}
function connectorRequest(name, action, args = {}) {
  if (!names.includes(name) || !['read', 'write'].includes(action)) throw new Error('Unknown connector operation.');
  const query = short(args.query), enc = encodeURIComponent;
  const required = (value, label) => { const text = short(value); if (!text) throw new Error(label + ' is required.'); return text; };
  const id = (value, label) => { const text = required(value, label); if (!/^[\w.-]{1,200}$/.test(text)) throw new Error('Invalid ' + label + '.'); return text; };
  const body = value => ({ method: 'POST', body: JSON.stringify(value) });
  if (name === 'gmeet') {
    if (action !== 'read') throw new Error('Google Meet transcript access is read-only.');
    const resource = String(args.query || 'conferenceRecords').trim();
    if (resource.length > 256) throw new Error('Use a Google Meet space or conference resource name.');
    let path, gmeetKind, pageSize = 10;
    let match = resource.match(/^spaces\/([\w-]{1,128})$/);
    if (match) { path = '/spaces/' + encodeURIComponent(match[1]); gmeetKind = 'space'; }
    else if (resource === 'conferenceRecords') { path = '/conferenceRecords'; gmeetKind = 'records'; }
    else if ((match = resource.match(/^conferenceRecords\/([\w-]{1,128})$/))) {
      path = '/conferenceRecords/' + encodeURIComponent(match[1]); gmeetKind = 'record';
    } else if ((match = resource.match(/^conferenceRecords\/([\w-]{1,128})\/participants$/))) {
      path = '/conferenceRecords/' + encodeURIComponent(match[1]) + '/participants'; gmeetKind = 'participants'; pageSize = 100;
    } else if ((match = resource.match(/^conferenceRecords\/([\w-]{1,128})\/transcripts$/))) {
      path = '/conferenceRecords/' + encodeURIComponent(match[1]) + '/transcripts'; gmeetKind = 'transcripts';
    } else if ((match = resource.match(/^conferenceRecords\/([\w-]{1,128})\/transcripts\/([\w-]{1,128})(?:\/entries)?$/))) {
      path = '/conferenceRecords/' + encodeURIComponent(match[1]) + '/transcripts/' + encodeURIComponent(match[2]) + '/entries';
      gmeetKind = 'transcriptEntries'; pageSize = 40;
    } else throw new Error('Use spaces/{meetingCode}, conferenceRecords, or a conference record participants or transcript resource name.');
    const pageToken = String(args.pageToken || '').trim();
    if (pageToken && (pageToken.length > 2000 || !/^[A-Za-z0-9_./+=-]+$/.test(pageToken)))
      throw new Error('Invalid Google Meet page token.');
    if (args.activeOnly != null && typeof args.activeOnly !== 'boolean') throw new Error('activeOnly must be true or false.');
    if (args.activeOnly != null && gmeetKind !== 'participants') throw new Error('activeOnly applies to participant lists.');
    if (pageToken && !['records', 'participants', 'transcripts', 'transcriptEntries'].includes(gmeetKind))
      throw new Error('pageToken applies only to Google Meet list resources.');
    const params = new URLSearchParams();
    if (['records', 'participants', 'transcripts', 'transcriptEntries'].includes(gmeetKind)) params.set('pageSize', String(pageSize));
    if (pageToken) params.set('pageToken', pageToken);
    if (args.activeOnly === true) params.set('filter', 'latest_end_time IS NULL');
    return { url: 'https://meet.googleapis.com/v2' + path + (params.size ? '?' + params.toString() : ''), gmeetKind };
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
  const getPreferences = meetingSettings.getPreferences || (() => ({}));
  const keys = new ProviderKeys(directory, safeStorage, registry);
  const pendingWrites = new Map();
  const writeKey = (event, taskId) => event?.sender && typeof taskId === 'string' && taskId.length > 0 && taskId.length <= 100
    ? event.sender.id + ':' + taskId : '';
  ipcMain.on('fluffy:agent:cancel', (event, taskId) => {
    const key = writeKey(event, taskId);
    if (key) pendingWrites.get(key)?.abort();
  });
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
  ipcMain.handle('fluffy:connectors:run', async (event, name, action, args, taskId, mode) => {
    const request = connectorRequest(name, action, args);
    const key = action === 'write' ? writeKey(event, taskId) : '';
    const controller = key ? new AbortController() : null;
    if (key && pendingWrites.has(key)) throw new Error('A connector action is already pending for this task.');
    if (key) pendingWrites.set(key, controller);
    try {
    const risk = action === 'write' ? connectorRisk(name) : null;
    if (action === 'write' && !(key && mode === 'act' && !mustAsk(risk, getPreferences()))) {
      const preview = connectorWritePreview(name, args);
      const options = { type: 'warning', title: 'Confirm connector action', message: preview.action + ' using ' + name + '?',
        detail: preview.fields, buttons: ['Cancel', 'Confirm action'], defaultId: 0, cancelId: 0, noLink: true };
      const owner = event?.sender && BrowserWindow?.fromWebContents(event.sender);
      const answer = owner ? await dialog.showMessageBox(owner, options) : await dialog.showMessageBox(options);
      if (answer.response !== 1 || controller?.signal.aborted) throw new Error('The connector action was cancelled.');
    }
    const token = await keys.read(name);
    if (controller?.signal.aborted) throw new Error('The connector action was cancelled.');
    const fetcher = app.isReady() ? net.fetch.bind(net) : fetch;
    const response = await fetcher(request.url, { method: request.method || 'GET', headers: {
      Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', ...request.headers
    }, ...(request.body !== undefined ? { body: request.body } : {}),
      signal: controller ? AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(name + ' returned HTTP ' + response.status + '. Check the connector in Settings.');
    const text = await response.text();
    let result; try { result = JSON.parse(text); } catch { result = text; }
    if (result?.ok === false) throw new Error(name + ' could not complete the request.');
    if (name === 'gmeet' && action === 'read') {
      if (request.gmeetKind === 'space') {
        const active = result?.activeConference;
        return JSON.stringify({ name: bounded(result?.name, 180), meetingCode: bounded(result?.meetingCode, 128),
          active: !!active, conferenceRecord: bounded(active?.conferenceRecord, 180) });
      }
      if (request.gmeetKind === 'participants' && Array.isArray(result?.participants)) {
        const participants = result.participants.slice(0, 100).map(item => ({
          name: bounded(item?.name, 180),
          displayName: bounded(item?.signedinUser?.displayName || item?.anonymousUser?.displayName || item?.phoneUser?.displayName, 160),
          joinedAt: bounded(item?.earliestStartTime, 40), leftAt: bounded(item?.latestEndTime, 40)
        }));
        return JSON.stringify({ participants, nextPageToken: bounded(result.nextPageToken, 2000) || null });
      }
      if (request.gmeetKind === 'records' && Array.isArray(result?.conferenceRecords)) {
        const conferenceRecords = result.conferenceRecords.slice(0, 40).map(item => ({ name: bounded(item?.name, 180),
          space: bounded(item?.space, 180), startTime: bounded(item?.startTime, 40), endTime: bounded(item?.endTime, 40) }));
        return JSON.stringify({ conferenceRecords, nextPageToken: bounded(result.nextPageToken, 2000) || null });
      }
      if (request.gmeetKind === 'record' && result && typeof result === 'object')
        return JSON.stringify({ name: bounded(result.name, 180), space: bounded(result.space, 180),
          startTime: bounded(result.startTime, 40), endTime: bounded(result.endTime, 40) });
      if (request.gmeetKind === 'transcripts' && Array.isArray(result?.transcripts)) {
        const transcripts = result.transcripts.slice(0, 40).map(item => ({ name: bounded(item?.name, 240),
          state: bounded(item?.state, 40), startTime: bounded(item?.startTime, 40), endTime: bounded(item?.endTime, 40) }));
        return JSON.stringify({ transcripts, nextPageToken: bounded(result.nextPageToken, 2000) || null });
      }
      if (request.gmeetKind === 'transcriptEntries' && (Array.isArray(result?.entries) || Array.isArray(result?.transcriptEntries))) {
        const sourceEntries = Array.isArray(result.entries) ? result.entries : result.transcriptEntries;
        let remaining = 10000, truncated = sourceEntries.length > 40;
        const entries = sourceEntries.slice(0, 40).map(item => {
          const rawText = typeof item?.text === 'string' ? item.text : '';
          const source = bounded(rawText, 4000);
          const content = source.slice(0, remaining);
          remaining -= content.length;
          if (source.length < rawText.length || content.length < source.length) truncated = true;
          return { participant: bounded(item?.participant, 180), text: content,
            languageCode: bounded(item?.languageCode, 40), startTime: bounded(item?.startTime, 40), endTime: bounded(item?.endTime, 40) };
        });
        return JSON.stringify({ entries, nextPageToken: bounded(result.nextPageToken, 2000) || null, truncated });
      }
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
    } finally { if (key && pendingWrites.get(key) === controller) pendingWrites.delete(key); }
  });
  return () => names.filter(name => keys.configured(name));
}
module.exports = { names, connectorRequest, connectorWritePreview, registerConnectors };
