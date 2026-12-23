# Workflows

## Try a task

Use these prompts as templates; replace the bracketed details with your goal.

### Research and deliverables

- “Research [topic] using current official sources. Compare the findings, identify disagreements, and create a briefing with source links.”
- “Choose the spreadsheet I want to analyze. Explain its structure, check for missing values, calculate key metrics, and produce a summary.”
- “Create a six-slide presentation about [topic] for [audience]. Include speaker notes and verify that the story flows.”

### Full desktop and app-to-app work

1. In the composer settings, choose **Full desktop & app control**.
2. Choose **Entire display** to let Fluffy see the selected monitor, or choose one app under **App windows** to constrain the task to that window.
3. For a new workflow, choose **Ask before actions**. Review the screenshot and model destination, then choose **Share preview and continue**.
4. Review the proposed action list and choose **Run these steps**. Fluffy takes a new screenshot after the action batch before planning what to do next.

Try:

- “On this display, open the browser, find the official documentation for [topic], then switch to [app] and prepare a concise summary.”
- “Use Alt+Tab to move between the open apps. Find the [project] window, inspect its current state, and complete [task] in small verified steps.”
- “Debug the error visible on screen. Check the app, consult its official documentation in the browser, then return to the app and apply the fix.”
- “Organize the windows for [project]. Tell me what you plan to close or change before doing it.”

### Steer and take control

- Send a direction while Fluffy is waiting for the next desktop decision: “Change direction: use [different approach] and keep the original goal.”
- Select **Take control** to pause at a safe checkpoint. Fluffy hides its own chat and corner companion so you can operate the selected app yourself.
- Reopen Fluffy and select **Return control to Fluffy**. It captures the current display again and continues from the observed state.
- For sensitive actions, Fluffy hands control back rather than proceeding with sending, publishing, purchasing, deleting, booking, transferring, credential entry, or security/permission changes.

### Files, browser and Office

- “Choose a folder, read [file], and prepare a Word report in that folder. Show the content before writing it.”
- “Search YouTube for [artist and title] and play the closest match. Report whether playback was verified.”
- “Choose an open Word document with **Office**, replace [old text] with [new text], preview the edit, and wait for my approval before saving.”
- “Use the text on my clipboard to draft [response type], then show me the draft before copying it.”

### Recovery and longer tasks

Screen tasks save the prompt, selected target, completed progress, and queued directions in local app storage. A desktop action batch is marked as uncertain before it runs. If Scold closes during that batch, the next launch offers **Inspect and resume**. Fluffy captures the current display and reconciles the state before deciding whether another action is needed; it does not blindly replay the interrupted batch.

A screen task works in segments of up to 32 desktop input actions. At a segment checkpoint, it saves progress and pauses; choose **Return control to Fluffy** to continue in another segment. Tool-planning workflows are separately bounded to 24 planning rounds per segment.

## Open and speak

Click the animated Fluffy icon in the desktop corner or press Ctrl+Shift+Space. The companion stays available when you minimize or hide the frameless chat. Click the microphone or press Ctrl+Shift+D to toggle Windows dictation. Interim text appears near the input. Final text is inserted into the composer so you can edit it before sending. Settings can enable spoken replies when a matching local voice is available.

## Customize the companion

Open **Settings** and expand **Corner companion appearance**. Choose a local PNG, GIF, or WebP image up to 5 MB, or select **Use default** to restore the cloud. Choose a size and whether to animate the companion or show its status label. Save settings to apply the changes.

Drag the handle below the companion to move it. Its position and appearance are stored on this PC. Turning off animation freezes the image and stops the companion’s pose motion. The icon floats gently while idle and changes its movement and status accent for thinking, planning, working, listening, and completion. Windows reduced-motion preferences are also respected.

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

## Work with open Office files

Open a document in the desktop version of Word, Excel, or PowerPoint. Click **Office** in the agent, select the file, and choose **Preview file**. Review the extracted text and the provider destination before choosing **Use with next request**. The preview applies to one connected request. The file stays selected locally for later Office commands. Use **Remove** in the composer to clear the selection.

Ask the agent to change the selected file. Review the proposed edit and choose **Apply edit**. The change appears in the open Office application. Ask to save it when ready, then review the destination and choose **Save file**. Edits and saves always request approval, including in **Act and report** mode. **Plan only** leaves the file unchanged.

Local commands work without a model request. Choose a file with **Office** before sending a command. The selected file remains available for subsequent local commands. The same preview and approval steps apply.

~~~text
/office append Follow up on the proposal Friday.
/office replace Tuesday => Wednesday
/office cell Sheet1!B2 = 42
/office cell Sheet1!C2 = =B2*2
/office slide Project update | Timeline confirmed | Next review Friday
/office save
/office save as
~~~

Word replacement requires text that occurs exactly once. Excel accepts a single cell address in a local command. PowerPoint adds a title and bullet list at the end of the presentation. The model can propose changes to up to 100 Excel cells at once.

The connector reads text from the open application. Previews include up to 23,000 characters, with additional limits of 12 worksheets, 100 rows and 20 columns per used range, or 80 slides. Formatting, charts, and embedded objects are outside the text preview. A file in Protected View or an Office instance unavailable to the connector may not appear. Close Office dialogs and try again if the file is missing. Inspect the open file if an edit or save reports an error before retrying.

## Use the clipboard

Ask “Summarize the text on my clipboard” or “Copy the result to my clipboard.” Before clipboard text is sent to the model, review the local preview and choose **Send content and continue**. Copying new text replaces the current clipboard contents. Ask first mode displays the text for approval.

## Create and save artifacts

Ask for a document, presentation, or spreadsheet and allow the creation step. Edit the title and content directly in the conversation.

- Documents export to DOCX, PDF, TXT, or Markdown.
- Presentations export to PPTX with slide titles, bullets, and optional speaker notes. Use the slide controls to move between slides or add one.
- Spreadsheets export to XLSX. Separate cells with tabs and rows with newlines in the editor.

Choose **Save file** to select the destination. Creating an artifact does not automatically write a file to disk.

## Browser automation

Scold uses a dedicated Chrome or Edge profile for browser tasks. On the first browser task, Scold starts the managed browser. Sign in to websites manually in that profile; your normal browser profile is not accessed.

Try requests such as:

- "Search YouTube for Karan Aujla Kya Baat Aa and play the closest match."
- "Search the web for the official Python documentation about asyncio."
- "Read this article and summarize its main points."
- "Open a new browser tab and search for React documentation."
- "Pause the video in the browser."

Search, navigation, page reading and semantic clicks use the browser DOM rather than screenshot coordinates. Scold presents page content locally before it is sent to the selected model. Passwords, payment details and one-time codes are blocked. Send, submit, purchase, delete, publish, booking, transfer and confirmation controls require a separate approval.

YouTube search-and-play ranks visible non-promoted results by title and channel match. If no confident match exists, Scold returns candidates instead of guessing. Playback is reported as verified only when a video is playing and its current time has advanced.

See [Browser automation](browser-automation.md) for profile, privacy and compatibility details.

## Cloud tasks and mobile control

Cloud tasks run in a separately authorized Google Apps Script project, so scheduled Gmail and Calendar work can continue while the Windows PC is off. They do not control the Windows desktop. Follow [Cloud tasks and mobile control](cloud-agents.md) to install the runner and configure its model key.

After setup, open the generated private spreadsheet in Google Sheets on your phone and add a row to **Requests**. Enter the goal in **Message**, optionally set a repeat interval and read policy, then enter **start** in **Action** last. The **Tasks** and **Runs** tabs show task state and outcomes. Use new request rows to steer, pause, resume, cancel, or approve connector actions.

Available repeats include once, daily, weekly, and intervals such as every 15m or 2h. A one-minute Google trigger checks scheduled work, though Google may delay execution. A write to Gmail or Calendar needs an approval on each run. Choose `review` to decide whether connector results are shared with the model; choose `task` to authorize that sharing across that recurring task. Both policies still require approval for writes.

The coordinator can use two to four parallel workers for independent research. Workers can read approved Google sources, but only the coordinator can request a write. The runner, spreadsheet, model key, and task history remain separate from the Windows app. Anyone who can edit the spreadsheet can issue commands as the Google account that authorized the script.

## Full desktop and app-window control

Choose **Full desktop & app control**, then refresh the target list. The list is grouped into **Displays** and **App windows**. Select **Entire display** to work across one monitor, or choose a specific app window for a narrower target. Multi-monitor systems can select each display separately.

Before a full-display preview is captured or a desktop action batch runs, Scold temporarily hides its own chat and corner companion so they do not cover the target. They are restored afterward. The selected screenshot stays local until you select **Share preview and continue**.

1. Review the preview, target name, and model destination.
2. Choose **Share preview and continue** to send that image to the configured model.
3. In Ask first mode, review the proposed actions and select **Run these steps**. In Act and report mode, low-impact proposed actions run after the preview is shared.
4. Fluffy captures a fresh preview after each batch. The next plan is based on the observed screen rather than an assumption that the previous clicks worked.

The action set includes click, double-click, right-click, drag, text entry, scrolling, and keyboard shortcuts. Keyboard navigation includes **Alt+Tab** for app switching and **Alt+F4** for closing the foreground window; review those actions carefully. Coordinates refer to the displayed preview, not raw desktop pixels. The Windows helper maps them to the selected app window or display bounds.

You can send a new direction while the task is waiting for its next decision. If the direction arrives while a model request is in flight, Fluffy discards the stale plan and requests a fresh decision rather than executing a plan that no longer matches your goal.

Select **Take control** to pause at a safe checkpoint. Fluffy hides the chat and corner companion and leaves the computer to you. Reopen the chat and select **Return control to Fluffy**; it captures the current screen and continues from the updated state. The same task state is saved locally and can be offered for recovery after an app restart.

For security, Fluffy hands control back before potentially sensitive actions such as sending, submitting, purchasing, paying, transferring, deleting, publishing, booking, entering credentials, or changing security/permission settings. Do not ask the agent to type passwords, one-time codes, recovery codes, payment credentials, or private keys.

Local commands such as “scroll down,” “press tab,” “type hello,” and “click at 200, 120” can run in the chosen window or display without a model request. Their previews remain on the PC. For example: “double click at 200, 120,” “right click at 200, 120,” “drag from 100, 120 to 400, 120,” “press ctrl+f,” “press alt+tab,” or “scroll down at 200, 120.”

A desktop segment pauses after up to 32 input actions and saves progress. Select **Return control to Fluffy** to begin another segment. The task can continue through multiple segments, but it still depends on the local Windows session, model/API availability, and the target app being available. It is not a continuous video feed, remote cloud computer, or unattended scheduler. Some protected, elevated, minimized, or hardware-accelerated app surfaces may not provide a usable preview or accept input.

## Spaces and recent activity

Use **＋** beside Spaces to create a local Space for a project or recurring area of work. Give it a name and add instructions such as goals, background, preferred output format, or project conventions. Fluffy includes this user-authored text when planning browser/file tasks and selected-window tasks in that Space.

Each Space has its own conversation history. Spaces are stored on this PC, not in a cloud account. They do not automatically scan folders or infer project state. Select **Personal** for general work or switch to a named Space. Edit or delete a Space from the sidebar.

The Recent activity list records the last twelve requests with their Space and time. Selecting an item fills the composer with a continuation prompt; it does not silently resume or run the task.

## Chat window controls

The chat is frameless and can be hidden or minimized without closing the corner companion. Use the top-right controls to expand, minimize or hide it. Global shortcuts:

- **Ctrl+Shift+Space** — open the chat.
- **Ctrl+Shift+D** — start or stop local dictation.
- **Ctrl+Shift+Backspace** — request a stop for the current task.
- **Ctrl+K** — start a new chat and archive the active conversation.

The tray menu also has a Stop current task action. A stop request prevents additional planning rounds; it cannot undo an action that has already reached another application.

## Conversations

Open **History** to start a new conversation or restore an archive. Starting a new conversation archives the current one when it contains a user message. Up to ten archives are retained locally. Save important artifacts to files for durable copies.

## Troubleshooting

- If no model is configured, open Settings and enter a provider and model. Local providers need a running compatible server.
- If a model cannot read images, choose an image-capable model for on-screen tasks.
- If dictation does not start, check the installed Windows speech language and microphone. Windows dictation with Win+H is an alternative.
- If a PDF yields no text, it may be scanned. Convert it to searchable text before selecting it.
- If an application is absent from the built-in list, use the application chooser.
