'use strict';
// Verify only a narrowly stated click and visible status change in the same window.
const normalize = value => String(value || '').trim().replace(/^["'“”]+|["'“”]+$/g, '').replace(/\s+/g, ' ').toLowerCase();
function statusGoal(goal) {
  const match = String(goal || '').trim().match(/^(?:please\s+)?(?:in the selected (?:windows )?app,\s*)?click\s+(?:the\s+)?(.+?)\s+and\s+verify\s+(?:that\s+)?(?:the\s+)?status\s+(?:changes?\s+to|is|reads?)\s+(.+?)[.!]?$/i);
  if (!match || match[1].length > 120 || match[2].length > 120 || /[;\n]|\b(?:and|then|also)\b/i.test(match[1] + ' ' + match[2])) return null;
  return { control: normalize(match[1]).replace(/\s+button$/, ''), value: normalize(match[2]) };
}
function visibleText(elements, value) {
  return (Array.isArray(elements) ? elements : []).filter(e => e && ['text','status','statusbar'].includes(String(e.role).toLowerCase()) &&
    e.enabled !== false && e.width > 0 && e.height > 0 && normalize(e.name) === value);
}
function recordStatusClick(goal, actions, targetFor, elements) {
  const intent = statusGoal(goal);
  if (!intent || !intent.control || !intent.value || !Array.isArray(actions) || actions.length !== 1 ||
      !['click','uia_click'].includes(actions[0]?.type) || visibleText(elements, intent.value).length) return null;
  const target = targetFor(actions[0], elements);
  if (!target || !['button','hyperlink','menuitem'].includes(String(target.role).toLowerCase()) ||
      normalize(target.name).replace(/\s+button$/, '') !== intent.control) return null;
  const textBounds = (Array.isArray(elements) ? elements : []).filter(e => String(e?.role).toLowerCase() === 'text')
    .map(({x,y,width,height}) => ({x,y,width,height})).filter(b => Object.values(b).every(Number.isFinite));
  return { intent, textBounds };
}
function verifyStatusClick(goal, record, elements) {
  const intent = statusGoal(goal);
  if (!intent || !record || intent.control !== record.intent.control || intent.value !== record.intent.value) return null;
  const matches = visibleText(elements, intent.value);
  if (matches.length !== 1) return null;
  const current = matches[0];
  const sameArea = record.textBounds.some(b => Math.abs(b.x-current.x) <= 8 && Math.abs(b.y-current.y) <= 8 &&
    b.width > 0 && b.height > 0 && Math.abs(b.height-current.height) <= 12);
  return sameArea ? 'Clicked ' + intent.control + '; the visible status changed to ' + current.name + '.' : null;
}
module.exports = { statusGoal, recordStatusClick, verifyStatusClick };
