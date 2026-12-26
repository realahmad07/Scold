(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DesktopSafety = api;
})(globalThis, function () {
'use strict';

const highImpactControl = /\b(send|submit|purchase|buy|checkout|pay|payment|transfer|delete|remove|publish|post|book|booking|share|grant access|revoke access|invite|change password|security setting|permission change|confirm order)\b/i;
const credentialControl = /\b(password|passcode|one.?time.?code|otp|recovery code|private key|secret key|api key|cvv|card number|bank login)\b/i;
const secretValue = /(?:\b(?:sk-[A-Za-z0-9_-]{16,}|gsk_[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,})\b|\b(?:api[_ -]?key|secret|token|password)\s*[:=]\s*\S{8,})/i;

function contains(point, item) {
  return Number.isFinite(point?.x) && Number.isFinite(point?.y) &&
    point.x >= item.x && point.y >= item.y && point.x < item.x + item.width && point.y < item.y + item.height;
}

function targetFor(action, elements = []) {
  if (Number.isInteger(action?.elementId)) {
    const target = elements.find(item => item.id === action.elementId && item.name === action.expectedName);
    if (target) return target;
  }
  if (Number.isFinite(action?.x) && Number.isFinite(action?.y)) {
    return elements.filter(item => contains(action, item))
      .sort((a, b) => (a.width * a.height) - (b.width * b.height))[0] || null;
  }
  return null;
}

function inspectDesktopActions(actions, elements = []) {
  if (!Array.isArray(actions)) return [];
  const reviews = [];
  actions.forEach((action, index) => {
    const target = targetFor(action, elements);
    const label = String(target?.name || action?.expectedName || '').trim().slice(0, 160);
    const credentialField = (action?.type === 'uia_type' || action?.type === 'type') && credentialControl.test(label);
    const credentialValue = (action?.type === 'uia_type' || action?.type === 'type') && secretValue.test(String(action?.text || ''));
    if (credentialField || credentialValue) {
      reviews.push({ index, kind: 'blocked', target, targetName: label,
        reason: credentialField ? 'Scold will not enter passwords, access codes, payment details or secret keys.' : 'Scold will not type content that looks like a password or secret key.' });
    } else if (target && highImpactControl.test(label)) {
      reviews.push({ index, kind: 'confirm', target, targetName: label,
        actionType: String(action?.type || 'action'), action });
    }
  });
  return reviews;
}

async function executeWithSensitiveReview(actions, reviews, { confirm, revalidate, execute } = {}) {
  if (!Array.isArray(actions) || typeof confirm !== 'function' || typeof revalidate !== 'function' || typeof execute !== 'function')
    throw new Error('Sensitive desktop action review is not configured.');
  const blocked = reviews.find(item => item.kind === 'blocked');
  if (blocked) throw new Error(blocked.reason);
  let completed = 0, start = 0;
  for (const review of reviews.filter(item => item.kind === 'confirm')) {
    if (review.index > start) {
      await execute(actions.slice(start, review.index), start);
      completed = review.index;
    }
    if (!await confirm(review)) throw new Error('The sensitive action was cancelled. No further inputs were sent.');
    if (!await revalidate(review)) throw new Error('The exact control changed after approval. Capture a fresh preview before continuing.');
    await execute([actions[review.index]], review.index);
    completed = review.index + 1;
    start = completed;
  }
  if (start < actions.length) {
    await execute(actions.slice(start), start);
    completed = actions.length;
  }
  return completed;
}

function sameTarget(original, current, tolerance = 8) {
  if (!original || !current || original.name !== current.name || original.role !== current.role) return false;
  return ['x', 'y', 'width', 'height'].every(key => Number.isFinite(original[key]) && Number.isFinite(current[key]) &&
    Math.abs(original[key] - current[key]) <= tolerance);
}

return { inspectDesktopActions, executeWithSensitiveReview, sameTarget, findTargetForAction: targetFor, highImpactControl, credentialControl };
});
