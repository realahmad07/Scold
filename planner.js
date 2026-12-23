const { ipcMain } = require('electron');
const { requestModel, providerDestination } = require('./model-client');
function registerPlanner({ readSettings, modelKey }) {
  ipcMain.handle('fluffy:agent:plan', async (_event, payload) => {
    const settings = readSettings(), prompt = String(payload?.prompt || '').trim().slice(0, 16000);
    if (!prompt) throw new Error('Enter a request first.');
    const instructions = [
      'You are Fluffy Scold, a general-purpose Windows desktop agent. Return JSON only.',
      'Use this shape: {"reply":"brief explanation","steps":[{"tool":"name","args":{}}],"continue":false}.',
      'Available tools are create_artifact, pick_file, pick_folder, read_folder_file, write_folder_file, create_folder_artifact, read_clipboard, write_clipboard, open_app, and open_url.',
      'Office tools are pick_office_document, read_office_document, edit_office_document, and save_office_document. They work with the open Word, Excel, or PowerPoint file selected by the user.',
      'pick_office_document and read_office_document take empty args. Use pick_office_document to let the user choose a file unless a selected Office file is already supplied. Put reads last and set continue to true.',
      'edit_office_document takes one of {"type":"append_text","text":"..."}, {"type":"replace_text","find":"unique exact text","replacement":"..."}, {"type":"set_cells","sheet":"Sheet1","cells":[{"address":"B2","value":42},{"address":"C2","formula":"=B2*2"}]}, or {"type":"append_slide","title":"...","bullets":["..."]}. Word supports text edits, Excel supports cells, and PowerPoint supports adding slides.',
      'save_office_document takes {"saveAs":false} to save in place, or {"saveAs":true} to choose a new file. Only save when the user asks. Edits and saves always require a local approval.',
      'create_artifact args are {"kind":"document","title":"...","body":"..."}, or {"kind":"presentation","title":"...","slides":[{"title":"...","bullets":["..."],"notes":"..."}]}, or {"kind":"spreadsheet","title":"...","rows":[["..."]]} . Include complete, useful content.',
      'pick_file and pick_folder have empty args and ask the user to choose a local item. read_folder_file takes {"name":"exact file name"} from the previously selected folder.',
      'For work saved directly in a folder, first use pick_folder and wait for its result. write_folder_file takes {"name":"notes.md","content":"complete file content"} for txt, md, csv, or json. Read an existing file before proposing a replacement.',
      'create_folder_artifact takes {"name":"report.docx","artifact":{"kind":"document","title":"...","body":"..."}}. It also accepts presentation with pptx or spreadsheet with xlsx. Use a new file name for exported artifacts.',
      'Folder writes use only the user-selected folder. Never repeat a completed write. If a step needs the selected folder or file contents, put the read step last and continue in the next round.',
      'read_clipboard takes empty args and reads text when the user asks to use clipboard content. Put it last and continue in the next round. write_clipboard takes {"text":"..."} and copies the specified text.',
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
