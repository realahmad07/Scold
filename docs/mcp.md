# Connect an MCP client

Scold exposes a local Model Context Protocol server for Codex, Claude Code, Cursor and other MCP clients. A small Node host speaks MCP over stdio and connects to the running Scold app over a local Windows named pipe. Scold uses its existing visible task runner, so desktop previews, file changes and sensitive actions keep their normal checks.

## Set up from a source checkout

Use Windows 10 or 11, Node.js 22 or newer, and a Scold checkout with its dependencies installed. From the project folder, run:

~~~powershell
npm ci
npm run mcp
~~~

The MCP host starts without an API call. It opens Scold the first time a client submits an action task. If Scold is already open, the host connects to that app. The configured provider and key stay in Scold's normal Windows profile.

Scold creates `%APPDATA%\fluffy-scold\mcp-access.json` on first use. The Node host and Scold read the same random local token from this file, so it does not belong in the MCP client's config. Default scopes are `read` and `task`: read covers status, skills, app search and window names; task covers task requests, cancellation and saved workflow runs. Direct screenshot export is disabled by default. To enable it, close Scold and add `capture` to the file's `scopes` array, then restart Scold and the MCP client. Scold enforces the configured scopes on every bridge request. Keep this file in your Windows profile and do not share it. Replacing the token requires restarting Scold and the MCP client.

Add this shape to your MCP client's server configuration. Replace the example checkout path and adjust the key name or file location to match that client's configuration format:

~~~json
{
  "mcpServers": {
    "scold": {
      "command": "C:\\Program Files\\nodejs\\node.exe",
      "args": ["C:\\Users\\you\\source\\Fluffy-Scold\\mcp-host.js"],
      "env": {
        "SCOLD_APP_PATH": "C:\\Users\\you\\source\\Fluffy-Scold"
      }
    }
  }
}
~~~

With the source checkout's `node_modules` in place, the host finds Electron from Scold's project dependencies. If the MCP host cannot locate Electron, set `SCOLD_ELECTRON_EXE` to the checkout's `node_modules\\electron\\dist\\electron.exe`. Scold must run in the same Windows user account as the MCP client.

## Available tools

| Tool | What it does |
| --- | --- |
| `scold_submit_task` | Send any natural-language request to Scold. Defaults to Ask first. |
| `scold_get_task_status` | Check task progress and read Scold's final reply. |
| `scold_list_tasks` | List recent MCP task IDs, modes and statuses. |
| `scold_cancel_task` | Stop a task and let Scold record its checkpoint. |
| `scold_open_app` | Ask Scold to find and open an installed Windows application. |
| `scold_browser_task` | Ask Scold to use its managed Chrome or Edge browser. |
| `scold_file_task` | Ask Scold to find, read, create or edit files. |
| `scold_desktop_task` | Ask Scold to operate an app window or display. |
| `scold_observe_desktop` | Ask Scold to inspect a selected window or display and report what it sees. |
| `scold_list_windows` | Find open window names and source IDs without taking a screenshot. |
| `scold_capture_screenshot` | Share a fresh image from one exact app window after Scold asks for approval. |
| `scold_search_apps` | Find installed Windows apps by name. |
| `scold_list_skills` | Discover saved reusable workflows by name and type. |
| `scold_run_skill` | Run a saved workflow through Scold's task runner. |

Example calls:

~~~text
scold_open_app({"app":"Excel"})
scold_browser_task({"request":"search the web for official Windows accessibility guidance"})
scold_file_task({"request":"read the selected report and make a short summary"})
scold_desktop_task({"request":"open the View menu and find the zoom controls"})
scold_observe_desktop({"request":"the search box and the first two results"})
scold_capture_screenshot({"windowId":"window:123456:0"})
~~~

Tasks run in Scold's visible conversation. Ask first shows the plan and waits for approval before acting; Plan only makes a plan without running it. For desktop work, Scold asks you to select a window or display, then shows a preview and asks before sharing it with the configured model. Potentially sensitive actions keep their review. The connected client can poll `scold_get_task_status` while Scold waits.

`scold_capture_screenshot` is a separate, direct image export. It displays the exact window title in a Windows confirmation dialog and returns no screenshot if you cancel. The user must approve this separate transfer to the MCP client, even if a previous Scold preview was approved for a model.

## Local bridge and privacy

Scold does not open a TCP listener. The MCP host communicates with Scold through a named pipe on Windows and authenticates each request with the local token. Tool calls run in the current user's Scold session. Prompts and replies appear in the Scold conversation; saved skill instructions are not returned to the client. Open-window discovery returns window titles only when the client calls that tool, and titles can contain private information.

Bridge and tool errors return a stable code, a short message, a retryable flag and bounded details when available. Authentication and scope failures are returned to the MCP client without running the requested operation.

Keep the host configuration limited to MCP clients you trust. The token and permission list are local to the current Windows profile; this is not a remote authentication service. Do not share `mcp-access.json` or expose the local pipe or MCP host to untrusted users. MCP task submission does not give an external client an unrestricted mouse, keyboard or file API.

## Test the MCP connection

~~~powershell
npm test
npm run smoke:mcp
~~~

The smoke check launches the Node stdio host and Electron app with an isolated temporary Scold profile, completes an MCP handshake, lists the tools and open windows, then sends one plan-only request through the Scold renderer. A local mock provider answers that request, so the smoke check makes no external model calls and does not use an API key. It closes the temporary app and removes its isolated profile. The protocol and bridge tests use fixtures; they do not represent live provider performance.

The smoke check confirms the MCP protocol and local Windows bridge. The client configuration block above uses the common `mcpServers` shape; each MCP client may require a different configuration file or key name. The project does not include live Codex or Claude account configuration tests.
