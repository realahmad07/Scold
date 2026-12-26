'use strict';

const tools = new Set(['create_artifact', 'pick_file', 'pick_folder', 'read_folder_file', 'write_folder_file',
  'connector_read', 'connector_write', 'plugin_run', 'find_apps', 'pick_open_file', 'open_folder_file',
  'research_sources',
  'parallel_analyze', 'parallel_work',
  'create_folder_artifact', 'read_clipboard', 'write_clipboard', 'pick_office_document', 'read_office_document',
  'edit_office_document', 'save_office_document', 'open_app', 'open_url', 'browser_search', 'browser_navigate',
  'browser_read_page', 'browser_click', 'browser_type', 'browser_press_key', 'browser_media',
  'browser_youtube_play', 'browser_tabs', 'browser_start', 'browser_scroll', 'open_meeting']);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.trim().length > 0;
const oneOf = (value, choices) => choices.includes(value);
function webUrl(value) {
  try { return ['http:', 'https:'].includes(new URL(value).protocol); } catch { return false; }
}
function validGmeetRead(args) {
  const resource = String(args.query || 'conferenceRecords').trim();
  let kind;
  if (/^spaces\/[\w-]{1,128}$/.test(resource)) kind = 'space';
  else if (resource === 'conferenceRecords') kind = 'records';
  else if (/^conferenceRecords\/[\w-]{1,128}$/.test(resource)) kind = 'record';
  else if (/^conferenceRecords\/[\w-]{1,128}\/participants$/.test(resource)) kind = 'participants';
  else if (/^conferenceRecords\/[\w-]{1,128}\/transcripts$/.test(resource)) kind = 'transcripts';
  else if (/^conferenceRecords\/[\w-]{1,128}\/transcripts\/[\w-]{1,128}(?:\/entries)?$/.test(resource)) kind = 'transcriptEntries';
  else return false;
  const list = ['records', 'participants', 'transcripts', 'transcriptEntries'].includes(kind);
  if (args.pageToken != null && (!list || typeof args.pageToken !== 'string' || args.pageToken.length > 2000 ||
    !/^[A-Za-z0-9_./+=-]*$/.test(args.pageToken))) return false;
  return args.activeOnly == null || kind === 'participants' && typeof args.activeOnly === 'boolean';
}
function validStep(step) {
  if (!object(step) || !tools.has(step.tool) || !object(step.args)) return false;
  const a = step.args;
  switch (step.tool) {
    case 'plugin_run': return text(a.name) && object(a.args);
    case 'connector_read': case 'connector_write':
      if (!['gmail', 'gcalendar', 'gmeet', 'gdrive', 'outlook', 'onedrive', 'teams', 'slack', 'notion', 'dropbox'].includes(a.name)) return false;
      if (step.tool === 'connector_read') return (a.query == null || typeof a.query === 'string' &&
        a.query.length <= (a.name === 'gmeet' ? 256 : 2000)) &&
        (a.pageToken == null || typeof a.pageToken === 'string' && a.pageToken.length <= 2000) &&
        (a.name !== 'gmeet' || validGmeetRead(a)) &&
        (a.name === 'gmeet' || a.activeOnly == null) &&
        (a.name === 'teams'
          ? (a.joinUrl == null || typeof a.joinUrl === 'string' && a.joinUrl.length <= 2048) &&
            (a.meetingId == null || typeof a.meetingId === 'string' && a.meetingId.length <= 1800) &&
            (a.transcriptId == null || typeof a.transcriptId === 'string' && a.transcriptId.length <= 500)
          : a.joinUrl == null && a.meetingId == null && a.transcriptId == null);
      if (a.name === 'gmeet') return false;
      return ['gmail', 'outlook'].includes(a.name) ? text(a.to) && text(a.subject) && text(a.text)
        : a.name === 'gcalendar' ? text(a.title) && text(a.start) && text(a.end)
        : ['slack', 'teams'].includes(a.name) ? text(a.channelId) && text(a.text) &&
          (a.name !== 'teams' || text(a.teamId))
          : a.name === 'notion' ? text(a.databaseId) && text(a.title) : text(a.filename) && text(a.text);
    case 'research_sources': return Array.isArray(a.queries) && a.queries.length >= 1 && a.queries.length <= 3 && a.queries.every(text);
    case 'parallel_analyze':
      try { require('./parallel-analysis').validateWork(a.tasks); return true; } catch { return false; }
    case 'parallel_work':
      try {
        require('./parallel-analysis').validateParallelWork(a.tasks);
        return a.tasks.every(task => task.kind !== 'connector' || validStep({ tool: 'connector_read', args: task.read }));
      } catch { return false; }
    case 'find_apps': return typeof a.query === 'string' && a.query.length <= 120;
    case 'open_app': return text(a.name) && (a.appId == null || text(a.appId));
    case 'read_folder_file': case 'open_folder_file': return text(a.name);
    case 'open_url': case 'browser_navigate': return webUrl(a.url);
    case 'browser_search': case 'browser_youtube_play': return text(a.query);
    case 'browser_click': return text(a.text) || (Number.isInteger(a.index) && a.index >= 0);
    case 'browser_type': return text(a.text) && (a.label == null || typeof a.label === 'string') && (a.selector == null || typeof a.selector === 'string');
    case 'write_clipboard': return text(a.text);
    case 'browser_scroll': return oneOf(a.direction, ['up', 'down', 'top', 'bottom']);
    case 'open_meeting': return a.provider == null || oneOf(a.provider, ['zoom', 'teams', 'google-meet']);
    case 'browser_press_key': return text(a.key);
    case 'browser_media': return oneOf(a.action, ['play', 'pause', 'next', 'previous', 'mute', 'unmute', 'status']);
    case 'browser_tabs': return oneOf(a.action, ['list', 'new', 'close']) || a.action === 'switch' && text(a.targetId);
    case 'browser_start': return a.browser == null || oneOf(a.browser, ['chrome', 'edge']);
    case 'create_artifact': return oneOf(a.kind, ['document', 'presentation', 'spreadsheet']) && text(a.title) &&
      (a.kind === 'document' ? text(a.body) : a.kind === 'presentation' ? Array.isArray(a.slides) && a.slides.length > 0 &&
        a.slides.every(slide => object(slide) && text(slide.title) && Array.isArray(slide.bullets) && slide.bullets.every(text))
        : Array.isArray(a.rows) && a.rows.length > 0 && a.rows.length <= 1000 &&
          a.rows.every(row => Array.isArray(row) && row.length <= 40 && row.every(value =>
            typeof value === 'string' || Number.isFinite(value) ||
            (object(value) && typeof value.formula === 'string' && value.formula.trim().length > 0 && value.formula.length <= 500))));
    case 'write_folder_file': return text(a.name) && typeof a.content === 'string';
    case 'create_folder_artifact': return text(a.name) && object(a.artifact);
    case 'edit_office_document':
      if (a.type === 'append_text') return text(a.text);
      if (a.type === 'replace_text') return text(a.find) && typeof a.replacement === 'string';
      if (a.type === 'set_cells') return text(a.sheet) && Array.isArray(a.cells) && a.cells.length > 0 &&
        a.cells.every(cell => object(cell) && text(cell.address) && (Object.hasOwn(cell, 'value') || text(cell.formula)));
      if (a.type === 'append_slide') return text(a.title) && Array.isArray(a.bullets) && a.bullets.every(text);
      if (a.type === 'create_chart') return text(a.sheet) && text(a.title) && a.title.length <= 160 &&
        ['column', 'bar', 'line', 'pie'].includes(String(a.chartType).toLowerCase()) &&
        typeof a.range === 'string' && /^[A-Z]{1,3}[1-9]\d{0,6}(?::[A-Z]{1,3}[1-9]\d{0,6})?$/i.test(a.range);
      if (a.type === 'create_pivot_table') return text(a.sheet) && a.sheet.length <= 80 &&
        text(a.destinationSheet) && a.destinationSheet.length <= 80 &&
        typeof a.range === 'string' && /^[A-Z]{1,3}[1-9]\d{0,6}:[A-Z]{1,3}[1-9]\d{0,6}$/i.test(a.range) &&
        typeof a.outputRange === 'string' && /^[A-Z]{1,3}[1-9]\d{0,6}:[A-Z]{1,3}[1-9]\d{0,6}$/i.test(a.outputRange) &&
        text(a.rowField) && a.rowField.length <= 128 && Array.isArray(a.dataFields) &&
        a.dataFields.length >= 1 && a.dataFields.length <= 4 && a.dataFields.every(field =>
          object(field) && text(field.field) && field.field.length <= 128 &&
          ['sum', 'count', 'average', 'min', 'max'].includes(String(field.function).toLowerCase()));
      return false;
    case 'save_office_document': return a.saveAs == null || typeof a.saveAs === 'boolean';
    default: return true;
  }
}
function stepIssue(step) {
  if (!object(step) || !tools.has(step.tool) || !object(step.args))
    return 'each step needs a supported tool name and an object for args';
  switch (step.tool) {
    case 'research_sources': return 'research_sources needs queries: an array of one to three nonempty strings';
    case 'browser_search': return 'browser_search needs a nonempty query';
    case 'browser_youtube_play': return 'browser_youtube_play needs a nonempty query with the requested title and artist';
    case 'browser_navigate': case 'open_url': return 'navigation needs a valid http or https url';
    case 'browser_click': return 'browser_click needs nonempty text or a nonnegative integer index';
    case 'browser_type': case 'write_clipboard': return step.tool + ' needs nonempty text';
    case 'browser_press_key': return 'browser_press_key needs a key name';
    case 'browser_scroll': return 'browser_scroll needs a direction: up, down, top, or bottom';
    case 'browser_tabs': return 'browser_tabs needs an action: list, new, close, or switch with an observed targetId';
    case 'open_meeting': return 'open_meeting accepts an optional provider: zoom, teams, or google-meet';
    case 'create_artifact': return 'create_artifact needs a supported kind, nonempty title, and complete body, rows, or slides for that kind';
    case 'open_app': return 'open_app needs a nonempty app name and an optional observed appId';
    case 'find_apps': return 'find_apps needs a string query no longer than 120 characters';
    case 'connector_read': return 'connector_read needs a supported service name and an optional string query';
    case 'connector_write': return 'connector_write needs the required write fields for its service, as specified in the tool instructions';
    case 'edit_office_document': return 'edit_office_document needs a supported edit type and all required fields for that type';
    case 'parallel_analyze': case 'parallel_work': return step.tool + ' needs a valid tasks array with IDs, prompts, and dependencies';
    default: return 'step arguments do not match the documented schema for this tool';
  }
}
function planIssue(plan) {
  if (!object(plan)) return 'the response root must be a JSON object';
  if (!oneOf(plan.route, ['chat', 'tools', 'desktop'])) return 'route must be chat, tools, or desktop';
  if (!text(plan.reply)) return 'reply must be a nonempty string';
  if (!Array.isArray(plan.steps)) return 'steps must be an array';
  if (plan.steps.length > 5) return 'steps may contain at most five actions';
  if (plan.route === 'tools' && !plan.steps.length) return 'tools route needs at least one action';
  if (plan.route !== 'tools' && plan.steps.length) return 'chat and desktop routes must have no tool actions';
  for (let i = 0; i < plan.steps.length; i++) {
    const issue = stepIssue(plan.steps[i]);
    if (!validStep(plan.steps[i])) return 'step ' + (i + 1) + ': ' + issue;
  }
  if (plan.continue != null && typeof plan.continue !== 'boolean') return 'continue must be a boolean';
  return '';
}
function singleJsonObject(text) {
  const found = [];
  let start = -1, depth = 0, quoted = false, escaped = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') { quoted = true; continue; }
    if (char === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (char === '}' && depth > 0) {
      depth--;
      if (depth === 0) found.push(text.slice(start, i + 1));
      if (found.length > 1) return null;
    }
  }
  return depth === 0 && found.length === 1 ? found[0] : null;
}
function requestedArtifactIssue(plan, prompt, hasContext = false) {
  const request = String(prompt || '').trim();
  // Check explicit new presentations only. Editing an existing deck has a different tool.
  const match = request.match(/^(?:please\s+)?(?:create|make|build|prepare|draft)\s+(?:an?\s+)?(?:editable\s+)?(?:powerpoint\s+)?(?:presentation|slide deck)\b[\s\S]*?\b(?:with|of|containing|using)\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+slides?\b/i);
  if (!match || /\b(?:selected|existing|open)\s+(?:presentation|slide deck)\b/i.test(request)) return '';
  const numbers = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  const count = numbers[match[1].toLowerCase()] || Number(match[1]);
  if (count < 1 || count > 40) return '';
  const artifacts = plan.steps?.filter(step => step.tool === 'create_artifact' && step.args?.kind === 'presentation') || [];
  if (artifacts.length !== 1) return '';
  const slides = artifacts[0].args.slides;
  if (!Array.isArray(slides) || slides.length !== count) return 'The requested presentation needs exactly ' + count + ' slides.';
  if (!/\b(?:starter|template|placeholder|outline)\b/i.test(request)) {
    const placeholder = /^(?:add (?:the |your )?(?:main ideas|content)|insert (?:content|text|details)|\[?(?:placeholder|todo)\]?)(?:\b|\s|$)/i;
    if (slides.some((slide, index) => !text(slide.title) || /^slide\s+\d+$/i.test(slide.title.trim()) ||
      !Array.isArray(slide.bullets) || (!slide.bullets.length && (index > 0 || count === 1)) ||
      slide.bullets.some(bullet => placeholder.test(String(bullet).trim()))))
      return 'Provide descriptive slide titles and substantive content instead of empty slides or placeholder instructions.';
    // A title alone does not establish real-world opening times, prices or statistics.
    const titleOnly = /\b(?:titled|named)\s+.+?\s+with\s+(?:\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\s+slides?[.!]?$/i.test(request);
    const specific = /\b\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)\b|\b\d+(?:\.\d+)?\s*%|[$£€]\s*\d+(?:\.\d+)?|\b(?:open|opens)\s+(?:dawn to dusk|every day|daily|weekends)\b|\bfree admission\b/gi;
    if (titleOnly && !hasContext && slides.some(slide => [slide.title, ...slide.bullets].some(value =>
      [...String(value).matchAll(specific)].some(match => !request.toLowerCase().includes(match[0].toLowerCase())))))
      return 'Avoid unsupported hours, prices and statistics when only a title is provided. Label proposed details as assumptions.';
  }
  return '';
}
function validatePlan(raw, prompt = '', hasContext = false) {
  const textValue = String(raw || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let plan;
  try { plan = JSON.parse(textValue); }
  catch {
    const candidate = singleJsonObject(textValue);
    if (candidate) {
      try { plan = JSON.parse(candidate); } catch {}
    }
    if (!plan) throw new Error('Invalid task plan: no single complete JSON object was found.');
  }
  const issue = planIssue(plan) || requestedArtifactIssue(plan, prompt, hasContext);
  if (issue) throw new Error('Invalid task plan: ' + issue + '.');
  return plan;
}
module.exports = { validatePlan, validStep, planIssue, singleJsonObject, requestedArtifactIssue };
