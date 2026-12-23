# Workflows

## Open and speak

Click the cloud or press Ctrl+Shift+Space. Click the microphone or press Ctrl+Shift+D to toggle Windows dictation. Interim text appears near the input. Final text is inserted into the composer so you can edit it before sending. Settings can enable spoken replies when a matching local voice is available.

## Connected tools

Choose **Connected tools** and a mode in the composer.

| Mode | Behavior |
| --- | --- |
| Ask first | Show the proposed steps and wait for the user to run them. |
| Act and report | Run the proposed supported steps and show progress. |
| Plan only | Display the proposal without running its steps. |

A task can choose a local file, list a selected folder, read a file from that folder, open a supported Windows app, or open a web link. The Windows app chooser can also open an application selected by the user.

For a request such as “Choose a report and summarize it,” the file picker opens first. The agent displays the extracted text and names the model destination. Select **Send content and continue** to include it in the next planning round. Stop or cancel the picker to end the task.

## Work in a folder

Ask the agent to choose a working folder and create a file there. Select the folder in the Windows picker, then approve its listing for the next planning round. The agent can read a supported file from that folder before preparing an output.

- In **Ask first**, review the proposed content and choose **Create file**.
- In **Act and report**, a new file can be created after the plan is displayed.
- Replacing a TXT, Markdown, CSV, or JSON file always shows the proposed content and requires **Replace file**. Expand **Current content** to compare it.
- A new Word, PDF, PowerPoint, or Excel file requires an unused name. Existing exported files are left unchanged.

The selected folder remains available until another folder is chosen or the app closes. Use **Plan only** to see the proposal without running its steps.

## Use the clipboard

Ask “Summarize the text on my clipboard” or “Copy the result to my clipboard.” Before clipboard text is sent to the model, review the local preview and choose **Send content and continue**. Copying new text replaces the current clipboard contents. Ask first mode displays the text for approval.

## Create and save artifacts

Ask for a document, presentation, or spreadsheet and allow the creation step. Edit the title and content directly in the conversation.

- Documents export to DOCX, PDF, TXT, or Markdown.
- Presentations export to PPTX with slide titles, bullets, and optional speaker notes. Use the slide controls to move between slides or add one.
- Spreadsheets export to XLSX. Separate cells with tabs and rows with newlines in the editor.

Choose **Save file** to select the destination. Creating an artifact does not automatically write a file to disk.

## On-screen control

Open the target app, choose **On-screen control**, refresh the window list, and select one window. Enter a task and send it.

1. Review the preview and the model destination.
2. Choose **Share preview and continue** to ask the model for the next step.
3. In Ask first mode, review the action list and choose **Run these steps**. Plan only displays the suggested actions and any available click markers.
4. Review the next preview before sharing it. Stop the task whenever the stop control is available.

Local commands such as “scroll down,” “press tab,” “type hello,” and “click at 200, 120” can run in the chosen window without a model request. Their previews remain on the PC.

You can also use “double click at 200, 120,” “right click at 200, 120,” “drag from 100, 120 to 400, 120,” “press ctrl+f,” or “scroll down at 200, 120.” Coordinates use the preview image. For AI-proposed typing, Ask first displays the text to be entered.

Some app interactions require the user to complete a step. The controller operates on the selected foreground window and may move the pointer. Minimized windows and some application surfaces may not produce a usable preview.

If another window covers the proposed pointer position, move it aside and retry. Use **Stop after this step** while an action batch is running to prevent further rounds.

If a preview is blank, Fluffy can try a second local capture of the selected window. Restore the app if it is minimized. Some applications may still return no usable preview.

## Conversations

Open **History** to start a new conversation or restore an archive. Starting a new conversation archives the current one when it contains a user message. Up to ten archives are retained locally. Save important artifacts to files for durable copies.

## Troubleshooting

- If no model is configured, open Settings and enter a provider and model. Local providers need a running compatible server.
- If a model cannot read images, choose an image-capable model for on-screen tasks.
- If dictation does not start, check the installed Windows speech language and microphone. Windows dictation with Win+H is an alternative.
- If a PDF yields no text, it may be scanned. Convert it to searchable text before selecting it.
- If an application is absent from the built-in list, use the application chooser.
