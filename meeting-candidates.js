'use strict';

const meetingHosts = [
  { provider: 'google-meet', matches: host => host === 'meet.google.com' },
  { provider: 'teams', matches: host => ['teams.microsoft.com', 'teams.live.com', 'teams.microsoft.us', 'teams.cloud.microsoft'].includes(host) },
  { provider: 'zoom', matches: host => host === 'zoom.us' || host.endsWith('.zoom.us') }
];

function meetingProvider(value) {
  let url;
  try { url = new URL(String(value || '').trim()); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || !url.hostname || (url.port && url.port !== '443')) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const provider = meetingHosts.find(item => item.matches(host))?.provider;
  if (!provider) return null;
  const route = url.pathname.toLowerCase();
  if (provider === 'google-meet' && !/^\/(?:[a-z0-9]{3}-[a-z0-9]{4}-[a-z0-9]{3}|lookup\/[a-z0-9_-]+)\/?$/.test(route)) return null;
  if (provider === 'teams' && !/^\/(?:l\/meetup-join|meet|l\/meetingdetails)\/[^/]+/i.test(url.pathname)) return null;
  if (provider === 'zoom' && !/^\/(?:j|wc)\/\d{6,}(?:\/|$)/i.test(url.pathname) && !/^\/my\/[a-z0-9_-]+\/?$/i.test(url.pathname)) return null;
  return provider;
}

function eventDateTime(event, key) {
  const entry = event?.[key], raw = entry?.dateTime;
  if (typeof raw !== 'string') return null;
  // Graph returns UTC dateTime values without an offset when UTC is requested.
  const zoned = /(?:Z|[+-]\d\d:\d\d)$/i.test(raw) ? raw :
    /^(?:UTC|Etc\/UTC)$/i.test(entry.timeZone || '') ? raw + 'Z' : '';
  const value = zoned ? Date.parse(zoned) : NaN;
  return Number.isFinite(value) ? value : null;
}

function candidateUrls(event) {
  const values = [event?.hangoutLink, event?.onlineMeeting?.joinUrl, event?.onlineMeetingUrl];
  const entryPoints = Array.isArray(event?.conferenceData?.entryPoints) ? event.conferenceData.entryPoints : [];
  for (const point of entryPoints) {
    if (!point?.entryPointType || point.entryPointType === 'video') values.push(point?.uri);
  }
  for (const text of [event?.location, event?.location?.displayName, event?.description, event?.body?.content, event?.bodyPreview]) {
    if (typeof text !== 'string') continue;
    const matches = text.match(/https:\/\/[^\s<>"']+/gi) || [];
    values.push(...matches.map(value => value.replace(/&amp;/gi, '&').replace(/[.,;)>\]}]+$/, '')));
  }
  return values.filter(value => typeof value === 'string' && value.length <= 4000);
}

function meetingCandidates(events, options = {}) {
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const result = [], seen = new Set();
  for (const event of Array.isArray(events) ? events : []) {
    if (!event || event.status === 'cancelled' || event.isCancelled === true || event.isAllDay === true) continue;
    const startsAt = eventDateTime(event, 'start'), endsAt = eventDateTime(event, 'end');
    if (startsAt == null || endsAt == null || endsAt <= now || endsAt <= startsAt) continue;
    for (const joinUrl of candidateUrls(event)) {
      const provider = meetingProvider(joinUrl);
      if (!provider) continue;
      const identity = `${String(event.id || '')}\n${provider}\n${joinUrl}`;
      if (seen.has(identity)) continue;
      seen.add(identity);
      result.push({
        eventId: String(event.id || '').slice(0, 200),
        title: String(event.summary || event.subject || 'Scheduled meeting').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 200),
        provider,
        startsAt: new Date(startsAt).toISOString(),
        endsAt: new Date(endsAt).toISOString(),
        joinUrl
      });
    }
  }
  return result.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
}

function isMeetingJoinDue(meeting, now = Date.now(), leadMs = 60000) {
  const start = Date.parse(meeting?.startsAt), end = Date.parse(meeting?.endsAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || !Number.isFinite(now) || !Number.isFinite(leadMs) || leadMs < 0) return false;
  return now >= start - leadMs && now < end;
}

module.exports = { meetingProvider, meetingCandidates, isMeetingJoinDue };
