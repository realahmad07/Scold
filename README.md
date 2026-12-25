# Fluffy Scold

**Open-source Windows desktop AI agent · Voice · Browser · Office · Workflow automation**

[![Scold CI](https://github.com/realahmad07/Scold/actions/workflows/ci.yml/badge.svg)](https://github.com/realahmad07/Scold/actions/workflows/ci.yml)
[![Windows checks](https://github.com/realahmad07/Scold/actions/workflows/windows-ci.yml/badge.svg)](https://github.com/realahmad07/Scold/actions/workflows/windows-ci.yml)
[![MIT license](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

[Download](#install-on-windows) · [Try a task](#try-a-task) · [Providers](#providers-and-data) · [Architecture](docs/architecture.md) · [Contribute](docs/development.md)

[Privacy](docs/privacy.md) · [Support](SUPPORT.md) · [Artwork provenance](docs/artwork.md) · [Launch readiness](docs/launch-readiness.md)

See [Matched Office comparisons](docs/comparison-benchmarks.md) for reproducible task fixtures and independent outcome checks.

See [Workflow learning and agent capabilities](docs/workflow-learning.md) for recording and replay, cloud workspaces, parallel work, task management and model routing. See [Meeting assistant](docs/meeting-assistant.md) for the tested calendar-link detection layer and platform-specific work still required for live call attendance.

> **Download for Windows:** [Get the latest Scold installer](https://github.com/realahmad07/Scold/releases/latest/download/Scold-Setup.exe)

## Install on Windows

Download and run the NSIS installer from [Releases](https://github.com/realahmad07/Scold/releases/latest). For a newer commit, open its [Windows build workflow](https://github.com/realahmad07/Scold/actions/workflows/windows-release.yml) and download the `Scold-Windows-<commit>` artifact from a successful run. Artifacts expire after 14 days and require a GitHub sign-in. The installer may be unsigned. See [Windows releases](docs/releases.md) for details.

Fluffy Scold is a local-first Windows desktop agent with an animated corner companion and a polished frameless chat workspace. Ask by typing or dictating, keep related work in local Spaces, and delegate browser, file, Office, app-window, or full-display computer tasks while retaining task controls and approval checkpoints.

The interaction draws inspiration from [Freefall](https://github.com/walidboulanouar/freefall), Meta Muse, OpenAI Dots, Skydive, and Claude Cowork. Scold is an independent Windows desktop agent with an optional Google Apps Script cloud runner. Windows computer actions require the connected PC. Cloud tasks can use Google services while the PC is off.

See [performance and decision quality](docs/performance.md) for the Skydive comparison, measured local benchmarks and live-test limitations.

See [launch readiness](docs/launch-readiness.md) for measured Windows fixture results, market comparisons, unresolved release checks, and the evidence needed before a broad launch.

## What it does

- Open a frameless chat workspace from the animated corner companion, system tray, or global shortcut. Minimize or hide the chat without dismissing the companion; expand the same conversation when you need more space.
- Keep up to 20 local Spaces with separate conversations and user-authored project instructions/context.
- Revisit a recent-activity rail and local conversation archives. Stop active work with the in-chat control, tray menu, or Ctrl+Shift+Backspace.
- Customize the floating companion with a local PNG, GIF, or WebP image, choose its size, and control motion and status labels in Settings.
- Dictate locally with an installed Windows speech recognizer and optionally hear replies through a local voice.
- Start **Voice conversation** from the task settings menu for continuous listening, spoken progress and replies, and spoken stop or redirect commands. Type in the same conversation at any time. Stable interim transcripts may be sent to the configured model for planning. Actions wait for the final utterance.
- Choose Groq, OpenAI, Anthropic, Gemini, an OpenAI-compatible endpoint, or a local model. New installations default to Groq Qwen 3.8 27B. API keys are stored separately using Windows secure storage. Transient provider errors use bounded backoff.
- Scold plans with the main model by default. In Settings, optionally choose fast, complex-task and vision models. Desktop completion is checked in a separate request against the current observation. Tool workflows check recorded results before accepting a final reply. See [Agent decisions and verification](docs/agent-execution.md).
- Run longer adaptive workflows in resumable planning sessions. The model selects the next tool or desktop interaction based on the goal and observed results. Long tasks continue through saved checkpoints; desktop tasks save the goal, target display/window, progress, and pending directions locally. They can resume after an app restart; an interrupted action batch is inspected before the model decides whether to continue.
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
- Connect to an open Word, Excel, or PowerPoint file. Preview text, approve edits in the conversation, and save the file when ready.
- Copy text to the Windows clipboard or use clipboard text as the starting point for a task.
- Choose Ask first, Act and report, or Plan only. The configured model makes a fresh decision for every request: answer in chat, use connected tools, or operate the Windows desktop. The selected work method guides the decision but does not restrict it. Screen previews require approval before sharing by default. You can allow fresh previews of the same selected target for one task and revoke that permission while it runs. Scold can be stopped, redirected, paused for manual takeover, and resumed. Potentially sensitive actions are handed back for human handling.
- Save local preferences and reusable skills, export or import skills as JSON, resume task checkpoints, and inspect bounded provider request measurements from **Agent memory and tasks**.
- Use Gmail, Google Calendar, Google Drive, Outlook, OneDrive, Teams, Slack, Notion and Dropbox from the connector panel. Google connectors can read data, create drafts, events and text files. Bring a service access token with the required permissions and use the connection test. Expired tokens need to be replaced.
- Monitor upcoming Teams, Zoom and Meet links from accessible Google Calendar and Outlook calendars in **Agent memory and tasks**. Start or stop monitoring there. Live meeting joining and audio are not yet available. See [Meeting assistant](docs/meeting-assistant.md).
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

Use **Ctrl+Shift+Space** to open the chat, **Ctrl+Shift+D** to start or stop dictation, **Ctrl+Shift+Backspace** to stop the current task, and **Ctrl+K** to start a new chat. Click the microphone to toggle it too. If Windows speech recognition is unavailable, use **Win+H** in the text field.

For continuous conversation, open the composer settings and select **Start voice conversation**. Say “stop” to stop work or give a new direction while a task runs. Select **Stop voice conversation** to turn off listening. Windows speech recognition and a matching local speech voice are required. Interim planning can use model quota, and speaker echo may affect recognition. A preview plan never runs before the final transcript matches it.

## Try a task

Open Scold from the cloud icon or press **Ctrl+Shift+Space**. Type a request or start **Voice conversation** from the composer settings. Choose **Ask first**, **Act and report**, or **Plan only** in the task settings.

Replace bracketed values with your own topic, app, text, or file. For desktop work, select the target app window or display first. Scold uses the task mode and sharing settings you choose.

| Task | Example prompt |
| --- | --- |
| Research | Research [topic] using official sources and create a short briefing with links. |
| Browser | Search YouTube for [song] by [artist], play the best match, and verify playback. |
| Documents | Create a Word report about [topic] with a summary and action items. |
| Spreadsheets | Analyze the selected spreadsheet, check missing values, and create a summary table. For an empty starter sheet, ask: “Make an Excel spreadsheet named Inventory with Item and Quantity columns.” |
| Quick artifact | “Create an editable document titled North Meadow with a short introduction.” Scold can create this clear starter request directly, then use the model when your request includes context or a specific topic. |
| Office | Select an open Word file with **Office**, then replace [old text] with [new text]. |
| Desktop | Select an app window or display, then ask Scold to find [item] and report what it sees. |
| Voice | Start a task, say “stop”, then give a new direction or resume. |

### More task examples

| Area | Example prompt |
| --- | --- |
| Web research | Search the web for [topic] and summarize the most relevant results. |
| Managed browser | Open [URL] and report the page heading and key points. |
| Browser tabs | List the managed browser tabs and open a new tab for [URL]. |
| YouTube playback | Search for [song] by [artist], select the closest result and confirm playback started. |
| Presentations | Create a five-slide presentation about [topic] with clear takeaways. |
| Slide template | Create a three-slide starter presentation titled [title]. |
| New spreadsheet | Create an Excel spreadsheet named Inventory with Item and Quantity columns. |
| Excel | Select an open workbook with **Office**, then set Summary!B2 to 42. |
| PowerPoint | Select an open presentation with **Office**, then append a slide titled [title] with [bullets]. |
| Local files | Select a folder, read [filename], and summarize the contents. |
| File creation | Select a working folder and create a Markdown checklist for [project]. |
| Clipboard | Read the current clipboard and summarize it. |
| Open an app | Open [installed app] on Windows. |
| Full-display control | Select **Full desktop & app control**, then switch to [app] and locate [item]. |
| Gmail | Connect Gmail and find messages about [topic]. |
| Calendar | Connect Google Calendar or Outlook and find upcoming events about [topic]. |
| Other connectors | Connect a supported service and find relevant [messages, pages or files]. |
| Parallel research | Compare [option A] and [option B] using independent research tasks. |
| Workflow recording | In **Agent memory and tasks**, record a browser or Windows demonstration and save it as a skill. |
| Skill replay | Run `/skill SkillName` and supply the requested field values. |
| Office command | After selecting an open Word file, use `/office append Follow up on Friday.` |
| Cloud schedule | After deploying the cloud runner, schedule a recurring Google Workspace task. |
| Meeting monitor | Start the calendar monitor, then select **Open meeting** during its join window to launch a Teams, Zoom or Meet link. Scold does not yet join or speak as an AI participant. |
| Recovery | Resume a paused task and let Scold inspect the current state before continuing. |
| Plan only | Choose **Plan only** to inspect a proposed workflow without running its actions. |

### More ways to work

- Use **Ask first** to review proposed steps or **Act and report** for eligible actions. Sensitive actions and external sharing can still require review.
- In Windows workflow recording, append demonstrations from up to four selected windows and choose a final completion indicator. Replay needs the corresponding windows open.
- Use **Agent memory and tasks** to inspect task checkpoints, edit memory, manage skills, configure connectors and enable proactive suggestions.
- Choose a Space to keep project instructions and conversations together. Export or import reusable skills as JSON.
- Turn on the cursor overlay for visible action hints. Use **Take control** to pause desktop work, then return control to Scold for a fresh preview.
- Configure fast, complex-task and vision models in Settings when your provider supports them. The main model remains the default.
- Review screenshots before sharing. Desktop previews are capped at 1024 × 640 pixels and encoded as JPEG at quality 70. Smaller previews can reduce upload size, although provider quota accounting varies. Small text may be harder to read.

For setup, limitations and additional examples, see [Workflows](docs/workflows.md), [Workflow learning](docs/workflow-learning.md), [Desktop execution](docs/general-windows.md) and [Cloud tasks](docs/cloud-agents.md).

For desktop work, select **Full desktop & app control** and choose the target. Review each preview before sharing it with the model. **Take control** pauses work so you can use the app; **Return control to Fluffy** resumes from a fresh preview. Office edits and file replacements require review. Cloud tasks require the separate setup described in [Cloud tasks](docs/cloud-agents.md).

See the [workflow guide](docs/workflows.md) for modes, file selection, exports, voice, and recovery.


## Providers and data

The included adapters support OpenAI, Anthropic, Google Gemini, Groq, OpenRouter and other OpenAI-compatible endpoints, plus local OpenAI-compatible servers such as Ollama. Choose **Groq** in Settings to save a Groq API key (stored separately and encrypted by Windows secure storage). Its default model is `qwen/qwen3.8-27b`, which supports text, images and tool use; model access and limits depend on your Groq account. Leave the key field blank to keep the saved key.

Conversation text is sent to the configured provider when planning. Selected file or folder content is shown before it is sent. On-screen control can capture the chosen app window or entire display for local preview and sends each fresh preview only after you approve it. Scold hides its own chat and corner companion during full-display capture/actions so they do not obstruct the target app. Speech recognition runs locally, and its resulting text becomes part of the conversation when you send it. Conversations and archives are stored in the local `chats.sqlite` database. Existing chat history migrates from renderer storage on first launch. Editable artifacts remain local to the app.

The local connector reads text, Markdown, CSV, JSON, Word, text-based PDF, and Excel files up to 15 MB. Scanned PDFs need OCR outside the app. Browser automation reads pages from a dedicated Chrome or Edge profile and can interact with visible links, buttons and safe text fields. Page content is shown for local review before it is sent to the configured model. Passwords, payment details and one-time codes are not entered by browser automation. The optional cloud runner includes Google Drive and Calendar connectors. The Windows connector hub supports Outlook, OneDrive, Teams, Slack, Notion and Dropbox using user supplied account tokens.

Folder output supports new DOCX, PDF, TXT, Markdown, PPTX, and XLSX artifacts. Text, Markdown, CSV, and JSON files can be created or replaced after reviewing the proposed content. Replacing an existing file always requires approval. Clipboard text is shown for approval before it is sent to the model.

The Office connector uses locally running desktop Office applications. Choose an open file and review its text before sending it to a model. Word supports appending and replacing unique text, Excel supports updating cells and formulas, and PowerPoint supports appending slides. Edits require approval and stay in the open application until you explicitly save. See [Office workflows](docs/workflows.md#work-with-open-office-files) for local commands and limits.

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


### Gemini temporary capacity errors

Gemini may return HTTP 503 when a model is temporarily overloaded. Scold applies bounded retries with backoff. If the request still fails during desktop analysis, the task is saved and offers **Retry with a fresh preview**. The retry requires a new screen preview and renewed sharing approval; failed analysis does not repeat desktop input actions. HTTP 429 rate/quota failures and 401/403 key/permission failures are reported separately. See [Gemini retry guidance](https://ai.google.dev/gemini-api/docs/troubleshooting).
