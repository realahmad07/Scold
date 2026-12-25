'use strict';
const fs = require('node:fs');

const retryable = error => ['EPERM', 'EBUSY', 'EACCES'].includes(error?.code);

function renameSyncWithRetry(source, target) {
  const delay = new Int32Array(new SharedArrayBuffer(4));
  for (let attempt = 0; ; attempt++) {
    try { fs.renameSync(source, target); return; }
    catch (error) {
      if (!retryable(error) || attempt >= 3) throw error;
      Atomics.wait(delay, 0, 0, 10 * (attempt + 1));
    }
  }
}

async function renameWithRetry(source, target) {
  for (let attempt = 0; ; attempt++) {
    try { await fs.promises.rename(source, target); return; }
    catch (error) {
      if (!retryable(error) || attempt >= 3) throw error;
      await new Promise(resolve => setTimeout(resolve, 10 * (attempt + 1)));
    }
  }
}

module.exports = { renameSyncWithRetry, renameWithRetry };
