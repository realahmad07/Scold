# General Windows task execution

## Application discovery

Scold searches the current user's Windows Start applications and Start Menu shortcuts. The catalog is cached for five minutes and concurrent requests share one discovery operation. Searches rank exact names, word matches and close spelling variants. When several matches are equally plausible, Scold can ask the user to choose. A selected result carries an opaque application ID for launching the same entry.

Use natural language, such as “Open Paint” or “Find Visual Studio Code and open it.” Scold can also use the application chooser for an executable that is absent from the catalog. Launching requests Windows to open the application. When a matching window is observed, the task result records its title.

## Work across applications

1. The planner uses a connected tool when it directly fits the goal, or discovers and opens an installed app.
2. For visible app work, Scold suggests a window by its title when the match is unique. The user selects the window and starts the desktop task.
3. Scold previews the selected window locally. The user approves sharing the preview, and can choose to share fresh previews of that same target for the task.
4. When the next part requires a different app or separate dialog, Scold saves progress and offers a window handoff. Selecting the next window starts a fresh preview and sharing approval. The full goal, recorded progress and relevant handoff text carry forward. The handoff panel lets the user inspect and omit carried text.
5. Scold checks the requested outcome against the current observation. Interrupted handoffs can be resumed from the saved task.

For example, ask Scold to open a document, summarize it, then put the summary in a spreadsheet. A file can be opened with its Windows association through the file picker or from the selected folder. Use the window picker to choose the document and spreadsheet windows as needed.

## Interaction

Supported desktop actions include clicks, dragging, scrolling, text entry, common application shortcuts and accessibility controls when Windows exposes them. The shortcut set includes letter and number keys, F1–F12, navigation keys, and supported Ctrl, Shift and Alt combinations. The app can also operate a user-selected full display. Each new window requires a fresh sharing decision.

In foreground control, Scold can select a unique exact phrase in a text control that exposes Windows TextPattern. It checks the selection after applying it. Repeated phrases and controls without selection support require a longer phrase or manual selection. Strict background control does not support text selection. To run the disposable Windows selection check after building the native helper, use `node scripts/smoke-text-selection.js --live`.

Named containers that expose Windows ScrollPattern can also be scrolled in foreground control. Scold checks the scroll position afterward and reports when the container cannot move. Strict background mode does not support this action. Run `node scripts/smoke-accessible-scroll.js --live` after building the helper to check it against a disposable Windows list.

When a visible operation is still loading, Scold can wait and capture a fresh view after 1, 2 and 4 seconds. Stop and redirect remain available during the wait. If loading persists, Scold pauses for inspection. Automatic sharing follows the existing selection for the current window.

During analysis, Scold also checks small clusters of changed pixels in its local frame sample. This can detect a compact dialog or control change even when most of the window is unchanged. Isolated sample noise is ignored. A changed preview is checked again before input is dispatched. Small or low-contrast changes can still escape detection.

For requests such as “the second result,” Scold can suggest a visible control using its position and label. The suggestion is a hint for the planner. It does not establish that the control is the intended result when the page has ambiguous labels or a complex layout.

The task metrics panel reports median and p95 time to the first tool-step start or desktop action dispatch when available. This measures from task start, including any review time before that point. A tool step can still require review before it acts. Dispatch alone does not prove that the action succeeded. Completion timing and independent outcome checks are recorded separately.

For app-window tasks, **Use background app controls when supported** is on by default. When the selected window exposes standard native edit and button controls, Scold sends the control message directly and verifies that the foreground window did not change. It pauses if focus changes. Turn the option off when the target needs ordinary keyboard or pointer input. This mode does not provide background input for arbitrary application frameworks, custom canvases, protected screens, or a full display.

## Limits

The catalog covers registered Start apps and Start Menu shortcuts. Portable apps can be selected with the executable chooser. Window titles may be ambiguous, so the user may need to select the correct window. Some applications expose limited accessibility information and require visual interaction. Elevated or protected Windows screens, disconnected remote sessions and apps without a usable visible interface may require manual control. External services require their configured connectors or a visible app session. Scold cannot guarantee every application or task will work.

The existing review rules still apply to sensitive actions. Window handoffs are bounded to eight per task, and desktop execution uses checkpoints. Use Take control if an app needs a manual step.

When Enter would activate a focused control with a recognized sensitive label, the native helper stops and asks Scold to use the named control so the exact-action review can run. Label recognition is limited and does not establish the behavior of every app or default button.
