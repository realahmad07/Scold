// Run setupScoldCloud once in the Apps Script editor.
function setupScoldCloud() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SCOLD_SHEET_ID');
  var book = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.create('Fluffy Scold Cloud');
  if (!id) {
    props.setProperty('SCOLD_SHEET_ID', book.getId());
    book.getSheets()[0].setName('Requests');
  }
  book.setSpreadsheetTimeZone('Etc/UTC');
  var requests = scoldEnsureSheet(book, 'Requests', ['Task ID', 'Action', 'Message', 'Repeat', 'Start UTC', 'Read policy', 'Processing']);
  requests.getRange(2, 1, Math.max(1, requests.getMaxRows() - 1), 7).setNumberFormat('@');
  scoldEnsureSheet(book, 'Tasks', ['Task ID', 'Status', 'Goal', 'Next due UTC', 'Repeat', 'Run', 'Review or result', 'Updated UTC']);
  scoldEnsureSheet(book, 'Runs', ['Task ID', 'Run', 'Outcome', 'Result', 'Finished UTC']);
  var state = scoldEnsureSheet(book, '_State', ['Task ID', 'State JSON']);
  state.hideSheet();
  var computer = scoldEnsureSheet(book, '_Computer', ['Job ID', 'Status', 'Steps JSON', 'Result JSON', 'Updated UTC']);
  computer.hideSheet();
  scoldEnsureSheet(book, 'Watches', ['Type (gmail or drive)', 'Query or file name', 'Task goal', 'Enabled (yes)', 'Last seen JSON']);
  var triggers = ScriptApp.getProjectTriggers();
  var hasTick = triggers.some(function(t) { return t.getHandlerFunction() === 'scoldTick'; });
  if (!hasTick || props.getProperty('SCOLD_TICK_INTERVAL') !== '1') {
    triggers.forEach(function(t) {
      if (t.getHandlerFunction() === 'scoldTick') ScriptApp.deleteTrigger(t);
    });
    ScriptApp.newTrigger('scoldTick').timeBased().everyMinutes(1).create();
    props.setProperty('SCOLD_TICK_INTERVAL', '1');
  }
  var handlers = triggers.map(function(t) { return t.getHandlerFunction(); });
  if (handlers.indexOf('scoldOnEdit') < 0) ScriptApp.newTrigger('scoldOnEdit').forSpreadsheet(book).onEdit().create();
  console.log('Scold cloud spreadsheet: ' + book.getUrl());
  return book.getUrl();
}

function scoldOnEdit(event) {
  if (!event || !event.range || event.range.getSheet().getName() !== 'Requests') return;
  if (event.range.getLastRow() < 2 || event.range.getColumn() > 6) return;
  scoldTick();
}

function scoldEnsureSheet(book, name, headers) {
  var sheet = book.getSheetByName(name) || book.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function scoldBook() {
  var id = PropertiesService.getScriptProperties().getProperty('SCOLD_SHEET_ID');
  if (!id) throw new Error('Run setupScoldCloud first.');
  return SpreadsheetApp.openById(id);
}

function scoldIso(ms) {
  return ms ? new Date(ms).toISOString() : '';
}

function scoldText(value, limit) {
  return String(value == null ? '' : value).slice(0, limit);
}

function scoldNow() {
  return new Date().toISOString();
}
