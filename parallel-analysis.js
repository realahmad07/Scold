'use strict';
function validateWork(items) {
  if (!Array.isArray(items) || items.length < 2 || items.length > 6) throw new Error('Use two to six analysis tasks.');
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
  while (pending.size) {
    if (signal?.aborted) throw new Error('Request cancelled.');
    const ready = [...pending.values()].filter(j => j.dependsOn.every(id => results.has(id))).slice(0, Math.max(1, Math.min(3, concurrency)));
    await Promise.all(ready.map(async job => {
      pending.delete(job.id);
      const failed = job.dependsOn.some(id => !results.get(id).ok);
      if (failed) { results.set(job.id, { id: job.id, ok: false, error: 'A dependency failed.' }); return; }
      try {
        const dependencies = job.dependsOn.map(id => results.get(id));
        results.set(job.id, { id: job.id, ok: true, result: String(await analyze(job, dependencies)).slice(0, 8000) });
      } catch (error) { results.set(job.id, { id: job.id, ok: false, error: String(error.message || error).slice(0, 300) }); }
    }));
  }
  if (signal?.aborted) throw new Error('Request cancelled.');
  return jobs.map(j => results.get(j.id));
}
module.exports = { validateWork, runParallelAnalysis };
