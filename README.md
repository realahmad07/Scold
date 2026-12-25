# Fluffy Scold

<p align="center">
  <img src="assets/fluffy-cloud.gif" width="180" alt="Fluffy, Scold's animated cloud companion">
</p>

<p align="center"><strong>Your Windows AI agent for apps, files, browser work, and everyday tasks.</strong></p>

<p align="center">
  <a href="https://github.com/realahmad07/Scold/releases/latest"><img src="https://img.shields.io/badge/Download-Windows-6c4ce5?logo=windows&logoColor=white" alt="Download for Windows"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-2ea44f.svg" alt="MIT license"></a>
  <a href="https://github.com/realahmad07/Scold/actions/workflows/ci.yml"><img src="https://github.com/realahmad07/Scold/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
  <a href="https://github.com/realahmad07/Scold/actions/workflows/windows-release.yml"><img src="https://github.com/realahmad07/Scold/actions/workflows/windows-release.yml/badge.svg" alt="Windows build status"></a>
</p>

<p align="center"><a href="#install">Install</a> · <a href="#try-a-task">Try a task</a> · <a href="#capabilities">Capabilities</a> · <a href="#privacy">Privacy</a> · <a href="docs/architecture.md">Architecture</a></p>

Scold is an open-source Windows desktop agent with a small floating cloud companion and a compact chat window. Ask in plain language, then let Scold use supported Windows controls, a managed browser, local files, Office, and connected services. Use text or voice, keep work in separate Spaces, and pause or redirect tasks when needed.

> **Start here:** [Download Scold for Windows](https://github.com/realahmad07/Scold/releases/latest/download/Scold-Setup.exe) · [See the current build](https://github.com/realahmad07/Scold/actions/workflows/windows-release.yml)

<a id="capabilities"></a>
## ✨ What Scold can do

| 🖥️ Windows | 🌐 Browser | 📄 Work files | 🎙️ Voice |
| --- | --- | --- | --- |
| Open apps; work in a selected window or display; use accessibility labels, keyboard and pointer actions | Search, read pages, click controls, manage tabs, and play YouTube media in an isolated Chrome or Edge profile | Read supported files; create documents, presentations, and spreadsheets; edit an open Office file | Dictate or talk continuously; hear progress; say “stop” or redirect a running task |

- **Choose how it acts:** Ask first, Act and report, or Plan only. Screen previews require your sharing approval by default. Stop, redirect, pause for takeover, and resume tasks.
- **Check results:** Scold verifies visible desktop outcomes and supported file and Office edits before reporting completion. Failed steps can be retried or replanned within bounds.
- **Learn workflows:** Record supported browser or Windows demonstrations, save reusable skills, and import or export skills as JSON.
- **Keep context:** Use local Spaces, editable memory, task checkpoints, chat history, and a floating companion with customizable art and status animations.
- **Connect services:** Gmail, Google Calendar, Google Drive, Outlook, OneDrive, Teams, Slack, Notion, and Dropbox. Bring tokens with the needed permissions.
- **Optional cloud work:** A separately deployed Google Apps Script runner can schedule Google Workspace tasks and coordinate read-only workers while your PC is off.

### Meeting links

Scold can find Teams, Zoom, and Meet links in connected calendars and open a validated link during its join window. **Joining as an AI participant, listening to meeting audio, and speaking in calls are not implemented yet.** See the [meeting assistant notes](docs/meeting-assistant.md).

<a id="install"></a>
## 🚀 Install

Download and run [Scold-Setup.exe](https://github.com/realahmad07/Scold/releases/latest/download/Scold-Setup.exe) on Windows 10 or 11 (64-bit). The installer may be unsigned. For a newer commit, download its `Scold-Windows-<commit>` artifact from a [successful Windows workflow](https://github.com/realahmad07/Scold/actions/workflows/windows-release.yml); artifacts expire after 14 days and need GitHub sign-in.

Open Scold from the cloud icon or press **Ctrl+Shift+Space**. Open **Settings**, choose a provider, paste its API key, and save. New installations select Groq Qwen 3.8 27B. Keys are stored separately with Windows secure storage; leaving a key field blank keeps the saved key. You can also configure OpenAI, Anthropic, Gemini, OpenRouter, another OpenAI-compatible endpoint, or a local compatible server.

### Run from source

Requirements: Windows 10/11, Node.js 22+, npm, and .NET Framework with System.Speech for the local voice helper.

```powershell
npm ci
npm start
```

Open **Settings** to add a model key. On-screen planning requires a vision-capable model. See [provider setup and data handling](docs/privacy.md).

<a id="try-a-task"></a>
## 💬 Try saying

Choose **Ask first**, **Act and report**, or **Plan only** in task settings. Replace bracketed details with your own. For on-screen work, select the app window or display first.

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
- “Compare [option A] with [option B] using independent research.”
- “After the cloud runner is configured, schedule this Google Workspace task every [interval].”
- “Check my calendar for my next Zoom call and open its link.”
- “Look for the Teams meeting in my calendar and open it when it is ready.”
- “Find the Meet link for [event title] and open it.”
- “When I say stop, stop the current task. Then wait for my next instruction.”

</details>

## 🎛️ Desktop controls

- **Ctrl+Shift+Space** opens Scold.
- **Ctrl+Shift+D** toggles dictation.
- **Ctrl+Shift+Backspace** stops the current task.
- **Ctrl+K** starts a new conversation.
- **Take control** pauses desktop work; **Return control to Fluffy** resumes from a fresh preview.

Desktop previews are resized to at most **1024 × 640** and JPEG quality **70** to reduce image size. Small text may be harder to read. Scold prefers Windows accessibility labels when available; some custom, elevated, or inaccessible controls still need foreground interaction or manual work.

<a id="privacy"></a>
## 🔐 Privacy and control

- Chat, Spaces, memory, task checkpoints, and created files are stored locally. API keys use Windows secure storage.
- Prompts go to your selected model provider. A selected screen preview is shared only after you approve it. Review the target and preview first.
- Browser automation uses a separate managed profile. Passwords, payment details, and one-time codes are not entered by browser automation.
- Sensitive submissions and some file or Office changes require review. You can stop, redirect, or take over a task.
- Cloud tasks, service connectors, and meeting monitoring require separate setup and permissions.

Read the full [privacy guide](docs/privacy.md), [workflow guide](docs/workflows.md), and [desktop control limits](docs/general-windows.md).

## 🧰 Build and test

```powershell
npm test
npm run regression:tasks
npm run dist:win
```

To test the actual Windows installer with an isolated temporary profile (no model request):

```powershell
npm run smoke:installed-win -- --installer=dist/Scold-Setup.exe
```

Live provider benchmarks can use API quota. The automated suite and installer smoke do not call a model provider.

## 📚 Guides

| Guide | What’s inside |
| --- | --- |
| [Workflows](docs/workflows.md) | Task modes, voice, files, artifacts, and recovery |
| [Architecture](docs/architecture.md) | Processes, modules, and data flow |
| [Workflow learning](docs/workflow-learning.md) | Recording, reusable skills, cloud workspaces, and parallel work |
| [Browser automation](docs/browser-automation.md) | Managed profiles, actions, and limits |
| [Cloud tasks](docs/cloud-agents.md) | Google setup, schedules, connectors, and workers |
| [Meeting assistant](docs/meeting-assistant.md) | Calendar detection, opening links, and audio integration gaps |
| [Competitive review](docs/competitive-review.md) | Market comparison and roadmap |
| [Launch readiness](docs/launch-readiness.md) | Benchmarks, tested behavior, and remaining launch checks |
| [Development](docs/development.md) · [Support](SUPPORT.md) · [Releases](docs/releases.md) | Contribute, troubleshoot, and download |

## 🤝 Contribute

Bug reports and feature requests belong in [GitHub Issues](https://github.com/realahmad07/Scold/issues). Contributions are welcome through [pull requests](https://github.com/realahmad07/Scold/pulls). See the [development guide](docs/development.md) and [plugin SDK](docs/plugin-sdk.md).

## 📄 License

Scold source code is licensed under the [MIT License](LICENSE). The companion artwork remains subject to its original usage terms; see [artwork provenance](docs/artwork.md) before redistribution. Third-party packages keep their own licenses.
