'use strict';
// One managed browser can host independent task tabs. Commands are serialized
// because the controller has one active CDP attachment at a time.
class BrowserSessions {
  constructor(controller) {
    this.controller = controller; this.sessions = new Map(); this.queue = Promise.resolve();
  }
  run(payload) {
    const operation = this.queue.then(() => this.perform(payload || {}));
    this.queue = operation.catch(() => {});
    return operation;
  }
  async perform(payload) {
    const id = String(payload.sessionId || 'default').slice(0, 100);
    if (payload.type === 'session_close') {
      const session = this.sessions.get(id);
      if (!session) return { closed: false };
      for (const targetId of session.tabs) {
        try { await this.controller.connection?.send('Target.closeTarget', { targetId }); } catch {}
      }
      this.sessions.delete(id);
      if (session.tabs.has(this.controller.targetId) && this.controller.connection) {
        const target = await this.controller.connection.send('Target.createTarget', { url: 'about:blank' });
        await this.controller.attach(target.targetId);
      }
      return { closed: true };
    }
    const browser = payload.browser;
    const previousBrowser = this.controller.browserName;
    await this.controller.ensure(browser);
    if (previousBrowser !== this.controller.browserName) this.sessions.clear();
    let session = this.sessions.get(id);
    if (!session) {
      if (this.sessions.size >= 32) throw new Error('All 32 browser task sessions are active. Finish or close a task session first.');
      let targetId = this.controller.targetId;
      if (this.sessions.size) {
        const target = await this.controller.connection.send('Target.createTarget', { url: 'about:blank' });
        targetId = target.targetId;
      }
      session = { targetId, tabs: new Set([targetId]), lastUsed: Date.now() };
      this.sessions.set(id, session);
    }
    session.lastUsed = Date.now();
    if (this.controller.targetId !== session.targetId) {
      try { await this.controller.attach(session.targetId); }
      catch {
        // The user closed this tab. Continue in another tab of the same task.
        session.tabs.delete(session.targetId);
        const open = new Set((await this.controller.tabs('list')).map(tab => tab.id));
        for (const id of session.tabs) if (!open.has(id)) session.tabs.delete(id);
        if (!session.tabs.size) session.tabs.add((await this.controller.connection.send('Target.createTarget', { url: 'about:blank' })).targetId);
        session.targetId = session.tabs.values().next().value;
        await this.controller.attach(session.targetId);
      }
    }
    if (payload.type === 'record_start') return this.controller.startRecording();
    if (payload.type === 'record_stop') return this.controller.stopRecording();
    if (payload.type === 'tabs') {
      if (payload.action === 'new') {
        if (session.tabs.size >= 12) throw new Error('A browser task can use up to 12 tabs. Close a tab before opening another.');
        const target = await this.controller.connection.send('Target.createTarget', { url: 'about:blank' });
        session.tabs.add(target.targetId); session.targetId = target.targetId;
        await this.controller.attach(target.targetId);
      } else if (payload.action === 'switch') {
        if (!session.tabs.has(payload.targetId)) throw new Error('That tab belongs to another task or is closed. No action was run.');
        session.targetId = payload.targetId;
        await this.controller.attach(payload.targetId);
      } else if (payload.action === 'close') {
        const targetId = payload.targetId || session.targetId;
        if (!session.tabs.has(targetId)) throw new Error('That tab belongs to another task.');
        await this.controller.connection.send('Target.closeTarget', { targetId });
        session.tabs.delete(targetId);
        if (!session.tabs.size) {
          const target = await this.controller.connection.send('Target.createTarget', { url: 'about:blank' });
          session.tabs.add(target.targetId);
        }
        session.targetId = session.tabs.values().next().value;
        await this.controller.attach(session.targetId);
      } else if (payload.action !== 'list') throw new Error('Unknown tab action.');
      return (await this.controller.tabs('list')).filter(tab => session.tabs.has(tab.id));
    }
    try { return await this.controller.action(payload); }
    finally { session.targetId = this.controller.targetId; session.tabs.add(session.targetId); }
  }
  async close() {
    try { await this.controller.connection?.send('Browser.close'); } catch {}
    this.controller.connection?.close(); this.sessions.clear();
  }
}
module.exports = { BrowserSessions };
