'use strict';
// A recorded or guided Windows workflow stores control identities and parameter names only.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScoldDesktopWorkflow = api;
})(globalThis, function () {
  const sensitive = /\b(password|passcode|one.time|otp|credit[\W_]*card|card[\W_]*number|cvv|secret|private[\W_]*key|recovery[\W_]*code)/i;
  const clickRoles = new Set(['Button','MenuItem','Hyperlink','CheckBox','RadioButton','TabItem','TreeItem','ListItem','ComboBox']);
  function clean(value, limit) { return String(value || '').trim().slice(0, limit); }
  function validate(value) {
    if (!value || value.kind !== 'windows' || ![1,2].includes(value.version) || !Array.isArray(value.steps) ||
        !value.steps.length || value.steps.length > 40) throw Error('Use 1 to 40 Windows workflow steps.');
    let windows;
    if (value.version===2) {
      if (!Array.isArray(value.windows) || !value.windows.length || value.windows.length>4) throw Error('Choose 1 to 4 workflow windows.');
      windows=value.windows.map(w=>({id:clean(w?.id,30),title:clean(w?.title,160)}));
      if (windows.some(w=>!/^window_[1-4]$/.test(w.id) || !w.title) || new Set(windows.map(w=>w.id)).size!==windows.length)
        throw Error('Each workflow window needs a unique ID and title.');
    }
    const validWindow=id=>!windows || windows.some(w=>w.id===id);
    const validateAction = step => {
      const name = clean(step?.name,160), role = clean(step?.role,40), automationId = clean(step?.automationId,100);
      if (Object.hasOwn(step || {}, 'optional') && typeof step.optional !== 'boolean') throw Error('Optional workflow steps must be true or false.');
      const optional = step.optional === true;
      if (!name || sensitive.test(name) || sensitive.test(automationId)) throw Error('Choose a named, non-sensitive control.');
      if (!validWindow(step.windowId)) throw Error('Choose a valid window for every step.');
      const target=windows ? {windowId:step.windowId} : {};
      const condition = optional ? { optional:true } : {};
      if (step.type === 'click' && clickRoles.has(role)) return { type:'click', name, role, ...target, ...(automationId ? {automationId} : {}), ...condition };
      if (step.type === 'type' && role === 'Edit') {
        const parameter = clean(step.parameter,40);
        if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(parameter)) throw Error('Enter a valid field parameter name.');
        return { type:'type', name, role, parameter, ...target, ...(automationId ? {automationId} : {}), ...condition };
      }
      throw Error('Choose an accessible button or editable field.');
    };
    const steps = value.steps.map(step => {
      if (step?.type !== 'repeat') return validateAction(step);
      const count = Number(step.count);
      if (!Number.isInteger(count) || count < 1 || count > 10 || !Array.isArray(step.steps) || !step.steps.length || step.steps.length > 10)
        throw Error('Use a repeat count from 1 to 10 with 1 to 10 action steps.');
      return { type:'repeat', count, steps:step.steps.map(validateAction) };
    });
    const expandedCount = steps.reduce((total, step) => total + (step.type === 'repeat' ? step.count * step.steps.length : 1), 0);
    if (expandedCount > 40) throw Error('A workflow can run up to 40 expanded actions.');
    let expected;
    if (value.expected) {
      const name = clean(value.expected.name,160), role = clean(value.expected.role,40), automationId = clean(value.expected.automationId,100);
      if (!name || !role || sensitive.test(name) || !validWindow(value.expected.windowId)) throw Error('Choose a non-sensitive completion indicator.');
      expected = { name, role, ...(windows ? {windowId:value.expected.windowId} : {}), ...(automationId ? {automationId} : {}) };
    }
    return { kind:'windows', version:value.version, ...(windows ? {windows} : {windowTitle:clean(value.windowTitle,160)}), steps, ...(expected ? { expected } : {}) };
  }
  function windowList(workflow) {
    const w=validate(workflow);
    return w.version===2 ? w.windows : [{id:'window_1',title:w.windowTitle}];
  }
  function actionSteps(steps) {
    return (Array.isArray(steps) ? steps : []).flatMap(step => step?.type === 'repeat' ? step.steps : [step]);
  }
  function executionSteps(workflow) {
    const result = [];
    for (const step of validate(workflow).steps) {
      if (step.type !== 'repeat') { result.push(step); continue; }
      for (let index = 0; index < step.count; index++) for (const action of step.steps)
        result.push({ ...action, repeatIndex:index + 1, repeatCount:step.count });
    }
    return result;
  }
  function appendWorkflow(existing, segment, {reuseParameters=false,targetWindowId='',newWindow=false}={}) {
    const next=validate(segment);
    if (!existing) return next;
    const prior=validate(existing), windows=windowList(prior).map(w=>({...w}));
    const mapPriorWindow = step => step.type === 'repeat'
      ? { ...step, steps:step.steps.map(mapPriorWindow) }
      : { ...step, windowId:step.windowId || windows[0].id };
    const steps=prior.steps.map(mapPriorWindow);
    const nextWindows=windowList(next), ids=new Map();
    if ((targetWindowId || newWindow) && nextWindows.length!==1) throw Error('Choose a target for one recorded window at a time.');
    if (targetWindowId && !windows.some(w=>w.id===targetWindowId)) throw Error('The recorded window target was not found.');
    for (const w of nextWindows) {
      const matches=windows.filter(x=>x.title===w.title);
      if (!targetWindowId && !newWindow && matches.length>1) throw Error('Choose which recorded window to append to.');
      let target=targetWindowId ? windows.find(x=>x.id===targetWindowId) : newWindow ? null : matches[0];
      if (!target) {
        if (windows.length>=4) throw Error('A workflow can use up to four windows.');
        const id=[1,2,3,4].map(n=>'window_'+n).find(id=>!windows.some(w=>w.id===id));
        target={id,title:w.title}; windows.push(target);
      }
      ids.set(w.id,target.id);
    }
    const used=new Set(actionSteps(steps).filter(s=>s.type==='type').map(s=>s.parameter)), parameters=new Map();
    const remap = s => {
      if (s.type === 'repeat') return { ...s, steps:s.steps.map(remap) };
      const step={...s,windowId:ids.get(s.windowId || nextWindows[0].id)};
      if (step.type==='type') {
        if (!parameters.has(step.parameter)) {
          let name=step.parameter, n=2;
          while (!reuseParameters && used.has(name)) name=step.parameter.slice(0,35)+'_'+n++;
          used.add(name); parameters.set(step.parameter,name);
        }
        step.parameter=parameters.get(step.parameter);
      }
      return step;
    };
    for (const s of next.steps) {
      steps.push(remap(s));
    }
    return validate({kind:'windows',version:2,windows,steps});
  }
  function resolveControl(step, elements) {
    const available = (Array.isArray(elements) ? elements : []).filter(e => e && e.enabled !== false && e.role === step.role);
    if (step.automationId) {
      const identified = available.filter(e => e.automationId === step.automationId);
      if (identified.length === 1) return identified[0];
      if (identified.length > 1) throw Error('The control is ambiguous: ' + step.name);
    }
    const named = available.filter(e => String(e.name || '').trim() === step.name);
    if (named.length !== 1) {
      const error=Error(named.length ? 'The control is ambiguous: ' + step.name : 'The control was not found: ' + step.name);
      if (!named.length) error.code='WORKFLOW_CONTROL_MISSING';
      throw error;
    }
    return named[0];
  }
  async function waitForControl(step, elements, refresh, stopped, sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))) {
    for (const delay of [0,200,500,1000]) {
      if (stopped()) return null;
      if (delay) { await sleep(delay); if (stopped()) return null; await refresh(); }
      try { return resolveControl(step,elements()); }
      catch (error) { if (error.code!=='WORKFLOW_CONTROL_MISSING') throw error; }
    }
    return null;
  }
  function actionFor(step, elements, values, strictBackground = false) {
    const control = resolveControl(step, elements);
    if (strictBackground && control.strictBackgroundSupported === false)
      throw Error('This control cannot run in strict background mode: ' + step.name + '. Choose another window or use foreground control.');
    if (!Number.isInteger(control.id) || control.id < 0 || control.id >= 60) throw Error('Invalid control reference.');
    const action = { type: step.type === 'type' ? 'uia_type' : 'uia_click', elementId:control.id, expectedName:control.name };
    if (step.type === 'type') {
      const value = values?.[step.parameter];
      if (typeof value !== 'string' || !value || value.length > 4000 || value.includes('\0')) throw Error('Provide ' + step.parameter + '.');
      action.text = value;
    }
    return action;
  }
  function parameters(value) {
    return [...new Map(actionSteps(validate(value).steps).filter(s => s.type === 'type').map(s => [s.parameter,s.name]))]
      .map(([name,label]) => ({name,label}));
  }
  function needsReview(step) {
    return /\b(send|submit|publish|delete|remove|purchase|buy|pay|transfer|share|book|confirm|install|uninstall)\b/i.test(step.name);
  }
  function shouldSkipMissing(step, control) { return !control && step?.optional === true; }
  function fromControl(control, type, parameter) {
    const step = { type, name:control?.name, role:control?.role, automationId:control?.automationId,
      ...(type === 'type' ? { parameter } : {}) };
    return validate({ kind:'windows', version:1, steps:[step] }).steps[0];
  }
  function recordedDesktopWorkflow(windowTitle, events) {
    if (!Array.isArray(events)) throw Error('No Windows demonstration events were recorded.');
    const steps = [], fields = new Map(); let previous = '';
    for (const event of events) {
      if (event?.type === 'field' && sensitive.test(String(event.name || ''))) { previous = ''; continue; }
      const type = event?.type === 'field' ? 'type' : event?.type === 'click' ? 'click' : '';
      const control = { name:event?.name, role:event?.role, automationId:event?.automationId };
      const identity = String(control.automationId || control.name || '') + '|' + String(control.role || '') + '|' + type;
      if (!type || identity === previous || sensitive.test(String(control.name || ''))) continue;
      try {
        let parameter = '';
        if (type === 'type') {
          if (!fields.has(identity)) fields.set(identity, 'field_' + (fields.size + 1));
          parameter = fields.get(identity);
        }
        steps.push(fromControl(control, type, parameter));
        previous = identity;
      } catch {}
    }
    if (!steps.length) throw Error('No supported accessibility actions were recorded. Try the guided control builder for this app.');
    return validate({ kind:'windows', version:1, windowTitle, steps });
  }
  return { validate, windowList, appendWorkflow, actionSteps, executionSteps, resolveControl, waitForControl, actionFor, parameters, needsReview, shouldSkipMissing, fromControl, recordedDesktopWorkflow, sensitive };
});
