'use strict';
// These hints help the model inspect a large accessibility tree. They never
// select or execute an action and do not replace the screenshot or full goal.
const ignored = new Set('the a an to in on at of for and or my this that please click open select type find use with from into'.split(' '));
function words(value) {
  return String(value || '').toLowerCase().match(/[a-z0-9]{2,}/g)?.filter(w => !ignored.has(w)) || [];
}
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
function rankVisibleControls(goal, elements) {
  const query = [...new Set(words(goal))].slice(0, 32);
  return (Array.isArray(elements) ? elements : []).slice(0, 60).map(item => {
    const label = words(item.name).slice(0, 24);
    let score = 0;
    for (const q of query) for (const word of label) {
      if (q === word) { score += 3; break; }
      if (q.length >= 5 && word.length >= 5 && Math.abs(q.length - word.length) <= 1 &&
          distance(q, word) <= 1) { score += 1; break; }
    }
    return { id: item.id, name: item.name, role: item.role, x: item.x, y: item.y, score };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score || a.y - b.y || a.x - b.x).slice(0, 10);
}
function useDeliberateDecision(goal, progress, recovery) {
  return !!recovery || (Array.isArray(progress) && progress.slice(-4).some(item =>
    /failed|unchanged|interrupted|different approach|could not|did not/i.test(String(item)))) ||
    /\b(?:compare|reconcile|across|both|then|after|before)\b/i.test(String(goal || ''));
}
module.exports = { rankVisibleControls, useDeliberateDecision };
