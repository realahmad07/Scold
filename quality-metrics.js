'use strict';
function percentile(values, p) {
  const sorted = values.filter(x => Number.isFinite(x) && x >= 0).sort((a,b) => a-b);
  return sorted.length ? sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)] : null;
}
function summarizeTasks(rows) {
  const tasks = (Array.isArray(rows) ? rows : []).filter(x => x && ['completed','failed','paused','planned','delegated'].includes(x.status));
  const decided = tasks.filter(x => ['completed','failed'].includes(x.status));
  const times = decided.map(x => Number(x.elapsedMs)).filter(Number.isFinite);
  const firstActions = decided.map(x => x.firstActionMs).filter(x => typeof x === 'number' && Number.isFinite(x) && x >= 0);
  const costs = tasks.map(x => x.cost).filter(x => typeof x === 'number' && Number.isFinite(x) && x >= 0);
  return { count: tasks.length, completed: decided.filter(x => x.status === 'completed').length,
    failed: decided.filter(x => x.status === 'failed').length, successRate: decided.length ? decided.filter(x => x.status === 'completed').length / decided.length : null,
    medianMs: percentile(times,.5), p95Ms: percentile(times,.95),
    firstActionMedianMs: percentile(firstActions,.5), firstActionP95Ms: percentile(firstActions,.95), firstActionCount: firstActions.length,
    retries: tasks.reduce((n,x) => n + (Number(x.retries) || 0),0),
    cost: costs.length ? costs.reduce((a,b) => a+b,0) : null, costKnown: costs.length };
}
function usageFromResponse(data) {
  const u = data?.usage || data?.usageMetadata || {};
  const cost = u.cost ?? data?.cost;
  return { inputTokens: Number(u.prompt_tokens ?? u.input_tokens ?? u.promptTokenCount) || 0,
    outputTokens: Number(u.completion_tokens ?? u.output_tokens ?? u.candidatesTokenCount) || 0,
    cost: typeof cost === 'number' && Number.isFinite(cost) && cost >= 0 ? cost : null };
}
function cleanTaskMetric(item) {
  if (!item || typeof item.id !== 'string' || !['completed','failed','paused','planned','delegated'].includes(item.status))
    throw new Error('Invalid task measurement.');
  return { id: item.id.slice(0,100), status: item.status, elapsedMs: Math.max(0, Number(item.elapsedMs) || 0),
    firstActionMs: typeof item.firstActionMs === 'number' && Number.isFinite(item.firstActionMs) && item.firstActionMs >= 0 ? item.firstActionMs : null,
    retries: Math.max(0, Number(item.retries) || 0), calls: Math.max(0, Number(item.calls) || 0),
    cost: typeof item.cost === 'number' && item.cost >= 0 && Number.isFinite(item.cost) ? item.cost : null,
    kind: ['tools','desktop','workflow','chat','task'].includes(item.kind) ? item.kind : 'task' };
}
const quality = { percentile, summarizeTasks, usageFromResponse, cleanTaskMetric };
if (typeof module === 'object' && module.exports) module.exports = quality;
else globalThis.ScoldQuality = quality;
