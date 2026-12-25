'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { BrowserSessions } = require('../browser-sessions');

function makeController() {
  const targets = new Set(['base']);
  const actions = [], attachments = [];
  let sequence = 0, closes = 0;
  const controller = {
    browserName: 'chrome', targetId: 'base',
    connection: {
      async send(method, payload = {}) {
        if (method === 'Target.createTarget') {
          const targetId = 'tab-' + ++sequence; targets.add(targetId); return { targetId };
        }
        if (method === 'Target.closeTarget') { targets.delete(payload.targetId); return { success: true }; }
        if (method === 'Browser.close') { closes++; return {}; }
        throw new Error('unexpected CDP method');
      },
      close() { closes++; }
    },
    async ensure(browser) {
      if (browser && browser !== this.browserName) {
        this.browserName = browser; targets.clear(); this.targetId = browser + '-base'; targets.add(this.targetId);
      }
    },
    async attach(targetId) {
      if (!targets.has(targetId)) throw new Error('unknown target');
      this.targetId = targetId; attachments.push(targetId);
    },
    async action(payload) { actions.push({ targetId: this.targetId, payload }); return this.targetId; },
    async tabs() { return [...targets].map(id => ({ id })); },
    async startRecording() { return { started: true }; },
    async stopRecording() { return { stopped: true }; }
  };
  return { controller, targets, actions, attachments, get closes() { return closes; } };
}

test('browser tasks stay isolated and reject closing another task tab', async () => {
  const fake = makeController(), sessions = new BrowserSessions(fake.controller);
  const alpha = await sessions.run({ sessionId: 'alpha', browser: 'chrome', type: 'navigate', url: 'https://example.com' });
  const beta = await sessions.run({ sessionId: 'beta', browser: 'chrome', type: 'navigate', url: 'https://example.org' });
  const alphaAgain = await sessions.run({ sessionId: 'alpha', browser: 'chrome', type: 'navigate', url: 'https://example.net' });
  assert.equal(alpha, 'base');
  assert.notEqual(beta, alpha);
  assert.equal(alphaAgain, alpha);
  await assert.rejects(sessions.run({ sessionId: 'alpha', browser: 'chrome', type: 'tabs', action: 'close', targetId: beta }), /belongs to another task/);
});

test('browser task tab limits and browser switching reset isolated sessions', async () => {
  const fake = makeController(), sessions = new BrowserSessions(fake.controller);
  await sessions.run({ sessionId: 'alpha', browser: 'chrome', type: 'tabs', action: 'list' });
  for (let index = 1; index < 12; index++) await sessions.run({ sessionId: 'alpha', browser: 'chrome', type: 'tabs', action: 'new' });
  await assert.rejects(sessions.run({ sessionId: 'alpha', browser: 'chrome', type: 'tabs', action: 'new' }), /up to 12 tabs/);
  await sessions.run({ sessionId: 'alpha', browser: 'edge', type: 'tabs', action: 'list' });
  assert.equal(sessions.sessions.size, 1);
  assert.equal(fake.controller.browserName, 'edge');
  await sessions.close();
  assert.equal(sessions.sessions.size, 0);
  assert.equal(fake.closes, 2);
});
