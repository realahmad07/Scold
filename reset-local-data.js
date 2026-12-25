'use strict';
const fs = require('node:fs');
const path = require('node:path');

async function resetLocalData(directory, browserSession) {
  await browserSession.clearStorageData({
    storages: ['localstorage', 'indexdb', 'websql', 'serviceworkers', 'cachestorage']
  });
  for (const name of ['chats.sqlite', 'chats.sqlite-wal', 'chats.sqlite-shm', 'chats.sqlite-journal']) {
    fs.rmSync(path.join(directory, name), { force: true });
  }
}
module.exports = { resetLocalData };
