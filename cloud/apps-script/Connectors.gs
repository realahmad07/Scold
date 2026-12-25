// Connectors use the Google services available to the script owner.
// Write operations are only called after the runner receives an approval.
function scoldConnectorCatalog() {
  return {
    'computer.run': { kind: 'read', args: '{workspace?,steps:[{type:"navigate",url},{type:"read"}]}',
      description: 'Use a persistent named cloud browser workspace. Supports navigate, search, read, link click, history and note with text. Reuse the workspace name to retain browser state.' },
    'gmail.search': { kind: 'read', args: '{query, limit?}', description: 'Find Gmail threads. Uses Gmail search syntax.' },
    'gmail.read': { kind: 'read', args: '{messageId}', description: 'Read one Gmail message returned by search.' },
    'gmail.draft': { kind: 'write', args: '{to, subject, body, cc?}', description: 'Create an unsent Gmail draft.' },
    'gmail.send': { kind: 'write', args: '{to, subject, body, cc?}', description: 'Send an email.' },
    'calendar.list': { kind: 'read', args: '{}', description: 'List available calendars and their IDs.' },
    'calendar.events': { kind: 'read', args: '{calendarId?, start, end, query?, limit?}', description: 'List events in an ISO date-time range, up to 90 days.' },
    'calendar.create': { kind: 'write', args: '{calendarId?, title, start, end, description?, location?, guests?, sendInvites?}', description: 'Create a calendar event.' },
    'calendar.update': { kind: 'write', args: '{calendarId?, eventId, title?, start?, end?, description?, location?}', description: 'Update a non-recurring event. Supply both start and end to change its time.' },
    'calendar.delete': { kind: 'write', args: '{calendarId?, eventId}', description: 'Delete a non-recurring event.' },
    'drive.list': { kind: 'read', args: '{limit?}', description: 'List accessible Drive files.' },
    'docs.read': { kind: 'read', args: '{documentId}', description: 'Read a Google document.' },
    'docs.create': { kind: 'write', args: '{title, body}', description: 'Create a Google document.' }
  };
}

function scoldRequired(value, label, limit) {
  var text = String(value == null ? '' : value).trim();
  if (!text || text.length > limit) throw new Error(label + ' is required and must be at most ' + limit + ' characters.');
  return text;
}

function scoldDate(value, label) {
  var text = String(value || '');
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(text))
    throw new Error(label + ' must be an ISO date-time with a timezone, such as 2027-01-02T09:00:00Z.');
  var parts = /^(\d{4})-(\d\d)-(\d\d)T/.exec(text);
  var year = Number(parts[1]), month = Number(parts[2]), day = Number(parts[3]);
  var daysInMonth = [31, ((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0) ? 29 : 28,
    31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth[month - 1])
    throw new Error(label + ' is invalid.');
  var date = new Date(text);
  if (!isFinite(date.getTime())) throw new Error(label + ' is invalid.');
  return date;
}

function scoldRange(args) {
  var start = scoldDate(args.start, 'Start'), end = scoldDate(args.end, 'End');
  if (end.getTime() <= start.getTime()) throw new Error('End must be after start.');
  return { start: start, end: end };
}

function scoldCalendar(id) {
  var cal = id ? CalendarApp.getCalendarById(String(id)) : CalendarApp.getDefaultCalendar();
  if (!cal) throw new Error('Calendar not found.');
  return cal;
}

function scoldEvent(event) {
  return {
    eventId: event.getId(), title: event.getTitle(),
    start: event.getStartTime().toISOString(), end: event.getEndTime().toISOString(),
    allDay: event.isAllDayEvent(), recurring: event.isRecurringEvent(),
    location: event.getLocation(), description: scoldText(event.getDescription(), 1500)
  };
}

function scoldNonRecurringEvent(args) {
  var event = scoldCalendar(args.calendarId).getEventById(scoldRequired(args.eventId, 'Event ID', 500));
  if (!event) throw new Error('Event not found.');
  if (event.isRecurringEvent()) throw new Error('Edit recurring calendar events directly in Google Calendar.');
  return event;
}

function scoldMailFields(args) {
  var to = scoldRequired(args.to, 'Recipient', 1000);
  var cc = scoldText(args.cc || '', 1000).trim();
  return {
    to: to, subject: scoldRequired(args.subject, 'Subject', 500),
    body: scoldRequired(args.body, 'Body', 12000), options: cc ? { cc: cc } : {}
  };
}

function scoldRunConnector(name, args) {
  args = args || {};
  switch (name) {
    case 'gmail.search': {
      var query = scoldRequired(args.query, 'Gmail query', 1000);
      var threads = GmailApp.search(query, 0, Math.max(1, Math.min(20, Number(args.limit) || 10)));
      return threads.map(function(thread) {
        return {
          threadId: thread.getId(), subject: thread.getFirstMessageSubject(),
          lastDate: thread.getLastMessageDate().toISOString(), count: thread.getMessageCount(),
          recentMessages: thread.getMessages().slice(-3).map(function(message) {
            return { messageId: message.getId(), from: message.getFrom(), date: message.getDate().toISOString() };
          })
        };
      });
    }
    case 'gmail.read': {
      var message = GmailApp.getMessageById(scoldRequired(args.messageId, 'Message ID', 500));
      if (!message) throw new Error('Gmail message not found.');
      return {
        messageId: message.getId(), threadId: message.getThread().getId(),
        from: message.getFrom(), to: message.getTo(), cc: message.getCc(),
        subject: message.getSubject(), date: message.getDate().toISOString(),
        body: scoldText(message.getPlainBody(), 12000)
      };
    }
    case 'gmail.draft': {
      var draftFields = scoldMailFields(args);
      var draft = GmailApp.createDraft(draftFields.to, draftFields.subject, draftFields.body, draftFields.options);
      return { draftId: draft.getId(), outcome: 'Draft created' };
    }
    case 'gmail.send': {
      var mail = scoldMailFields(args);
      GmailApp.sendEmail(mail.to, mail.subject, mail.body, mail.options);
      return { outcome: 'Email submitted to Gmail', to: mail.to, subject: mail.subject };
    }
    case 'calendar.list':
      return CalendarApp.getAllCalendars().map(function(cal) { return { calendarId: cal.getId(), name: cal.getName() }; });
    case 'calendar.events': {
      var range = scoldRange(args);
      if (range.end.getTime() - range.start.getTime() > 90 * 86400000) throw new Error('Use a range of at most 90 days.');
      var options = args.query ? { search: scoldText(args.query, 500) } : {};
      return scoldCalendar(args.calendarId).getEvents(range.start, range.end, options)
        .slice(0, Math.max(1, Math.min(50, Number(args.limit) || 20))).map(scoldEvent);
    }
    case 'calendar.create': {
      var times = scoldRange(args);
      var createOptions = {
        description: scoldText(args.description, 8000), location: scoldText(args.location, 1000),
        sendInvites: args.sendInvites === true
      };
      if (args.guests) createOptions.guests = scoldText(args.guests, 1000);
      return scoldEvent(scoldCalendar(args.calendarId).createEvent(
        scoldRequired(args.title, 'Event title', 500), times.start, times.end, createOptions
      ));
    }
    case 'calendar.update': {
      var event = scoldNonRecurringEvent(args);
      if (args.start || args.end) {
        var updateTimes = scoldRange(args);
        event.setTime(updateTimes.start, updateTimes.end);
      }
      if (args.title != null) event.setTitle(scoldRequired(args.title, 'Event title', 500));
      if (args.description != null) event.setDescription(scoldText(args.description, 8000));
      if (args.location != null) event.setLocation(scoldText(args.location, 1000));
      return scoldEvent(event);
    }
    case 'calendar.delete': {
      var deleting = scoldNonRecurringEvent(args);
      var title = deleting.getTitle();
      deleting.deleteEvent();
      return { outcome: 'Event deleted', title: title };
    }
    case 'drive.list': {
      var files = DriveApp.getFiles(), result = [], limit = Math.max(1, Math.min(20, Number(args.limit) || 10));
      var examined = 0;
      while (files.hasNext() && result.length < limit && examined++ < 100) {
        var file = files.next();
        if (file.isTrashed()) continue;
        result.push({ fileId: file.getId(), name: file.getName(), type: file.getMimeType(), url: file.getUrl(), modified: file.getLastUpdated().toISOString() });
      }
      return result;
    }
    case 'docs.read': {
      var doc = DocumentApp.openById(scoldRequired(args.documentId, 'Document ID', 500));
      return { title: doc.getName(), body: scoldText(doc.getBody().getText(), 12000), url: doc.getUrl() };
    }
    case 'docs.create': {
      var title = scoldRequired(args.title, 'Document title', 500);
      var body = scoldRequired(args.body, 'Document body', 12000);
      var created = DocumentApp.create(title);
      created.getBody().setText(body);
      var url = created.getUrl();
      created.saveAndClose();
      return { title: title, url: url };
    }
    default: throw new Error('Unknown connector action.');
  }
}
