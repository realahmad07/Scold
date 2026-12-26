'use strict';
function validateWork(items) {
  if (!Array.isArray(items) || items.length < 2 || items.length > 6) throw new Error('Use two to six analysis tasks.');
  if (items.some(item => !item || typeof item.id !== 'string' || !/^[A-Za-z0-9_-]{1,60}$/.test(item.id) ||
    typeof item.prompt !== 'string' || !item.prompt.trim() || item.prompt.length > 4000 ||
    (item.dependsOn != null && (!Array.isArray(item.dependsOn) || item.dependsOn.some(id => typeof id !== 'string')))))
    throw new Error('Invalid worker ID, prompt or dependencies.');
  const jobs = items.map(item => ({ id: String(item?.id || '').slice(0, 60),
    prompt: String(item?.prompt || '').slice(0, 4000), dependsOn: Array.isArray(item?.dependsOn) ? item.dependsOn.map(String) : [] }));
  const ids = new Set(jobs.map(j => j.id));
  if (ids.size !== jobs.length || jobs.some(j => !j.id || !j.prompt || j.dependsOn.some(id => !ids.has(id)))) throw new Error('Invalid analysis dependencies.');
  const seen = new Set();
  while (seen.size < jobs.length) {
    const ready = jobs.filter(j => !seen.has(j.id) && j.dependsOn.every(id => seen.has(id)));
    if (!ready.length) throw new Error('Analysis dependencies contain a cycle.');
    ready.forEach(j => seen.add(j.id));
  }
  return jobs;
}
async function runParallelAnalysis(items, analyze, signal, concurrency = 3) {
  const jobs = validateWork(items), results = new Map(), pending = new Map(jobs.map(j => [j.id, j]));
  const running = new Map(), limit = Math.max(1, Math.min(3, concurrency));
  let onAbort;
  const aborted = signal && new Promise((_, reject) => {
    onAbort = () => reject(new Error('Request cancelled.'));
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
  while (pending.size || running.size) {
    if (signal?.aborted) throw new Error('Request cancelled.');
    const ready = [...pending.values()].filter(j => j.dependsOn.every(id => results.has(id))).slice(0, limit - running.size);
    ready.forEach(job => {
      pending.delete(job.id);
      const failed = job.dependsOn.some(id => !results.get(id).ok);
      if (failed) { results.set(job.id, { id: job.id, ok: false, error: 'A dependency failed.' }); return; }
      const work = Promise.resolve().then(() => analyze(job, job.dependsOn.map(id => results.get(id))))
        .then(value => results.set(job.id, { id: job.id, ok: true, result: String(value).slice(0, 8000) }))
        .catch(error => results.set(job.id, { id: job.id, ok: false, error: String(error.message || error).slice(0, 300) }))
        .finally(() => running.delete(job.id));
      running.set(job.id, work);
    });
    if (running.size) await Promise.race([...running.values(), ...(aborted ? [aborted] : [])]);
  }
  if (signal?.aborted) throw new Error('Request cancelled.');
  return jobs.map(j => results.get(j.id));
  } finally { if (onAbort) signal.removeEventListener('abort', onAbort); }
}
function validateParallelWork(items) {
  validateWork(items);
  for (const item of items) {
    if (item.kind && !['analysis', 'browser', 'connector'].includes(item.kind)) throw Error('Unknown worker type.');
    if (item.kind === 'browser' && (!Array.isArray(item.steps) || !item.steps.length || item.steps.length > 4 ||
      item.steps.some(s => !s || !['search', 'navigate', 'read'].includes(s.type) ||
        (s.type === 'search' && !String(s.query || '').trim()) ||
        (s.type === 'navigate' && !validWorkerUrl(s.url)) ||
        (s.type === 'search' && (typeof s.query !== 'string' || s.query.length > 2000))))) throw Error('Invalid browser worker steps.');
    if (item.kind === 'connector') {
      const read = item.read;
      if (!read || !['gmail','gcalendar','gmeet','gdrive','outlook','onedrive','teams','slack','notion','dropbox'].includes(read.name) ||
          Object.keys(read).some(key => !['name','query','pageToken','activeOnly','joinUrl','meetingId','transcriptId'].includes(key)) ||
          ['query','pageToken','joinUrl','meetingId','transcriptId'].some(key => read[key] != null &&
            (typeof read[key] !== 'string' || read[key].length > 2000)) ||
          (read.activeOnly != null && typeof read.activeOnly !== 'boolean')) throw Error('Invalid connector worker read.');
    }
  }
  return items;
}
function validWorkerUrl(value) {
  try {
    if (typeof value !== 'string' || value.length > 2048) return false;
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
  } catch { return false; }
}
if (typeof module === 'object' && module.exports) module.exports = { validateWork, runParallelAnalysis, validateParallelWork };
else globalThis.ScoldParallel = { validateWork, runParallelAnalysis, validateParallelWork };
