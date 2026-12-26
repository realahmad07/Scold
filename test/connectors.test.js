'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { validStep } = require('../plan-validation');

const handlers = new Map();
const listeners = new Map();
const electron = {
  ipcMain: { handle: (channel, handler) => handlers.set(channel, handler), on: (channel, handler) => listeners.set(channel, handler) },
  dialog: { showMessageBox: async () => ({ response: 0 }) },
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
  assert.equal(transcript.gmeetKind, 'transcriptEntries');
  assert.equal(new URL(transcript.url).pathname, '/v2/conferenceRecords/record-1/transcripts/transcript-1/entries');
  assert.equal(new URL(transcript.url).searchParams.get('pageSize'), '40');
  assert.equal(new URL(transcript.url).searchParams.get('pageToken'), 'next/token==');
  const space = connectors.connectorRequest('gmeet', 'read', { query: 'spaces/abc-mnop-xyz' });
  assert.equal(space.gmeetKind, 'space');
  assert.equal(new URL(space.url).pathname, '/v2/spaces/abc-mnop-xyz');
  assert.equal(new URL(space.url).search, '');
  const records = connectors.connectorRequest('gmeet', 'read', { query: 'conferenceRecords' });
  assert.equal(records.gmeetKind, 'records');
  assert.equal(new URL(records.url).pathname, '/v2/conferenceRecords');
  assert.equal(new URL(records.url).searchParams.get('pageSize'), '10');
  const record = connectors.connectorRequest('gmeet', 'read', { query: 'conferenceRecords/record-1' });
  assert.equal(record.gmeetKind, 'record');
  assert.equal(new URL(record.url).pathname, '/v2/conferenceRecords/record-1');
  const meetTranscriptList = connectors.connectorRequest('gmeet', 'read', { query: 'conferenceRecords/record-1/transcripts' });
  assert.equal(meetTranscriptList.gmeetKind, 'transcripts');
  assert.equal(new URL(meetTranscriptList.url).pathname, '/v2/conferenceRecords/record-1/transcripts');
  assert.equal(new URL(meetTranscriptList.url).searchParams.get('pageSize'), '10');
  const participants = connectors.connectorRequest('gmeet', 'read', {
    query: 'conferenceRecords/record-1/participants', activeOnly: true, pageToken: 'next-page'
  });
  assert.equal(participants.gmeetKind, 'participants');
  assert.equal(new URL(participants.url).pathname, '/v2/conferenceRecords/record-1/participants');
  assert.equal(new URL(participants.url).searchParams.get('pageSize'), '100');
  assert.equal(new URL(participants.url).searchParams.get('filter'), 'latest_end_time IS NULL');
  assert.equal(new URL(participants.url).searchParams.get('pageToken'), 'next-page');
  assert.throws(() => connectors.connectorRequest('gmeet', 'write', { filename: 'notes.txt', text: 'x' }), /read-only/);
  assert.throws(() => connectors.connectorRequest('gmeet', 'read', { query: 'https://evil.test' }), /resource name/);
  assert.throws(() => connectors.connectorRequest('gmeet', 'read', { query: 'spaces/abc-mnop-xyz', pageToken: 'next-page' }), /pageToken applies/);
  assert.throws(() => connectors.connectorRequest('gmeet', 'read', { query: 'conferenceRecords', activeOnly: true }), /activeOnly applies/);
  assert.throws(() => connectors.connectorRequest('gmeet', 'read', { query: 'conferenceRecords/record-1/participants', activeOnly: 'yes' }), /activeOnly must/);
  assert.equal(validStep({ tool: 'connector_read', args: { name: 'gmeet', query: 'conferenceRecords' } }), true);
  assert.equal(validStep({ tool: 'connector_read', args: { name: 'gmeet', query: 'conferenceRecords/record-1/participants', activeOnly: true } }), true);
  assert.equal(validStep({ tool: 'connector_read', args: { name: 'gmeet', query: 'conferenceRecords/record-1/participants', activeOnly: 'true' } }), false);
  assert.equal(validStep({ tool: 'connector_read', args: { name: 'gmeet', query: 'spaces/abc-mnop-xyz', pageToken: 'next-page' } }), false);
  assert.equal(validStep({ tool: 'connector_read', args: { name: 'gmeet', query: 'conferenceRecords', activeOnly: true } }), false);
  assert.equal(validStep({ tool: 'connector_read', args: { name: 'gmeet', query: 'conferenceRecords/../private' } }), false);
  assert.equal(validStep({ tool: 'connector_read', args: { name: 'gmail', activeOnly: true } }), false);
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

test('connector writes require approval of the exact action and stop before sending on cancellation', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-connector-approval-'));
  const originalFetch = global.fetch, originalDialog = electron.dialog.showMessageBox;
  const calls = [], previews = [], event = { sender: { id: 17 } };
  global.fetch = async (url, options) => { calls.push({ url, options }); return { ok: true, text: async () => '{"ok":true}' }; };
  try {
    connectors.registerConnectors(directory);
    await handlers.get('fluffy:connectors:save')({}, 'slack', 'fixture-token');
    const run = handlers.get('fluffy:connectors:run');
    electron.dialog.showMessageBox = async options => { previews.push(options); return { response: 0 }; };
    await assert.rejects(run(event, 'slack', 'write', { channelId: 'C123', text: 'Hello' }, 'task1'), /cancelled/);
    assert.equal(calls.length, 0);
    assert.match(previews[0].detail, /C123/);
    assert.match(previews[0].detail, /Hello/);
    electron.dialog.showMessageBox = async options => { previews.push(options); return { response: 1 }; };
    await run(event, 'slack', 'write', { channelId: 'C123', text: 'Hello' }, 'task1');
    assert.equal(calls.length, 1);
    const priorPreviews = previews.length;
    await run(event, 'slack', 'write', { channelId: 'C123', text: 'Requested update' }, 'task2', 'act');
    assert.equal(calls.length, 2);
    // Slack delivers at once, so "Act and report" still asks. A draft does not.
    assert.equal(previews.length, priorPreviews + 1);
    await handlers.get('fluffy:connectors:save')({}, 'gmail', 'fixture-token');
    await run(event, 'gmail', 'write', { to: 'a@example.com', subject: 'Hi', text: 'Draft' }, 'task2', 'act');
    assert.equal(previews.length, priorPreviews + 1);
    assert.deepEqual(JSON.parse(calls[0].options.body), { channel: 'C123', text: 'Hello' });
    let approve;
    electron.dialog.showMessageBox = () => new Promise(resolve => { approve = resolve; });
    const pending = run(event, 'slack', 'write', { channelId: 'C123', text: 'Second' }, 'task2');
    listeners.get('fluffy:agent:cancel')(event, 'task2');
    approve({ response: 1 });
    await assert.rejects(pending, /cancelled/);
    assert.equal(calls.length, 3);
  } finally {
    global.fetch = originalFetch; electron.dialog.showMessageBox = originalDialog;
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('connector IPC uses the encrypted token and reports HTTP errors without token contents', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-connector-test-'));
  const originalFetch = global.fetch;
  const calls = [];
  let status = 200;
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    const meetPath = new URL(url).pathname;
    const body = url.includes('meet.googleapis.com')
      ? meetPath.startsWith('/v2/spaces/') ? { name: 'spaces/space-1', meetingCode: 'abc-mnop-xyz',
        activeConference: { conferenceRecord: 'conferenceRecords/record-1' },
        phoneAccess: [{ phoneNumber: '+15555550123', pin: '987654' }], gatewaySipAccess: [{ uri: 'private-sip', accessCode: '1234' }] }
      : meetPath === '/v2/conferenceRecords' ? { conferenceRecords: [
        { name: 'conferenceRecords/record-1', space: 'spaces/space-1', startTime: '2026-12-23T10:00:00Z', endTime: '2026-12-23T10:30:00Z' }
      ], nextPageToken: 'record-page' }
      : meetPath === '/v2/conferenceRecords/record-1' ? {
        name: 'conferenceRecords/record-1', space: 'spaces/space-1', startTime: '2026-12-23T10:00:00Z', endTime: '2026-12-23T10:30:00Z'
      }
      : meetPath.endsWith('/participants') ? { participants: [
        { name: 'conferenceRecords/record-1/participants/person-1', signedinUser: { displayName: 'Alex' }, earliestStartTime: '2026-12-23T10:00:00Z', latestEndTime: null },
        { name: 'conferenceRecords/record-1/participants/person-2', anonymousUser: { displayName: 'Guest' }, earliestStartTime: '2026-12-23T10:01:00Z' }
      ], nextPageToken: 'participant-page' }
      : meetPath.endsWith('/transcripts') ? { transcripts: [
        { name: 'conferenceRecords/record-1/transcripts/transcript-1', state: 'FILE_GENERATED', startTime: '2026-12-23T10:00:00Z', endTime: '2026-12-23T10:30:00Z' }
      ], nextPageToken: 'transcript-page' }
      : { transcriptEntries: [{ participant: 'participants/person-1', text: 'x'.repeat(20000), languageCode: 'en-US' }], nextPageToken: 'next-page' }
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
    const space = JSON.parse(await handlers.get('fluffy:connectors:run')({}, 'gmeet', 'read', { query: 'spaces/abc-mnop-xyz' }));
    assert.deepEqual(space, { name: 'spaces/space-1', meetingCode: 'abc-mnop-xyz', active: true,
      conferenceRecord: 'conferenceRecords/record-1' });
    assert.equal(JSON.stringify(space).includes('987654'), false);
    assert.equal(JSON.stringify(space).includes('private-sip'), false);
    const records = JSON.parse(await handlers.get('fluffy:connectors:run')({}, 'gmeet', 'read', { query: 'conferenceRecords' }));
    assert.deepEqual(records, { conferenceRecords: [
      { name: 'conferenceRecords/record-1', space: 'spaces/space-1', startTime: '2026-12-23T10:00:00Z', endTime: '2026-12-23T10:30:00Z' }
    ], nextPageToken: 'record-page' });
    const record = JSON.parse(await handlers.get('fluffy:connectors:run')({}, 'gmeet', 'read', { query: 'conferenceRecords/record-1' }));
    assert.equal(record.name, 'conferenceRecords/record-1');
    const meetTranscripts = JSON.parse(await handlers.get('fluffy:connectors:run')({}, 'gmeet', 'read', {
      query: 'conferenceRecords/record-1/transcripts'
    }));
    assert.equal(meetTranscripts.transcripts[0].state, 'FILE_GENERATED');
    const participants = JSON.parse(await handlers.get('fluffy:connectors:run')({}, 'gmeet', 'read', {
      query: 'conferenceRecords/record-1/participants', activeOnly: true
    }));
    assert.deepEqual(participants, { participants: [
      { name: 'conferenceRecords/record-1/participants/person-1', displayName: 'Alex', joinedAt: '2026-12-23T10:00:00Z', leftAt: '' },
      { name: 'conferenceRecords/record-1/participants/person-2', displayName: 'Guest', joinedAt: '2026-12-23T10:01:00Z', leftAt: '' }
    ], nextPageToken: 'participant-page' });
    const participantsCall = calls.find(call => new URL(call.url).pathname.endsWith('/participants'));
    assert.match(participantsCall.url, /filter=latest_end_time\+IS\+NULL/);
    const transcript = await handlers.get('fluffy:connectors:run')({}, 'gmeet', 'read', {
      query: 'conferenceRecords/record-1/transcripts/transcript-1'
    });
    const normalized = JSON.parse(transcript);
    assert.equal(normalized.entries.length, 1);
    assert.equal(normalized.entries[0].text.length, 4000);
    assert.equal(normalized.truncated, true);
    assert.equal(normalized.nextPageToken, 'next-page');
    const meetCalls = calls.filter(call => new URL(call.url).hostname === 'meet.googleapis.com');
    assert.equal(meetCalls.length, 6);
    assert.ok(meetCalls.every(call => call.options.headers.Authorization === 'Bearer fixture-meet-token'));
    assert.ok(meetCalls.some(call => new URL(call.url).pathname === '/v2/spaces/abc-mnop-xyz'));
    assert.ok(meetCalls.some(call => new URL(call.url).pathname === '/v2/conferenceRecords/record-1/transcripts/transcript-1/entries'));
    const meeting = await handlers.get('fluffy:connectors:run')({}, 'teams', 'read', {
      joinUrl: 'https://teams.microsoft.com/l/meetup-join/meeting-1?context=secret'
    });
    assert.equal(JSON.parse(meeting).value[0].id, 'meeting-1');
    const teamsCalls = calls.filter(call => new URL(call.url).hostname === 'graph.microsoft.com');
    assert.equal(teamsCalls[0].options.headers.Authorization, 'Bearer fixture-teams-token');
    assert.match(teamsCalls[0].url, /^https:\/\/graph\.microsoft\.com\/v1\.0\/me\/onlineMeetings\?/);
    const transcriptList = await handlers.get('fluffy:connectors:run')({}, 'teams', 'read', { meetingId: 'meeting-1' });
    assert.equal(JSON.parse(transcriptList).value[0].id, 'transcript-1');
    const transcriptContent = await handlers.get('fluffy:connectors:run')({}, 'teams', 'read', {
      meetingId: 'meeting-1', transcriptId: 'transcript-1'
    });
    const vtt = JSON.parse(transcriptContent);
    assert.equal(vtt.contentType, 'text/vtt');
    assert.equal(vtt.transcript.length, 16000);
    assert.equal(vtt.truncated, true);
    const teamsContentCall = calls.find(call => new URL(call.url).pathname.endsWith('/content'));
    assert.equal(teamsContentCall.options.headers.Accept, 'text/vtt');
    assert.equal(teamsContentCall.options.headers.Authorization, 'Bearer fixture-teams-token');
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
