'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { meetingProvider, meetingCandidates, isMeetingJoinDue } = require('../meeting-candidates');

const now = Date.parse('2026-12-23T10:00:00Z');
const base = {
  id: 'event-1', summary: 'Planning call', status: 'confirmed',
  start: { dateTime: '2026-12-23T10:30:00Z' }, end: { dateTime: '2026-12-23T11:00:00Z' }
};

test('recognizes only HTTPS meeting links on exact platform domains', () => {
  assert.equal(meetingProvider('https://meet.google.com/abc-defg-hij'), 'google-meet');
  assert.equal(meetingProvider('https://teams.microsoft.com/l/meetup-join/123'), 'teams');
  assert.equal(meetingProvider('https://us02web.zoom.us/j/123456?pwd=secret'), 'zoom');
  assert.equal(meetingProvider('https://zoom.us.evil.example/j/123456'), null);
  assert.equal(meetingProvider('https://zoom.us/'), null);
  assert.equal(meetingProvider('https://meet.google.com/'), null);
  assert.equal(meetingProvider('https://teams.microsoft.com/'), null);
  assert.equal(meetingProvider('http://meet.google.com/abc'), null);
  assert.equal(meetingProvider('https://zoom.us:8443/j/123456'), null);
  assert.equal(meetingProvider('https://name:pass@teams.microsoft.com/meet'), null);
});

test('extracts and sorts supported conference links without including unrelated URLs', () => {
  const events = [
    { ...base, id: 'later', summary: 'Zoom call', start: { dateTime: '2026-12-23T11:30:00Z' },
      end: { dateTime: '2026-12-23T12:00:00Z' }, description: 'Join: https://zoom.us/j/456789?pwd=token' },
    { ...base, conferenceData: { entryPoints: [
      { entryPointType: 'video', uri: 'https://meet.google.com/abc-defg-hij' },
      { entryPointType: 'phone', uri: 'https://meet.google.com/not-a-video-link' }
    ] }, description: 'Notes: https://example.com/doc' }
  ];
  const result = meetingCandidates(events, { now });
  assert.deepEqual(result.map(item => [item.provider, item.title]), [
    ['google-meet', 'Planning call'], ['zoom', 'Zoom call']
  ]);
  assert.equal(result[0].joinUrl, 'https://meet.google.com/abc-defg-hij');
  assert.equal(result[1].joinUrl, 'https://zoom.us/j/456789?pwd=token');
});

test('reads Teams online meeting URLs and removes cancelled, past and all-day events', () => {
  const events = [
    { ...base, onlineMeeting: { joinUrl: 'https://teams.microsoft.com/l/meetup-join/abc' } },
    { ...base, id: 'cancelled', status: 'cancelled', hangoutLink: 'https://meet.google.com/abc-defg-hij' },
    { ...base, id: 'past', start: { dateTime: '2026-12-23T09:00:00Z' }, end: { dateTime: '2026-12-23T09:30:00Z' }, hangoutLink: 'https://meet.google.com/abc-defg-hij' },
    { ...base, id: 'all-day', start: { date: '2026-12-23' }, hangoutLink: 'https://meet.google.com/abc-defg-hij' }
  ];
  const result = meetingCandidates(events, { now });
  assert.equal(result.length, 1);
  assert.equal(result[0].provider, 'teams');
});

test('deduplicates identical links and checks join timing boundaries', () => {
  const event = { ...base, hangoutLink: 'https://meet.google.com/abc-defg-hij',
    conferenceData: { entryPoints: [{ entryPointType: 'video', uri: 'https://meet.google.com/abc-defg-hij' }] } };
  const [meeting] = meetingCandidates([event], { now });
  const start = Date.parse(meeting.startsAt), end = Date.parse(meeting.endsAt);
  assert.equal(meetingCandidates([event], { now }).length, 1);
  assert.equal(isMeetingJoinDue(meeting, start - 60000), true);
  assert.equal(isMeetingJoinDue(meeting, start - 60001), false);
  assert.equal(isMeetingJoinDue(meeting, end), false);
});

test('does not expose personal event description or reject links outside the supported platforms', () => {
  const result = meetingCandidates([{ ...base, description: 'Private agenda https://example.org/notes' }], { now });
  assert.deepEqual(result, []);
});
