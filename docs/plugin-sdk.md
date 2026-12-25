# Contributor plugin SDK

Scold loads JavaScript tools bundled in the plugins directory at startup. Contributors can add a .js module there and export a tool or an array of tools. The planner receives the tool descriptions and input fields, and calls them through plugin_run. The existing text.statistics and text.sort_lines tools provide working examples.

## Define a tool

~~~js
const { defineTool } = require('../plugin-sdk');

module.exports = defineTool({
  name: 'example.word_count',
  description: 'Count words in supplied text.',
  effect: 'read',
  input: {
    text: { type: 'string', required: true, maxLength: 16000 }
  },
  async run({ text }, { signal }) {
    if (signal?.aborted) throw new Error('Request cancelled.');
    return { words: (text.match(/\S+/g) || []).length };
  }
});
~~~

Names use a lowercase namespace and tool name separated by a dot. Input fields support string, number and boolean, with optional required, enum and maxLength properties. Unknown fields and invalid values are rejected. Return a JSON-serializable result up to 24,000 characters. Long operations should observe the supplied abort signal.

Use effect read for a read operation and write for a change. The planner treats plugin actions conservatively in its retry ledger. In Ask mode, the normal task review applies. In Act mode, tools run as part of the requested task. Implement any operation-specific confirmation or user selection needed by an integration in the tool's workflow.

## Add an integration

Place the module directly inside plugins. The build includes plugins/**/*.js. Keep connection setup and credentials in the existing main-process integration layer where appropriate. The SDK loads contributor code into the main process, so installed modules must be reviewed as application code. Runtime installation of downloaded modules is not supported.

Add tests that cover valid input, invalid input, cancellation and the result shape. Run npm test and npm run regression:tasks. Restart Scold and request the tool by describing its purpose. The planner can select it when its description and arguments match the goal.
