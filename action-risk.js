(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScoldActionRisk = api;
})(globalThis, function () {
'use strict';
// Decides which actions still need a person in "Act and report" mode: sending,
// deleting and paying. Entering credentials is always refused elsewhere.
const words = {
  pay: String.raw`buy|buy now|purchase|pay|pay now|(?:make|submit|confirm) payment|place (?:your |my |the )?order|order now|(?:confirm|complete) (?:order|purchase)|subscribe|donate|transfer|send money|withdraw|place bid` +
    '|comprar|pagar|realizar pedido|acheter|payer|commander|kaufen|bezahlen|zahlungspflichtig bestellen|finalizar compra' +
    '|خریدیں|ادائیگی کریں|شراء|دفع|ادفع|खरीदें|भुगतान करें',
  delete: String.raw`delete|remove(?! filters?)|erase|empty (?:trash|recycle bin|bin)|clear all|uninstall|format|wipe|factory reset|reset this pc|close account|deactivate|cancel (?:subscription|membership|order|booking)|permanently delete` +
    '|eliminar|borrar|supprimer|löschen|entfernen|excluir|apagar|حذف|حذف کریں|हटाएं|मिटाएं|डिलीट',
  send: String.raw`send|send now|submit|publish|post|tweet|reply all|book|book now|reserve|confirm booking|rsvp|invite|grant access|sign and submit` +
    '|enviar|publicar|envoyer|publier|senden|absenden|veröffentlichen|بھیجیں|شائع کریں|إرسال|ارسال|نشر|भेजें|प्रकाशित करें'
};
const bounded = source => new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${source})(?![\p{L}\p{N}])`, 'iu');
const leading = source => new RegExp(String.raw`^[^\p{L}\p{N}]*(?:yes,? |confirm (?:and )?|click to )?(?:${source})(?![\p{L}\p{N}])`, 'iu');
const order = ['pay', 'delete', 'send'];
const inLabel = Object.fromEntries(order.map(kind => [kind, bounded(words[kind])]));
const startsLabel = Object.fromEntries(order.map(kind => [kind, leading(words[kind])]));
const goals = {
  pay: /\b(?:buy|purchase|pay|order|checkout|check out|subscribe|donate|transfer|send (?:\$|£|€|money))\b/i,
  delete: /\b(?:delete|remove|erase|uninstall|wipe|empty|clear|cancel my|close my)\b/i,
  send: /\b(?:send|submit|publish|post|tweet|reply|message|email|e-mail|text|whatsapp|book|reserve|invite|share|rsvp|apply)\b/i
};
const generic = /^(?:ok|okay|yes|confirm|proceed|accept|agree|agree and continue|i agree|si|sí|oui|ja|ہاں|ठीक है)$/i;

function goalRisk(goal) {
  const text = String(goal || '');
  return order.find(kind => goals[kind].test(text) || inLabel[kind].test(text)) || null;
}
// A short control name, or a longer one that opens with the verb, is an action.
// "Blog post about cats" or "Payment methods" is navigation.
function labelRisk(label) {
  const text = String(label || '').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const short = text.split(' ').length <= 3;
  return order.find(kind => startsLabel[kind].test(text) || short && inLabel[kind].test(text) &&
    !/^(?:about|how to|new|all|my|recent|view|see|edit|manage|show|open|search|last|next|previous|draft|undo)\b/i.test(text)) || null;
}
function classifyControl({ label = '', goal = '', submit = false, href = '' } = {}) {
  const direct = labelRisk(label);
  // A plain link navigates; only a button or a form can commit by itself.
  if (direct && !(href && !submit && String(label).trim().split(/\s+/).length > 3)) return direct;
  const text = String(label || '').trim();
  if (generic.test(text) || submit && !text) return goalRisk(goal);
  return null;
}
// Enter can send a chat message or submit a form without naming a button.
function classifyKey({ key = '', goal = '', submitLabel = '', label = '', inForm = false, multiline = false } = {}) {
  const name = String(key).toUpperCase().replace(/\s+/g, '').replace('CONTROL', 'CTRL');
  if (/(?:^|\+)DEL(?:ETE)?$/.test(name)) return goalRisk(goal) === 'delete' ? 'delete' : null;
  if (!/(?:^|\+)(?:ENTER|RETURN)$/.test(name)) return null;
  const direct = labelRisk(submitLabel) || labelRisk(label);
  if (direct) return direct;
  const risk = goalRisk(goal);
  if (!risk || risk === 'delete' || /SHIFT\+/.test(name)) return null;
  return multiline || name !== 'ENTER' || inForm && !submitLabel ? risk : null;
}
// Drafts, notes and files can be reviewed later. Slack and Teams deliver at once.
function connectorRisk(name) { return ['slack', 'teams'].includes(String(name || '').toLowerCase()) ? 'send' : null; }
// Payments always ask. The person can turn the other questions off.
function mustAsk(kind, preferences = {}) { return !!kind && (kind === 'pay' || preferences?.askIrreversible !== false); }
const phrases = { pay: 'spend money or place an order', delete: 'delete or remove something', send: 'send, submit or publish something' };
function describeRisk(kind) { return phrases[kind] || 'do something that may not be undoable'; }
return { goalRisk, labelRisk, classifyControl, classifyKey, connectorRisk, mustAsk, describeRisk };
});
