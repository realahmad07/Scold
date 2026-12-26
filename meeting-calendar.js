'use strict';

// Calendar queries are bounded to a short window and a fixed number of pages.
function calendarRequest(provider, from, until, page, calendarId) {
  const start = new Date(from), end = new Date(until);
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start || end - start > 86400000)
    throw new Error('Choose a calendar window of at most 24 hours.');
  if (provider === 'gcalendar') {
    const url = new URL('https://www.googleapis.com/calendar/v3/calendars/' + encodeURIComponent(calendarId || 'primary') + '/events');
    url.search = new URLSearchParams({ timeMin: start.toISOString(), timeMax: end.toISOString(),
      singleEvents: 'true', orderBy: 'startTime', maxResults: '250' });
    if (page) url.searchParams.set('pageToken', String(page));
    return { url: url.href, headers: {} };
  }
  if (provider === 'outlook') {
    const base = new URL('https://graph.microsoft.com/v1.0/me/' + (calendarId ? 'calendars/' + encodeURIComponent(calendarId) + '/' : '') + 'calendarView');
    const url = page ? new URL(page) : base;
    if (url.origin !== base.origin || url.pathname !== base.pathname)
      throw new Error('Unexpected calendar page.');
    if (!page) url.search = new URLSearchParams({ startDateTime: start.toISOString(), endDateTime: end.toISOString(), '$top': '250' });
    return { url: url.href, headers: { Prefer: 'outlook.timezone="UTC", outlook.body-content-type="text"' } };
  }
  throw new Error('Unsupported calendar.');
}

async function readMeetingCalendar(provider, from, until, fetchPage, signal, calendarId) {
  let page = null;
  const events = [], seen = new Set();
  for (let i = 0; i < 8; i++) {
    if (signal?.aborted) throw new Error('Calendar refresh cancelled.');
    const request = calendarRequest(provider, from, until, page, calendarId);
    const data = await fetchPage(request, signal);
    const items = provider === 'gcalendar' ? data.items : data.value;
    if (!Array.isArray(items)) throw new Error('Invalid calendar response.');
    events.push(...items);
    page = provider === 'gcalendar' ? data.nextPageToken : data['@odata.nextLink'];
    if (!page) return events;
    if (typeof page !== 'string' || seen.has(page)) throw new Error('Calendar pagination did not advance.');
    seen.add(page);
  }
  throw new Error('Calendar result exceeded the page limit.');
}

async function listMeetingCalendars(provider, fetchPage, signal) {
  if (!['gcalendar', 'outlook'].includes(provider)) throw new Error('Unsupported calendar.');
  const base = provider === 'gcalendar' ? 'https://www.googleapis.com/calendar/v3/users/me/calendarList' :
    'https://graph.microsoft.com/v1.0/me/calendars';
  const calendars = new Map(), pages = new Set();
  let page = null;
  for (let i = 0; i < 8; i++) {
    if (signal?.aborted) throw new Error('Calendar refresh cancelled.');
    const url = new URL(base);
    if (provider === 'gcalendar') {
      url.searchParams.set('maxResults', '250');
      if (page) url.searchParams.set('pageToken', page);
    } else if (page) {
      const next = new URL(page);
      if (next.origin !== url.origin || next.pathname !== url.pathname) throw new Error('Unexpected calendar list page.');
      url.href = next.href;
    }
    const data = await fetchPage({ url: url.href, headers: {} }, signal);
    const items = provider === 'gcalendar' ? data.items : data.value;
    if (!Array.isArray(items)) throw new Error('Invalid calendar list.');
    for (const item of items) {
      if (!item?.id || item.deleted || item.hidden || (provider === 'gcalendar' && item.accessRole === 'freeBusyReader')) continue;
      const id = String(item.id).slice(0, 512);
      if (!id || calendars.has(id)) continue;
      calendars.set(id, { id, name: String(item.summary || item.name || (item.primary || item.isDefaultCalendar ? 'Primary calendar' : 'Calendar'))
        .replace(/[\r\n\t]+/g, ' ').trim().slice(0, 160) || 'Calendar',
        primary: item.primary === true || item.isDefaultCalendar === true });
      if (calendars.size > 30) throw new Error('Calendar list exceeds the monitoring limit.');
    }
    page = provider === 'gcalendar' ? data.nextPageToken : data['@odata.nextLink'];
    if (!page) return [...calendars.values()];
    if (typeof page !== 'string' || pages.has(page)) throw new Error('Calendar list did not advance.');
    pages.add(page);
  }
  throw new Error('Calendar list exceeded the page limit.');
}

async function discoverMeetingCalendars(provider, fetchPage, signal) {
  return (await listMeetingCalendars(provider, fetchPage, signal)).map(calendar => calendar.id);
}

module.exports = { calendarRequest, readMeetingCalendar, discoverMeetingCalendars, listMeetingCalendars };
