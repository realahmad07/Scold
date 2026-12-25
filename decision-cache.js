'use strict';
const { createHash } = require('node:crypto');
class DecisionCache {
  constructor(ttl = 30000, maximum = 100) { this.ttl = ttl; this.maximum = maximum; this.entries = new Map(); }
  key(context) { return createHash('sha256').update(JSON.stringify(context)).digest('hex'); }
  get(key) {
    const entry = this.entries.get(key);
    if (!entry || Date.now() - entry.time > this.ttl) { this.entries.delete(key); return null; }
    return entry.output;
  }
  put(key, output) {
    let plan;
    try { plan = JSON.parse(output); } catch { return; }
    if (plan.route !== 'tools' || !Array.isArray(plan.steps) || !plan.steps.length ||
      !plan.steps.every(step => ['browser_search', 'browser_navigate'].includes(step.tool))) return;
    this.entries.set(key, { output, time: Date.now() });
    while (this.entries.size > this.maximum) this.entries.delete(this.entries.keys().next().value);
  }
}
module.exports = { DecisionCache };
