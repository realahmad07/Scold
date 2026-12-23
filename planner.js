const { ipcMain } = require('electron');
const { requestModel, providerDestination } = require('./model-client');
function registerPlanner({ readSettings, modelKey }) {
  ipcMain.handle('fluffy:agent:plan', async (_event, payload) => {
    const settings = readSettings(), prompt = String(payload?.prompt || '').trim().slice(0, 16000);
    if (!prompt) throw new Error('Enter a request first.');
    const instructions = [
      'You are Fluffy Scold, a general-purpose Windows desktop agent. Return JSON only.',
      'Use this shape: {"reply":"brief explanation","steps":[{"tool":"name","args":{}}],"continue":false}.',
      'Available tools are create_artifact, pick_file, pick_folder, read_folder_file, open_app, and open_url.',
      'create_artifact args are {"kind":"document","title":"...","body":"..."}, or {"kind":"presentation","title":"...","slides":[{"title":"...","bullets":["..."],"notes":"..."}]}, or {"kind":"spreadsheet","title":"...","rows":[["..."]]} . Include complete, useful content.',
      'pick_file and pick_folder have empty args and ask the user to choose a local item. read_folder_file takes {"name":"exact file name"} from the previously selected folder.',
      'open_app takes {"name":"notepad|calculator|word|excel|powerpoint|explorer|choose"}. open_url takes {"url":"https://example.com"}.',
      'Use at most five steps. If a step reads a file or lists a folder, put it last and set continue to true so the next turn can use its result.',
      'Use only observed results for claims about completed actions. If no tool is needed, return an empty steps array and answer in reply.',
      'Use the requested personality: ' + (settings.personality || 'adaptive') + '.'
    ].join('\n');
    const history = (Array.isArray(payload?.history) ? payload.history : []).slice(-12).map(item => ({
      role: item.role === 'assistant' ? 'assistant' : 'user', content: String(item.content || '').slice(0, 8000)
    }));
    const observations = (Array.isArray(payload?.observations) ? payload.observations : []).slice(-8).map(item => String(item).slice(0, 24000));
    const input = 'Request:\n' + prompt + (observations.length ? '\n\nCompleted steps and selected content:\n' + observations.join('\n\n') : '');
    const output = await requestModel(settings, await modelKey(settings), instructions, [...history, { role: 'user', content: input }]);
    return { output, provider: providerDestination(settings) };
  });
}
module.exports = { registerPlanner };
