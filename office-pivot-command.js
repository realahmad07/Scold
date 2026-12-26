'use strict';

const RANGE = '[A-Z]{1,3}[1-9]\\d{0,6}:[A-Z]{1,3}[1-9]\\d{0,6}';

function parsePivotCommand(command) {
  const text = String(command || '').trim();
  const expression = new RegExp('^pivot\\s+([^!\\r\\n]{1,80})!(' + RANGE + ')\\s*=>\\s*([^!\\r\\n]{1,80})!(' + RANGE + ')\\s*\\|\\s*rows?=([^|\\r\\n]{1,128})\\s*\\|\\s*values?=([^|\\r\\n]{1,400})$', 'i');
  const match = text.match(expression);
  if (!match) return null;
  const dataFields = match[6].split(',').map(entry => {
    const parts = entry.trim().match(/^(.+?)\s*:\s*(sum|count|average|min|max)$/i);
    return parts ? { field: parts[1].trim(), function: parts[2].toLowerCase() } : null;
  });
  if (!match[5].trim() || dataFields.length < 1 || dataFields.length > 4 ||
      dataFields.some(field => !field || !field.field || field.field.length > 128)) return null;
  return {
    type: 'create_pivot_table',
    sheet: match[1].trim(),
    range: match[2].toUpperCase(),
    destinationSheet: match[3].trim(),
    outputRange: match[4].toUpperCase(),
    rowField: match[5].trim(),
    dataFields
  };
}

if (typeof module !== 'undefined' && module.exports) module.exports = { parsePivotCommand };
