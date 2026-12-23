// Each round requires a fresh preview and the user's permission to share it.
let activeScreenTask = null;
let lastLocalScreenAction = null;

function parseLocalScreenCommand(text, previous) {
  return DesktopActions.parseCommand(text, previous);
}

function stopScreenTaskOnNavigation() {
  if (!activeScreenTask) return;
  const task = activeScreenTask;
  task.stopped = true;
  if (!task.busy) finishScreenTask(task, 'Task stopped when you left the agent.');
}

function readScreenPlan(raw, capture) {
  const cleaned = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const plan = JSON.parse(cleaned);
  if (!['continue', 'done', 'needs_user'].includes(plan.status) || !Array.isArray(plan.actions)) {
    throw new Error('The model did not return a usable next step. Try again.');
  }
  if (plan.actions.length > 3) throw new Error('The model proposed too many steps. Try again.');
  if (plan.actions.length && plan.status === 'continue') {
    plan.actions = DesktopActions.validateActions(plan.actions, capture.width, capture.height, 3);
  } else if (plan.status !== 'continue' && plan.actions.length) {
    throw new Error('The model returned an inconsistent action plan. Try again.');
  }
  return plan;
}

function describeScreenAction(action) {
  return DesktopActions.describe(action);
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
  if (task.captureId) window.fluffy.discardDesktopPreview(task.captureId);
  task.captureId = null;
  if (activeScreenTask === task) activeScreenTask = null;
  task.answer.textContent = message;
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
  setAgentMood(mood, mood === 'sad' ? 'I got stuck, let’s fix it' : 'Ready when you need me');
  persistAgentThread();
}

async function analyzeScreenTask(text, body, answer, mode) {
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
    text, body, answer, mode, fullDesktop,
    displayId: fullDesktop ? selection.slice('screen:'.length) : null,
    sourceId: fullDesktop ? null : selection,
    progress: [], captureId: null, stopped: false, pendingDirections: []
  };
  activeScreenTask = task;
  await previewScreenRound(task);
}

async function previewScreenRound(task) {
  if (task.stopped) return finishScreenTask(task, 'Task stopped.');
  if (task.progress.length >= 32) return finishScreenTask(task, 'This session reached its 32-step safety checkpoint. Review the current desktop and continue with a new instruction.', 'sad');
  try {
    setAgentMood('analyzing', 'Capturing the selected window…');
    const capture = task.fullDesktop
      ? await window.fluffy.captureDesktopScreen(task.displayId)
      : await window.fluffy.captureDesktopWindow(task.sourceId);
    task.captureId = capture.captureId;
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
    const targetLabel = task.fullDesktop ? 'the entire selected display' : 'the selected app window';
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
    controls.append(share, stop);
    answer.append(notice, image, controls);
    stop.onclick = () => {
      task.stopped = true;
      finishScreenTask(task, 'Task stopped. The current preview was discarded.');
    };
    share.onclick = async () => {
      if (localActions) {
        if (task.mode === 'plan') return finishScreenTask(task, `Planned ${localActions.map(describeScreenAction).join(', ')}. No action was run.`);
        share.disabled = true;
        stop.disabled = true;
        task.busy = true;
        try {
          window.fluffy.discardDesktopPreview(capture.captureId);
          task.captureId = null;
          await window.fluffy.executeDesktopActions({
            fullDesktop: task.fullDesktop, displayId: task.displayId,
            sourceId: capture.sourceId, width: capture.width, height: capture.height, actions: localActions
          });
          lastLocalScreenAction = { sourceId: task.sourceId, actions: localActions };
          task.progress.push(localActions.map(describeScreenAction).join(', '));
          finishScreenTask(task, 'Local command completed.', 'happy');
        } catch (error) {
          finishScreenTask(task, error.message || 'The local command could not run.', 'sad');
        } finally { task.busy = false; }
        return;
      }
      share.disabled = true;
      task.busy = true;
      share.textContent = 'Analyzing…';
      stop.onclick = () => { task.stopped = true; stop.disabled = true; stop.textContent = 'Stopping…'; };
      setAgentMood('analyzing', 'Looking at the selected app…');
      try {
        const result = await window.fluffy.analyzeDesktopWindow({
          captureId: capture.captureId, prompt: task.text, progress: task.progress,
          directions: task.pendingDirections.splice(0, 8),
          workspaceContext: typeof getActiveSpaceContext === 'function' ? getActiveSpaceContext() : ''
        });
        task.captureId = null;
        task.busy = false;
        if (task.stopped) return finishScreenTask(task, 'Task stopped before running further steps.');
        if (task.pendingDirections.length) {
          task.progress.push('User redirected the task: ' + task.pendingDirections.splice(0, 8).join(' | '));
          task.busy = false;
          return previewScreenRound(task);
        }
        const plan = readScreenPlan(result.output, capture);
        answer.replaceChildren();
        const summary = document.createElement('p');
        summary.textContent = String(plan.summary || 'Here is the next step.');
        answer.append(summary);
        if (plan.status === 'done') return finishScreenTask(task, summary.textContent, 'happy');
        if (plan.status === 'needs_user' || !plan.actions.length) return finishScreenTask(task, summary.textContent, 'sad');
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
          activeScreenTask = null;
          setAgentMood('happy', 'Guide ready');
          persistAgentThread();
          return;
        }
        const run = async () => {
          if (task.stopped) return finishScreenTask(task, 'Task stopped.');
          task.busy = true;
          answer.textContent = 'Running the proposed steps…';
          const stopRunning = document.createElement('button');
          stopRunning.type = 'button'; stopRunning.textContent = 'Stop after this step';
          stopRunning.onclick = () => { task.stopped = true; stopRunning.disabled = true; stopRunning.textContent = 'Stopping…'; };
          answer.append(stopRunning);
          setAgentMood('working', 'Working in the selected app…');
          await window.fluffy.executeDesktopActions({
            fullDesktop: task.fullDesktop, displayId: task.displayId,
            sourceId: result.sourceId, width: result.width, height: result.height, actions: plan.actions
          });
          task.progress.push(`${summary.textContent} ${plan.actions.map(describeScreenAction).join('; ')}`);
          task.busy = false;
          await previewScreenRound(task);
        };
        if (task.mode === 'act') await run();
        else {
          const runButton = document.createElement('button');
          runButton.className = 'primary-button';
          runButton.textContent = 'Run these steps';
          const stopButton = document.createElement('button');
          stopButton.className = 'secondary-button';
          stopButton.textContent = 'Stop task';
          runButton.onclick = async () => {
            runButton.disabled = true;
            stopButton.disabled = true;
            try { await run(); } catch (error) { finishScreenTask(task, error.message, 'sad'); }
          };
          stopButton.onclick = () => { task.stopped = true; finishScreenTask(task, 'Task stopped before running the proposed steps.'); };
          answer.append(runButton, stopButton);
        }
      } catch (error) {
        task.busy = false;
        finishScreenTask(task, error.message || 'The selected-window task could not continue.', 'sad');
      }
    };
    task.body.scrollTop = task.body.scrollHeight;
    persistAgentThread();
  } catch (error) {
    finishScreenTask(task, error.message || 'Could not preview the selected window.', 'sad');
  }
}
