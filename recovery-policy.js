'use strict';
const readOnly = new Set(['find_apps', 'browser_search', 'browser_navigate', 'browser_read_page', 'browser_tabs',
  'read_folder_file', 'read_office_document', 'read_clipboard', 'parallel_analyze', 'connector_read', 'research_sources']);
function recoveryAdvice(step, error) {
  const safeRead = readOnly.has(step?.tool) && (step.tool !== 'browser_tabs' || step.args?.action === 'list');
  const temporary = /timeout|timed out|temporar|disconnected|429|503|unavailable/i.test(String(error?.message || error));
  return {
    retry: safeRead && temporary,
    uncertain: !safeRead,
    instruction: !safeRead ? 'The action may have partially completed. Inspect the outcome before any repeat.'
      : temporary ? 'A read failed temporarily. Try a different route or retry once after a short delay.'
        : 'The read failed. Inspect the error and choose another approach.'
  };
}
if (typeof module === 'object' && module.exports) module.exports = { recoveryAdvice };
else globalThis.ScoldRecovery = { recoveryAdvice };
