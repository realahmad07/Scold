'use strict';
const { randomUUID } = require('node:crypto');
const { meetingCandidates, isMeetingJoinDue } = require('./meeting-candidates');
const { readMeetingCalendar } = require('./meeting-calendar');

class MeetingMonitor {
  constructor({ configured, fetchPage, discover, getSelections = () => ({}), saveSelections = () => {}, now = Date.now, intervalMs = 60000 }) {
    Object.assign(this, { configured, fetchPage, discover, getSelections, saveSelections, now, intervalMs });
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
          let calendars = [{ id: undefined, name: 'Default calendar' }];
          if (this.discover) {
            try {
              const selection = this.getSelections()?.[provider];
              if (Array.isArray(selection) && !selection.length) {
                errors.push(provider + ' has no selected calendars.');
                return;
              }
              const catalog = await this.calendarCatalog(provider, controller.signal, now);
              calendars = Array.isArray(selection) ? catalog.filter(item => selection.includes(item.id)) : catalog;
              if (!calendars.length) return;
            }
            catch {
              if (controller.signal.aborted) return;
              if (Array.isArray(this.getSelections()?.[provider])) {
                errors.push(provider + ' selected calendars could not be discovered. No calendar was checked.');
                return;
              }
              errors.push(provider + ' calendar discovery failed. Checking the default calendar only.');
            }
          }
          let next = 0, failures = 0;
          const worker = async () => {
            while (next < calendars.length && !controller.signal.aborted) {
              const id = calendars[next++].id;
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

  async calendarCatalog(provider, signal, now = this.now()) {
    if (!this.discover) return [{ id: undefined, name: 'Default calendar', primary: true }];
    const cached = this.calendarCache.get(provider);
    if (cached && now - cached.at < 600000) return cached.calendars;
    const fetchPage = (request, requestSignal) => this.fetchPage(provider, request, requestSignal);
    const found = await this.discover(provider, fetchPage, signal);
    const calendars = (Array.isArray(found) ? found : []).map(item => typeof item === 'string'
      ? { id: item, name: item, primary: false }
      : { id: String(item?.id || '').slice(0, 512), name: String(item?.name || item?.id || 'Calendar').slice(0, 160), primary: item?.primary === true })
      .filter(item => item.id);
    if (!calendars.length) throw new Error('No accessible calendars were found.');
    this.calendarCache.set(provider, { calendars, at: now });
    return calendars;
  }

  async calendarOptions() {
    const providers = ['gcalendar', 'outlook'].filter(name => this.configured(name));
    const selections = this.getSelections() || {};
    const controller = new AbortController();
    const result = await Promise.all(providers.map(async provider => {
      try {
        const calendars = await this.calendarCatalog(provider, controller.signal);
        const selected = selections[provider];
        return { provider, calendars: calendars.map(item => ({ ...item,
          selected: !Array.isArray(selected) || selected.includes(item.id) })) };
      } catch {
        return { provider, calendars: [], error: 'Could not list this calendar. Check its connection and permissions.' };
      }
    }));
    return result;
  }

  async selectCalendars(selection = {}) {
    if (!selection || typeof selection !== 'object' || Array.isArray(selection)) throw new Error('Choose calendars from the displayed list.');
    const next = { ...(this.getSelections() || {}) };
    const providers = ['gcalendar', 'outlook'];
    for (const provider of providers) {
      if (!Object.hasOwn(selection, provider)) continue;
      if (!this.configured(provider)) throw new Error('Connect ' + provider + ' before selecting its calendars.');
      const ids = selection[provider];
      if (!Array.isArray(ids) || ids.length > 30 || ids.some(id => typeof id !== 'string' || id.length > 512))
        throw new Error('Invalid calendar selection.');
      const catalog = await this.calendarCatalog(provider, new AbortController().signal);
      const allowed = new Set(catalog.map(item => item.id));
      const unique = [...new Set(ids)];
      if (unique.some(id => !allowed.has(id))) throw new Error('Refresh the calendar list and choose only calendars shown by Scold.');
      next[provider] = unique;
    }
    this.saveSelections(next);
    if (this.running) {
      const pending = this.pending;
      this.generation++;
      this.controller?.abort();
      this.pending = null;
      if (pending) { try { await pending; } catch {} }
      await this.refresh();
    }
    return this.calendarOptions();
  }
}
module.exports = { MeetingMonitor };
