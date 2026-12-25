'use strict';
const { defineTool } = require('../plugin-sdk');
module.exports = [
  defineTool({
    name: 'text.statistics',
    description: 'Count words, characters and lines in supplied text.',
    input: { text: { type: 'string', required: true, maxLength: 16000 } },
    run: ({ text }) => ({ characters: [...text].length, words: (text.match(/\S+/g) || []).length,
      lines: text ? text.split(/\r?\n/).length : 0 })
  }),
  defineTool({
    name: 'text.sort_lines',
    description: 'Sort supplied lines alphabetically and optionally remove duplicates.',
    input: { text: { type: 'string', required: true }, unique: { type: 'boolean' } },
    run: ({ text, unique }) => {
      let lines = text.split(/\r?\n/);
      if (unique) lines = [...new Set(lines)];
      return { text: lines.sort((a,b) => a.localeCompare(b)).join('\n') };
    }
  })
];
