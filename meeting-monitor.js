'use strict';
const { randomUUID } = require('node:crypto');
const { meetingCandidates, isMeetingJoinDue } = require('./meeting-candidates');
const { readMeetingCalendar } = require('./meeting-calendar');

class MeetingMonitor {
  constructor({ configured, fetchPage, discover, now = Date.now, intervalMs = 60000 }) {
    Object.assign(this, { configured, fetchPage, discover, now, intervalMs });
    this.running = false; this.rows = []; this.errors = []; this.generation = 0; this.calendarCache = new Map(); this.joinTargets = new Map();
  }
  status() {
    const now = this.now();
    return { running: this.running, checkedAt: this.checkedAt || null, errors: [...this.errors],
      meetings: this.rows.filter(row => Date.parse(row.endsAt) > now).map(row => ({
        id: row.id, title: row.title, provider: row.provider, startsAt: row.startsAt, endsAt: row.endsAt,
        joinAvailable: isMeetingJoinDue(row, now),
        state: isMeetingJoinDue(row, now) ? 'Join window open · AI call handling unavailable' : 'Upcoming' })) };
  }
  async refresh() {
    if (!this.running) return this.status();
    if (this.pending) return this.pending;
    const generation = this.generation, controller = this.controller = new AbortController();
    const operation = (async () => {
      const providers = ['gcalendar', 'outlook'].filter(name => this.configured(name));
      const now = this.now(), rows = [], joinTargets = new Map(), errors = [], seen = new Set();
      if (!providers.length) errors.push('Configure Google Calendar or Outlook first.');
      await Promise.all(providers.map(async provider => {
        try {
          const fetchPage = (request, signal) => this.fetchPage(provider, request, signal);
          let calendars = [undefined];
          if (this.discover) {
            try {
              const cached = this.calendarCache.get(provider);
              calendars = cached && now - cached.at < 600000 ? cached.ids : await this.discover(provider, fetchPage, controller.signal);
              if (!controller.signal.aborted) this.calendarCache.set(provider, { ids: calendars, at: now });
            }
            catch {
              if (controller.signal.aborted) return;
              errors.push(provider + ' calendar discovery failed. Checking the default calendar only.');
            }
          }
          let next = 0, failures = 0;
          const worker = async () => {
            while (next < calendars.length && !controller.signal.aborted) {
              const id = calendars[next++];
              try {
                const events = await readMeetingCalendar(provider, now, now + 23 * 3600000, fetchPage, controller.signal, id);
                for (const meeting of meetingCandidates(events, { now })) {
                  const { title, provider: platform, startsAt, endsAt, joinUrl } = meeting;
                  const identity = [platform, joinUrl, startsAt].join('\n');
                  if (seen.has(identity)) continue;
                  seen.add(identity);
                  // Join URLs may contain access codes and stay out of UI and persisted state.
                  const id = randomUUID();
                  joinTargets.set(id, { provider: platform, startsAt, endsAt, joinUrl });
                  rows.push({ id, title, provider: platform, startsAt, endsAt });
                }
              } catch { failures++; }
            }
          };
          await Promise.all(Array.from({ length: Math.min(3, calendars.length) }, worker));
          if (failures && !controller.signal.aborted) errors.push(provider + ' could not refresh ' + failures + ' calendar(s). Check calendar permissions.');
        } catch {
          if (!controller.signal.aborted) errors.push(provider + ' calendar could not be refreshed. Check its connection and calendar permissions.');
        }
      }));
      if (this.running && this.generation === generation) {
        this.rows = rows.sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
        this.joinTargets = joinTargets; this.errors = errors; this.checkedAt = new Date(now).toISOString();
      }
      return this.status();
    })();
    this.pending = operation;
    try { return await operation; }
    finally { if (this.pending === operation) this.pending = null; }
  }
  async start() {
    if (!this.running) {
      this.running = true; this.generation++;
      this.timer = setInterval(() => { void this.refresh(); }, this.intervalMs);
      this.timer.unref?.();
    }
    return this.refresh();
  }
  stop() {
    this.running = false; this.generation++; clearInterval(this.timer); this.controller?.abort();
    this.pending = null; this.rows = []; this.joinTargets.clear(); this.errors = []; this.checkedAt = null; this.calendarCache.clear();
    return this.status();
  }
  getJoinTarget(id) {
    const meeting = this.joinTargets.get(String(id || ''));
    if (!this.running || !meeting || !isMeetingJoinDue(meeting, this.now())) return null;
    return meeting;
  }
}
module.exports = { MeetingMonitor };
