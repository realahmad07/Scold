'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { renameWithRetry } = require('./rename-retry');

// Keep provider keys outside renderer storage and chat databases.
class ProviderKeys {
  constructor(directory, secureStorage, providers) {
    this.directory = directory;
    this.secureStorage = secureStorage;
    this.providers = providers;
    this.pending = new Map();
  }
  file(provider) {
    if (provider === 'local' || !Object.hasOwn(this.providers, provider)) throw new Error('Unknown key provider.');
    return path.join(this.directory, 'provider-' + provider + '.bin');
  }
  configured(provider) { return fs.existsSync(this.file(provider)); }
  async save(provider, value) {
    const file = this.file(provider), key = String(value || '').trim();
    if (!key) throw new Error('Enter an API key to save.');
    const previous = this.pending.get(provider) || Promise.resolve();
    const operation = previous.catch(() => {}).then(async () => {
      const encrypted = await this.secureStorage.encryptStringAsync(key);
      await fs.promises.mkdir(this.directory, { recursive: true });
      const temporary = file + '.' + randomUUID() + '.tmp';
      try {
        await fs.promises.writeFile(temporary, encrypted, { mode: 0o600 });
        await renameWithRetry(temporary, file);
      } finally { await fs.promises.rm(temporary, { force: true }).catch(() => {}); }
    });
    this.pending.set(provider, operation);
    try { await operation; }
    finally { if (this.pending.get(provider) === operation) this.pending.delete(provider); }
  }
  async read(provider) {
    if (provider === 'local') return '';
    const file = this.file(provider);
    await this.pending.get(provider);
    if (!fs.existsSync(file)) throw new Error('Add an API key for the selected provider in Settings.');
    try { return (await this.secureStorage.decryptStringAsync(await fs.promises.readFile(file))).result; }
    catch { throw new Error('The saved API key could not be read by Windows. Open Settings and save it again.'); }
  }
}
module.exports = { ProviderKeys };
