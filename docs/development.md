# Development guide

## Project layout

The root JavaScript files are intentionally small modules. See [Architecture](architecture.md) for the process map. The HTML and CSS files implement the two windows. The native folder contains the C# source for the Windows voice and input helpers.

## Run locally

Install Node.js 22 or newer and the Windows .NET Framework with System.Speech. Then run

~~~powershell
npm install
npm start
~~~

The prestart script compiles both helpers into the native folder. The generated executables are excluded from Git. If the compiler or speech assembly is unavailable, install the corresponding Windows .NET Framework components before starting from source.

## Build

~~~powershell
npm run dist:win
~~~

The prebuild script compiles both helpers, then Electron Builder creates the Windows NSIS installer in dist. For an unpacked application, run

~~~powershell
npm run prestart
npx electron-builder --win --dir
~~~

Generated packages and dependencies are excluded from source control.

## Extend the agent

- Add a tool handler in the appropriate main-process module and expose a narrowly scoped method in preload.js.
- Add the tool name and argument shape to planner.js, then implement its display and execution in agent-tools.js.
- Put editable output rendering in artifact-ui.js and file serialization in artifacts.js.
- The selected-folder and clipboard operations live in workspace.js. The renderer requests a file preview and any required approval before committing the write.
- Add model adapters in model-client.js. Keep the common request and response contract consistent across providers.
- Add companion moods in companion.js and companion.css, and send the state from the agent renderer.
- Update desktop-actions.js, desktop.js, and native/FluffyDesktop.cs together when adding a window action. The build-native.js script compiles the helper.

Keep file selection and window sharing visible in the conversation. When a tool returns selected content, show it for approval before the next model request. Report the actual outcome of each step so a later planning round can use it.

## Release checklist

1. Update the package version and lockfile together.
2. Check the Windows build and open the compact agent on a Windows machine.
3. Verify local dictation, a provider response, a selected-window preview, and each supported export format with real inputs.
4. Review the README and workflow documentation for changes in behavior.
5. Build the installer and publish the intended commits to the main branch.
