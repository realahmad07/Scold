# Architecture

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
  Desktop --> Input[Windows input helper]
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
~~~

The optional cloud runner is a separate Apps Script project and execution environment. It shares the Fluffy Scold product but does not connect to Electron's local chat process. The user creates and authorizes the script project, supplies its own model key, and can use its private spreadsheet as a mobile command surface. Google-hosted tasks and Windows desktop tasks therefore have separate queues and histories.

## Process responsibilities

| Component | Responsibility |
| --- | --- |
| Agent renderer | Displays the frameless chat, local Space selector, recent activity, messages, task plans, previews, editable artifacts, settings, and conversation history. |
| Companion renderer | Displays the animated cloud and its current mood. Clicking it opens the agent. |
| Companion settings | Stores the selected image, size, motion preference, and status label preference locally. The main process remembers the window position. |
| Preload bridge | Exposes the specific application operations the renderers call through Electron IPC. |
| Main process | Owns windows, tray, shortcuts, settings, and the registration of application handlers. |
| Model adapter | Converts a common conversation request into the selected provider’s format and returns the model’s text. |
| Planner | Requests a JSON plan, supplies prior approved observations, and returns the next steps to the renderer. |
| Decision models | A compact pass handles chat and a small set of simple tools. Complex work falls back to the full planner. A separate visual check examines the final screenshot before a desktop completion is reported. Optional model names are stored per provider; blank names use the main model. |
| Desktop controller | Lists windows, captures a selected preview, asks the model for visible next actions, and sends validated actions to the Windows input helper. |
| Browser controller | Launches or reconnects to a dedicated Chrome/Edge profile over loopback CDP; navigates, searches, reads page text, clicks semantic controls, types into safe fields, manages tabs and controls media. |
| Windows input helper | Maps preview coordinates to the selected window and performs pointer, keyboard, typing, and scrolling actions. |
| Document tools | Open Windows pickers, extract supported document text, list a chosen folder, launch apps, and open web links. |
| Workspace connector | Creates files in the chosen folder, previews text replacements, and reads or writes clipboard text on request. |
| Office connector | Lists running Office files, manages the selected file, previews edits, and requests explicit approval before edits or saves. |
| Windows Office helper | Uses the desktop Office object models to read and modify the selected Word, Excel, or PowerPoint file. |
| Artifact exporters | Turn editable conversation artifacts into Word, PDF, text, Markdown, PowerPoint, or Excel files. |
| Voice helper | Uses Windows System.Speech for local dictation and reports interim and final text to the agent. |
| Voice conversation | Debounces final speech into requests, optionally prepares a read-only plan from stable interim text, and routes spoken directions to the active task. Local speech synthesis reads replies and throttled progress. |
| Sessions | Store a separate conversation per Space and up to ten local archives in renderer storage. |
| Spaces and activity | Store up to 20 named Spaces with user-written instructions and a 12-item recent-activity list in local renderer storage. Space context is passed to the planner and selected-window analyzer; files are not silently indexed. |
| Cloud runner | Reads commands from a private Google spreadsheet, schedules recurring jobs, calls an OpenAI-compatible model, and runs owner-authorized Google service connectors while the Windows PC is offline. |
| Cloud task store | Keeps task state, pending approvals, run history, connector previews and task results in the script owner's spreadsheet. |

## Request path

1. The renderer records the user request, recent conversation, approval mode, preferred work method, and any previously selected desktop target.
2. Every request goes to the model-led decision planner. It interprets the goal and returns one route: chat reply, connected tools, or Windows desktop control. The work-method setting is guidance rather than a hard gate.
3. For chat, the renderer displays the model's reply. For connected tools, the planner proposes tool steps and the renderer executes them with the selected approval mode. For desktop work, the renderer asks the user to select a display or app if needed, then obtains a local preview and requests approval before sharing it with the vision model.
4. The execution loop checks results, updates observations, and asks the model what should happen next. It does not decide from a fixed list of user phrases.
   A distinct configured quick decision model has a 3.5 second deadline and falls back to the full planner when unavailable or uncertain. Without a distinct model, Scold calls the main planner directly. The quick pass is skipped for verification, prior tool observations and named Space context. Desktop completion requires visible evidence from the current screenshot. A distinct configured vision model checks completion independently; missing evidence also triggers a separate check.
5. A chosen file or folder is previewed locally. The user can approve the content for the next model request.
6. Results can trigger another planning round. Tool-based tasks are bounded to 24 planning rounds per segment and can resume from a saved local checkpoint. The active Space's user-authored instructions are included as bounded context.
   Failed steps and unverified media playback trigger a bounded recovery pass. Desktop recovery captures a fresh image after a failed batch and avoids repeating an identical action on an unchanged image. A visual check that finds an incomplete result asks the planner to reconsider once. Desktop task timing reports capture, analysis and action time, excluding user review time. YouTube playback checks run in the page and return when playback advances, with a bounded retry when verification fails.
7. Artifacts remain editable in the conversation until the user chooses a save destination.

## Optional cloud task path

1. The user installs the files in `cloud/apps-script` into a separate Google Apps Script project, stores the model credentials in that project, and runs its setup function.
2. Setup creates a spreadsheet and installs a one-minute clock trigger plus an edit trigger. The spreadsheet is the durable queue; commands can be entered from the Google Sheets phone app. Google can delay trigger execution.
3. The runner validates the request and persists task state before making a model request. The model can request bounded reads from Gmail, Calendar, Drive or Docs. With the default review policy, connector content remains pending until the user shares it with the model.
4. Every connector write is recorded as a pending action and waits for a separate approval command. Approved writes execute as the Google account that owns and authorized the script.
5. The coordinator may launch two to four independent workers. Their model calls run together, workers can request read-only connectors subject to the task sharing policy, and only the coordinator can propose a write.
6. Results and run history are written to the spreadsheet. Recurring jobs schedule the next occurrence after completion; failed runs pause for review. Google trigger delays and service quotas affect timing.

This runner has no access to Windows apps, local files, screen captures, or the desktop agent's settings. The cloud model configuration is not copied from the desktop application. Spreadsheet editors can issue commands as the script owner, so the spreadsheet and Apps Script project should only be shared with trusted people.

## Window control path

The desktop controller receives either a selected app-window identifier or a display identifier. It returns a local preview and a short-lived capture reference. The renderer shows the target name, image, and destination provider. After the user approves sharing, the model proposes a small set of actions. Full-display mode can reason across multiple visible apps; app-window mode constrains the capture and pointer actions to the selected window. The plan can contain clicks, double-clicks, right-clicks, drags, typing, key presses, app switching with Alt+Tab, or scrolling.

A bounded Windows accessibility tree read runs alongside screenshot capture and supplies visible control names, roles and bounds with the preview. Cached UI Automation properties and streamed labels allow a partial result within a 550 ms deadline. The preview uses JPEG quality 88 to reduce upload size. The model can reference an element ID from that capture. The renderer maps the ID to the center of its recorded bounds before executing the usual action. If the tree is unavailable or times out before returning labels, Scold uses the screenshot alone. In full display mode the labels come from the foreground window, while the image covers the selected display.

In Ask first mode, the renderer presents the proposed actions for review. In Act and report mode, low-impact supported actions run after the preview has been shared. A fresh preview is requested after each action batch. The user can queue additional directions while the task waits for analysis, or use Take control to pause at a checkpoint, hide Scold's windows, and operate the desktop directly. Return control asks the agent to capture and inspect the updated state before continuing. Potentially sensitive actions trigger a human handoff rather than model-directed input.

The main process validates action shapes using desktop-actions.js. For an app window, a compiled Windows helper receives its window handle and maps coordinates to the visible window. For a full display, the helper receives the selected display bounds and validates pointer positions against that monitor. Full-display keyboard input goes to the current foreground application; the helper does not inject into background processes. The helper executes a bounded action batch and checks the foreground/target state between operations.

If Electron returns an empty or uniformly colored thumbnail, the helper can request a snapshot of the selected window using Windows [PrintWindow](https://learn.microsoft.com/windows/win32/api/winuser/nf-winuser-printwindow). The snapshot stays local until the user approves sharing. The capture helper has a ten-second timeout, and some apps may still decline to render a usable image.

## Data locations

Settings and provider keys are stored in the app’s Windows user-data directory. Conversation history, Space definitions, recent activity, and bounded tool/screen-task checkpoints live in renderer local storage. File content is read only after the user selects a file or folder. Window/display images are temporary previews in the main process and are shared only when the user chooses the share action. Checkpoints store the goal, target identity, completed progress, and uncertain current action; they do not include API keys.

The current implementation uses an approved screenshot/action loop and foreground Windows input. It does not provide continuous live video streaming, real-time voice streaming while actions execute, desktop annotation overlays, or background input into arbitrary applications. A desktop task is checkpointed after action batches and can be offered for recovery after an app restart; if an action batch was interrupted, the next model call must inspect the current state before any repeat. The companion is a separate transparent always-on-top window; the frameless chat remains a local Electron window. Browser automation uses a separate persistent Chrome/Edge profile with a localhost-only DevTools endpoint; it does not attach to the user's everyday browser profile.

## Workspace writes

The document picker records the selected working folder in the main process. The workspace connector prepares a proposed file in memory and returns its preview to the agent. The renderer requests approval for replacements and for new files in Ask first mode. Act and report can create a new file in the selected folder after the plan is displayed. A prepared write expires after five minutes.

New exported artifacts use the same serializers as the Save file action. Text replacements support TXT, Markdown, CSV, and JSON. The connector checks whether the existing text changed since the preview before writing it. Exported binary artifacts require a new name. Clipboard reads are previewed before model sharing.

## Office connection

The Office helper attaches to running desktop Office applications through their COM object models. The main process keeps file locators and exposes opaque choices to the renderer. The user selects an open document and reviews its extracted text before it can be shared with the configured provider. The preview includes up to 23,000 characters and is also limited to 12 worksheets, 100 rows and 20 columns per used range, or 80 slides.

An edit is prepared in the main process and displayed for approval. The helper checks the relevant content again before applying the edit. Word checks the document text, Excel checks the target cells, and PowerPoint checks the slide count. Edits affect the open application. Saving requires a separate approval and uses the existing file or a destination selected in the Windows save dialog. A failed or interrupted Office operation may have partially completed, so inspect the open file before retrying.
