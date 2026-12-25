// Optional independently hosted browser worker. Deploy this script as a web app
// only if you intend to use the worker.
function scoldComputerUrl(value) {
  var parsed;
  try { parsed = new URL(scoldText(value, 2000).trim()); } catch (_) { throw new Error('A valid public web URL is required.'); }
  var host = String(parsed.hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || parsed.username || parsed.password ||
      /(^|\.)(localhost|local|internal|test)$/.test(host) || /^\d+(?:\.\d+){3}$/.test(host) || host.indexOf(':') >= 0)
    throw new Error('Use a public HTTP or HTTPS page. Local addresses and credentials in URLs are not allowed.');
  return parsed.toString();
}
function scoldComputerSteps(steps) {
  if (!Array.isArray(steps) || !steps.length || steps.length > 8) throw new Error('Use one to eight browser steps.');
  return steps.map(function(step) {
    if (!step || ['navigate', 'search', 'read', 'click', 'history', 'note'].indexOf(step.type) < 0) throw new Error('Unsupported cloud browser step.');
    if (step.type === 'note') return { type: 'note', text: scoldRequired(step.text, 'Workspace note', 2000) };
    if (step.type === 'history') return { type: 'history' };
    if (step.type === 'search') return { type: 'search', query: scoldRequired(step.query, 'Query', 500) };
    if (step.type === 'click') return { type: 'click', text: scoldRequired(step.text, 'Link text', 160) };
    if (step.type === 'navigate') return { type: 'navigate', url: scoldComputerUrl(step.url) };
    return { type: 'read' };
  });
}
function scoldWorkspaceName(value) {
  var name = String(value || '').toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(name)) throw new Error('Use a workspace name of 1–64 letters, numbers, underscores or hyphens.');
  return name;
}
function scoldComputerQueue(book, steps, workspace) {
  var sheet = book.getSheetByName('_Computer');
  if (!sheet) throw new Error('Run setupScoldCloud to initialize the cloud computer queue.');
  var id = Utilities.getUuid();
  var payload = { steps: scoldComputerSteps(steps), workspace: scoldWorkspaceName(workspace || id) };
  sheet.appendRow([id, 'queued', JSON.stringify(payload), '', scoldNow()]);
  return id;
}
function scoldComputerRow(sheet, id) {
  var rows = sheet.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) if (rows[i][0] === id) return { index: i + 1, row: rows[i] };
  return null;
}
function scoldComputerResult(book, id) {
  var sheet = book.getSheetByName('_Computer'), found = sheet && scoldComputerRow(sheet, id);
  if (!found) return { status: 'failed', result: 'Cloud computer job was not found.' };
  var age = Date.now() - new Date(found.row[4]).getTime();
  if (found.row[1] === 'queued' && age > 1800000) {
    sheet.getRange(found.index, 2).setValue('failed');
    sheet.getRange(found.index, 4).setValue('No independent cloud computer worker claimed this task.');
    return { status: 'failed', result: 'The cloud computer worker did not claim this task.' };
  }
  if (found.row[1] === 'running' && age > 600000) {
    sheet.getRange(found.index, 2).setValue('failed');
    sheet.getRange(found.index, 4).setValue('Worker timed out. Start a new job after checking the worker.');
    return { status: 'failed', result: 'Worker timed out.' };
  }
  return { status: found.row[1], result: found.row[3] };
}
function doPost(event) {
  var reply = function(value) { return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON); };
  var props = PropertiesService.getScriptProperties(), token = props.getProperty('SCOLD_COMPUTER_TOKEN');
  var body;
  try { body = JSON.parse(event.postData.contents); } catch (_) { return reply({ error: 'Invalid request.' }); }
  if (!token || body.token !== token) return reply({ error: 'Worker is not configured.' });
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return reply({ error: 'Queue is busy.' });
  try {
    var sheet = scoldBook().getSheetByName('_Computer');
    if (!sheet) return reply({ error: 'Run setup first.' });
    if (body.action === 'claim') {
      var rows = sheet.getDataRange().getValues();
      for (var i = 1; i < rows.length; i++) if (rows[i][1] === 'queued') {
        sheet.getRange(i + 1, 2).setValue('running'); sheet.getRange(i + 1, 5).setValue(scoldNow());
        var payload = JSON.parse(rows[i][2]);
        return reply({ job: { id: rows[i][0], steps: Array.isArray(payload) ? payload : payload.steps,
          workspace: Array.isArray(payload) ? '' : scoldWorkspaceName(payload.workspace) } });
      }
      return reply({ job: null });
    }
    if (body.action === 'finish') {
      var found = scoldComputerRow(sheet, String(body.id || ''));
      if (!found || found.row[1] !== 'running') return reply({ error: 'Job is no longer running.' });
      sheet.getRange(found.index, 2).setValue(body.error ? 'failed' : 'completed');
      sheet.getRange(found.index, 4).setValue(scoldSheetText(scoldText(body.error || body.result, 30000)));
      sheet.getRange(found.index, 5).setValue(scoldNow());
      return reply({ ok: true });
    }
    return reply({ error: 'Unknown action.' });
  } finally { lock.releaseLock(); }
}
