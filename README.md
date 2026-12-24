# Fluffy Scold

> **Download for Windows:** [Get the latest Scold installer](https://github.com/realahmad07/Scold/releases/latest/download/Scold-Setup.exe)

Fluffy Scold is a local-first Windows desktop agent with an animated corner companion and a polished frameless chat workspace. Ask by typing or dictating, keep related work in local Spaces, and delegate browser, file, Office, app-window, or full-display computer tasks while retaining task controls and approval checkpoints.

The interaction draws inspiration from [Freefall](https://github.com/walidboulanouar/freefall), Meta Muse, OpenAI Dots, Skydive, and Claude Cowork. Scold is an independent Windows desktop agent with an optional Google Apps Script cloud runner. Windows computer actions require the connected PC. Cloud tasks can use Google services while the PC is off.

See [performance and decision quality](docs/performance.md) for the Skydive comparison, measured local benchmarks and live-test limitations.

## What it does

- Open a frameless chat workspace from the animated corner companion, system tray, or global shortcut. Minimize or hide the chat without dismissing the companion; expand the same conversation when you need more space.
- Keep up to 20 local Spaces with separate conversations and user-authored project instructions/context.
- Revisit a recent-activity rail and local conversation archives. Stop active work with the in-chat control, tray menu, or Ctrl+Shift+Backspace.
- Customize the floating companion with a local PNG, GIF, or WebP image, choose its size, and control motion and status labels in Settings.
- Dictate locally with an installed Windows speech recognizer and optionally hear replies through a local voice.
- Start **Voice conversation** from the task settings menu for continuous listening, spoken progress and replies, and spoken stop or redirect commands. Type in the same conversation at any time. Stable interim transcripts may be sent to the configured model for planning. Actions wait for the final utterance.
- Choose OpenAI, Anthropic, Gemini, Groq, an OpenAI-compatible endpoint, or a local model. Gemini and Groq API keys are encrypted by the Windows app. Transient provider errors use bounded backoff; Gemini high-demand responses offer a fresh-preview retry without repeating desktop actions.
- Scold plans directly with the main model by default. In Settings, optionally choose a distinct fast decision model and a distinct vision verifier from the same provider. The desktop planner cites visible evidence of completion; a configured separate verifier checks it independently.
- Run longer adaptive workflows in resumable planning sessions. The model selects the next tool or desktop interaction based on the goal and observed results. Long tasks continue through saved checkpoints; desktop tasks save the goal, target display/window, progress, and pending directions locally. They can resume after an app restart; an interrupted action batch is inspected before the model decides whether to continue.
- Scold can replan after a failed step or an unchanged desktop image. It limits recovery attempts and stops before repeating the same action on an unchanged screen. YouTube searches can retry a corrected query and playback is checked for advancing time.
- Animate Fluffy's companion differently while researching, reading, writing, waiting for a model, working, or paused; reduced-motion settings are respected.
- Automate Chrome or Edge through a dedicated browser profile: search the web or YouTube, inspect pages, click visible controls, type into safe fields, manage tabs, and control media.
- Completed desktop tasks include expandable timing for capture, analysis and actions, excluding your review time.
- Ask Scold to find and play a named YouTube song. The configured model interprets the request and visible titles, including spelling variants, and can suggest one revised search. Scold reports whether playback was verified.
- Open installed desktop applications by name using known Windows paths or Start Menu shortcuts.
- Computer control can target an entire selected display or one app window. It supports pointer actions, typing, scrolling, keyboard shortcuts, and app switching (for example Alt+Tab), then captures a fresh preview for the next decision.
- Desktop previews gather Windows accessibility labels and control bounds alongside the screenshot. Labels may be partial when Windows responds slowly. Scold can use these labels to locate a search box or result, and falls back to screenshot coordinates when the app does not expose a usable label. Expand **Accessibility labels included with preview** to inspect the labels before sharing.
- Ask the agent to choose a local file or folder, read supported documents, open an app or web page, and work through a multi-step plan.
- Create editable documents, presentations, and spreadsheets in the conversation. Save them as Word, PDF, text, Markdown, PowerPoint, or Excel files as appropriate.
- Choose a working folder and ask the agent to create files there. It can also propose replacements for text, Markdown, CSV, and JSON files for your approval.
- Connect to an open Word, Excel, or PowerPoint file. Preview text, approve edits in the conversation, and save the file when ready.
- Copy text to the Windows clipboard or use clipboard text as the starting point for a task.
- Choose Ask first, Act and report, or Plan only. The configured model makes a fresh decision for every request: answer in chat, use connected tools, or operate the Windows desktop. The selected work method guides the decision but does not restrict it. Screen previews are requested only when desktop state is relevant, and each preview requires approval before sharing. Scold can be steered at checkpoints, paused for manual takeover, and resumed. Potentially sensitive actions are handed back for human handling.
- Start a new conversation from the sidebar, restore archived chats and unsent drafts from History, and clear conversations, drafts, recent activity, and saved task checkpoints without removing Spaces, model settings, API keys, or files. Open Settings → Local conversation data → Manage history to review or clear that local history.
- Run scheduled cloud tasks, use Gmail and Calendar connectors, and delegate parallel read-only workers. Control cloud tasks from Google Sheets on a phone.

## Quick start

Requirements for running from source

- Windows 10 or 11, Node.js 22 or newer, and npm
- .NET Framework with System.Speech to compile the local voice helper
- A configured model provider for natural-language planning. On-screen planning needs a model that accepts images.

From the project folder, run

~~~powershell
npm install
npm start
~~~

Click the cloud, open **Settings**, and select a provider and model. For Groq, select **Groq**, paste your `gsk_…` API key into **API key**, and save. Keys are encrypted separately per provider on this PC; leaving the field blank keeps the existing key. A local OpenAI-compatible server can be used without a key when configured for it.

The optional fast decision and vision verifier model names must be available through the selected provider. The vision verifier must accept images. A distinct faster model can reduce latency, but complex requests may need both the quick pass and the full planner. The quick pass has a 3.5 second deadline. Actual speed depends on the provider, workload and Windows response time.

Open **Settings** and expand **Corner companion appearance** to choose an image or restore the built-in cloud. Drag the handle beneath the cloud to move it. The app remembers its position and appearance on this PC.

Use **Ctrl+Shift+Space** to open the chat, **Ctrl+Shift+D** to start or stop dictation, **Ctrl+Shift+Backspace** to stop the current task, and **Ctrl+K** to start a new chat. Click the microphone to toggle it too. If Windows speech recognition is unavailable, use **Win+H** in the text field.

For continuous conversation, open the composer settings and select **Start voice conversation**. Say “stop” to stop work or give a new direction while a task runs. Select **Stop voice conversation** to turn off listening. Windows speech recognition and a matching local speech voice are required. Interim planning can use model quota, and speaker echo may affect recognition. A preview plan never runs before the final transcript matches it.

## Try a task

Use these as starting prompts. Replace the bracketed parts with your goal and choose the matching work method in the existing task settings.

### Full desktop and cross-app work

Select **Full desktop & app control**, choose **Entire display**, and start with **Ask first** for an unfamiliar workflow.

- “On this display, open the browser, find the official documentation for [topic], then switch to [app] and prepare a short summary. Verify the final screen before finishing.”
- “Organize the open windows for my [project]. Use Alt+Tab to move between apps, identify the relevant files, and tell me before changing or closing anything.”
- “In the app currently on screen, complete [task]. Work in small steps, re-check the display after each batch, and stop before sending, publishing, buying, deleting, or changing security settings.”
- “Help me debug the error visible on my screen. Inspect the app, switch to its documentation if needed, and guide me through the fix.”

### Take over and steer

- “Pause here. I want to take control and make a few changes myself.”
- “Continue from the current screen. Check what changed while I was in control; do not repeat the previous action unless it is still required.”
- “Change direction: use [different app/method] instead, and keep the original goal.”
- “Stop before the final submission. Show me what remains for review.”

The **Take control** button pauses at a safe checkpoint and hides the chat so you can work in the selected app. Reopen Fluffy and choose **Return control to Fluffy** to resume. You can type a new direction in the task message area while a desktop task is waiting for its next decision.

### Browser, files, and Office

- “Research [topic] using current official sources, compare the evidence, and create a structured briefing with source links.”
- “Choose a folder, inspect [file], and prepare a Word report in that folder. Show me the proposed content before replacing anything.”
- “Create a spreadsheet with [columns], formulas, and a summary sheet. Check the totals before you finish.”
- “Choose an open Word file with **Office**, then replace [old text] with [new text]. Preview the edit and wait for my approval before saving.”
- “Search YouTube for [artist and title] and play the closest matching result. Tell me whether playback was verified.”

### Create and organize work

- “Create a six-slide presentation explaining [topic] for [audience]. Include speaker notes and a clear conclusion.”
- “Analyze the dataset I choose. Explain its columns, find missing or unusual values, calculate key summaries, and create a report.”
- “Create a Space called [project name] and save these project rules and goals as its context.”
- “Use the text on my clipboard to draft [type of response], then show me the result before copying it.”

### Direct computer commands

In full-display mode, coordinates refer to the selected display preview. Examples include “click at 240, 160,” “double click at 240, 160,” “scroll down at 400, 500,” “drag from 100, 120 to 400, 120,” “press Ctrl+F,” and “press Alt+Tab.” Use the preview dimensions shown in the task.

Computer control is an iterative screenshot/action workflow, not a continuous video stream. Each share sends the selected screen image to the configured model. Scold checkpoints after up to 32 desktop input actions; it saves progress and pauses so the task can continue in another segment. The application can resume saved desktop tasks after restart, but the Windows PC and Scold must be running for local computer actions.

The agent creates editable artifacts in the conversation. Use **Save file** to choose the destination and format. Spreadsheet cells can be edited as tab-separated rows. Presentation cards include slide titles, bullets, and speaker notes.

## Providers and data

The included adapters support OpenAI, Anthropic, Google Gemini, Groq, OpenRouter and other OpenAI-compatible endpoints, plus local OpenAI-compatible servers such as Ollama. Choose **Groq** in Settings to save a Groq API key (stored separately and encrypted by Windows secure storage). Its default model is `qwen/qwen3.8-27b`, which supports text, images and tool use; model access and limits depend on your Groq account. Leave the key field blank to keep the saved key.

Conversation text is sent to the configured provider when planning. Selected file or folder content is shown before it is sent. On-screen control can capture the chosen app window or entire display for local preview and sends each fresh preview only after you approve it. Scold hides its own chat and corner companion during full-display capture/actions so they do not obstruct the target app. Speech recognition runs locally, and its resulting text becomes part of the conversation when you send it. Conversation history and editable artifacts are stored locally in the app.

The local connector reads text, Markdown, CSV, JSON, Word, text-based PDF, and Excel files up to 15 MB. Scanned PDFs need OCR outside the app. Browser automation reads pages from a dedicated Chrome or Edge profile and can interact with visible links, buttons and safe text fields. Page content is shown for local review before it is sent to the configured model. Passwords, payment details and one-time codes are not entered by browser automation. Hosted Google Drive and Calendar connectors are not included in this release.

Folder output supports new DOCX, PDF, TXT, Markdown, PPTX, and XLSX artifacts. Text, Markdown, CSV, and JSON files can be created or replaced after reviewing the proposed content. Replacing an existing file always requires approval. Clipboard text is shown for approval before it is sent to the model.

The Office connector uses locally running desktop Office applications. Choose an open file and review its text before sending it to a model. Word supports appending and replacing unique text, Excel supports updating cells and formulas, and PowerPoint supports appending slides. Edits require approval and stay in the open application until you explicitly save. See [Office workflows](docs/workflows.md#work-with-open-office-files) for local commands and limits.

## Build for Windows

~~~powershell
npm run dist:win
~~~

The installer is written under the project’s dist folder. The build is unsigned unless a distributor supplies a signing setup. Native speech recognition depends on the languages and microphone available on the PC.

## Optional cloud runner

The cloud runner is a separately configured Google Apps Script project. It supports scheduled tasks, Gmail and Calendar actions, parallel workers, and mobile commands through a Google spreadsheet. Follow the [cloud setup and workflows](docs/cloud-agents.md) guide to activate it.

## Documentation

- [Architecture](docs/architecture.md) explains the processes, modules, and data flow.
- [Workflows](docs/workflows.md) includes the expanded **Try a task** guide, task modes, file selection, exports, voice, browser automation, and full-desktop control.
- [Browser automation](docs/browser-automation.md) explains the managed browser profile, supported actions, privacy and safety limits.
- [Development guide](docs/development.md) covers setup, extension points, and packaging.
- [Cloud tasks and mobile control](docs/cloud-agents.md) covers setup, scheduling, connectors, and parallel workers.
- [Competitive review](docs/competitive-review.md) compares Scold with Claude Cowork, OpenAI Skydive, OpenAI Dots and Meta Muse, with a capability-by-capability roadmap.

## License

The source code is available under the [MIT License](LICENSE). The cloud artwork was supplied with the project and remains subject to its original usage terms. Replace it if you do not have permission to redistribute it. Third-party packages retain their respective licenses.


### Gemini temporary capacity errors

Gemini may return HTTP 503 when a model is temporarily overloaded. Scold applies bounded retries with backoff. If the request still fails during desktop analysis, the task is saved and offers **Retry with a fresh preview**. The retry requires a new screen preview and renewed sharing approval; failed analysis does not repeat desktop input actions. HTTP 429 rate/quota failures and 401/403 key/permission failures are reported separately. See [Gemini retry guidance](https://ai.google.dev/gemini-api/docs/troubleshooting).
