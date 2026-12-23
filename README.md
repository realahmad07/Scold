# Fluffy Scold

Fluffy Scold is a local-first Windows desktop agent with an animated corner companion and a polished frameless chat workspace. Ask by typing or dictating, keep related work in local Spaces, and hand off browser, file, Office, or selected-window tasks while retaining approval controls.

The interaction draws inspiration from [Freefall](https://github.com/walidboulanouar/freefall), [Meta Muse](https://muse.ai/), and OpenAI Dots. Scold is an independent, local-first Windows desktop agent. It does not currently provide Muse's hosted Secure VM, mobile/WhatsApp clients, or Dots' cloud execution between sessions; browser automation and task execution run on this Windows PC.

## What it does

- Open a frameless chat workspace from the animated corner companion, system tray, or global shortcut. Minimize or hide the chat without dismissing the companion; expand the same conversation when you need more space.
- Keep up to 20 local Spaces with separate conversations and user-authored project instructions/context.
- Revisit a recent-activity rail and local conversation archives. Stop active work with the in-chat control, tray menu, or Ctrl+Shift+Backspace.
- Customize the floating companion with a local PNG, GIF, or WebP image, choose its size, and control motion and status labels in Settings.
- Dictate locally with an installed Windows speech recognizer and optionally hear replies through a local voice.
- Choose OpenAI, Anthropic, Gemini, Groq, an OpenAI-compatible endpoint, or a local model. Gemini and Groq API keys are encrypted by the Windows app. Transient provider errors are retried, long requests time out, and Stop cancels an in-flight planning request.
- Run longer workflows in resumable 24-round sessions. Scold saves bounded local checkpoints after completed steps and offers a resume/review action after interruption or manual stop. If the app closes during an action, the last step is marked for review rather than being replayed automatically.
- Animate Fluffy's companion differently while researching, reading, writing, waiting for a model, working, or paused; reduced-motion settings are respected.
- Automate Chrome or Edge through a dedicated browser profile: search the web or YouTube, inspect pages, click visible controls, type into safe fields, manage tabs, and control media.
- Ask Scold to find and play a named YouTube song; it ranks visible results and reports whether playback was verified.
- Open installed desktop applications by name using known Windows paths or Start Menu shortcuts.
- On-screen control supports clicks, double-clicks, right-click menus, dragging, typing, keyboard shortcuts, and scrolling in the selected window.
- Ask the agent to choose a local file or folder, read supported documents, open an app or web page, and work through a multi-step plan.
- Create editable documents, presentations, and spreadsheets in the conversation. Save them as Word, PDF, text, Markdown, PowerPoint, or Excel files as appropriate.
- Choose a working folder and ask the agent to create files there. It can also propose replacements for text, Markdown, CSV, and JSON files for your approval.
- Connect to an open Word, Excel, or PowerPoint file. Preview text, approve edits in the conversation, and save the file when ready.
- Copy text to the Windows clipboard or use clipboard text as the starting point for a task.
- Choose Ask first, Act and report, or Plan only for each task. File contents and each window preview are shown for approval before they are sent to the model.
- Start a new conversation or restore an archived one from History.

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

Click the cloud, open **Settings**, and select a provider and model. Enter the provider key when required. A local OpenAI-compatible server can be used without a key when configured for it.

Open **Settings** and expand **Corner companion appearance** to choose an image or restore the built-in cloud. Drag the handle beneath the cloud to move it. The app remembers its position and appearance on this PC.

Use **Ctrl+Shift+Space** to open the chat, **Ctrl+Shift+D** to start or stop dictation, **Ctrl+Shift+Backspace** to stop the current task, and **Ctrl+K** to start a new chat. Click the microphone to toggle it too. If Windows speech recognition is unavailable, use **Win+H** in the text field.

## Try a task

- “Create a presentation about the history of renewable energy with six slides.”
- “Choose a document and summarize its main points.”
- “Create a spreadsheet with a monthly budget and category totals.”
- “Choose a folder and turn the meeting notes into a Word report in that folder.”
- “Use the text on my clipboard to draft a concise reply, then copy the reply.”
- “Open PowerPoint.”
- “Open Chrome, search YouTube for Karan Aujla Kya Baat Aa, and play the closest matching result.”
- “Search the web for recent developments in quantum computing and summarize the strongest sources.”
- “Open VS Code and create a new project folder in my chosen workspace.”
- Create a Space called **Mirror-7** and add its goals, architecture and development rules so they remain available in that Space.
- Choose an open Word file with **Office**, then ask “Replace the meeting date with Friday.”
- With **On-screen control**, choose an open app window and ask the agent to work in it. Review the preview before each share.

Local commands such as “double click at 240, 160,” “press ctrl+f,” and “drag from 100, 120 to 400, 120” use the selected window without sending its preview to a model. Coordinates refer to the displayed preview.

The agent creates editable artifacts in the conversation. Use **Save file** to choose the destination and format. Spreadsheet cells can be edited as tab-separated rows. Presentation cards include slide titles, bullets, and speaker notes.

## Providers and data

The included adapters support OpenAI, Anthropic, Google Gemini, OpenRouter and other OpenAI-compatible endpoints, plus local OpenAI-compatible servers such as Ollama. Model names and availability depend on your provider.

Conversation text is sent to the configured provider when planning. Selected file or folder content is shown before it is sent. On-screen control captures the chosen window for local preview and sends that preview only after you approve it. Speech recognition runs locally, and its resulting text becomes part of the conversation when you send it. Conversation history and editable artifacts are stored locally in the app.

The local connector reads text, Markdown, CSV, JSON, Word, text-based PDF, and Excel files up to 15 MB. Scanned PDFs need OCR outside the app. Browser automation reads pages from a dedicated Chrome or Edge profile and can interact with visible links, buttons and safe text fields. Page content is shown for local review before it is sent to the configured model. Passwords, payment details and one-time codes are not entered by browser automation. Hosted Google Drive and Calendar connectors are not included in this release.

Folder output supports new DOCX, PDF, TXT, Markdown, PPTX, and XLSX artifacts. Text, Markdown, CSV, and JSON files can be created or replaced after reviewing the proposed content. Replacing an existing file always requires approval. Clipboard text is shown for approval before it is sent to the model.

The Office connector uses locally running desktop Office applications. Choose an open file and review its text before sending it to a model. Word supports appending and replacing unique text, Excel supports updating cells and formulas, and PowerPoint supports appending slides. Edits require approval and stay in the open application until you explicitly save. See [Office workflows](docs/workflows.md#work-with-open-office-files) for local commands and limits.

## Build for Windows

~~~powershell
npm run dist:win
~~~

The installer is written under the project’s dist folder. The build is unsigned unless a distributor supplies a signing setup. Native speech recognition depends on the languages and microphone available on the PC.

## Documentation

- [Architecture](docs/architecture.md) explains the processes, modules, and data flow.
- [Workflows](docs/workflows.md) describes task modes, file selection, exports, voice, browser automation, and window control.
- [Browser automation](docs/browser-automation.md) explains the managed browser profile, supported actions, privacy and safety limits.
- [Development guide](docs/development.md) covers setup, extension points, and packaging.
- [Competitive review](docs/competitive-review.md) compares Scold with Claude Cowork, OpenAI Skydive and Meta Muse, including the next roadmap.

## License

The source code is available under the [MIT License](LICENSE). The cloud artwork was supplied with the project and remains subject to its original usage terms. Replace it if you do not have permission to redistribute it. Third-party packages retain their respective licenses.
