(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScoldDirect = api;
})(globalThis, function () {
'use strict';
// One plain command for the selected window, such as "click Save" or "type Ali into
// Name". It runs without a model only when exactly one visible control has that name.
// Anything else goes to the model, and the usual action reviews still apply.
const pressable = ['button', 'splitbutton', 'hyperlink', 'menuitem', 'tabitem', 'checkbox', 'radiobutton', 'listitem', 'treeitem'];
const kinds = { button: ['button', 'splitbutton'], link: ['hyperlink'], tab: ['tabitem'], checkbox: ['checkbox'], option: ['radiobutton', 'listitem'], 'menu item': ['menuitem'] };
const severalSteps = /[;\n]|\b(?:and|then|after|before|until|unless|if|when|verify|check that|make sure)\b/i;
const name = value => String(value || '').toLowerCase().replace(/&(?=\w)/g, '').replace(/[“”"'‘’]/g, '').replace(/(?:\.{3}|…|[:*.!?])+\s*$/, '').replace(/\s+/g, ' ').trim();

function parseDirect(input) {
  const text = String(input || '').trim()
    .replace(/^(?:(?:hey |ok |okay )?(?:scold|fluffy),?\s+)?(?:please\s+)?(?:in the selected (?:windows )?(?:app|window),?\s+)?(?:please\s+)?/i, '').replace(/(?:\s+please)?[.!]?$/i, '');
  if (!text || text.length > 300) return null;
  const entry = text.match(/^(?:type|enter|write)\s+(["“])([^"”]+)["”]\s+in(?:to)?\s+(?:the\s+)?(.{1,80}?)(?:\s+(?:field|box))?$/i) ||
    text.match(/^(?:type|enter|write)\s+()(.+?)\s+into\s+(?:the\s+)?(.{1,80}?)(?:\s+(?:field|box))?$/i);
  if (entry) {
    if (severalSteps.test(entry[3]) || !entry[1] && severalSteps.test(entry[2])) return null;
    return { type: 'fill', text: entry[2], target: name(entry[3]) };
  }
  if (severalSteps.test(text)) return null;
  const press = text.match(/^(?:click|tap|press|select)(?:\s+on)?\s+(?:the\s+)?(.{1,80}?)(?:\s+(button|link|tab|checkbox|option|menu item))?$/i);
  return press && name(press[1]) ? { type: 'press', target: name(press[1]), kind: press[2]?.toLowerCase() || '' } : null;
}
function resolveDirect(input, elements) {
  const command = parseDirect(input);
  // Sixty labels is the most the helper lists, so a full list may hide a second match.
  if (!command || !command.target || !Array.isArray(elements) || elements.length >= 60) return null;
  const roles = command.type === 'fill' ? ['edit'] : kinds[command.kind] || pressable;
  const matches = elements.filter(item => item && Number.isInteger(item.id) && item.enabled !== false &&
    item.width > 0 && item.height > 0 && roles.includes(String(item.role || '').toLowerCase()) && name(item.name) === command.target);
  if (matches.length !== 1) return null;
  // Filling replaces what a field holds, so a tall editor is never filled this way.
  if (command.type === 'fill' && matches[0].height > 48) return null;
  const control = matches[0], label = String(control.name).slice(0, 80);
  const point = { x: Math.floor(control.x + control.width / 2), y: Math.floor(control.y + control.height / 2) };
  return command.type === 'fill'
    ? { status: 'continue', summary: 'Setting “' + label + '” to your text.', done: 'Set “' + label + '” to your text.',
      actions: [{ type: 'uia_type', elementId: control.id, expectedName: control.name, text: command.text, ...point }] }
    : { status: 'continue', summary: 'Pressing “' + label + '”.', done: 'Pressed “' + label + '”.',
      actions: [{ type: 'uia_click', elementId: control.id, expectedName: control.name, ...point }] };
}
return { parseDirect, resolveDirect };
});
