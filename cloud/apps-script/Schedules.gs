// Calendar schedules use the named timezone when calculating the next run.
function scoldCalendarRule(value) {
  var match = /^daily@([01]\d|2[0-3]):([0-5]\d)\[([A-Za-z_]+(?:\/[A-Za-z_+-]+)+|UTC)\]$/i.exec(String(value || '').trim());
  return match ? { hour: Number(match[1]), minute: Number(match[2]), zone: match[3] } : null;
}
function scoldNextCalendar(rule, now) {
  var localDay = Utilities.formatDate(new Date(now), rule.zone, 'yyyy-MM-dd');
  var day = new Date(localDay + 'T12:00:00Z');
  for (var i = 0; i < 3; i++) {
    var date = new Date(day.getTime() + i * 86400000).toISOString().slice(0, 10);
    var clock = ('0' + rule.hour).slice(-2) + ':' + ('0' + rule.minute).slice(-2);
    var candidate = Utilities.parseDate(date + ' ' + clock, rule.zone, 'yyyy-MM-dd HH:mm').getTime();
    if (candidate > now) return candidate;
  }
  throw new Error('Could not calculate the next scheduled time.');
}
// The first poll establishes a baseline. Later changes create ordinary cloud tasks.
function scoldWatchTick(book, store) {
  var sheet = book.getSheetByName('Watches');
  if (!sheet || sheet.getLastRow() < 2) return;
  var rows = sheet.getRange(2, 1, sheet.getLastRow() - 1, 5).getValues();
  rows.forEach(function(row, index) {
    if (String(row[3]).toLowerCase() !== 'yes' || !row[1] || !row[2]) return;
    try {
      var type = String(row[0]).toLowerCase(), ids = [];
      if (type === 'gmail') {
        ids = GmailApp.search(scoldText(row[1], 1000), 0, 20).map(function(thread) {
          return thread.getId() + ':' + thread.getLastMessageDate().getTime();
        });
      } else if (type === 'drive') {
        var files = DriveApp.getFiles(), count = 0;
        while (files.hasNext() && count++ < 100) {
          var file = files.next();
          if (!file.isTrashed() && file.getName().toLowerCase().indexOf(String(row[1]).toLowerCase()) >= 0)
            ids.push(file.getId() + ':' + file.getLastUpdated().getTime());
        }
      } else throw new Error('Watch type must be gmail or drive.');
      var previous = row[4] ? JSON.parse(String(row[4])) : null;
      if (previous) ids.filter(function(id) { return previous.indexOf(id) < 0; }).forEach(function(id) {
        var taskId = 'S-' + Utilities.getUuid().replace(/-/g, '').slice(0, 12);
        var task = scoldStart(taskId, ['', '', String(row[2]) + '\nObserved ' + type + ' change: ' + id, 'once', '', 'review']);
        store.save(task);
      });
      sheet.getRange(index + 2, 5).setValue(JSON.stringify(ids.slice(0, 100)));
    } catch (error) { sheet.getRange(index + 2, 5).setValue(''); }
  });
}
