'use strict';
// Split only explicit sequences. The original wording remains available to the verifier.
function normalize(value) {
  return String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
}
function goalClauses(goal) {
  return String(goal || '').split(/\b(?:and then|then|after that|also)\b|[;\n]|\band\s+(?=(?:save|send|open|create|write|export|verify|check|print|close|upload|download|summari[sz]e|compare|replace)\b)/i)
    .map(s => s.trim()).filter(s => normalize(s).length >= 5).slice(0, 12);
}
function uncoveredClauses(goal, checks) {
  const clauses = goalClauses(goal);
  if (clauses.length < 2) return [];
  const full = normalize(goal);
  const quotes = (Array.isArray(checks) ? checks : []).filter(c => c?.satisfied === true)
    .map(c => normalize(c.goalQuote)).filter(q => q.length >= 6 && q.split(' ').length >= 2 && full.includes(q));
  return clauses.filter(clause => !quotes.some(q => normalize(clause).includes(q)));
}
module.exports = { normalize, goalClauses, uncoveredClauses };
