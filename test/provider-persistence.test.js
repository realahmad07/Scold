'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { ProviderKeys } = require('../provider-keys');
const { resetLocalData } = require('../reset-local-data');

test('provider keys persist across instances and concurrent saves retain the latest key', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-keys-'));
  const storage = {
    encryptStringAsync: async value => Buffer.from('test:' + value),
    decryptStringAsync: async bytes => ({ result: bytes.toString().slice(5) })
  };
  const providers = { groq: {}, gemini: {}, local: {} };
  try {
    const keys = new ProviderKeys(dir, storage, providers);
    await Promise.all([keys.save('groq', 'first'), keys.save('groq', 'second'), keys.save('gemini', 'other')]);
    await assert.rejects(keys.save('local', 'no'), /Unknown/);
    await assert.rejects(keys.save('groq', '  '), /Enter/);
    const reopened = new ProviderKeys(dir, storage, providers);
    assert.equal(await reopened.read('groq'), 'second');
    assert.equal(await reopened.read('gemini'), 'other');
    assert.equal(await reopened.read('local'), '');
    assert.equal(fs.readdirSync(dir).some(name => name.endsWith('.tmp')), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('provider-key replacement retries short Windows rename locks', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-keys-lock-'));
  const destination = path.join(dir, 'provider-groq.bin');
  const storage = {
    encryptStringAsync: async value => Buffer.from('test:' + value),
    decryptStringAsync: async bytes => ({ result: bytes.toString().slice(5) })
  };
  const realRename = fs.promises.rename;
  let attempts = 0;
  fs.promises.rename = async (source, target) => {
    if (target === destination && attempts++ < 2) {
      const error = new Error('Temporary Windows file lock');
      error.code = 'EPERM';
      throw error;
    }
    return realRename(source, target);
  };
  try {
    const keys = new ProviderKeys(dir, storage, { groq: {} });
    await keys.save('groq', 'test-key');
    assert.equal(attempts, 3);
    assert.equal(await keys.read('groq'), 'test-key');
    assert.deepEqual(fs.readdirSync(dir), ['provider-groq.bin']);
  } finally {
    fs.promises.rename = realRename;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('reset removes chat database and renderer data while preserving keys and settings', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scold-reset-'));
  try {
    const names = ['chats.sqlite', 'chats.sqlite-wal', 'chats.sqlite-shm', 'settings.json', 'provider-groq.bin'];
    for (const name of names) fs.writeFileSync(path.join(dir, name), name);
    let cleared = false;
    await resetLocalData(dir, { clearStorageData: async options => {
      assert.ok(options.storages.includes('localstorage')); cleared = true;
    } });
    assert.equal(cleared, true);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['provider-groq.bin', 'settings.json']);
    fs.writeFileSync(path.join(dir, 'chats.sqlite'), 'keep if renderer reset fails');
    await assert.rejects(resetLocalData(dir, { clearStorageData: async () => { throw new Error('failed'); } }), /failed/);
    assert.equal(fs.existsSync(path.join(dir, 'chats.sqlite')), true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
