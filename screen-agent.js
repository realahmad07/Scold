// Each round requires a fresh preview and the user's permission to share it.
let activeScreenTask = null;
let lastLocalScreenAction = null;
// Up to three changed samples in a 256 by 160 preview is rendering noise.
const UNCHANGED_PREVIEW = 3.5 / (256 * 160);

function screenTaskCheckpointKey(spaceId = 'personal') {
  return 'fluffy-screen-task:' + String(spaceId || 'personal');
}
function saveScreenTaskCheckpoint(task, state = 'ready') {
  if (!task) return null;
  const checkpoint = {
    version: 1, taskId: task.taskId ||= 'desktop-' + (globalThis.crypto?.randomUUID?.() || Date.now()),
    startedAt: task.startedAt ||= Date.now(), firstActionMs: task.firstActionMs ?? null,
    text: String(task.text || '').slice(0, 8000),
    mode: task.mode || 'ask', fullDesktop: task.fullDesktop === true,
    displayId: String(task.displayId || ''), sourceId: String(task.sourceId || ''),
    progress: (task.progress || []).slice(-40).map(item => String(item).slice(0, 600)),
    pendingDirections: (task.pendingDirections || []).slice(-8).map(item => String(item).slice(0, 600)),
    handoffContext: String(task.handoffContext || '').slice(-6000),
    sessionSteps: Number(task.sessionSteps || 0), waitAttempts: Number(task.waitAttempts || 0), handoffs: Number(task.handoffs || 0), nextApp: String(task.nextApp || '').slice(0,100), currentAction: String(task.currentAction || '').slice(0, 240),
    state, spaceId: String(task.spaceId || activeSpaceId || 'personal'), updatedAt: Date.now()
  };
  try {
    localStorage.setItem(screenTaskCheckpointKey(checkpoint.spaceId), JSON.stringify(checkpoint));
    window.fluffy.agentState?.('save', 'jobs', { id: checkpoint.taskId, kind: 'desktop', prompt: checkpoint.text,
      state: state === 'provider-retry' ? 'paused' : state, currentStep: checkpoint.currentAction,
      spaceId: checkpoint.spaceId, mode: checkpoint.mode, desktop: checkpoint }).catch(() => {});
    return checkpoint;
  } catch { return null; }
}
function clearScreenTaskCheckpoint(spaceId = 'personal') {
  try {
    const key = screenTaskCheckpointKey(spaceId), saved = JSON.parse(localStorage.getItem(key) || 'null');
    if (saved?.taskId) window.fluffy.agentState?.('save', 'jobs', { id: saved.taskId, kind: 'desktop',
      prompt: saved.text, state: 'completed', spaceId, mode: saved.mode }).catch(() => {});
    localStorage.removeItem(key);
  } catch {}
}
function restoreScreenTaskCheckpoint(saved = null) {
  let checkpoint = saved;
  try {
    if (!checkpoint) checkpoint = JSON.parse(localStorage.getItem(screenTaskCheckpointKey(activeSpaceId || 'personal')) || 'null');
  } catch { return; }
  if (!checkpoint || checkpoint.version !== 1 || !checkpoint.text ||
      Date.now() - Number(checkpoint.updatedAt || 0) > 30 * 86400000) {
    if (checkpoint) clearScreenTaskCheckpoint(activeSpaceId || 'personal');
    return;
  }
  if (!saved && $('#agent-thread')?.querySelector('[data-screen-task-checkpoint]')) return;
  const card = document.createElement('div');
  card.className = 'assistant-message screen-task-resume-card';
  card.dataset.screenTaskCheckpoint = 'true';
  const uncertain = checkpoint.state === 'executing' || !!checkpoint.currentAction;
  card.textContent = uncertain
    ? 'A desktop task was interrupted during an action that may have completed. Fluffy will inspect the current display before deciding what to do next: ' + (checkpoint.currentAction || 'last action batch') + '.'
    : 'A saved desktop task is ready to continue: ' + checkpoint.text.slice(0, 190);
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'primary-button';
  button.textContent = 'Inspect and resume';
  button.onclick = async () => {
    if (activeScreenTask) return;
    button.disabled = true;
    const task = {
      taskId: checkpoint.taskId, startedAt: checkpoint.startedAt, firstActionMs: checkpoint.firstActionMs ?? null, text: checkpoint.text, body: $('#agent-thread'), answer: card, mode: checkpoint.mode || 'ask',
      fullDesktop: checkpoint.fullDesktop === true, displayId: checkpoint.displayId || null,
      sourceId: checkpoint.sourceId || null, progress: (checkpoint.progress || []).slice(-40),
      pendingDirections: (checkpoint.pendingDirections || []).slice(-8),
      captureId: null, stopped: false, paused: false, busy: false, sessionSteps: 0, waitAttempts: checkpoint.waitAttempts || 0,
      spaceId: checkpoint.spaceId || activeSpaceId || 'personal', handoffs: checkpoint.handoffs || 0, nextApp: checkpoint.nextApp || '', handoffContext: checkpoint.handoffContext || ''
    };
    if (uncertain) task.progress.push('RECOVERY: The app stopped during an action batch. Inspect the current display and determine what actually happened. Do not repeat an irreversible action unless the user confirms it is still needed.');
    activeScreenTask = task;
    if (checkpoint.state === 'handoff' && checkpoint.nextApp) {
      task.paused = true;
      await startDesktopRoute(task.text, card, task.mode, 'Continue in the next window.', { targetApp: checkpoint.nextApp, resumeTask: task });
    } else await previewScreenRound(task);
  };
  card.append(button);
  $('#agent-thread')?.append(card);
  $('#welcome-panel')?.classList.add('hidden');
}

function isTransientProviderError(error) {
  return /temporarily at capacity|currently experiencing high demand|temporarily unavailable|overloaded|\b503\b|\b429\b|resource exhausted|rate or quota limit/i
    .test(String(error?.message || error || ''));
}

function invalidateScreenRound(task) {
  if (task) task.roundSequence = (Number(task.roundSequence) || 0) + 1;
}

function isCurrentScreenRound(task, roundSequence) {
  return activeScreenTask === task && task.roundSequence === roundSequence;
}

function pauseForProviderRetry(task, error) {
  if (!task || activeScreenTask !== task) return;
  invalidateScreenRound(task);
  task.paused = true;
  task.shareSession = false;
  task.busy = false;
  if (task.captureId) window.fluffy.discardDesktopPreview(task.captureId);
  task.captureId = null;
  saveScreenTaskCheckpoint(task, 'provider-retry');
  const answer = task.answer;
  answer.replaceChildren();
  const note = document.createElement('p');
  note.textContent = String(error?.message || 'The AI provider is temporarily unavailable.') +
    ' Your desktop task is saved. Analysis failed before any new desktop actions were executed. Retry will capture a fresh preview and ask for screen-sharing approval again.';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.className = 'primary-button';
  retry.textContent = 'Retry with a fresh preview';
  retry.onclick = async () => {
    retry.disabled = true;
    task.paused = false;
    task.sessionSteps = 0;
    saveScreenTaskCheckpoint(task, 'ready');
    await previewScreenRound(task);
  };
  const takeover = document.createElement('button');
  takeover.type = 'button';
  takeover.className = 'secondary-button';
  takeover.textContent = 'Take control instead';
  takeover.onclick = () => pauseForManualControl(task, 'You chose to take control.', true);
  const stop = document.createElement('button');
  stop.type = 'button';
  stop.className = 'secondary-button';
  stop.textContent = 'Stop task';
  stop.onclick = () => {
    task.stopped = true;
    finishScreenTask(task, 'Task stopped. Your previous desktop progress was kept in the conversation.');
  };
  answer.append(note, retry, takeover, stop);
  setAgentMood('paused', 'Waiting to retry');
  persistAgentThread();
}

function parseLocalScreenCommand(text, previous) {
  // Reserve the local grammar for explicit shortcuts. Ordinary requests need
  // the model to interpret the whole goal and current screen context.
  const command = String(text || '').trim().match(/^\/desktop\s+([\s\S]+)$/i);
  return command ? DesktopActions.parseCommand(command[1], previous) : null;
}

function stopScreenTaskOnNavigation(message = 'Task stopped when you left the agent.') {
  if (!activeScreenTask) return;
  const task = activeScreenTask;
  task.stopped = true;
  cancelScreenExecution(task);
  if (task.waitId) window.fluffy.cancelDesktopWait?.(task.waitId);
  if (task.captureId) window.fluffy.cancelDesktopAnalysis?.(task.captureId);
  if (!task.busy) finishScreenTask(task, message);
}

function cancelScreenExecution(task) {
  if (task?.executionId) window.fluffy.cancelDesktopExecution?.(task.executionId);
}

// Execute a short plan in one helper process. Native progress events preserve
// per-action checkpoints and let stop/redirect cancel before the next action.
async function executeInterruptibleScreenActions(task, payload, actions) {
  let completed = 0;
  if (!actions.length || task.stopped || task.pendingDirections.length) return completed;
  const executionId = globalThis.crypto?.randomUUID?.() || String(Date.now()) + Math.random();
  task.firstActionMs ??= Date.now() - task.startedAt;
  task.executionId = executionId;
  task.currentAction = describeScreenAction(actions[0]);
  saveScreenTaskCheckpoint(task, 'executing');
  const recordCompleted = count => {
    const target = Math.min(actions.length, Math.max(completed, Number(count) || 0));
    while (completed < target) {
      task.progress.push('Completed: ' + describeScreenAction(actions[completed]));
      completed++;
      task.sessionSteps++;
    }
    task.currentAction = completed < actions.length ? describeScreenAction(actions[completed]) : '';
    saveScreenTaskCheckpoint(task, completed < actions.length ? 'executing' : 'ready');
  };
  const unsubscribe = window.fluffy.onDesktopActionProgress?.(event => {
    if (event?.executionId === executionId) recordCompleted(event.completed);
  });
  try {
    await window.fluffy.executeDesktopActions({ ...payload, taskId: task.taskId, taskMode: task.mode, goal: task.text, executionId, reportActionProgress: true, actions });
    // Keep compatibility with a helper that completed successfully but did not
    // deliver progress events (for example, an older packaged native helper).
    recordCompleted(actions.length);
  } finally {
    unsubscribe?.();
    task.executionId = '';
  }
  return completed;
}

function readScreenPlan(raw, capture, backgroundControl = false) {
  const cleaned = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const plan = JSON.parse(cleaned);
  if (!['continue', 'done', 'needs_user', 'handoff', 'wait'].includes(plan.status) || !Array.isArray(plan.actions)) {
    throw new Error('The model did not return a usable next step. Try again.');
  }
  if (!DesktopActions.batchAllowed(plan.actions)) throw new Error('The model proposed too many steps. Try again.');
  if (plan.status === 'handoff' && (typeof plan.nextApp !== 'string' || !plan.nextApp.trim() || plan.nextApp.length > 100)) throw new Error('The next window was not identified.');
  if (plan.actions.length && plan.status === 'continue') {
    plan.actions = plan.actions.map(action => {
      if (!['click', 'double_click', 'right_click'].includes(action.type) || !Number.isInteger(action.elementId)) return action;
      const element = (capture.elements || []).find(item => item.id === action.elementId);
      if (!element) throw new Error('The selected accessibility target is no longer available.');
      if (action.type === 'click') return { type: 'uia_click', elementId: element.id, expectedName: element.name,
        x: Math.floor(element.x + element.width / 2), y: Math.floor(element.y + element.height / 2) };
      return { type: action.type, x: Math.floor(element.x + element.width / 2), y: Math.floor(element.y + element.height / 2) };
    });
    plan.actions = plan.actions.map(action => {
      if (action.type !== 'uia_type' && action.type !== 'uia_click') return action;
      const element = (capture.elements || []).find(item => item.id === action.elementId);
      if (!element || (action.expectedName && action.expectedName !== element.name))
        throw new Error('The selected accessibility field is no longer available.');
      if (!backgroundControl) {
        if (action.type === 'uia_type') throw new Error('Background control is off. Ask Scold to click the field and type into it in the selected app.');
        return { type: 'click', x: Math.floor(element.x + element.width / 2), y: Math.floor(element.y + element.height / 2) };
      }
      return { ...action, expectedName: element.name,
        x: Math.floor(element.x + element.width / 2), y: Math.floor(element.y + element.height / 2) };
    });
    plan.actions = DesktopActions.validateActions(plan.actions, capture.width, capture.height, 6);
  } else if (plan.status !== 'continue' && plan.actions.length) {
    throw new Error('The model returned an inconsistent action plan. Try again.');
  }
  return plan;
}

function describeScreenAction(action) {
  return DesktopActions.describe(action);
}

function requiresHumanReview(plan, capture = null, mode = 'ask') {
  const summary = String(plan?.summary || '').toLowerCase();
  const highImpact = /\b(send|submit|purchase|buy|pay|payment|transfer|delete|remove|publish|post|book|booking|checkout|install|uninstall|share|grant access|change password|security setting|permission change)\b|\bconfirm\s+(?:the\s+)?(?:purchase|payment|booking|submission|transfer|order)\b/i;
  const credentialHandling = /\b(password|passcode|one.?time code|otp|recovery code|private key|secret key|cvv|card number|bank login)\b/i;
  const desktopReviews = globalThis.DesktopSafety?.inspectDesktopActions?.(plan?.actions || [], capture?.elements || []) || [];
  return credentialHandling.test(summary) || desktopReviews.some(item => item.kind === 'blocked') ||
    (mode !== 'act' && highImpact.test(summary) && !desktopReviews.some(item => item.kind === 'confirm'));
}

function addScreenSteeringControls(answer, task) {
  const form = document.createElement('form');
  form.className = 'screen-steering-controls';
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = 600;
  input.placeholder = 'Redirect Fluffy while it works…';
  input.setAttribute('aria-label', 'Give Fluffy another direction');
  const button = document.createElement('button');
  button.type = 'submit';
  button.textContent = 'Send direction';
  form.append(input, button);
  form.onsubmit = event => {
    event.preventDefault();
    const direction = input.value.trim();
    if (!direction) return;
    task.pendingDirections.push(direction);
    task.pendingDirections = task.pendingDirections.slice(-8);
    cancelScreenExecution(task);
    if (task.waitId) window.fluffy.cancelDesktopWait?.(task.waitId);
    if (task.busy && task.captureId) window.fluffy.cancelDesktopAnalysis?.(task.captureId);
    saveScreenTaskCheckpoint(task, 'ready');
    const note = document.createElement('p');
    note.className = 'screen-direction-note';
    note.textContent = 'Direction queued: ' + direction;
    form.before(note);
    input.value = '';
    input.focus();
  };
  answer.append(form);
  if (task.shareSession) {
    const revoke = document.createElement('button');
    revoke.type = 'button'; revoke.className = 'secondary-button';
    revoke.textContent = 'Require review for each preview';
    revoke.onclick = () => {
      task.shareSession = false;
      revoke.disabled = true;
      revoke.textContent = 'Future previews require review';
    };
    answer.append(revoke);
  }
}

function pauseForManualControl(task, reason = '', hideAgent = false) {
  if (!task || activeScreenTask !== task) return;
  invalidateScreenRound(task);
  task.paused = true;
  task.shareSession = false;
  cancelScreenExecution(task);
  if (task.waitId) window.fluffy.cancelDesktopWait?.(task.waitId);
  task.busy = false;
  saveScreenTaskCheckpoint(task, 'paused');
  if (task.mcpTaskId) void window.fluffy.updateMcpTask({ taskId: task.mcpTaskId, status: 'waiting_for_approval',
    result: String(reason || 'Desktop task paused for manual control.').slice(0, 8000) }).catch(() => {});
  if (task.captureId) {
    window.fluffy.cancelDesktopAnalysis?.(task.captureId);
    window.fluffy.discardDesktopPreview(task.captureId);
  }
  task.captureId = null;
  const answer = task.answer;
  answer.replaceChildren();
  const note = document.createElement('p');
  note.textContent = (reason ? String(reason) + ' ' : '') + 'Fluffy has paused at a safe checkpoint. You have control of the computer now. Make your changes, then return to this chat and resume.';
  const resume = document.createElement('button');
  resume.type = 'button';
  resume.className = 'primary-button';
  resume.textContent = 'Return control to Fluffy';
  resume.onclick = async () => {
    resume.disabled = true;
    task.paused = false;
    task.stopped = false;
    task.sessionSteps = 0;
    task.waitAttempts = 0;
    if (task.currentAction) {
      task.progress.push('The previous action batch may have partially completed. Inspect the current display before deciding whether to repeat anything.');
      task.currentAction = '';
    } else {
      task.progress.push('The user took manual control. Reinspect the current display before continuing.');
    }
    saveScreenTaskCheckpoint(task, 'ready');
    await previewScreenRound(task);
  };
  answer.append(note, resume);
  setAgentMood('paused', 'You have control');
  persistAgentThread();
  if (hideAgent) window.fluffy.hideAgentForTakeover();
}

function showScreenGuide(answer, capture, actions) {
  const clicks = actions.map((action, index) => ({ action, index })).filter(item => ['click', 'double_click', 'right_click', 'drag'].includes(item.action.type) && Number.isFinite(item.action.x) && Number.isFinite(item.action.y));
  if (!clicks.length || !capture.width || !capture.height) return;
  const guide = document.createElement('div');
  guide.className = 'screen-guide';
  const image = document.createElement('img');
  image.src = capture.image;
  image.alt = `Selected window with proposed click locations for ${capture.name}`;
  guide.append(image);
  for (const { action, index } of clicks) {
    const marker = document.createElement('span');
    marker.className = 'screen-guide-marker';
    marker.textContent = String(index + 1);
    marker.title = describeScreenAction(action);
    marker.style.left = `${Math.max(0, Math.min(100, action.x / capture.width * 100))}%`;
    marker.style.top = `${Math.max(0, Math.min(100, action.y / capture.height * 100))}%`;
    guide.append(marker);
    if (action.type === 'drag') {
      const end = document.createElement('span');
      end.className = 'screen-guide-marker'; end.textContent = String(index + 1) + '→';
      end.style.left = Math.max(0, Math.min(100, action.toX / capture.width * 100)) + '%';
      end.style.top = Math.max(0, Math.min(100, action.toY / capture.height * 100)) + '%';
      guide.append(end);
    }
  }
  answer.append(guide);
}

function finishScreenTask(task, message, mood = 'idle') {
  invalidateScreenRound(task);
  if (task.waitId) window.fluffy.cancelDesktopWait?.(task.waitId);
  if (task.captureId) window.fluffy.discardDesktopPreview(task.captureId);
  task.captureId = null;
  if (activeScreenTask === task) activeScreenTask = null;
  task.answer.textContent = message;
  const status = task.stopped ? 'paused' : task.mode === 'plan' ? 'planned' : mood === 'happy' ? 'completed' : 'failed';
  if (task.mcpTaskId) void window.fluffy.updateMcpTask({ taskId: task.mcpTaskId, status,
    result: String(message || status).slice(0, 8000) }).catch(() => {});
  if (task.taskId) window.fluffy.agentState?.('save', 'taskMetrics', { id: task.taskId, kind: 'desktop', status,
    elapsedMs: Date.now() - (task.startedAt || Date.now()), firstActionMs: task.firstActionMs, retries: (task.frameRetries || 0) + (task.recoveryAttempts || 0) }).catch(() => {});
  if (task.stopped || mood === 'sad') saveScreenTaskCheckpoint(task, task.stopped ? 'paused' : 'failed');
  else clearScreenTaskCheckpoint(task.spaceId || activeSpaceId || 'personal');
  if (task.progress.length) {
    const list = document.createElement('ol');
    list.className = 'screen-action-list';
    for (const step of task.progress) {
      const item = document.createElement('li');
      item.textContent = step;
      list.append(item);
    }
    task.answer.append(list);
  }
  if (task.timings?.rounds) {
    const details = document.createElement('details');
    const heading = document.createElement('summary');
    heading.textContent = 'Task timing';
    const metrics = document.createElement('p');
    const t = task.timings;
    metrics.textContent = `${t.rounds} preview(s) / capture ${(t.captureMs / 1000).toFixed(1)}s / analysis ${(t.analysisMs / 1000).toFixed(1)}s / actions ${(t.actionMs / 1000).toFixed(1)}s. Excludes time waiting for your review.`;
    details.append(heading, metrics);
    task.answer.append(details);
  }
  setAgentMood(mood, mood === 'sad' ? 'I got stuck, let’s fix it' : 'Ready when you need me');
  if (typeof voiceConversationActive === 'function' && voiceConversationActive()) speakAgentReply(message, true);
  persistAgentThread();
}

async function resumeScreenOnTarget(task, selection) {
  if (!task || !selection || (activeScreenTask && activeScreenTask !== task)) return;
  const fullDesktop = selection.startsWith('screen:');
  Object.assign(task, { fullDesktop, displayId: fullDesktop ? selection.slice(7) : null,
    sourceId: fullDesktop ? null : selection, backgroundControl: !fullDesktop && $('#background-window-control')?.checked !== false,
    strictBackground: !fullDesktop && $('#background-window-control')?.checked !== false && $('#strict-background-control')?.checked !== false,
    paused: false, stopped: false, shareSession: false, lastSignature: null, lastImage: null, unchanged: false,
    currentAction: '', nextApp: '', sessionSteps: 0, captureId: null });
  activeScreenTask = task;
  saveScreenTaskCheckpoint(task, 'ready');
  await previewScreenRound(task);
}
async function handoffScreenTask(task, nextApp, summary, context = '') {
  if ((task.handoffs || 0) >= 8) return pauseForManualControl(task, 'The task reached its window handoff limit. Review progress before continuing.', false);
  invalidateScreenRound(task);
  task.handoffs = (task.handoffs || 0) + 1;
  task.nextApp = String(nextApp || '').slice(0,100);
  if (typeof context === 'string' && context.trim()) task.handoffContext = [task.handoffContext, context.slice(0,4000)].filter(Boolean).join('\n').slice(-6000);
  task.progress.push('Window handoff to ' + task.nextApp + ': ' + String(summary || '').slice(0,400));
  task.paused = true; task.shareSession = false;
  saveScreenTaskCheckpoint(task, 'handoff');
  await startDesktopRoute(task.text, task.answer, task.mode, summary,
    { targetApp: task.nextApp, resumeTask: task, mcpTaskId: task.mcpTaskId || '' });
}
async function analyzeScreenTask(text, body, answer, mode, observations = [], handoffContext = '', mcpTaskId = '') {
  if (activeScreenTask) {
    answer.textContent = 'A window task is already in progress. Finish or stop it first.';
    return;
  }
  const selection = $('#screen-window-select')?.value || '';
  if (!selection) {
    answer.textContent = 'Choose a display or app window in the screen-control panel, then send the task again.';
    return;
  }
  const fullDesktop = selection.startsWith('screen:');
  const task = {
    text, body, answer, mode, fullDesktop, handoffContext, mcpTaskId: String(mcpTaskId || '').slice(0, 100),
    backgroundControl: !fullDesktop && $('#background-window-control')?.checked !== false,
    strictBackground: !fullDesktop && $('#background-window-control')?.checked !== false && $('#strict-background-control')?.checked !== false,
    displayId: fullDesktop ? selection.slice('screen:'.length) : null,
    sourceId: fullDesktop ? null : selection,
    progress: (Array.isArray(observations) ? observations : []).slice(-20).map(x => 'Prior tool result: ' + String(x).slice(0,550)), captureId: null, stopped: false, pendingDirections: [],
    sessionSteps: 0, currentAction: '', spaceId: activeSpaceId || 'personal'
  };
  saveScreenTaskCheckpoint(task, 'ready');
  activeScreenTask = task;
  if (task.mcpTaskId) void window.fluffy.updateMcpTask({ taskId: task.mcpTaskId, status: 'observing',
    result: 'Capturing the selected app or display locally. Scold will ask before sharing a preview.' }).catch(() => {});
  await previewScreenRound(task);
}

async function previewScreenRound(task) {
  if (!task || task.paused || activeScreenTask !== task) return;
  if (task.stopped) return finishScreenTask(task, 'Task stopped.');
  if (task.sessionSteps >= 32) return pauseForManualControl(task, 'This task reached a 32-step execution checkpoint. Your progress is saved; continue from a fresh display preview when ready.');
  const roundSequence = task.roundSequence = (Number(task.roundSequence) || 0) + 1;
  saveScreenTaskCheckpoint(task, 'capturing');
  try {
    setAgentMood('analyzing', task.fullDesktop ? 'Capturing the full screen…' : 'Capturing the selected app window…');
    const capture = task.fullDesktop
      ? await window.fluffy.captureDesktopScreen(task.displayId)
      : await window.fluffy.captureDesktopWindow(task.sourceId);
    if (!isCurrentScreenRound(task, roundSequence)) {
      window.fluffy.discardDesktopPreview(capture.captureId);
      if (task.captureId === capture.captureId) task.captureId = null;
      return;
    }
    task.timings ||= { rounds: 0, captureMs: 0, analysisMs: 0, actionMs: 0 };
    task.timings.rounds++;
    task.timings.captureMs += Number(capture.timings?.captureMs) || 0;
    task.captureId = capture.captureId;
    const signature = await globalThis.ScoldFrames?.previewSignature(capture.image);
    if (!isCurrentScreenRound(task, roundSequence)) {
      window.fluffy.discardDesktopPreview(capture.captureId);
      if (task.captureId === capture.captureId) task.captureId = null;
      return;
    }
    const difference = globalThis.ScoldFrames?.frameDifference(task.lastSignature, signature);
    task.unchanged = difference != null ? difference < UNCHANGED_PREVIEW : !!task.lastImage && task.lastImage === capture.image;
    if (task.expected) {
      const outcome = globalThis.ScoldDecisionGuard?.checkExpectation(task.expected.text, task.expected.before, capture.elements);
      if (outcome === 'met') task.progress.push('Confirmed: "' + task.expected.text + '" is now visible.');
      else if (outcome === 'missing' && !task.unchanged) task.progress.push('Expected "' + task.expected.text + '" but it is not among the current labels. Check the image before the next step.');
      task.expected = null;
    }
    if (task.unchanged) task.progress.push('The previous action produced no visible screen change. Choose a different approach and inspect the current image.');
    else { task.lastImage = null; task.recoveryAttempts = 0; task.frameRetries = 0; }
    if (task.stopped) return finishScreenTask(task, 'Task stopped.');
    if (task.progress.length) window.fluffy.showAgentWindow();
    const answer = task.answer;
    answer.replaceChildren();
    if (task.progress.length) {
      const progress = document.createElement('ol');
      progress.className = 'screen-action-list';
      for (const step of task.progress) {
        const item = document.createElement('li');
        item.textContent = step;
        progress.append(item);
      }
      answer.append(progress);
    }
    const notice = document.createElement('p');
    const localActions = parseLocalScreenCommand(task.text, lastLocalScreenAction?.sourceId === task.sourceId ? lastLocalScreenAction.actions : null);
    const targetLabel = task.fullDesktop ? 'the full screen on the selected display' : 'the selected app window';
    notice.textContent = localActions
      ? `Local command for “${capture.name}”. This preview stays on your PC.`
      : `Review ${targetLabel} “${capture.name}”. Sharing sends this image to ${capture.provider} for the next step.`;
    const image = document.createElement('img');
    image.className = 'screen-preview-image';
    image.src = capture.image;
    image.alt = `Preview of ${capture.name}`;
    const controls = document.createElement('div');
    controls.className = 'screen-preview-controls';
    const share = document.createElement('button');
    share.className = 'primary-button';
    share.textContent = localActions ? (task.mode === 'plan' ? 'Show local plan' : 'Run local command') : 'Share preview and continue';
    const stop = document.createElement('button');
    stop.className = 'secondary-button';
    stop.textContent = 'Stop task';
    const takeover = document.createElement('button');
    takeover.className = 'secondary-button';
    takeover.type = 'button';
    takeover.textContent = 'Take control';
    takeover.onclick = () => pauseForManualControl(task, '', true);
    controls.append(share, stop, takeover);
    let sessionConsent = null;
    if (!localActions && !task.shareSession) {
      const label = document.createElement('label');
      sessionConsent = document.createElement('input');
      sessionConsent.type = 'checkbox';
      label.append(sessionConsent, document.createTextNode(' Share fresh previews of this same target for this task'));
      controls.append(label);
    }
    if (!localActions && task.shareSession) notice.textContent =
      'Sharing fresh previews of ' + capture.name + ' for this task with ' + capture.provider + '.';
    if (task.mode === 'act') {
      task.shareSession = true;
      notice.textContent = 'Working in ' + capture.name + '. Stop or redirect the task at any time.';
      answer.append(notice);
    } else answer.append(notice, image, controls);
    if (task.mcpTaskId && !localActions) void window.fluffy.updateMcpTask({ taskId: task.mcpTaskId,
      status: 'waiting_for_approval', result: 'Preview ready; Scold is waiting for permission to share it with the configured provider.' }).catch(() => {});
    if (capture.elements?.length && !localActions && task.mode !== 'act') {
      const labels = document.createElement('details');
      const heading = document.createElement('summary'); heading.textContent = 'Accessibility labels included with preview';
      const content = document.createElement('pre'); content.textContent = capture.elements.map(item => `${item.id}: ${item.role} · ${item.name}`).join('\n');
      labels.append(heading, content); answer.append(labels);
    }
    addScreenSteeringControls(answer, task);
    stop.onclick = () => {
      task.stopped = true;
      finishScreenTask(task, 'Task stopped. The current preview was discarded.');
    };
    share.onclick = async () => {
      if (!isCurrentScreenRound(task, roundSequence)) return;
      if (task.mcpTaskId) void window.fluffy.updateMcpTask({ taskId: task.mcpTaskId,
        status: 'planning', result: 'The selected preview was approved. Scold is analyzing the current app state.' }).catch(() => {});
      if (localActions) {
        if (task.mode === 'plan') return finishScreenTask(task, `Planned ${localActions.map(describeScreenAction).join(', ')}. No action was run.`);
        share.disabled = true;
        stop.disabled = true;
        task.busy = true;
        try {
          task.captureId = null;
          const completed = await executeInterruptibleScreenActions(task, {
            captureId: capture.captureId, fullDesktop: task.fullDesktop, backgroundControl: task.backgroundControl, displayId: task.displayId, strictBackground: task.strictBackground,
            sourceId: capture.sourceId, width: capture.width, height: capture.height
          }, localActions);
          if (!isCurrentScreenRound(task, roundSequence)) return;
          window.fluffy.discardDesktopPreview(capture.captureId);
          if (task.stopped) return finishScreenTask(task, 'Task stopped. Completed actions were recorded.');
          if (task.pendingDirections.length) {
            task.text = task.pendingDirections.splice(0).join('\n');
            task.busy = false;
            return previewScreenRound(task);
          }
          if (completed !== localActions.length) return finishScreenTask(task, 'Task stopped before all actions ran.');
          lastLocalScreenAction = { sourceId: task.sourceId, actions: localActions };
          finishScreenTask(task, 'Local command completed.', 'happy');
        } catch (error) {
          if (!isCurrentScreenRound(task, roundSequence)) return;
          finishScreenTask(task, error.message || 'The local command could not run.', 'sad');
        } finally { task.busy = false; }
        return;
      }
      share.disabled = true;
      if (sessionConsent?.checked) task.shareSession = true;
      task.busy = true;
      share.textContent = 'Analyzing…';
      stop.onclick = () => { task.stopped = true; window.fluffy.cancelDesktopAnalysis?.(capture.captureId); stop.disabled = true; stop.textContent = 'Stopping…'; };
      setAgentMood('analyzing', 'Looking at the selected app…');
      if (task.shareSession) addScreenSteeringControls(answer, task);
      try {
        const directions = task.pendingDirections.slice(0, 8);
        const result = await window.fluffy.analyzeDesktopWindow({
          captureId: capture.captureId, taskId: task.taskId, taskMode: task.mode, prompt: task.text, progress: task.progress, handoffContext: task.handoffContext || '',
          directions, backgroundControl: task.backgroundControl, strictBackground: task.strictBackground,
          recovery: !!task.unchanged || !!task.recoveryAttempts || directions.length > 0,
          workspaceContext: typeof getActiveSpaceContext === 'function' ? getActiveSpaceContext() : ''
        });
        if (!isCurrentScreenRound(task, roundSequence)) {
          window.fluffy.discardDesktopPreview(capture.captureId);
          if (task.captureId === capture.captureId) task.captureId = null;
          return;
        }
        task.timings.analysisMs += Number(result.timings?.analysisMs) || 0;
        if (directions.length) task.text += '\nUser direction: ' + directions.join('\n');
        task.pendingDirections.splice(0, directions.length);
        task.captureId = null;
        task.busy = false;
        if (task.stopped) return finishScreenTask(task, 'Task stopped before running further steps.');
        if (task.pendingDirections.length) {
          task.progress.push('The previous plan was discarded because the user redirected the task.');
          task.busy = false;
          return previewScreenRound(task);
        }
        const plan = readScreenPlan(result.output, capture, task.backgroundControl);
        const actionSignature = JSON.stringify(plan.actions);
        if (task.unchanged && plan.actions.length && actionSignature === task.lastActionSignature) {
          if ((task.recoveryAttempts || 0) >= 2) return pauseForManualControl(task, 'The screen did not change after repeated attempts. Review the current app before continuing.', false);
          task.recoveryAttempts = (task.recoveryAttempts || 0) + 1;
          task.progress.push('Skipped a repeated action on an unchanged screen. Replan with a different visible target.');
          return previewScreenRound(task);
        }
        // Going in circles on a changing screen, such as opening and closing the same dialog.
        if (plan.actions.length && globalThis.ScoldFrames && globalThis.ScoldDecisionGuard?.isLoop(task.steps, signature, actionSignature,
          ScoldFrames.frameDifference, UNCHANGED_PREVIEW * 8)) {
          if ((task.loopWarnings || 0) >= 2) return pauseForManualControl(task, 'Scold kept returning to the same screen. Review the current app before continuing.', false);
          task.loopWarnings = (task.loopWarnings || 0) + 1;
          task.progress.push('Skipped an action already tried twice on this same screen. Use a different approach.');
          return previewScreenRound(task);
        }
        answer.replaceChildren();
        const summary = document.createElement('p');
        summary.textContent = String(plan.summary || 'Here is the next step.');
        answer.append(summary);
        if (plan.status === 'handoff') return handoffScreenTask(task, plan.nextApp, summary.textContent, plan.handoffContext);
        if (plan.status === 'done') return finishScreenTask(task, summary.textContent, 'happy');
        if (plan.status === 'wait') {
          if (task.mode === 'plan') return finishScreenTask(task, summary.textContent + ' The app is still processing.');
          const delay = globalThis.ScoldDesktopWait.desktopWaitDelay(task.waitAttempts || 0);
          if (!delay) return pauseForManualControl(task, 'The app is still loading after several checks. Inspect it before resuming.', false);
          task.waitAttempts = (task.waitAttempts || 0) + 1;
          task.progress.push('Waiting for a fresh view: ' + summary.textContent.slice(0,300));
          task.busy = true;
          saveScreenTaskCheckpoint(task, 'ready');
          addScreenSteeringControls(answer, task);
          const stopWait = document.createElement('button');
          stopWait.type = 'button'; stopWait.textContent = 'Stop task';
          stopWait.onclick = () => {
            task.stopped = true;
            if (task.waitId) window.fluffy.cancelDesktopWait?.(task.waitId);
            stopWait.disabled = true;
            stopWait.textContent = 'Stopping…';
          };
          answer.append(stopWait);
          const waitId = globalThis.crypto?.randomUUID?.() || String(Date.now()) + Math.random();
          task.waitId = waitId;
          let waitStatus;
          if (typeof window.fluffy.waitForDesktopChange === 'function') {
            const result = await window.fluffy.waitForDesktopChange({ captureId: capture.captureId, waitId, timeoutMs: delay });
            waitStatus = result?.status;
          } else {
            waitStatus = await globalThis.ScoldDesktopWait.waitForDesktopRefresh(task, delay) ? 'timeout' : 'cancelled';
          }
          if (!isCurrentScreenRound(task, roundSequence)) return;
          if (task.waitId === waitId) task.waitId = '';
          if (task.stopped) return finishScreenTask(task, 'Task stopped. Previous progress was kept.');
          if (waitStatus === 'unavailable') return pauseForManualControl(task,
            'The selected app or display is no longer available. Choose it again before continuing.', false);
          if (waitStatus === 'cancelled' && task.pendingDirections.length) task.waitAttempts = 0;
          task.busy = false;
          return previewScreenRound(task);
        }
        if (plan.status === 'needs_user' || requiresHumanReview(plan, capture, task.mode)) {
          task.progress.push('Human action required: ' + summary.textContent);
          return pauseForManualControl(task, 'Fluffy stopped before a potentially sensitive action. Review and complete the action yourself if appropriate. ' + summary.textContent);
        }
        if (!plan.actions.length) return finishScreenTask(task, summary.textContent, 'sad');
        const list = document.createElement('ol');
        list.className = 'screen-action-list';
        for (const action of plan.actions) {
          const item = document.createElement('li');
          item.textContent = describeScreenAction(action);
          if (action.type === 'type') {
            const text = document.createElement('pre'); text.className = 'screen-typed-text';
            text.textContent = action.text; item.append(text);
          }
          list.append(item);
        }
        answer.append(list);
        showScreenGuide(answer, capture, plan.actions);
        if (task.mode === 'plan') {
          const note = document.createElement('p');
          note.textContent = 'Plan only was selected. No actions were run.';
          answer.append(note);
          if (task.mcpTaskId) void window.fluffy.updateMcpTask({ taskId: task.mcpTaskId, status: 'planned',
            result: summary.textContent.slice(0, 8000) }).catch(() => {});
          clearScreenTaskCheckpoint(task.spaceId || activeSpaceId || 'personal');
          activeScreenTask = null;
          setAgentMood('happy', 'Guide ready');
          persistAgentThread();
          return;
        }
        const takeoverAfterPlan = document.createElement('button');
        takeoverAfterPlan.type = 'button';
        takeoverAfterPlan.className = 'secondary-button';
        takeoverAfterPlan.textContent = 'Take control';
        takeoverAfterPlan.onclick = () => pauseForManualControl(task, '', true);
        answer.append(takeoverAfterPlan);
        addScreenSteeringControls(answer, task);
        const run = async () => {
          if (!isCurrentScreenRound(task, roundSequence) || task.paused) return;
          if (task.pendingDirections.length) {
            task.progress.push('The previous plan was discarded because the user redirected the task.');
            return previewScreenRound(task);
          }
          if (task.stopped) return finishScreenTask(task, 'Task stopped.');
          task.busy = true;
          answer.textContent = 'Running the proposed steps…';
          task.lastImage = capture.image;
          task.lastSignature = signature;
          task.lastActionSignature = actionSignature;
          task.steps = [...(task.steps || []), { signature, action: actionSignature }].slice(-12);
          task.expected = typeof plan.expect === 'string' && plan.expect.trim() ? { text: plan.expect.trim().slice(0, 80), before: capture.elements } : null;
          const stopRunning = document.createElement('button');
          stopRunning.type = 'button'; stopRunning.textContent = 'Stop after this step';
          stopRunning.onclick = () => { task.stopped = true; cancelScreenExecution(task); stopRunning.disabled = true; stopRunning.textContent = 'Stopping…'; };
          answer.append(stopRunning);
          addScreenSteeringControls(answer, task);
          setAgentMood('working', task.fullDesktop ? 'Working across the full screen…' : 'Working in the selected app…');
          const actionStarted = performance.now();
          try {
            const completed = await executeInterruptibleScreenActions(task, {
              captureId: capture.captureId, fullDesktop: task.fullDesktop, backgroundControl: task.backgroundControl, strictBackground: task.strictBackground, displayId: task.displayId,
              sourceId: result.sourceId, width: result.width, height: result.height
            }, plan.actions);
            if (!isCurrentScreenRound(task, roundSequence)) return;
            if (completed > 0) task.waitAttempts = 0;
            if (task.stopped) return finishScreenTask(task, 'Task stopped. Completed actions were recorded.');
            if (completed < plan.actions.length || task.pendingDirections.length) {
              task.progress.push('Remaining actions were discarded after a new direction.');
              task.busy = false;
              return previewScreenRound(task);
            }
          } catch (error) {
            if (!isCurrentScreenRound(task, roundSequence)) return;
            task.busy = false;
            if (task.paused) return;
            if (/You took control:/.test(error.message || ''))
              return pauseForManualControl(task, 'You used the mouse or keyboard, so the task paused.', false);
            if (/sensitive action was cancelled/i.test(error.message || '')) {
              task.currentAction = '';
              return pauseForManualControl(task, 'You declined that action, so nothing was sent. Resume to continue another way.', false);
            }
            if (task.stopped && task.currentAction) {
              return pauseForManualControl(task, 'The interrupted input may have partially completed. Check the current screen before resuming.', false);
            }
            if (task.stopped) return finishScreenTask(task, 'Task stopped.');
            if (task.pendingDirections.length) {
              task.progress.push('Input was interrupted by a new direction and may have partially completed. Inspect the fresh screen before continuing.');
              task.currentAction = '';
              saveScreenTaskCheckpoint(task, 'ready');
              return previewScreenRound(task);
            }
            if ((task.recoveryAttempts || 0) >= 2) throw error;
            task.recoveryAttempts = (task.recoveryAttempts || 0) + 1;
            task.progress.push('Action failed and may have partially completed: ' + String(error.message || error).slice(0, 300) + '. Inspect the fresh screen before choosing another action.');
            task.currentAction = '';
            saveScreenTaskCheckpoint(task, 'ready');
            return previewScreenRound(task);
          } finally {
            task.timings.actionMs += Math.round(performance.now() - actionStarted);
          }
          if (result.direct) {
            task.busy = false;
            return finishScreenTask(task, result.direct, 'happy');
          }
          task.progress.push(summary.textContent);
          if (typeof voiceProgress === 'function') voiceProgress(summary.textContent);
          task.currentAction = '';
          task.busy = false;
          saveScreenTaskCheckpoint(task, 'ready');
          await previewScreenRound(task);
        };
        if (task.mode === 'act') await run();
        else {
          if (task.mcpTaskId) void window.fluffy.updateMcpTask({ taskId: task.mcpTaskId, status: 'waiting_for_approval',
            result: summary.textContent.slice(0, 8000) }).catch(() => {});
          const runButton = document.createElement('button');
          runButton.className = 'primary-button';
          runButton.textContent = 'Run these steps';
          const stopButton = document.createElement('button');
          stopButton.className = 'secondary-button';
          stopButton.textContent = 'Stop task';
          runButton.onclick = async () => {
            runButton.disabled = true;
            stopButton.disabled = true;
            if (task.mcpTaskId) void window.fluffy.updateMcpTask({ taskId: task.mcpTaskId, status: 'executing',
              result: summary.textContent.slice(0, 8000) }).catch(() => {});
            try { await run(); } catch (error) { pauseForManualControl(task, 'The desktop action batch failed: ' + (error.message || 'unknown error') + '. Check the current display before continuing.', false); setAgentMood('sad', 'Needs attention'); }
          };
          stopButton.onclick = () => { task.stopped = true; finishScreenTask(task, 'Task stopped before running the proposed steps.'); };
          answer.append(runButton, stopButton);
        }
      } catch (error) {
        task.busy = false;
        task.captureId = null;
        if (task.stopped) return finishScreenTask(task, 'Task stopped. Previous progress was kept.');
        if (task.pendingDirections.length && !task.currentAction) {
          task.progress.push('The previous analysis was discarded after the user redirected the task.');
          return previewScreenRound(task);
        }
        if (!task.currentAction && /selected window changed during analysis/i.test(error.message || '') && (task.frameRetries || 0) < 3) {
          task.frameRetries = (task.frameRetries || 0) + 1;
          task.progress.push('The selected window changed during analysis. A fresh preview is needed.');
          return previewScreenRound(task);
        }
        if (!task.currentAction && isTransientProviderError(error)) {
          pauseForProviderRetry(task, error);
        } else {
          pauseForManualControl(task, 'Desktop analysis or execution paused: ' + (error.message || 'unknown error') + ' Check the current display and provider settings before resuming.', false);
          setAgentMood('sad', 'Needs attention');
        }
      }
    };
    if (task.mode === 'act' || (task.shareSession && !localActions)) setTimeout(() => {
      if (isCurrentScreenRound(task, roundSequence) && !task.stopped && !task.paused && task.shareSession) share.click();
    }, 0);
    task.body.scrollTop = task.body.scrollHeight;
    persistAgentThread();
  } catch (error) {
    if (!isCurrentScreenRound(task, roundSequence)) return;
    pauseForManualControl(task, 'The desktop preview could not be captured: ' + (error.message || 'unknown error') + ' Refresh the display list or check Windows screen permissions, then resume.', false);
    setAgentMood('sad', 'Needs attention');
  }
}
