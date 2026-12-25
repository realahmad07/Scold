'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { validStep } = require('../plan-validation');

const handlers = new Map();
const electron = {
  ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
  safeStorage: {
    encryptStringAsync: async value => Buffer.from('fixture:' + value),
    decryptStringAsync: async bytes => ({ result: bytes.toString().slice(8) })
  },
  app: { isReady: () => false }, net: { fetch: async () => { throw new Error('unexpected Electron network call'); } }
};
const load = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return electron;
  return load.call(this, request, parent, isMain);
};
let connectors;
try { connectors = require('../connectors'); }
finally { Module._load = load; }

test('connector read and write builders use fixed HTTPS service endpoints', () => {
  const reads = {
    gmail: { query: 'is:unread' }, gcalendar: {}, gmeet: { query: 'conferenceRecords' }, gdrive: { query: 'notes' },
    outlook: { query: 'project' }, onedrive: { query: 'notes' }, teams: { teamId: 'team-1' },
    slack: { query: 'release' }, notion: { query: 'meeting' }, dropbox: { query: 'report' }
  };
  for (const name of connectors.names) {
    const request = connectors.connectorRequest(name, 'read', reads[name]);
    assert.equal(new URL(request.url).protocol, 'https:');
    assert.equal(new URL(request.url).hostname, {
      gmail: 'gmail.googleapis.com', gcalendar: 'www.googleapis.com', gdrive: 'www.googleapis.com',
      gmeet: 'meet.googleapis.com',
      outlook: 'graph.microsoft.com', onedrive: 'graph.microsoft.com', teams: 'graph.microsoft.com',
      slack: 'slack.com', notion: 'api.notion.com', dropbox: 'api.dropboxapi.com'
    }[name]);
  }
  const writes = [
    ['outlook', { subject: 'Status', text: 'Ready', to: 'user@example.test' }],
    ['onedrive', { filename: 'report.txt', text: 'Ready' }],
    ['teams', { teamId: 'team-1', channelId: 'channel-1', text: 'Ready' }],
    ['slack', { channelId: 'C123', text: 'Ready' }],
    ['notion', { databaseId: 'db-1', title: 'Status' }],
    ['dropbox', { filename: 'report.txt', text: 'Ready' }]
  ];
  for (const [name, args] of writes) {
    const request = connectors.connectorRequest(name, 'write', args);
    assert.equal(new URL(request.url).protocol, 'https:');
    assert.ok(request.body);
  }
  const draft = connectors.connectorRequest('gmail', 'write', { to: 'user@example.test', subject: 'Hello', text: 'Body' });
  assert.match(draft.url, /\/drafts$/);
  assert.ok(JSON.parse(draft.body).message.raw);
  assert.throws(() => connectors.connectorRequest('gmail', 'write', { to: 'bad', subject: 'Hi', text: 'Body' }));
  const event = connectors.connectorRequest('gcalendar', 'write', {
    title: 'Meeting', start: '2027-01-01T10:00:00Z', end: '2027-01-01T11:00:00Z'
  });
  assert.equal(JSON.parse(event.body).summary, 'Meeting');
  assert.throws(() => connectors.connectorRequest('gcalendar', 'write', { title: 'Meeting', start: 'bad', end: 'bad' }));
  const transcript = connectors.connectorRequest('gmeet', 'read', {
    query: 'conferenceRecords/record-1/transcripts/transcript-1', pageToken: 'next/token=='
  });
  assert.equal(new URL(transcript.url).pathname, '/v2/conferenceRecords/record-1/transcripts/transcript-1/entries');
  assert.equal(new URL(transcript.url).searchParams.get('pageSize'), '40');
  assert.equal(new URL(transcript.url).searchParams.get('pageToken'), 'next/token==');
  assert.throws(() => connectors.connectorRequest('gmeet', 'write', { filename: 'notes.txt', text: 'x' }), /read-only/);
  assert.throws(() => connectors.connectorRequest('gmeet', 'read', { query: 'https://evil.test' }), /resource name/);
  assert.equal(validStep({ tool: 'connector_read', args: { name: 'gmeet', query: 'conferenceRecords' } }), true);
  assert.equal(validStep({ tool: 'connector_write', args: { name: 'gmeet', filename: 'x.txt', text: 'x' } }), false);
  const joinUrl = 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_test?context=secret';
  const lookup = connectors.connectorRequest('teams', 'read', { joinUrl });
  assert.equal(new URL(lookup.url).hostname, 'graph.microsoft.com');
  assert.equal(new URL(lookup.url).searchParams.get('$filter'), "JoinWebUrl eq '" + joinUrl + "'");
  const transcriptList = connectors.connectorRequest('teams', 'read', { meetingId: 'meeting-1' });
  assert.equal(new URL(transcriptList.url).pathname, '/v1.0/me/onlineMeetings/meeting-1/transcripts');
  const transcriptContent = connectors.connectorRequest('teams', 'read', { meetingId: 'meeting-1', transcriptId: 'transcript-1' });
  assert.equal(new URL(transcriptContent.url).pathname, '/v1.0/me/onlineMeetings/meeting-1/transcripts/transcript-1/content');
  assert.equal(transcriptContent.headers.Accept, 'text/vtt');
  assert.throws(() => connectors.connectorRequest('teams', 'read', { joinUrl: 'https://evil.test/meeting' }), /Teams meeting URL/);
  assert.throws(() => connectors.connectorRequest('teams', 'read', { meetingId: '../other' }), /Invalid Teams meeting ID/);
  assert.equal(validStep({ tool: 'connector_read', args: { name: 'teams', joinUrl } }), true);
  assert.equal(validStep({ tool: 'connector_read', args: { name: 'teams', meetingId: 'meeting-1', transcriptId: 'transcript-1' } }), true);
  assert.equal(validStep({ tool: 'connector_read', args: { name: 'teams', joinUrl: 'x'.repeat(2049) } }), false);
  assert.equal(validStep({ tool: 'connector_read', args: { name: 'gmail', joinUrl } }), false);
  assert.match(connectors.connectorRequest('gdrive', 'write', { filename: 'note.txt', text: 'Hello' }).headers['Content-Type'], /multipart/);
});

test('connector writes reject missing targets, path traversal and malformed identifiers', () => {
  assert.throws(() => connectors.connectorRequest('unknown', 'read', {}), /Unknown connector/);
  assert.throws(() => connectors.connectorRequest('slack', 'delete', {}), /Unknown connector/);
  assert.throws(() => connectors.connectorRequest('slack', 'write', { channelId: 'C1/../x', text: 'Hi' }), /Invalid channel ID/);
  assert.throws(() => connectors.connectorRequest('teams', 'write', { teamId: 'team-1', channelId: '', text: 'Hi' }), /channel ID is required/);
  assert.throws(() => connectors.connectorRequest('notion', 'write', { databaseId: '../private', title: 'Hi' }), /Invalid database ID/);
  assert.throws(() => connectors.connectorRequest('dropbox', 'write', { filename: '../private.txt', text: 'Hi' }), /simple \.txt file name/);
});

test('connector IPC uses the encrypted token and reports HTTP errors without token contents', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-connector-test-'));
  const originalFetch = global.fetch;
  const calls = [];
  let status = 200;
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    const body = url.includes('meet.googleapis.com')
      ? { transcriptEntries: [{ participant: 'participants/person-1', text: 'x'.repeat(20000), languageCode: 'en-US' }], nextPageToken: 'next-page' }
      : url.includes('?$filter=JoinWebUrl') ? { value: [{ id: 'meeting-1' }] }
      : url.endsWith('/transcripts?$top=10') ? { value: [{ id: 'transcript-1' }] }
      : { ok: true, messages: [] };
    const vtt = 'WEBVTT\n\n' + '00:00:01.000 --> 00:00:02.000\nHello\n'.repeat(500);
    return { ok: status < 400, status, text: async () => url.endsWith('/content') ? vtt : JSON.stringify(body) };
  };
  try {
    connectors.registerConnectors(directory);
    await handlers.get('fluffy:connectors:save')({}, 'slack', 'fixture-secret-token');
    await handlers.get('fluffy:connectors:save')({}, 'gmeet', 'fixture-meet-token');
    await handlers.get('fluffy:connectors:save')({}, 'teams', 'fixture-teams-token');
    assert.deepEqual(handlers.get('fluffy:connectors:list')(), ['gmeet', 'teams', 'slack']);
    const result = await handlers.get('fluffy:connectors:run')({}, 'slack', 'read', { query: 'release' });
    assert.deepEqual(JSON.parse(result), { ok: true, messages: [] });
    assert.equal(calls[0].options.headers.Authorization, 'Bearer fixture-secret-token');
    assert.match(calls[0].url, /^https:\/\/slack\.com\//);
    const transcript = await handlers.get('fluffy:connectors:run')({}, 'gmeet', 'read', {
      query: 'conferenceRecords/record-1/transcripts/transcript-1'
    });
    const normalized = JSON.parse(transcript);
    assert.equal(normalized.entries.length, 1);
    assert.equal(normalized.entries[0].text.length, 4000);
    assert.equal(normalized.truncated, true);
    assert.equal(normalized.nextPageToken, 'next-page');
    assert.equal(calls[1].options.headers.Authorization, 'Bearer fixture-meet-token');
    assert.match(calls[1].url, /^https:\/\/meet\.googleapis\.com\/v2\/conferenceRecords\/record-1\/transcripts\/transcript-1\/entries/);
    const meeting = await handlers.get('fluffy:connectors:run')({}, 'teams', 'read', {
      joinUrl: 'https://teams.microsoft.com/l/meetup-join/meeting-1?context=secret'
    });
    assert.equal(JSON.parse(meeting).value[0].id, 'meeting-1');
    assert.equal(calls[2].options.headers.Authorization, 'Bearer fixture-teams-token');
    assert.match(calls[2].url, /^https:\/\/graph\.microsoft\.com\/v1\.0\/me\/onlineMeetings\?/);
    const transcriptList = await handlers.get('fluffy:connectors:run')({}, 'teams', 'read', { meetingId: 'meeting-1' });
    assert.equal(JSON.parse(transcriptList).value[0].id, 'transcript-1');
    const transcriptContent = await handlers.get('fluffy:connectors:run')({}, 'teams', 'read', {
      meetingId: 'meeting-1', transcriptId: 'transcript-1'
    });
    const vtt = JSON.parse(transcriptContent);
    assert.equal(vtt.contentType, 'text/vtt');
    assert.equal(vtt.transcript.length, 16000);
    assert.equal(vtt.truncated, true);
    assert.equal(calls[4].options.headers.Accept, 'text/vtt');
    assert.equal(calls[4].options.headers.Authorization, 'Bearer fixture-teams-token');
    status = 401;
    await assert.rejects(handlers.get('fluffy:connectors:run')({}, 'slack', 'read', { query: 'release' }), error => {
      assert.match(error.message, /HTTP 401/);
      assert.doesNotMatch(error.message, /fixture-secret-token/);
      return true;
    });
  } finally {
    global.fetch = originalFetch;
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('meeting monitor keeps join links private until a due meeting is opened explicitly', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-meetings-test-'));
  const originalFetch = global.fetch, calls = [], opened = [];
  const now = Date.now();
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    const data = url.includes('calendarList') ? { items: [{ id: 'primary' }, { id: 'shared@example.test' }] } : {
      items: [{ id: 'event', summary: 'Planning', start: { dateTime: new Date(now + 60000).toISOString() },
        end: { dateTime: new Date(now + 3600000).toISOString() }, hangoutLink: 'https://meet.google.com/abc-defg-hij?secret=hidden' }]
    };
    return { ok: true, json: async () => data };
  };
  try {
    connectors.registerConnectors(directory, async url => opened.push(url));
    await handlers.get('fluffy:connectors:save')({}, 'gcalendar', 'fixture-token');
    const result = await handlers.get('fluffy:meetings:start')();
    assert.equal(result.meetings.length, 1); assert.equal(result.meetings[0].provider, 'google-meet');
    assert.equal(JSON.stringify(result).includes('hidden'), false);
    assert.equal(result.meetings[0].joinAvailable, true);
    const openedResult = await handlers.get('fluffy:meetings:open')({}, result.meetings[0].id);
    assert.equal(openedResult.opened, true); assert.equal(opened[0], 'https://meet.google.com/abc-defg-hij?secret=hidden');
    await assert.rejects(handlers.get('fluffy:meetings:open')({}, 'unknown'), /not in its join window/);
    assert.equal(calls.length, 3); assert.ok(calls.every(call => call.options.headers.Authorization === 'Bearer fixture-token'));
    assert.equal(handlers.get('fluffy:meetings:stop')().running, false);
    await assert.rejects(handlers.get('fluffy:meetings:open')({}, result.meetings[0].id), /not in its join window/);
  } finally {
    handlers.get('fluffy:meetings:stop')?.(); global.fetch = originalFetch;
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
