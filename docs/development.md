# Development guide

## Project layout

The root JavaScript files are intentionally small modules. See [Architecture](architecture.md) for the process map. The HTML and CSS files implement the frameless chat workspace and transparent corner companion. The native folder contains the C# source for the Windows voice, input, and Office helpers.

## Run locally

Install Node.js 22 or newer and the Windows .NET Framework with System.Speech. Then run

~~~powershell
npm install
npm start
~~~

The prestart script compiles the three helpers into the native folder. The generated executables are excluded from Git. If the compiler or speech assembly is unavailable, install the corresponding Windows .NET Framework components before starting from source. The Office helper requires the desktop Office application for the chosen file at runtime.

## Build

~~~powershell
npm run dist:win
~~~

The prebuild script compiles the helpers, then Electron Builder creates the Windows NSIS installer in dist. For an unpacked application, run

~~~powershell
npm run prestart
npx electron-builder --win --dir
~~~

Generated packages and dependencies are excluded from source control.

## Tests

Run the offline unit suite with:

~~~powershell
npm test
~~~

The Node test runner covers planning and recovery, streaming, read-only decision caching, SQLite, provider-key persistence, connector endpoint and token handling with mocked responses, browser-session isolation, document imports, voice interruption, desktop action validation, and workspace file preview/conflict/atomic replacement. It uses local fixtures; it does not use a live provider key or operate a real desktop. `node scripts/smoke-browser.js` separately checks a local headless browser, and `electron scripts/smoke-artifacts.js` renders the supported document formats in memory. Live provider limits, full-screen input, microphone permissions, account connectors and deployed cloud jobs remain manual release checks.

After building the installer, run `npm run smoke:installed-win -- --installer=dist/Scold-Setup.exe` to install it into a fresh temporary directory, start the packaged app with a clean profile, save an offline placeholder provider key, restart the app and uninstall it. This checks Windows packaging and first-run persistence without a model request. A failed run leaves its temporary folder under `work/` for diagnosis. It does not test upgrading an existing version or running on other Windows releases.

`.github/workflows/windows-ci.yml` installs the locked dependencies, runs the suite, and compiles Windows helpers on pushes and pull requests. It does not use live provider keys or access a user's desktop. See the [capability roadmap](implementation-roadmap.md) for what still needs a device, provider, account or cloud deployment.

### Live Windows integration checks

After building the native helpers and saving a Groq key in Scold, run

~~~powershell
npm run prestart
.\node_modules\electron\dist\electron.exe scripts/smoke-live-windows.js --live --desktop --extended
node scripts/probe-voice.js --live
~~~

The window check opens an isolated Scold profile and uses synthetic prompts, a local browser page and a disposable desktop window. It sends the prompts and approved fixture previews to Groq, which may incur charges. The script removes its copied encrypted key when it exits. Results are written to work/live-window-smoke.json. The harness waits between selected requests to reduce rate-limit pressure. Use --desktop-only for the focused desktop scenario. Add --inspect-desktop to that command to inspect the fixture capture without running a model task.

The voice probe briefly initializes Windows speech recognition, discards any transcripts and stops as soon as initialization is reported. It does not measure recognition accuracy.

## Extend the agent

- Add a tool handler in the appropriate main-process module and expose a narrowly scoped method in preload.js.
- Add the tool name and argument shape to planner.js, then implement its display and execution in agent-tools.js.
- Put editable output rendering in artifact-ui.js and file serialization in artifacts.js.
- The selected-folder and clipboard operations live in workspace.js. The renderer requests a file preview and any required approval before committing the write.
- Add model adapters in model-client.js. Keep the common request and response contract consistent across providers.
- Add browser capabilities in browser.js and expose them as narrowly scoped IPC operations through preload.js. Keep browser profile paths under Electron user data, bind the DevTools port to loopback, and add tests for any new browser operation.
- Add companion moods in companion.js and companion.css, and send the state from the agent renderer.
- The frameless chat is implemented in index.html and styles.css. Window sizing, minimize/hide IPC, tray actions, and global shortcuts are owned by main.js.
- Spaces and recent activity are local renderer state in app.js. Add new context sources deliberately; do not silently index private files or put secrets into Space instructions.
- Companion image selection and appearance settings live in companion-config.js. The main process sizes and positions the companion window, and the companion renderer applies its appearance.
- Update desktop-actions.js, desktop.js, and native/FluffyDesktop.cs together when adding a window or display action. The Windows helper supports a selected app-window target and a whole-display target; it must validate coordinates against the target bounds and re-check the foreground context. The build-native.js script compiles the helper.
- Office operations live in office.js, office-ui.js, and native/FluffyOffice.cs. Update the planner tool description and renderer together when adding an edit type. Keep previews and saves explicit, and check the target again before applying an edit.

Keep file selection and window sharing visible in the conversation. When a tool returns selected content, show it for approval before the next model request. Report the actual outcome of each step so a later planning round can use it. Office helper errors can follow a partial edit or save, so tell the user to inspect the open file before retrying.

## Chat and companion smoke test

On Windows, verify the frameless chat can be opened from the corner companion, system tray and Ctrl+Shift+Space. Confirm the companion remains visible when the chat is minimized or hidden. Test compact/expanded sizing, the responsive sidebar, Enter/Shift+Enter behavior, Ctrl+K, and Ctrl+Shift+Backspace.

Create two Spaces with different names and instructions. Confirm each Space keeps a separate conversation after switching away and back, and that the active Space context appears in both the browser/file planner request and selected-window analysis. Confirm a legacy fluffy-conversation value migrates into Personal.

Trigger idle, thinking, planning, working, listening, happy and sad companion states. Verify reduced-motion settings disable animation and custom PNG/GIF/WebP image selection still works.\n\nFor computer control, test both a single app window and each connected display. Verify DPI scaling on monitors with different scaling factors, full-display preview privacy (Scold windows hide during capture), Alt+Tab, click/type/scroll, and the fact that keyboard input goes to the foreground application. Queue a new direction while the model is analyzing and verify the stale plan is discarded. Use Take control, change the desktop manually, Return control, and verify Fluffy takes a fresh screenshot. Close the app during an action batch and confirm the next launch offers Inspect and resume without blindly replaying the last batch. Test a model-detected sensitive action and verify the task hands control back to the user.

## Release checklist

1. Update the package version and lockfile together.
2. Check the Windows build and open the compact agent on a Windows machine.
3. Verify local dictation, a provider response, a selected-window preview, and each supported export format with real inputs.
4. Review the README and workflow documentation for changes in behavior.
5. Build the installer and publish the intended commits to the main branch.

## Native title bar and workspace menu

On Windows and Linux, the chat uses Electron's native window-controls overlay
with `titleBarStyle: 'hidden'` and a white `titleBarOverlay`. Do not place HTML
minimize, maximize, or close buttons over that reserved native region. The OS
controls minimize and maximize; the native close action is intercepted by the
main process and hides Scold to the system tray. The three-line menu remains a
renderer control and must use `-webkit-app-region: no-drag`.

Reference: [Electron custom title bar and native window controls](https://www.electronjs.org/docs/latest/tutorial/custom-title-bar).

For a Windows smoke test:

1. Open the app and click the three-line menu twice; the sidebar should open and close.
2. Use the native maximize and restore controls; the window should fill and leave the available work area.
3. Minimize the app and restore Scold from the taskbar.
4. Click the native close control; the chat should hide while the tray icon remains available.
5. Drag the title-bar area and confirm the hamburger remains clickable at normal and narrow window sizes.
