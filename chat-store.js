'use strict';
const { DatabaseSync } = require('node:sqlite');

// Only conversation messages and archives live here. Settings and credentials
// remain in their existing stores.
class ChatStore {
  constructor(filename) {
    this.db = new DatabaseSync(filename);
    const version = this.db.prepare('PRAGMA user_version').get().user_version;
    if (version > 1) { this.db.close(); throw new Error('Chat database is from a newer Scold version.'); }
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 3000;
      CREATE TABLE IF NOT EXISTS chat_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS conversations (space_id TEXT PRIMARY KEY, messages TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS archives (id TEXT PRIMARY KEY, position INTEGER NOT NULL, data TEXT NOT NULL);
      PRAGMA user_version = 1;
    `);
    this.readConversation = this.db.prepare('SELECT messages FROM conversations WHERE space_id = ?');
    this.writeConversation = this.db.prepare('INSERT OR REPLACE INTO conversations (space_id, messages) VALUES (?, ?)');
    this.readMeta = this.db.prepare('SELECT value FROM chat_meta WHERE key = ?');
    this.writeMeta = this.db.prepare('INSERT OR REPLACE INTO chat_meta (key, value) VALUES (?, ?)');
  }
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); this.db.exec('COMMIT'); return result; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  spaceId(value) {
    if (typeof value !== 'string' || !value.trim() || value.length > 160) throw new Error('Invalid Space ID.');
    return value;
  }
  encode(value) {
    if (!Array.isArray(value)) throw new Error('Chat data must be a list.');
    const json = JSON.stringify(value);
    if (Buffer.byteLength(json) > 8 * 1024 * 1024) throw new Error('Chat data is too large.');
    return json;
  }
  getConversation(id) {
    const row = this.readConversation.get(this.spaceId(id));
    return row ? JSON.parse(row.messages) : null;
  }
  setConversation(id, messages) {
    this.writeConversation.run(this.spaceId(id), this.encode(messages));
  }
  deleteConversation(id) {
    this.db.prepare('DELETE FROM conversations WHERE space_id = ?').run(this.spaceId(id));
  }
  getArchives() {
    return this.db.prepare('SELECT data FROM archives ORDER BY position, id').all().map(row => JSON.parse(row.data));
  }
  setArchives(items) {
    this.encode(items);
    const rows = items.slice(0, 10);
    if (rows.some(item => !item || typeof item.id !== 'string' || !item.id || item.id.length > 160)) throw new Error('Invalid archive ID.');
    this.transaction(() => {
      this.db.exec('DELETE FROM archives');
      const insert = this.db.prepare('INSERT INTO archives (id, position, data) VALUES (?, ?, ?)');
      rows.forEach((item, index) => insert.run(item.id, index, JSON.stringify(item)));
    });
  }
  legacyImported() { return !!this.readMeta.get('legacy_imported'); }
  markLegacyCleaned() { this.writeMeta.run('legacy_cleaned', '1'); }
  importLegacy(data = {}) {
    if (this.legacyImported()) return;
    this.transaction(() => {
      for (const entry of Array.isArray(data.conversations) ? data.conversations : []) {
        if (!entry || this.getConversation(entry.spaceId) !== null) continue;
        this.setConversation(entry.spaceId, entry.messages);
      }
      if (!this.getArchives().length && Array.isArray(data.archives)) {
        const insert = this.db.prepare('INSERT INTO archives (id, position, data) VALUES (?, ?, ?)');
        this.encode(data.archives);
        data.archives.slice(0, 10).forEach((item, index) => {
          if (!item || typeof item.id !== 'string' || !item.id || item.id.length > 160) throw new Error('Invalid archive ID.');
          insert.run(item.id, index, JSON.stringify(item));
        });
      }
      this.writeMeta.run('legacy_imported', '1');
    });
  }
  clearChats() {
    this.transaction(() => {
      this.db.exec('DELETE FROM conversations; DELETE FROM archives;');
      // Prevent old renderer storage from restoring deleted chats.
      this.writeMeta.run('legacy_imported', '1');
    });
  }
  close() { this.db.close(); }
}
module.exports = { ChatStore };
