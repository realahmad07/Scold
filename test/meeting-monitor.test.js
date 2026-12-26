'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { calendarRequest, readMeetingCalendar, discoverMeetingCalendars, listMeetingCalendars } = require('../meeting-calendar');
const { MeetingMonitor } = require('../meeting-monitor');
const { meetingCandidates } = require('../meeting-candidates');
const now = Date.parse('2026-12-23T10:00:00Z');
const event = { id: 'a', subject: 'Planning', start: { dateTime: '2026-12-23T09:55:00.0000000', timeZone: 'UTC' },
  end: { dateTime: '2026-12-23T10:30:00.0000000', timeZone: 'UTC' },
  onlineMeeting: { joinUrl: 'https://teams.microsoft.com/l/meetup-join/abc?token=private' } };

test('calendar queries bound time windows and page through both providers', async () => {
  const until = now + 3600000;
  assert.throws(() => calendarRequest('outlook', now, now + 86400001));
  assert.throws(() => calendarRequest('outlook', now, until, 'https://example.org/page'));
  for (const provider of ['gcalendar', 'outlook']) {
    const requests = [];
    const events = await readMeetingCalendar(provider, now, until, async request => {
      requests.push(request);
      if (provider === 'gcalendar') return requests.length === 1 ? { items: [event], nextPageToken: 'next' } : { items: [] };
      return requests.length === 1 ? { value: [event], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/calendarView?$skiptoken=next' } : { value: [] };
    });
    assert.deepEqual(events, [event]); assert.equal(requests.length, 2);
    assert.match(requests[1].url, provider === 'gcalendar' ? /pageToken=next/ : /skiptoken=next/);
  }
});
test('ongoing Graph meetings use UTC and exclude cancelled and all day events', () => {
  const rows = meetingCandidates([event, { ...event, isCancelled: true }, { ...event, isAllDay: true }], { now });
  assert.equal(rows.length, 1); assert.equal(rows[0].startsAt, '2026-12-23T09:55:00.000Z');
  assert.equal(meetingCandidates([{ ...event, start: { dateTime: '2026-12-23T09:55:00' } }], { now }).length, 0);
});
test('finds meeting links in Outlook location and HTML event bodies', () => {
  const rows = meetingCandidates([{ ...event, onlineMeeting: null,
    location: { displayName: 'https://zoom.us/j/123456?pwd=abc&amp;join=1' } },
    { ...event, id: 'b', onlineMeeting: null, body: { content: '<a href="https://meet.google.com/abc-defg-hij">Join</a>' } }], { now });
  assert.deepEqual(rows.map(row => row.provider), ['zoom', 'google-meet']);
  assert.equal(rows[0].joinUrl, 'https://zoom.us/j/123456?pwd=abc&join=1');
});
test('monitor isolates provider failures, hides join URLs and stops without retaining results', async () => {
  const monitor = new MeetingMonitor({ now: () => now, configured: () => true,
    fetchPage: async provider => { if (provider === 'gcalendar') throw Error('unavailable'); return { value: [event] }; } });
  const result = await monitor.start();
  assert.equal(result.running, true); assert.equal(result.meetings.length, 1);
  assert.match(result.meetings[0].state, /AI call handling unavailable/);
  assert.equal(JSON.stringify(result).includes('private'), false); assert.equal(result.errors.length, 1);
  assert.deepEqual(monitor.stop().meetings, []);
});
test('stopping during a refresh prevents old results from returning after restart', async () => {
  let finish;
  const monitor = new MeetingMonitor({ now: () => now, configured: p => p === 'outlook',
    fetchPage: () => new Promise(resolve => { finish = resolve; }) });
  const pending = monitor.start(); monitor.stop(); finish({ value: [event] }); await pending;
  assert.equal(monitor.status().running, false); assert.deepEqual(monitor.status().meetings, []);
});
test('calendar pagination stops on repeated pages or cancellation', async () => {
  await assert.rejects(readMeetingCalendar('gcalendar', now, now + 1000, async () => ({ items: [], nextPageToken: 'same' })), /did not advance/);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(readMeetingCalendar('outlook', now, now + 1000, async () => ({ value: [] }), controller.signal), /cancelled/);
});
test('calendar discovery pages both providers and excludes hidden calendars', async () => {
  for (const provider of ['gcalendar', 'outlook']) {
    let calls = 0;
    const ids = await discoverMeetingCalendars(provider, async () => {
      calls++;
      if (provider === 'gcalendar') return calls === 1
        ? { items: [{ id: 'first' }, { id: 'hidden', hidden: true }], nextPageToken: 'next' } : { items: [{ id: 'second' }] };
      return calls === 1 ? { value: [{ id: 'first' }], '@odata.nextLink': 'https://graph.microsoft.com/v1.0/me/calendars?$skiptoken=x' }
        : { value: [{ id: 'second' }] };
    });
    assert.deepEqual(ids, ['first', 'second']); assert.equal(calls, 2);
  }
  const request = calendarRequest('outlook', now, now + 1000, null, 'calendar/id');
  assert.match(request.url, /calendars\/calendar%2Fid\/calendarView/);
});
test('calendar catalog returns safe display names while keeping the id-only compatibility API', async () => {
  const fetchPage = async () => ({ items: [
    { id: 'work', summary: 'Work', primary: true },
    { id: 'hidden', summary: 'Hidden', hidden: true },
    { id: 'freebusy', summary: 'Busy only', accessRole: 'freeBusyReader' }
  ] });
  const calendars = await listMeetingCalendars('gcalendar', fetchPage);
  assert.deepEqual(calendars, [{ id: 'work', name: 'Work', primary: true }]);
  assert.deepEqual(await discoverMeetingCalendars('gcalendar', fetchPage), ['work']);
});
test('monitor reads multiple calendars, deduplicates meetings and caches discovery', async () => {
  let discoveries = 0, reads = 0;
  const monitor = new MeetingMonitor({ now: () => now, configured: p => p === 'outlook',
    discover: async () => { discoveries++; return ['one', 'two']; },
    fetchPage: async () => { reads++; return { value: [event] }; } });
  assert.equal((await monitor.start()).meetings.length, 1);
  assert.equal((await monitor.refresh()).meetings.length, 1);
  assert.equal(discoveries, 1); assert.equal(reads, 4);
  monitor.stop(); await monitor.start(); assert.equal(discoveries, 2); monitor.stop();
});
test('monitor falls back to the default calendar when discovery fails', async () => {
  const requests = [];
  const monitor = new MeetingMonitor({ now: () => now, configured: p => p === 'outlook',
    discover: async () => { throw Error('unavailable'); },
    fetchPage: async (_provider, request) => { requests.push(request); return { value: [event] }; } });
  const result = await monitor.start();
  assert.equal(result.meetings.length, 1); assert.match(result.errors[0], /default calendar only/);
  assert.match(requests[0].url, /me\/calendarView/); monitor.stop();
});
test('monitor limits reads to selected calendars and rejects IDs outside the discovered catalog', async () => {
  let selection = { outlook: ['two'] }, saved = null;
  const requests = [];
  const monitor = new MeetingMonitor({ now: () => now, configured: p => p === 'outlook',
    getSelections: () => selection, saveSelections: value => { saved = selection = value; },
    discover: async () => [{ id: 'one', name: 'Work' }, { id: 'two', name: 'Personal' }],
    fetchPage: async (_provider, request) => { requests.push(request.url); return { value: [event] }; } });
  const options = await monitor.calendarOptions();
  assert.deepEqual(options[0].calendars.map(item => [item.name, item.selected]), [['Work', false], ['Personal', true]]);
  await monitor.start();
  assert.equal(requests.length, 1);
  assert.match(requests[0], /calendars\/two\/calendarView/);
  await assert.rejects(monitor.selectCalendars({ outlook: ['not-listed'] }), /choose only calendars shown/);
  await monitor.selectCalendars({ outlook: ['one'] });
  assert.deepEqual(saved, { outlook: ['one'] });
  assert.equal(requests.length, 2);
  assert.match(requests[1], /calendars\/one\/calendarView/);
  monitor.stop();
});
test('changing calendar selection cancels stale results before refreshing the new scope', async () => {
  let releaseFirst, firstRequestStarted;
  const started = new Promise(resolve => { firstRequestStarted = resolve; });
  let selection = {};
  const requests = [];
  const monitor = new MeetingMonitor({ now: () => now, configured: p => p === 'outlook',
    getSelections: () => selection, saveSelections: value => { selection = value; },
    discover: async () => [{ id: 'one', name: 'Work' }, { id: 'two', name: 'Personal' }],
    fetchPage: async (_provider, request) => {
      requests.push(request.url);
      if (requests.length === 1) return await new Promise(resolve => { releaseFirst = resolve; firstRequestStarted(); });
      return { value: [] };
    } });
  const firstRefresh = monitor.start();
  await started;
  const changed = monitor.selectCalendars({ outlook: ['two'] });
  releaseFirst({ value: [event] });
  await Promise.all([firstRefresh, changed]);
  assert.ok(requests.length >= 2);
  assert.match(requests.at(-1), /calendars\/two\/calendarView/);
  assert.deepEqual(monitor.status().meetings, []);
  monitor.stop();
});
