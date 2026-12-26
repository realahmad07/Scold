# Architecture

See [Agent decisions and verification](agent-execution.md) for the observation loop, independent checks, interruption behavior and current limitations.

Fluffy Scold is an Electron application with two visible windows. A small, animated, always-on-top companion sits in the desktop corner and opens a frameless chat workspace. The chat contains local Spaces, recent activity, task controls and settings. It can be hidden or minimized while the companion remains available; expanding resizes the same conversation.

~~~mermaid
flowchart LR
  User[User] --> Cloud[Cloud companion]
  Cloud --> Agent[Agent renderer]
  Cloud --> Appearance[Companion settings]
  Appearance --> Main
  Agent --> Bridge[Preload bridge]
  Bridge --> Main[Electron main process]
  Main --> Planner[Task planner]
  Planner --> Model[Configured model adapter]
  Main --> Desktop[Selected display and app-window controller]
  Main --> Browser[Managed Chrome / Edge controller]
  Main --> State[Local memory, skills, jobs and measurements]
  Main --> Services[Account connectors]
  Desktop --> Input[Windows input helper]
  Input --> UIA[Windows UI Automation]
  Main --> Files[Local file and app tools]
  Main --> Workspace[Selected folder and clipboard]
  Main --> Office[Office connector]
  Office --> OfficeHelper[Windows Office helper]
  Main --> Exports[Artifact exporters]
  Main --> Voice[Windows voice helper]
  Agent --> History[Local conversation history]
  Cloud[Google Apps Script runner] --> Sheet[Private Google Sheets task store]
  Sheet --> Mobile[Google Sheets mobile app]
  Cloud --> CloudModel[Configured OpenAI-compatible model]
  Cloud --> Google[Owner-authorized Gmail / Calendar / Drive / Docs]
  Cloud --> Queue[Cloud browser queue]
  Queue --> Worker[Hosted Chromium worker]
~~~

The optional cloud runner is a separate Apps Script project and execution environment. It shares the Fluffy Scold product but does not connect to Electron's local chat process. The user creates and authorizes the script project, supplies its own model key, and can use its private spreadsheet as a mobile command surface. A separate Node worker can claim bounded read-only browser jobs from the Apps Script queue. The worker must be hosted and configured by the operator. Google-hosted tasks and Windows desktop tasks therefore have separate queues and histories.

## Process responsibilities

| Component | Responsibility |
| --- | --- |
| Agent renderer | Displays the frameless chat, local Space selector, recent activity, messages, task plans, previews, editable artifacts, settings, and conversation history. |
| Companion renderer | Displays the animated cloud and its current mood. Clicking it opens the agent. |
| Companion settings | Stores the selected image, size, motion preference, and status label preference locally. The main process remembers the window position. |
| Preload bridge | Exposes the specific application operations the renderers call through Electron IPC. |
| Main process | Owns windows, tray, shortcuts, settings, and the registration of application handlers. |
| Model adapter | Converts a common conversation request into the selected provider’s format and returns the model’s text. |
| Agent state | Stores user-managed memory, writing preferences, portable skills, MCP task history, task checkpoints and bounded request measurements in the Windows user-data folder. |
| Planner | Requests a JSON plan, supplies prior approved observations, and returns the next steps to the renderer. |
| MCP bridge | A Node stdio host exposes natural-language app, browser, file and desktop tasks, task status and cancellation, workflow skill execution, app and window discovery, and an exact-window screenshot export behind a Windows confirmation dialog. It authenticates local named-pipe requests with a per-user token and enforces read, task and optional capture scopes. Bridge errors include stable codes, retryability and bounded details; tasks use the same visible renderer runner and approval rules. Task status and final summaries persist locally; a task active when Scold restarts is marked interrupted and is never silently replayed by the MCP manager. |
| Decision models | A distinct configured fast model can handle simple requests. A bounded complexity estimate skips that pass and selects the configured deep model for multi-action or multi-app work, recovery, verification, and long writing requests. Groq Qwen uses a single compact planning request for routine work and low reasoning for recovery. Plans are checked before execution and can be repaired once. A visual check examines completion evidence. Optional model names are stored per provider. |
| Desktop controller | Lists windows, captures a selected preview, watches selected-window changes during analysis, asks the model for visible next actions, and sends validated actions to the Windows input helper. |
| Browser controller | Launches or reconnects to task-isolated Chrome/Edge profiles over loopback CDP; navigates, searches, reads page text, clicks semantic controls, types into safe fields, manages tabs and controls media. |
| Windows input helper | Maps preview coordinates to the selected window and performs pointer, keyboard, typing, and scrolling actions. With background control enabled it invokes supported UI Automation patterns; if an app exposes only a label and bounds, Scold rechecks that target and uses native input in the selected window, which can bring it forward. Other actions use the foreground desktop. |
| Connector hub | Stores user supplied Microsoft Graph, Slack, Notion and Dropbox tokens using Windows secure storage, then makes bounded read/write requests. |
| Independent workers | Validate dependencies and run read-only analysis, connector reads, or isolated browser sessions concurrently. Sharing reviews are serialized. |
| Update service | Checks packaged GitHub releases through Electron's updater. Source runs display an installed-app message. |
| Document tools | Open Windows pickers, extract supported document text, list a chosen folder, launch apps, and open web links. |
| Workspace connector | Creates files in the chosen folder, previews text replacements, and reads or writes clipboard text on request. |
| Office connector | Lists running Office files, manages the selected file, previews edits, and requests explicit approval before edits or saves. |
| Windows Office helper | Uses the desktop Office object models to read and modify the selected Word, Excel, or PowerPoint file. |
| Artifact exporters | Turn editable conversation artifacts into Word, PDF, text, Markdown, PowerPoint, or Excel files. |
| Voice helper | Uses Windows System.Speech for local dictation and reports interim and final text to the agent. |
| Voice conversation | Debounces final speech into requests, optionally prepares a read-only plan from stable interim text, and routes spoken directions to the active task. Local speech synthesis reads replies and throttled progress. |
| Meeting assistant foundation | `meeting-calendar.js` discovers accessible Google and Outlook calendars; `meeting-monitor.js` checks the chosen calendars, keeps meeting links in memory until the user opens one, and avoids leaking them in status results. It can open a due link but cannot join or handle live call media; see [Meeting assistant](meeting-assistant.md). |
| Sessions | Store a separate conversation per Space and up to ten local archives in renderer storage. |
| Spaces and activity | Store up to 20 named Spaces with user-written instructions and a 12-item recent-activity list in local renderer storage. Space context is passed to the planner and selected-window analyzer; files are not silently indexed. |
| Cloud runner | Reads commands from a private Google spreadsheet, schedules recurring jobs, calls an OpenAI-compatible model, and runs owner-authorized Google service connectors while the Windows PC is offline. |
| Cloud task store | Keeps task state, pending approvals, run history, connector previews and task results in the script owner's spreadsheet. |

## General Windows execution

`windows-apps.js` caches Start application and shortcut discovery. The desktop planner can request a window handoff, and `window-targets.js` suggests a unique title match. The renderer carries the goal and progress into the next selected window and obtains fresh preview consent. See [General Windows tasks](general-windows.md).

## Product quality layer

The planner validates proposed actions against a bounded outcome ledger in `decision-policy.js`. `outcome-verification.js` checks tool evidence against recorded observations and verifies desktop outcomes from fresh previews. `quality-metrics.js` summarizes task measurements, and `provider-health.js` manages short provider cooldowns. Bundled contributor tools are loaded by `plugin-sdk.js` and invoked through the normal task runner. See [Product quality](product-quality.md) and the [Plugin SDK](plugin-sdk.md).

## Request path

1. The renderer records the user request, recent conversation, approval mode, preferred work method, and any previously selected desktop target.
2. Every request goes to the model-led decision planner. It interprets the goal and returns one route: chat reply, connected tools, or Windows desktop control. The work-method setting is guidance rather than a hard gate.
   For Groq, the adapter requests JSON output and applies Qwen reasoning settings when that model is selected. The planner validates tool arguments before returning a plan, with one bounded repair attempt. The request is cancellable and has an overall 25-second deadline.
3. For chat, the renderer displays the model's reply. For connected tools, the planner proposes tool steps and the renderer executes them with the selected approval mode. For desktop work, the renderer asks the user to select a display or app if needed, then obtains a local preview and requests approval before sharing it with the vision model.
4. The execution loop checks results, updates observations, and asks the model what should happen next. Read-only browser routes can reuse a short-lived decision cache keyed to the request context. It does not decide from a fixed list of user phrases.
   A distinct configured quick decision model has a 3.5 second deadline and falls back to the full planner when unavailable or uncertain. A bounded complexity estimate skips the quick pass for multi-action or multi-app requests, recovery, verification and long writing; when configured, the full planner uses the provider's deep role model. Without a distinct model, Scold calls the main planner directly. The quick pass is also skipped for prior tool observations and named Space context. Desktop completion requires visible evidence from the current screenshot. A distinct configured vision model checks completion independently; missing evidence also triggers a separate check.
   Retrieved observations are passed as a JSON data array, and planner, worker, fast-decision and verifier prompts explicitly treat source content as untrusted evidence. The user request defines the task; text inside a page, email, document, screenshot, clipboard or connector response cannot grant additional permissions. Model instructions are one defense, so sensitive-action approval and deterministic desktop checks still apply.
5. A chosen file or folder is previewed locally. The user can approve the content for the next model request.
6. Results can trigger another planning round. Tool-based tasks are bounded to 24 planning rounds per segment and can resume from a saved local checkpoint. The active Space's user-authored instructions are included as bounded context.
   Failed steps and unverified media playback trigger a bounded recovery pass. Desktop recovery captures a fresh image after a failed batch and avoids repeating an identical action on an unchanged image. A visual check that finds an incomplete result asks the planner to reconsider once. Desktop task timing reports capture, analysis and action time, excluding user review time. YouTube playback checks run in the page and return when playback advances, with a bounded retry when verification fails.
7. Artifacts remain editable in the conversation until the user chooses a save destination.

For Groq requests that return server-sent events, Scold can surface parsed chat text before the complete response arrives. Structured planning still waits for a valid plan. Providers without compatible streaming return a normal complete response. A configured fallback is used only for bounded transient provider errors; authentication and validation errors are shown directly.

## Optional cloud task path

1. The user installs the files in `cloud/apps-script` into a separate Google Apps Script project, stores the model credentials in that project, and runs its setup function.
2. Setup creates a spreadsheet and installs a one-minute clock trigger plus an edit trigger. The spreadsheet is the durable queue; commands can be entered from the Google Sheets phone app. Google can delay trigger execution.
3. The runner validates the request and persists task state before making a model request. The model can request bounded reads from Gmail, Calendar, Drive or Docs. With the default review policy, connector content remains pending until the user shares it with the model.
4. Every connector write is recorded as a pending action and waits for a separate approval command. Approved writes execute as the Google account that owns and authorized the script.
5. The coordinator may launch up to three independent workers at once. Workers can analyze context, read a connector, or use an isolated browser session. Dependent analysis receives approved results. Only the coordinator can propose a write.
6. Results and run history are written to the spreadsheet. Recurring jobs schedule the next occurrence after completion; failed runs pause for review. Google trigger delays and service quotas affect timing.

This runner has no access to Windows apps, local files, screen captures, or the desktop agent's settings. The cloud model configuration is not copied from the desktop application. Spreadsheet editors can issue commands as the script owner, so the spreadsheet and Apps Script project should only be shared with trusted people.

## Window control path

The desktop controller receives either a selected app-window identifier or a display identifier. It returns a local preview and a short-lived capture reference. The renderer shows the target name, image, and destination provider. After the user approves sharing, the model proposes a small set of actions. Full-display mode can reason across multiple visible apps; app-window mode constrains the capture and pointer actions to the selected window. The plan can contain clicks, double-clicks, right-clicks, drags, typing, key presses, app switching with Alt+Tab, or scrolling.

A bounded Windows accessibility tree read runs alongside screenshot capture and supplies visible enabled control names, roles, Automation IDs, help text and bounds with the preview. Selected windows get up to four seconds for the first scan and a second scan of up to 2.5 seconds if only window chrome is available. Chromium can expose its document tree after the first request. Full-display labels retain a 550 ms deadline. Previews are resized to at most 1024 × 640 and encoded as JPEG quality 70. Window captures prefer the native frame so the image and input coordinates share the same bounds. Scold compares frames from the same capture source while analysis is running. With background control on, supported buttons use InvokePattern or TogglePattern and text boxes use ValuePattern. Chromium and Electron controls may expose labels and bounds without action patterns. In that case the native helper rechecks the element name and bounds, then uses native input in the selected window, which may bring it forward. If the tree is unavailable, Scold uses the screenshot alone. In full display mode the labels come from the foreground window, while the image covers the selected display.

In Ask first mode, the renderer presents the proposed actions for review. In Act and report mode, low-impact supported actions run after the preview has been shared. Before native input, a deterministic check maps actions to accessibility controls. In Act and report, a control that appears to send, delete or pay gets an exact one-action Windows confirmation; Ask first confirms a wider set of high-impact controls. Scold asks, then Scold rereads the control and stops if its name, role, or bounds changed. Detected credential fields and common secret formats are blocked. Sensitive actions without a current, grounded target pause for the user. A fresh preview is requested after each action batch. The user can queue additional directions while the task waits for analysis, or use Take control to pause at a checkpoint, hide Scold's windows, and operate the desktop directly. Return control asks the agent to capture and inspect the updated state before continuing.

The main process validates action shapes using desktop-actions.js. For an app window, a compiled Windows helper receives its window handle and maps coordinates to the visible window. For a full display, the helper receives the selected display bounds and validates pointer positions against that monitor. Full-display keyboard input goes to the current foreground application; the helper does not inject into background processes. The renderer sends planned steps separately so a stop or new direction can discard later input; the helper checks the foreground/target state before operations.

Immediately before dispatch, the main process rereads the chosen app or display and compares its compact 32 × 20 frame signature with the approved preview. If the frame is unavailable or differs by more than the change threshold, the action batch is rejected and requires a fresh preview. Native window capture is used for the comparison when that was the preview source.

Each renderer capture, analysis result, delayed refresh, and proposed run is tied to a monotonically increasing task-round sequence. Pausing, handing off, completing, or resuming invalidates older continuations. If an older capture or model response arrives late, Scold discards its preview and does not replace the current task UI or execute that plan.

If Electron returns an empty or uniformly colored thumbnail, the helper can request a snapshot of the selected window using Windows [PrintWindow](https://learn.microsoft.com/windows/win32/api/winuser/nf-winuser-printwindow). The snapshot stays local until the user approves sharing. The capture helper has a ten-second timeout, and some apps may still decline to render a usable image.

## Data locations

Settings, encrypted provider/connector keys, and agent memory, writing preferences, skills, task checkpoints and bounded model measurements are stored in the app's Windows user-data directory. Conversations and archives are stored in `chats.sqlite` in that directory. The main process owns the SQLite connection and exposes a limited set of chat operations to the agent renderer. Legacy chat data is imported transactionally before its renderer copies are removed. Clearing history deletes the chat rows and prevents legacy copies from being restored. Space definitions, drafts and recent activity remain in renderer local storage. File content is read only after the user selects a file or folder. Window/display images are temporary previews in the main process and are shared only when the user chooses the share action. Checkpoints store the goal, target identity, completed progress, and uncertain current action; they do not include API keys.

Selected-window changes are sampled during model analysis and can cancel stale work; this is not continuous video understanding. Voice stop/redirect can cancel planning and discard later steps, but speech capture still depends on Windows speech services and is not full-duplex streaming audio. Background browser sessions use an isolated Chromium process. The optional cloud computer is a separate hosted Chromium worker and cannot operate Windows apps. A desktop task is checkpointed after actions and can be offered for recovery after an app restart; if an action was interrupted, the next model call must inspect the current state before any repeat. The companion is a separate transparent always-on-top window; the frameless chat remains a local Electron window. Browser automation uses a separate persistent profile with a localhost-only DevTools endpoint; it does not attach to the user's everyday browser profile.

## Workspace writes

The document picker records the selected working folder in the main process. The workspace connector prepares a proposed file in memory and returns its preview to the agent. The renderer requests approval for replacements and for new files in Ask first mode. Act and report can create a new file in the selected folder after the plan is displayed. A prepared write expires after five minutes.

New exported artifacts use the same serializers as the Save file action. Text replacements support TXT, Markdown, CSV, and JSON. The connector checks whether the existing text changed since the preview before writing it. Exported binary artifacts require a new name. Clipboard reads are previewed before model sharing.

## Office connection

The Office helper attaches to running desktop Office applications through their COM object models. The main process keeps file locators and exposes opaque choices to the renderer. The user selects an open document and reviews its extracted text before it can be shared with the configured provider. The preview includes up to 23,000 characters and is also limited to 12 worksheets, 100 rows and 20 columns per used range, or 80 slides.

An edit is prepared in the main process and displayed for approval. The helper checks the relevant content again before applying the edit. Word checks the document text, Excel checks the target cells, and PowerPoint checks the slide count. Edits affect the open application. Saving requires a separate approval and uses the existing file or a destination selected in the Windows save dialog. A failed or interrupted Office operation may have partially completed, so inspect the open file before retrying.
