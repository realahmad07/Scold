# Fluffy Scold

<p align="center">
  <img src="assets/fluffy-cloud.gif" width="180" alt="Fluffy, Scold's animated cloud companion">
</p>

<p align="center"><strong>Your Windows AI agent for apps, files, browser work, and everyday tasks.</strong></p>

<p align="center">
  <a href="https://github.com/realahmad07/Scold/actions/workflows/ci.yml"><img src="https://github.com/realahmad07/Scold/actions/workflows/ci.yml/badge.svg" alt="Scold CI"></a>
  <a href="https://github.com/realahmad07/Scold/actions/workflows/windows-ci.yml"><img src="https://github.com/realahmad07/Scold/actions/workflows/windows-ci.yml/badge.svg" alt="Windows checks"></a>
  <a href="https://github.com/realahmad07/Scold/releases/latest"><img src="https://img.shields.io/badge/Download-Windows-6c4ce5?logo=windows&logoColor=white" alt="Download for Windows"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-2ea44f.svg" alt="MIT license"></a>
  <a href="https://github.com/realahmad07/Scold/actions/workflows/windows-release.yml"><img src="https://github.com/realahmad07/Scold/actions/workflows/windows-release.yml/badge.svg" alt="Windows build status"></a>
</p>

<p align="center"><a href="#install-on-windows">Install</a> · <a href="#try-a-task">Try a task</a> · <a href="#what-it-does">Capabilities</a> · <a href="docs/workflow-learning.md">Workflow learning</a> · <a href="docs/meeting-assistant.md">Meetings</a> · <a href="docs/mcp.md">MCP tools</a> · <a href="BENCHMARKS.md">Benchmarks</a> · <a href="docs/privacy.md">Privacy</a> · <a href="SUPPORT.md">Support</a> · <a href="docs/artwork.md">Artwork</a> · <a href="docs/architecture.md">Architecture</a></p>

Scold is an open-source, local-first Windows desktop agent with a floating cloud companion and compact chat workspace. Ask by text or voice, then let Scold use supported Windows controls, a managed browser, local files, Office, and connected services. Keep work in local Spaces, choose how each task should run, and pause or redirect it whenever you need control.

| 🖥️ Windows | 🌐 Browser | 📄 Work files | 🎙️ Voice |
| --- | --- | --- | --- |
| Open apps and work in a selected window or display | Search, read pages, use tabs, and play media | Read files and create or edit Office documents | Dictate, talk continuously, stop, and redirect |

> **Download Scold for Windows:** [Get the latest installer](https://github.com/realahmad07/Scold/releases/latest/download/Scold-Setup.exe)
## Scold at a glance

Scold is a Windows desktop AI agent with a floating cloud companion. Type or speak a task, choose a control mode, and follow progress in the chat.

| Work | What Scold can do |
| --- | --- |
| **Windows** | Operate a selected app window or display using accessibility labels, screenshots, mouse and keyboard actions. |
| **Browser** | Search, navigate, read pages, manage tabs and verify media playback in managed Chrome or Edge sessions. |
| **Files & Office** | Read supported files, create editable documents, slides and spreadsheets, and edit open Word, Excel and PowerPoint files. |
| **Voice** | Start a spoken conversation from the microphone, hear replies, interrupt or redirect work, or dictate into the composer. |
| **Connectors** | Connect Gmail, Calendar, Drive, Outlook, OneDrive, Teams, Slack, Notion, Dropbox and Meet transcript access using service tokens. |
| **Workflows** | Save reusable skills, manage local Spaces and memory, resume checkpoints and inspect task results. |
| **Research & planning** | Gather sources, plan multi-step tasks, verify outcomes and recover from failed steps. |
| **Cloud & extensions** | Optionally configure scheduled Google Apps Script tasks, parallel read workers, hosted browser workers and the local MCP bridge. |

**Act and report** runs requested steps on its own and asks only before sending, deleting or paying. **Ask first** requests reviews and **Plan only** prepares a plan. Desktop access still needs a selected target. Windows permissions, unavailable access and blocked credential entry can require intervention.

Start with [Windows installation](#install-on-windows), [Try a task](#try-a-task), or the detailed [capability guide](#what-it-does). See [privacy](docs/privacy.md) for data handling.

## Install on Windows

Download and run the NSIS installer from [Releases](https://github.com/realahmad07/Scold/releases/latest). For a newer commit, open its [Windows build workflow](https://github.com/realahmad07/Scold/actions/workflows/windows-release.yml) and download the `Scold-Windows-<commit>` artifact from a successful run. Artifacts expire after 14 days and require a GitHub sign-in. The installer may be unsigned. See [Windows releases](docs/releases.md) for details.

The interaction draws inspiration from [Freefall](https://github.com/walidboulanouar/freefall), Meta Muse, OpenAI Dots, Skydive, and Claude Cowork. Scold is an independent Windows desktop agent with an optional Google Apps Script cloud runner. Windows computer actions require the connected PC. Cloud tasks can use Google services while the PC is off.

See [performance and decision quality](docs/performance.md) for measured benchmarks, the Skydive comparison, and live-test limits. [Launch readiness](docs/launch-readiness.md) covers Windows fixture results and remaining release checks. The [meeting guide](docs/meeting-assistant.md) explains calendar link monitoring and current call limits.

## What it does

- Open a frameless chat workspace from the animated corner companion, system tray, or global shortcut. Minimize or hide the chat without dismissing the companion; expand the same conversation when you need more space.
- Keep up to 20 local Spaces with separate conversations and user-authored project instructions/context.
- Revisit a recent-activity rail and local conversation archives. Stop active work with the in-chat control, tray menu, Esc twice, or Ctrl+Shift+Backspace.
- Customize the floating companion with a local PNG, GIF, or WebP image, choose its size, and control motion and status labels in Settings.
- Dictate locally with an installed Windows speech recognizer and hear replies through a local voice or Windows speech output.
- Click the microphone or start **Voice conversation** from task settings for continuous listening, spoken progress, and sentence-by-sentence replies when the provider streams text. Type in the same conversation at any time. Stable interim transcripts may be sent to the configured model for planning. Actions wait for the final utterance.
- Choose Groq, OpenAI, Anthropic, Gemini, an OpenAI-compatible endpoint, or a local model. New installations default to Groq Qwen 3.8 27B. API keys are stored separately using Windows secure storage. Transient provider errors use bounded backoff.
- Scold plans with the main model by default. In Settings, optionally choose fast, complex-task and vision models. Desktop completion is checked in a separate request against the current observation. Tool workflows check recorded results before accepting a final reply. See [Agent decisions and verification](docs/agent-execution.md).
- Run longer adaptive workflows in resumable planning sessions. The model selects the next tool or desktop interaction based on the goal and observed results. Long tasks continue through saved checkpoints; desktop tasks save the goal, target display/window, progress, and pending directions locally. They can resume after an app restart. Voice redirects keep the original goal and task mode, carry forward saved observations and the action ledger, and inspect interrupted work before continuing.
- When an app is processing, Scold watches the selected screen locally and can capture a fresh preview as soon as a meaningful change is confirmed. Stop and redirect cancel the wait immediately.
- Scold can replan after a failed step or an unchanged desktop image. It limits recovery attempts and stops before repeating the same action on an unchanged screen. YouTube searches can retry a corrected query and playback is checked for advancing time.
- Animate Fluffy's companion differently while researching, reading, writing, waiting for a model, working, or paused; reduced-motion settings are respected.
- Automate Chrome or Edge through a dedicated browser profile: search the web or YouTube, inspect pages, click visible controls, type into safe fields, manage tabs, and control media.
- Keep browser tasks isolated in separate managed sessions. Background Chromium does not take focus from the user's usual browser profile.
- Completed desktop tasks include expandable timing for capture, analysis and actions, excluding your review time.
- Ask Scold to find and play a named YouTube song. The configured model interprets the request and visible titles, including spelling variants, and can suggest one revised search. Scold reports whether playback was verified.
- Open installed desktop applications by name using known Windows paths or Start Menu shortcuts.
- Computer control can target an entire selected display or one app window. It supports pointer actions, typing, scrolling, keyboard shortcuts, and app switching (for example Alt+Tab), then captures a fresh preview for the next decision.
- Desktop previews gather Windows accessibility labels and control bounds alongside the screenshot. Labels may be partial when Windows responds slowly. Scold can use these labels to locate a search box or result, and falls back to screenshot coordinates when the app does not expose a usable label. Expand **Accessibility labels included with preview** to inspect the labels before sharing.
- For an app-window task, **Use background app controls when supported** uses Windows accessibility controls without taking focus when the target exposes supported native controls. Scold now checks that the foreground window stayed unchanged and pauses if it did not. Turn this off when an app needs normal foreground input. Custom-rendered controls, Chromium/Electron controls without usable native handles, elevated screens, and full-display work can still require foreground control.
- Ask the agent to choose a local file or folder, read supported documents, open an app or web page, and work through a multi-step plan.
- Create editable documents, presentations, and spreadsheets in the conversation. Save them as Word, PDF, text, Markdown, PowerPoint, or Excel files as appropriate.
- Choose a working folder and ask the agent to create files there. It can also propose replacements for text, Markdown, CSV, and JSON files for your approval.
- Connect to an open Word, Excel, or PowerPoint file. Select the file and choose the task mode to control whether edits require review.
- Create a chart in an open Excel workbook from a selected range. Preview the source range and chart details; Scold checks that the source data has not changed before it applies the chart, then verifies the chart title and series.
- Create an Excel PivotTable from a bounded source range using one row field and up to four sum, count, average, minimum, or maximum values. Scold checks source headers, numeric values, and a blank reserved output area before applying and verifying it.
- Copy text to the Windows clipboard or use clipboard text as the starting point for a task.
- Choose Ask first, Act and report, or Plan only. The configured model makes a fresh decision for every request: answer in chat, use connected tools, or operate the Windows desktop. Act and report shares fresh previews of the selected target automatically for the task. Ask first offers preview review and optional task-scoped sharing. Scold can be stopped, redirected, paused for manual takeover, and resumed. Act and report asks only before sending, deleting or paying; you can turn off the send and delete questions under **Agent memory and tasks**, while payments always ask. Detected password, access-code, and secret-key fields are blocked. If a sensitive target cannot be identified or has changed, Scold pauses for you to handle it.
- Save local preferences and reusable skills, export or import skills as JSON, resume task checkpoints, and inspect bounded provider request measurements from **Agent memory and tasks**.
- Connect Codex, Claude Code, Cursor, or another MCP client to Scold's authenticated local stdio host. Submit and track tasks, cancel work, run saved workflows, search installed apps, and list open windows. Actions run in Scold's visible task runner and follow the selected task mode and target scope. See [MCP setup](docs/mcp.md).
- Use Gmail, Google Calendar, Google Meet transcripts, Google Drive, Outlook, OneDrive, Teams, Slack, Notion and Dropbox from the connector panel. Google connectors can read data, create drafts, events and text files. Bring a service access token with the required permissions and use the connection test. Expired tokens need to be replaced.
- Monitor upcoming Teams, Zoom and Meet links from connected calendars. Choose which Google Calendar or Outlook calendars Scold checks, then select **Open meeting** during its join window to launch the link. Scold does not yet join or speak as an AI participant. See [Meeting assistant](docs/meeting-assistant.md).
- Look up a Google Meet space by meeting code, check whether a conference is active, and list participant metadata for an active conference. Scold also retrieves available conference records and transcript entries when your token has the required Meet scope. Transcript text is shown for review before it is shared with the configured model. Meet REST metadata does not provide live audio.
- Look up an accessible Teams meeting from its link and retrieve an available post-meeting transcript with Microsoft Graph `OnlineMeetings.Read` and `OnlineMeetingTranscript.Read.All` delegated permissions. Scold previews transcript text before sharing it with the model. This does not join the meeting or handle live audio.
- Start a new conversation from the sidebar and restore archived chats and unsent drafts from History. Settings → Local conversation data → Manage history clears conversations and chat archives. Spaces, drafts, activity, task checkpoints, model settings, API keys, and files are preserved.
- Run scheduled cloud tasks, use Gmail and Calendar connectors, and delegate coordinated read-only workers. Control cloud tasks from Google Sheets on a phone. Optional hosted browser workspaces retain their profiles and results.
- Optionally send bounded read-only browser jobs to an independently hosted cloud Chromium worker. This needs a separate Apps Script deployment and a Node host; Scold does not run that service for you.
- Packaged Windows builds can check GitHub releases and install updates from Settings.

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

Click the cloud and open **Settings**. New installations use **Groq** with `qwen/qwen3.8-27b`. Paste your `gsk_…` key into **API key** and save. Existing installations retain their selected provider until changed. Keys are encrypted separately per provider on this PC; leaving the field blank keeps the existing key. A local OpenAI-compatible server can be used without a key when configured for it.

Pasted keys are saved automatically on this Windows account. Typed keys are saved when you leave the field or close Settings. Use **Save settings** to activate changes to the selected provider or model. Chat resets preserve the separate provider key files.

For a one-time reset of Scold's local chats, drafts, Spaces, activity, and task checkpoints, quit Scold and run `npm start -- --reset-local-data` from the project folder. Settings and provider keys are retained. The app creates a fresh, empty chat database when needed. Start normally afterward with `npm start`. The managed browser profile is separate and remains untouched.

The Groq Qwen adapter uses fast inference for routine planning and verification, with low reasoning for recovery. It validates plans before execution and makes one repair attempt for malformed output. Groq rate limits are surfaced promptly when the provider requests a longer wait. The model is a [Groq preview](https://console.groq.com/docs/model/qwen/qwen3.8-27b), and availability and limits depend on the account. Select Gemini or another configured provider in Settings if needed. An optional fallback provider can be configured in Settings for temporary provider failures.

The optional fast decision and vision verifier model names must be available through the selected provider. The vision verifier must accept images. A distinct faster model can reduce latency, but complex requests may need both the quick pass and the full planner. The quick pass has a 3.5 second deadline. Actual speed depends on the provider, workload and Windows response time. See [performance measurements](docs/performance.md).

Open **Settings** and expand **Corner companion appearance** to choose an image or restore the built-in cloud. Drag the handle beneath the cloud to move it. The app remembers its position and appearance on this PC.

Use **Ctrl+Shift+Space** to open the chat, **Ctrl+Shift+D** to start or stop dictation, **Esc twice** or **Ctrl+Shift+Backspace** to stop the current task, and **Ctrl+K** to start a new chat. Click the microphone to start or stop voice conversation. If Windows speech recognition is unavailable, use **Win+H** in the text field.

For continuous conversation, click the microphone or select **Start voice conversation** in task settings. Say “stop” to stop work or give a new direction while a task runs. Select **Stop voice conversation** to turn off listening. Windows speech recognition needs a matching installed language; Whisper, Gemini, Groq and OpenAI Live do not. Interim planning can use model quota, and speaker echo may affect recognition. A preview plan never runs before the final transcript matches it.

For English, Urdu, Hindi or mixed speech, open task settings and choose **Speech recognition → Gemini** or **Groq · multilingual online**. With a saved Gemini or Groq key, Scold offers this the first time you press the microphone, because Windows recognition often gets free speech wrong. Gemini uses your saved Gemini key and sends the recordings to Google. Select **Automatic / mixed speech** for code-switching, or choose a language for single-language speech. Groq uses Whisper Large V3 and your saved Groq key. Microphone recordings are sent to Groq for transcription, which can consume API quota. Select **Windows · on device** to return to local recognition. Only languages installed in Windows are available in that mode.

Two more engines are available and are new, so expect rough edges. **Whisper · on device server** uses a `whisper-server` that you run on this PC at `http://127.0.0.1:8178/v1/audio/transcriptions`. **OpenAI Live · natural conversation** listens while it speaks; it needs a saved OpenAI key, streams your microphone to OpenAI while it is on, and OpenAI bills that audio.

Online recognition transcribes short speech segments after a pause. It can make mistakes with accents, names and mixed speech. Low-confidence transcripts may need correction before Scold acts. Stop voice or hide Scold to stop microphone capture. A network connection is required for Gemini and Groq transcription.

If the Windows recognizer stops unexpectedly, continuous voice tries to reconnect to the default microphone up to three times. The voice status shows each attempt. Unfinished speech is discarded during reconnection.

## Staying in control

- **Asks first.** Act and report runs on its own but stops before sending, deleting or paying. Payments always ask. Scold never types passwords, card numbers or codes.
- **Esc twice stops everything.** On Windows this works in any app while a task runs. Using the mouse or keyboard while Scold controls the foreground pauses it.
- **Simple requests skip the model.** "Open Calculator", "go to example.com", "scroll down" and "what time is it" run at once.
- **Instant window commands.** With an app window selected, “click Save” or “type Ali into Name” runs without a model when exactly one visible control has that name. Follow-up commands within two minutes reuse the same window. Sending, deleting and paying still ask first.
- **Hands-free start.** Turn on **Only respond after “Hey Scold”** in task settings while voice conversation is running. Follow-ups within 20 seconds need no wake phrase, and “stop” always works. The microphone stays on, so with Gemini or Groq selected your speech is still sent there for transcription.
- **Automatic model switching.** Save keys for two or more providers, then turn on **Switch models and providers automatically** in Settings. When a model is busy, slow or out of quota, Scold moves to its sibling model and then to your other providers, and returns when the limit resets. It also covers Gemini voice when a Groq key is saved. While it is on, requests, screenshots and voice can go to any provider you saved a key for, and paid ones may bill you. Meeting notes stay with the provider you confirmed.
- **Voice you can interrupt.** Talk over a reply to stop it, and answer yes or no when Scold asks. Choose Windows, a Whisper server on this PC, Gemini, Groq, or OpenAI Live.
- **No key yet?** Choose **Try a demo without a key**. **Settings > Check my setup** lists what needs fixing.

Model results are in [BENCHMARKS.md](BENCHMARKS.md). Mac and Linux builds are previews: chat, files, connected services and browser tasks only.

## Try a task

Open Scold from the cloud icon or press **Ctrl+Shift+Space**. Type a request or start **Voice conversation** from the composer settings. Choose **Ask first**, **Act and report**, or **Plan only** in task settings.

Replace bracketed details with your own topic, app, text, or file. For desktop work, select the target app window or display first.

| Task | Example prompt |
| --- | --- |
| Research | Research [topic] using official sources and create a short briefing with links. |
| Browser | Search YouTube for [song] by [artist], play the best match, and verify playback. |
| Documents | Create a Word report about [topic] with a summary and action items. |
| Spreadsheets | Analyze the selected workbook, check missing values, and create a summary table. For a blank workbook, ask: “Make an Excel spreadsheet named Inventory with Item and Quantity columns.” |
| PivotTable | With an open workbook selected, create a PivotTable from `Sales!A1:C100` into a blank `Summary!G1:J102` area, using `Region` for rows and `Sales:sum` plus `Units:count` for values. |
| Quick artifact | Create an editable document titled North Meadow with a short introduction. |
| Office | Select an open Word file with **Office**, then replace [old text] with [new text]. |
| Desktop | Select an app window or display, then ask Scold to find [item] and report what it sees. |
| Voice | Start a task, say “stop,” then give a new direction or resume. |

### More task examples

<details open>
<summary><strong>🌍 Research and browser</strong></summary>

- “Research [topic] using official sources and make a short briefing with links.”
- “Find the latest official guidance about [topic] and link to the source.”
- “Compare [option A] and [option B]. Give me the main differences and cite your sources.”
- “Search the web for [question] and explain the answer in plain language.”
- “Open [URL] in the managed browser and summarize the page.”
- “Read this page and list its main points: [URL].”
- “Find [product] on [site] and compare it with [alternative].”
- “Search for [topic] on [site] and open the most relevant result.”
- “Find [song] by [artist] on YouTube, play the best match, and check that it started.”
- “Pause the video, then continue playback.”
- “Show me the tabs open in Scold’s managed browser.”
- “Open a new browser tab for [URL].”
- “Search for [phrase] on this page and tell me what comes after it.”
- “Compare [option A] with [option B] using independent research tasks.”

</details>

<details>
<summary><strong>📝 Documents, slides, and spreadsheets</strong></summary>

- “Create a Word report about [topic] with a summary and action items.”
- “Create an editable document titled North Meadow with a short introduction.”
- “Turn these notes into a clean report with headings: [paste notes].”
- “Make a five-slide presentation about [topic] with clear takeaways.”
- “Create a three-slide starter deck called [title].”
- “Make an Excel spreadsheet named Inventory with Item and Quantity columns.”
- “Make a spreadsheet with columns for [column names]. Leave the rows empty.”
- “Analyze the selected workbook, find missing values, and make a summary table.”
- “Sort the selected data by [column] and explain any unusual values.”
- “In the selected Word file, replace [old text] with [new text].”
- “Add this paragraph to the end of the selected Word document: [text].”
- “In the selected workbook, set Summary!B2 to 42.”
- “Put this formula in [cell]: [formula].”
- “Add a slide titled [title] with these points: [bullets].”
- “Save the selected Office document as [filename].”
- “Export this report as a PDF.”
- “Create a CSV checklist for [project] in the folder I selected.”

</details>

<details>
<summary><strong>🖥️ Windows apps and local files</strong></summary>

- “Open [installed app] on Windows.”
- “In the selected app, find [item] and tell me what it says.”
- “Select the full display, switch to [app], and locate [item].”
- “Switch to [app], open [section], and find [item].”
- “In the selected window, click the search box and search for [phrase].”
- “Find the second result for [query] and open it.”
- “Use the menus in [app] to open [section]. Tell me when you reach it.”
- “Scroll down until you see [label], then tell me what options are available.”
- “Switch to Notepad, type a short checklist for [task], and leave it open.”
- “Read [filename] in the selected folder and summarize it.”
- “Find [filename] in this folder and open it.”
- “Look through these selected files and tell me which mention [topic].”
- “Create a Markdown checklist for [project] in the selected folder.”
- “Make a text file called [name] with these notes: [notes].”
- “Read the clipboard and summarize the copied text.”
- “Copy this text to my clipboard: [text].”
- “Record the steps I demonstrate in [app] and save them as a reusable skill.”
- “Run my saved [skill name] workflow with [values].”
- “Pause so I can take over, then resume after I’m done.”
- “Stop this task and tell me what was completed.”

</details>

<details>
<summary><strong>🎙️ Voice, connectors, and cloud</strong></summary>

- Start **Voice conversation**, ask for a task, say “stop,” then give a new direction.
- “Find Gmail messages from [person] about [topic].”
- “Draft a reply to [person] saying [message]. Leave it for me to review.”
- “Find my upcoming calendar events about [topic].”
- “Create a calendar event called [title] for [date and time].”
- “Find the file named [filename] in my connected Drive.”
- “Search Slack for messages about [topic].”
- “Find the Teams channel called [channel] and look for [topic].”
- “After the cloud runner is configured, schedule this Google Workspace task every [interval].”
- “Start monitoring my connected calendar for upcoming Teams, Zoom, or Meet links.”
- “Check my calendar for my next Zoom call and open its link.”
- “Look for the Teams meeting in my calendar and open it when it is ready.”
- “Read the transcript for this Teams meeting and summarize the decisions and action items: [meeting link].”
- “Find the latest accessible Teams meeting transcript and list its follow-up tasks.”
- “Find the Meet link for [event title] and open it.”
- “Check whether Google Meet code [meeting code] is active and list the participants currently in the conference.”
- “Find the available transcript for Google Meet code [meeting code] and summarize its decisions and action items.”
- “Run my saved [skill name] workflow with [values].”
- “Choose **Plan only** and show me the steps for [task] without running them.”
- “When I say stop, stop the current task. Then wait for my next instruction.”

</details>

### More ways to work

- Use **Ask first** to review proposed steps or **Act and report** for eligible actions. Sensitive actions and external sharing can still require review.
- In Windows workflow recording, append demonstrations from up to four selected windows and choose a final completion indicator. Replay needs the corresponding windows open.
- Mark an editable Windows workflow step `"optional": true` to skip that control when it does not appear, or add a `repeat` group with a count from 1 to 10 for a bounded loop such as paging through results.
- Use **Agent memory and tasks** to inspect task checkpoints, edit memory, manage skills, configure connectors and enable proactive suggestions. [Memory and privacy](docs/memory.md) explains scopes and retention.
- Choose a Space to keep project instructions and conversations together. Export or import reusable skills as JSON.
- Turn on the cursor overlay for visible action hints. Use **Take control** to pause desktop work, then return control to Scold for a fresh preview.
- Configure fast, complex-task and vision models in Settings when your provider supports them. If the fast model is blank, OpenAI, Anthropic and Gemini accounts use a quick model from the same provider for simple requests; enter your main model's name there to turn that off. The complex-task model also handles desktop steps that failed or that the main model was unsure about.
- Scold checks whether the result it expected appeared after each desktop step, and stops itself when it keeps returning to the same screen.
- Review screenshots before sharing. Desktop previews are capped at 1024 × 640 pixels and encoded as JPEG at quality 70. Smaller previews can reduce upload size, although provider quota accounting varies. Small text may be harder to read.

For setup, limitations and more examples, see [Workflows](docs/workflows.md), [Workflow learning](docs/workflow-learning.md), [Desktop execution](docs/general-windows.md) and [Cloud tasks](docs/cloud-agents.md).

For desktop work, select **Full desktop & app control** and choose the target. Review each preview before sharing it with the model. **Take control** pauses work so you can use the app; **Return control to Fluffy** resumes from a fresh preview. Office edits and file replacements require review. Cloud tasks require the separate setup described in [Cloud tasks](docs/cloud-agents.md).

The [workflow guide](docs/workflows.md) covers task modes, file selection, exports, voice, and recovery.
## Providers and data

The included adapters support OpenAI, Anthropic, Google Gemini, Groq, OpenRouter and other OpenAI-compatible endpoints, plus local OpenAI-compatible servers such as Ollama. Choose **Groq** in Settings to save a Groq API key (stored separately and encrypted by Windows secure storage). Its default model is `qwen/qwen3.8-27b`, which supports text, images and tool use; model access and limits depend on your Groq account. Leave the key field blank to keep the saved key.

Conversation text is sent to the configured provider when planning. In Ask first mode, selected file or folder content is shown before it is sent. On-screen control can capture the chosen app window or entire display for local preview and sends fresh previews automatically in Act and report or after review in Ask first. Scold hides its own chat and corner companion during full-display capture/actions so they do not obstruct the target app. Windows speech recognition runs locally. If you select Groq speech recognition, microphone audio is sent to Groq. Conversations and archives are stored in the local `chats.sqlite` database. Existing chat history migrates from renderer storage on first launch. Editable artifacts remain local to the app.

The local connector reads text, Markdown, CSV, JSON, Word, text-based PDF, and Excel files up to 15 MB. Scanned PDFs need OCR outside the app. Browser automation reads pages from a dedicated Chrome or Edge profile and can interact with visible links, buttons and safe text fields. Page content is shown for local review before it is sent to the configured model. Passwords, payment details and one-time codes are not entered by browser automation. The optional cloud runner includes Google Drive and Calendar connectors. The Windows connector hub supports Outlook, OneDrive, Teams, Slack, Notion and Dropbox using user supplied account tokens.

Folder output supports new DOCX, PDF, TXT, Markdown, PPTX, and XLSX artifacts. Text, Markdown, CSV, and JSON files can be created or replaced after reviewing the proposed content. File replacement and clipboard sharing follow the selected task mode.

The Office connector uses locally running desktop Office applications. Choose an open file and review its text before sending it to a model. Word supports appending and replacing unique text, Excel supports updating cells, formulas, charts, and PivotTables from bounded ranges, and PowerPoint supports appending slides. Edits follow the selected task mode and stay in the open application until saved. See [Office workflows](docs/workflows.md#work-with-open-office-files) for local commands and limits.

## Build for Windows

~~~powershell
npm run dist:win
~~~

The installer is written under the project’s dist folder. The build automatically verifies the installer, ASAR entry points, and native helper resources. Run `npm run verify:dist:win` to repeat that check. The build is unsigned unless a distributor supplies a signing setup. Native speech recognition depends on the languages and microphone available on the PC.

## Optional cloud runner

The cloud runner is a separately configured Google Apps Script project. It supports scheduled tasks, Gmail and Calendar actions, parallel workers, and mobile commands through a Google spreadsheet. Follow the [cloud setup and workflows](docs/cloud-agents.md) guide to activate it.

Read-only cloud computer jobs need an additional independently hosted process. See [Cloud computer worker setup](docs/cloud-agents.md#optional-cloud-computer-worker). The project includes source for the queue endpoint and worker, but no hosted service or Chromium runtime is included.

## General Windows tasks

Scold can discover installed apps, open selected files and carry a task across user-selected windows. See [General Windows task execution](docs/general-windows.md) for the workflow and limits.

## Desktop preview quality and privacy

Window discovery uses small thumbnails. Scold captures the selected window at full size locally when supported, then prepares the preview at no more than 1024 × 640 pixels with JPEG quality 70. Full-display previews use the same limit. The image keeps its aspect ratio and Scold maps actions back to the selected window or display.

This reduces image size compared with the previous 1280 × 800, quality 88 preview path. Provider image accounting varies, so the change does not guarantee a particular quota saving. Small text and dense interfaces may be harder to read. Prefer a single app window and its accessibility labels when possible. Review the preview before sharing it with the configured provider.

## Setup and troubleshooting

| Situation | What to check |
| --- | --- |
| Scold does not answer | Open Settings, confirm the selected provider and model, and save its API key. A blank key field keeps the saved key. |
| The provider reports 429 | Wait for the provider's quota window or choose another configured provider. Repeated requests can consume more quota. |
| A model cannot see a window | Choose a vision-capable model, select the intended window and review the fresh preview. |
| Text in a preview looks small | Select the individual app window instead of the full display. Accessibility labels can help locate controls. |
| A background action pauses | Some apps do not expose supported native controls. Review the task and choose foreground control when appropriate. |
| Something is not working | Use **Settings > Check my setup**. It names what is missing and how to fix it. |
| Voice input is unavailable | Check Windows microphone permissions and installed speech recognition language. Win+H can enter text in the composer. |
| A connector fails | Check the service token, account permissions and expiry in the connector panel. Test the connection after updating it. |
| A task stops midway | Inspect the current app state before resuming. An interrupted action may have partially completed. |
| A Windows skill cannot replay | Open the recorded windows, choose matching targets and check whether the controls or final indicator changed. |
| Cloud work does not start | Confirm the separate Apps Script deployment and Google authorization. Windows actions still require the local PC. |

For a reproducible issue, follow [Support](SUPPORT.md). Remove API keys, connector tokens and private document content before posting logs or screenshots.

## Architecture at a glance

| Component | Role |
| --- | --- |
| Electron desktop | Floating companion, conversation, task controls and local settings |
| Planner and model adapters | Choose tools or desktop actions, validate plans and handle provider responses |
| Windows helpers | Speech recognition, accessibility, desktop input and Office operations |
| Managed browser | Dedicated browser sessions, page reading, navigation and media controls |
| Local storage | SQLite conversations, task checkpoints, skills and memory |
| Optional cloud runner | Separately deployed scheduled Google Workspace tasks and spreadsheet-based remote commands |

The [architecture guide](docs/architecture.md) describes process boundaries and data flow. The [privacy guide](docs/privacy.md) explains what stays local and what may be sent to a provider. Desktop control, cloud execution and meeting monitoring have different setup requirements.

## Product quality

Scold records task outcomes, checks decisions against prior actions, and can resume eligible read-only work. Run `npm run regression:tasks` for the offline decision checks. See the [product quality guide](docs/product-quality.md) and [plugin SDK](docs/plugin-sdk.md) for details.

## Development checks

~~~powershell
npm ci
npm test
npm run regression:tasks
~~~

These commands run local checks. Live model benchmarks are opt-in and can consume provider quota. Windows smoke tests may open disposable windows and require an interactive Windows session. See the [development guide](docs/development.md) and [benchmark guide](docs/comparison-benchmarks.md) before running them.

To verify the actual Windows installer on a clean temporary profile, build it and run the offline install smoke check.

~~~powershell
npm run dist:win
npm run smoke:installed-win -- --installer=dist/Scold-Setup.exe
~~~

This silently installs and uninstalls the package, checks first-run setup, stores a placeholder key locally, then checks that the key and a sample conversation survive restart. It never calls the AI provider. A failed run preserves temporary files in `work/` for debugging.

## Contributing

Contributions are welcome through [pull requests](https://github.com/realahmad07/Scold/pulls). Include focused tests for changed behavior and update the relevant documentation. Use [GitHub Issues](https://github.com/realahmad07/Scold/issues) for bugs and feature requests. The [plugin SDK](docs/plugin-sdk.md) covers reusable integrations.

## Documentation

- [Architecture](docs/architecture.md) explains the processes, modules, and data flow.
- [Workflows](docs/workflows.md) includes the expanded **Try a task** guide, task modes, file selection, exports, voice, browser automation, and full-desktop control.
- [Browser automation](docs/browser-automation.md) explains the managed browser profile, supported actions, privacy and safety limits.
- [Development guide](docs/development.md) covers setup, extension points, and packaging.
- [Windows releases](docs/releases.md) covers the desktop installer, update files, and publishing.
- [Cloud tasks and mobile control](docs/cloud-agents.md) covers setup, scheduling, connectors, and parallel workers.
- [Implementation roadmap](docs/implementation-roadmap.md) lists all 39 requested capabilities with current limits and setup dependencies.
- [Competitive review](docs/competitive-review.md) compares Scold with Claude Cowork, OpenAI Skydive, OpenAI Dots and Meta Muse, with a capability-by-capability roadmap.

## License

The source code is available under the [MIT License](LICENSE). The cloud artwork was supplied with the project and remains subject to its original usage terms. Replace it if you do not have permission to redistribute it. Third-party packages retain their respective licenses.
