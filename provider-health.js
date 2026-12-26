'use strict';
// Short cooldowns keep repeated tasks from waiting on an unavailable primary.
class ProviderHealth {
  constructor({ now = Date.now, threshold = 2, cooldownMs = 20000 } = {}) {
    this.now = now; this.threshold = threshold; this.cooldownMs = cooldownMs; this.entries = new Map();
  }
  available(key) {
    const entry = this.entries.get(key);
    if (!entry) return true;
    if (entry.until && this.now() >= entry.until) { this.entries.delete(key); return true; }
    return !entry.until;
  }
  success(key) { this.entries.delete(key); }
  failure(key) {
    const entry = this.entries.get(key) || { count: 0, until: 0 };
    if (++entry.count >= this.threshold) entry.until = this.now() + this.cooldownMs;
    this.entries.set(key, entry);
  }
}
function isTemporaryFailure(error) {
  return /HTTP (?:408|429|500|502|503|504|529)|could not reach the model provider|provider timed out|model did not respond within/i.test(error?.message || '');
}
module.exports = { ProviderHealth, isTemporaryFailure };
