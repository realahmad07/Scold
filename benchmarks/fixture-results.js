'use strict';

async function waitForJsonLine(readText, lineNumber, options = {}) {
  const timeoutMs = Math.max(1, Number(options.timeoutMs) || 2000);
  const pause = typeof options.pause === 'function'
    ? options.pause
    : ms => new Promise(resolve => setTimeout(resolve, ms));
  const hasExited = typeof options.hasExited === 'function' ? options.hasExited : () => false;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() <= deadline) {
    const lines = String(readText() || '').split(/\r?\n/).filter(Boolean);
    if (lines.length >= lineNumber) {
      try {
        return { value: JSON.parse(lines[lineNumber - 1]), lineCount: lines.length };
      } catch {}
    }
    if (hasExited()) throw new Error('Fixture exited before its result was written.');
    await pause(Math.min(20, Math.max(1, deadline - Date.now())));
  }
  throw new Error('Fixture did not write a complete result before the verification deadline.');
}

module.exports = { waitForJsonLine };
