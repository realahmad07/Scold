var SCOLD_MAX_ROUNDS = 24;

function scoldSheetText(value) {
  var text = String(value == null ? '' : value);
  return text.charAt(0) === '=' ? "'" + text : text;
}

function scoldInterval(value) {
  var text = String(value || '').trim().toLowerCase();
  if (!text || text === 'once') return 0;
  if (text === 'daily') return 86400000;
  if (text === 'weekly') return 7 * 86400000;
  var match = /^every ([1-9]\d*)(m|h|d|w)$/.exec(text);
  if (!match) throw new Error('Repeat must be once, daily, weekly, or every 15m / 2h / 3d / 1w.');
  var units = { m: 60000, h: 3600000, d: 86400000, w: 604800000 };
  var ms = Number(match[1]) * units[match[2]];
  if (ms > 365 * 86400000) throw new Error('Repeat interval is too long.');
  return ms;
}

function scoldNote(task, value) {
  task.notes = (task.notes || []).concat([scoldText(value, 12000)]).slice(-8);
}

function scoldStore(book) {
  var stateSheet = book.getSheetByName('_State'), taskSheet = book.getSheetByName('Tasks');
  var tasks = {}, stateRows = {}, viewRows = {};
  var last = stateSheet.getLastRow();
  if (last > 1) stateSheet.getRange(2, 1, last - 1, 2).getValues().forEach(function(row, index) {
    if (!row[0] || !row[1]) return;
    tasks[row[0]] = JSON.parse(row[1]);
    stateRows[row[0]] = index + 2;
  });
  last = taskSheet.getLastRow();
  if (last > 1) taskSheet.getRange(2, 1, last - 1, 1).getValues().forEach(function(row, index) {
    if (row[0]) viewRows[row[0]] = index + 2;
  });
  function save(task) {
    var json = JSON.stringify(task);
    while (json.length > 44000 && task.notes && task.notes.length > 1) {
      task.notes.shift(); json = JSON.stringify(task);
    }
    if (json.length > 44000 && task.notes && task.notes.length === 1) {
      task.notes[0] = scoldText(task.notes[0], 2000); json = JSON.stringify(task);
    }
    if (json.length > 48000) throw new Error('Task state is too large.');
    var row = stateRows[task.id] || stateSheet.getLastRow() + 1;
    stateSheet.getRange(row, 1, 1, 2).setValues([[task.id, json]]);
    stateRows[task.id] = row; tasks[task.id] = task;
    var view = viewRows[task.id] || taskSheet.getLastRow() + 1;
    var review = task.pending
      ? (task.lastResult ? task.lastResult + '\n' : '') +
        'Action ID: ' + task.pending.id + '\n' + task.pending.tool + '\n' +
        JSON.stringify(task.pending.args, null, 2) +
        (task.pending.kind === 'read' ? '\nContent to share\n' + task.pending.preview : '')
      : (task.lastResult || '');
    taskSheet.getRange(view, 1, 1, 8).setValues([[
      task.id, task.status, scoldSheetText(task.goal), scoldIso(task.nextDue),
      task.repeat || 'once', task.run || 0, scoldSheetText(scoldText(review, 16000)), scoldNow()
    ]]);
    viewRows[task.id] = view;
  }
  return { tasks: tasks, save: save };
}

function scoldBegin(task) {
  task.active = true; task.run = (task.run || 0) + 1; task.rounds = 0;
  task.errors = 0; task.nextAttempt = 0; task.notes = []; task.pending = null; task.parallel = null;
  task.status = 'ready'; task.lastResult = '';
}

function scoldLog(book, task, outcome, result) {
  var sheet = book.getSheetByName('Runs'), last = sheet.getLastRow();
  if (last > 1) {
    var matches = sheet.getRange(2, 1, last - 1, 1).createTextFinder(task.id).matchEntireCell(true).findAll();
    for (var i = 0; i < matches.length; i++) {
      var row = matches[i].getRow();
      if (Number(sheet.getRange(row, 2).getValue()) === task.run) {
        return { outcome: sheet.getRange(row, 3).getValue(), result: sheet.getRange(row, 4).getValue() };
      }
    }
  }
  sheet.appendRow([task.id, task.run, outcome, scoldSheetText(scoldText(result, 12000)), scoldNow()]);
  return { outcome: outcome, result: scoldText(result, 12000) };
}

function scoldFinish(book, task, outcome, result) {
  var logged = scoldLog(book, task, outcome, result);
  task.lastResult = scoldText(logged.result, 12000);
  task.active = false; task.pending = null; task.parallel = null; task.nextAttempt = 0;
  if (task.interval && outcome !== 'cancelled') {
    var due = task.nextDue || Date.now();
    due += Math.max(1, Math.floor((Date.now() - due) / task.interval) + 1) * task.interval;
    task.nextDue = task.calendarRule ? scoldNextCalendar(task.calendarRule, Date.now()) : due;
    task.status = outcome === 'completed' ? 'scheduled' : 'paused';
    task.pausedFrom = outcome === 'completed' ? null : 'scheduled';
  } else {
    task.nextDue = 0; task.status = logged.outcome;
  }
}

function scoldStart(id, row) {
  var goal = scoldRequired(row[2], 'Task message', 4000);
  var repeat = String(row[3] || 'once').trim().toLowerCase();
  var calendarRule = scoldCalendarRule(repeat);
  var interval = calendarRule ? 86400000 : scoldInterval(repeat);
  var start = row[4] instanceof Date ? row[4].getTime() :
    row[4] ? scoldDate(row[4], 'Start UTC').getTime() : Date.now();
  var policy = String(row[5] || 'review').trim().toLowerCase();
  if (['review', 'task'].indexOf(policy) < 0) throw new Error('Read policy must be review or task.');
  var task = {
    id: id, goal: goal, repeat: repeat, interval: interval, calendarRule: calendarRule, nextDue: start,
    readPolicy: policy, status: 'scheduled', active: false, run: 0, directions: [],
    notes: [], pending: null, lastResult: '', lastCommandRow: 0
  };
  if (start <= Date.now()) scoldBegin(task);
  return task;
}

function scoldCommand(book, store, id, action, message, rowNumber) {
  if (!/^S-[0-9a-f]{12}$/.test(id)) throw new Error('Enter a valid Task ID from Tasks.');
  var task = store.tasks[id];
  if (!task) throw new Error('Task ID not found.');
  if (task.lastCommandRow >= rowNumber) return task.status;
  var pending = task.pending;
  if (action === 'status') return task.status;
  if (action === 'pause') {
    if (['ready', 'scheduled', 'awaiting_share', 'awaiting_approval', 'awaiting_computer', 'approved', 'needs_review'].indexOf(task.status) < 0)
      throw new Error('This task cannot be paused.');
    task.pausedFrom = task.status; task.status = 'paused';
  } else if (action === 'resume') {
    if (task.status !== 'paused') throw new Error('Task is not paused.');
    task.status = task.pausedFrom || (task.active ? 'ready' : 'scheduled');
    task.pausedFrom = null;
  } else if (action === 'cancel') {
    var uncertain = task.status === 'needs_review' || task.pausedFrom === 'needs_review';
    task.interval = 0;
    if (task.active) scoldFinish(book, task, 'cancelled', uncertain ? 'Cancelled. The last action may have completed; inspect it manually.' : 'Cancelled by the user.');
    else { task.status = 'cancelled'; task.nextDue = 0; task.pending = null; task.lastResult = 'Cancelled by the user.'; }
  } else if (action === 'steer') {
    if (!task.active && task.status !== 'scheduled' && task.status !== 'paused') throw new Error('Start a new task for a finished request.');
    task.directions = (task.directions || []).concat([scoldRequired(message, 'Direction', 600)]).slice(-8);
    if (task.parallel) {
      task.parallel = null; task.pending = null;
      if (task.status === 'paused') task.pausedFrom = 'ready'; else task.status = 'ready';
      scoldNote(task, 'User changed direction. The previous parallel work was stopped.');
    }
    if (['awaiting_share', 'awaiting_approval', 'approved'].indexOf(task.status) >= 0 ||
        (task.status === 'paused' && ['awaiting_share', 'awaiting_approval', 'approved'].indexOf(task.pausedFrom) >= 0)) {
      task.pending = null;
      if (task.status === 'paused') task.pausedFrom = 'ready'; else task.status = 'ready';
      scoldNote(task, 'User changed direction. The previous pending action was discarded.');
    }
  } else if (['share', 'approve', 'reject', 'retry', 'skip'].indexOf(action) >= 0) {
    if (!pending || String(message || '').trim() !== pending.id) throw new Error('Copy the current Action ID into Message.');
    if (action === 'share' && task.status === 'awaiting_share' && pending.kind === 'read') {
      if (pending.workerIndex != null && task.parallel) {
        var worker = task.parallel.workers[pending.workerIndex];
        scoldWorkerNote(worker, pending.tool + ' result: ' + pending.preview); worker.status = 'ready';
      } else scoldNote(task, pending.tool + ' result: ' + pending.preview);
      task.pending = null; task.status = 'ready';
    } else if (action === 'approve' && task.status === 'awaiting_approval' && pending.kind === 'write') {
      task.status = 'approved';
    } else if (action === 'reject' && ['awaiting_share', 'awaiting_approval'].indexOf(task.status) >= 0) {
      if (pending.workerIndex != null && task.parallel) {
        var rejectedWorker = task.parallel.workers[pending.workerIndex];
        scoldWorkerNote(rejectedWorker, 'User declined ' + pending.tool + '.'); rejectedWorker.status = 'ready';
      } else scoldNote(task, 'User declined ' + pending.tool + '. No result was shared or action performed.');
      task.pending = null; task.status = 'ready';
    } else if (action === 'retry' && task.status === 'needs_review') {
      task.status = 'approved';
    } else if (action === 'skip' && task.status === 'needs_review') {
      scoldNote(task, 'User chose not to repeat the uncertain ' + pending.tool + ' action. Inspect the actual outcome before making claims.');
      task.pending = null; task.status = 'ready';
    } else throw new Error('That action does not match the current task state.');
  } else throw new Error('Unknown action.');
  task.lastCommandRow = rowNumber;
  store.save(task);
  return task.status;
}

function scoldRequests(book, store) {
  var sheet = book.getSheetByName('Requests'), last = sheet.getLastRow();
  if (last < 2) return;
  var rows = sheet.getRange(2, 1, last - 1, 7).getValues(), count = 0;
  rows.forEach(function(row, index) {
    if (count >= 50 || row[6] || !String(row[1] || '').trim()) return;
    var number = index + 2, action = String(row[1]).trim().toLowerCase(), id = String(row[0] || '').trim();
    if ((action === 'start' && !String(row[2] || '').trim()) ||
        (action !== 'start' && !id) ||
        (['share', 'approve', 'reject', 'retry', 'skip', 'steer'].indexOf(action) >= 0 && !String(row[2] || '').trim())) return;
    count++;
    try {
      if (action === 'start') {
        if (id && !/^S-[0-9a-f]{12}$/.test(id)) throw new Error('Leave Task ID blank for a new task.');
        if (!id) {
          do { id = 'S-' + Utilities.getUuid().replace(/-/g, '').slice(0, 12); } while (store.tasks[id]);
          sheet.getRange(number, 1).setValue(id);
          SpreadsheetApp.flush();
        }
        if (!store.tasks[id]) {
          var task = scoldStart(id, row);
          task.lastCommandRow = number;
          store.save(task);
        }
        sheet.getRange(number, 7).setValue('Started ' + id);
      } else {
        var status = scoldCommand(book, store, id, action, row[2], number);
        sheet.getRange(number, 7).setValue('OK · ' + status);
      }
    } catch (error) {
      sheet.getRange(number, 7).setValue(scoldSheetText('Error · ' + scoldText(error.message, 300)));
    }
  });
}

function scoldExecuteApproved(book, store, task) {
  var pending = task.pending;
  if (!pending || pending.kind !== 'write') throw new Error('No approved write is available.');
  task.status = 'executing';
  store.save(task);
  SpreadsheetApp.flush();
  try {
    var result = scoldRunConnector(pending.tool, pending.args);
    scoldNote(task, pending.tool + ' result: ' + JSON.stringify(result));
    task.pending = null; task.status = 'ready'; task.lastResult = '';
  } catch (error) {
    task.status = 'needs_review';
    task.lastResult = 'The action may have partially completed. Inspect it before retrying. ' + scoldText(error.message, 300);
  }
  store.save(task);
}

function scoldAdvance(book, store, task) {
  if (task.status === 'awaiting_computer') {
    var computerResult = scoldComputerResult(book, task.computerJob);
    if (!computerResult || computerResult.status === 'queued' || computerResult.status === 'running') return;
    scoldNote(task, 'Cloud computer result: ' + scoldText(computerResult.result, 10000));
    task.computerJob = null; task.status = 'ready'; return store.save(task);
  }
  if (task.status === 'scheduled' && task.nextDue <= Date.now()) {
    scoldBegin(task); store.save(task);
  }
  if (task.status === 'approved') return scoldExecuteApproved(book, store, task);
  if (task.status !== 'ready' || task.nextAttempt > Date.now()) return;
  if (!task.parallel && task.rounds >= SCOLD_MAX_ROUNDS) {
    scoldFinish(book, task, 'failed', 'The task reached the 24-round limit. Start a narrower task or adjust its goal.');
    return store.save(task);
  }
  var decision;
  try {
    if (task.parallel) {
      scoldAdvanceParallel(task);
      task.errors = 0; task.nextAttempt = 0;
      return store.save(task);
    }
    decision = scoldDecide(task);
    task.lastResult = '';
    if (decision.type === 'parallel') {
      scoldStartParallel(task, decision.tasks);
    } else if (decision.type === 'tool') {
      var catalog = scoldConnectorCatalog(), spec = catalog[decision.tool], args = decision.args || {};
      if (!spec || typeof args !== 'object' || Array.isArray(args) || JSON.stringify(args).length > 16000)
        throw new Error('Invalid connector request.');
      var pending = { id: Utilities.getUuid().slice(0, 12), kind: spec.kind, tool: decision.tool, args: args };
      if (decision.tool === 'computer.run') {
        task.computerJob = scoldComputerQueue(book, args.steps, args.workspace || task.id);
        task.status = 'awaiting_computer';
      } else if (spec.kind === 'write') {
        task.pending = pending; task.status = 'awaiting_approval';
      } else {
        try {
          pending.preview = scoldText(JSON.stringify(scoldRunConnector(decision.tool, args)), 12000);
          if (task.readPolicy === 'task') scoldNote(task, decision.tool + ' result: ' + pending.preview);
          else { task.pending = pending; task.status = 'awaiting_share'; }
        } catch (error) {
          scoldNote(task, decision.tool + ' failed: ' + scoldText(error.message, 300));
        }
      }
    } else {
      var result = scoldRequired(decision.result, 'Result', 12000);
      task.rounds++; task.errors = 0;
      scoldFinish(book, task, 'completed', result);
      return store.save(task);
    }
    task.rounds++; task.errors = 0; task.nextAttempt = 0;
    store.save(task);
  } catch (error) {
    task.errors = (task.errors || 0) + 1;
    task.lastResult = 'Planning error · ' + scoldText(error.message, 300);
    if (task.errors >= 3) scoldFinish(book, task, 'failed', task.lastResult);
    else task.nextAttempt = Date.now() + task.errors * 60000;
    store.save(task);
  }
}

// The clock trigger polls the mobile request sheet and advances ready tasks.
function scoldTick() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  var started = Date.now();
  try {
    var book = scoldBook(), store = scoldStore(book);
    if (typeof scoldWatchTick === 'function') scoldWatchTick(book, store);
    Object.keys(store.tasks).forEach(function(id) {
      var task = store.tasks[id];
      if (task.status === 'executing') {
        task.status = 'needs_review';
        task.lastResult = 'An action was interrupted. Inspect the actual result before choosing retry or skip.';
        store.save(task);
      }
    });
    var advanced = 0;
    while (advanced < 12 && Date.now() - started < 180000) {
      scoldRequests(book, store);
      var now = Date.now();
      var ready = Object.keys(store.tasks).map(function(id) { return store.tasks[id]; }).filter(function(task) {
        return task.status === 'approved' || task.status === 'awaiting_computer' ||
          (task.status === 'scheduled' && task.nextDue <= now) ||
          (task.status === 'ready' && !(task.nextAttempt > now));
      }).sort(function(a, b) { return (a.lastAdvanced || 0) - (b.lastAdvanced || 0); });
      if (!ready.length) break;
      ready[0].lastAdvanced = now;
      scoldAdvance(book, store, ready[0]); advanced++;
    }
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
}
