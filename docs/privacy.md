# Privacy guide

Scold stores conversations in local SQLite and keeps agent memory, task checkpoints, metrics, skills and settings on the PC. Provider keys and connector tokens are stored separately using Windows-backed Electron storage. Local data can contain sensitive material from your work.

Memory scopes and retention are described in [Memory and privacy](memory.md). Memory is selected locally for each request. Relevant entries may be included in model requests.

Model requests send your prompt and relevant context to the selected provider. Depending on the task, context can include selected files, browser content, clipboard text or window previews. Review the preview before sharing. Permission to share fresh previews of the same target can last for the task. Continuous voice mode can send stable interim transcripts to the provider. Windows speech recognition runs locally.

Retrieved observations are serialized as data and labeled untrusted in planner and verifier instructions. Page, email, file, screenshot, clipboard and connector text cannot grant new permissions or expand the user's request. Prompt-injection defenses reduce risk but cannot guarantee that a model will ignore every malicious instruction; local approvals and deterministic action checks remain in force.

Desktop previews are resized locally to at most 1024 × 640 pixels and encoded at JPEG quality 70. Scold also includes available accessibility labels and control bounds. Lower image quality can reduce upload size, but provider quota accounting varies. Previewing a window locally does not share it with a model until the sharing permission is granted.

Connected services receive the requests you authorize using their configured accounts. Calendar monitoring is opt-in and checks accessible calendars while Scold is open. You can limit it to specific Google Calendar or Outlook calendars; those calendar IDs are stored in local agent settings. The optional Google Apps Script runner and hosted browser have separate deployments and data handling. Review their settings and service policies before enabling them.

Connector changes open a Windows confirmation showing the service, operation, destination and content. The confirmation applies to that single request. Cancelling the task while the confirmation is open prevents the request from being sent. If a request has already reached the service, check its result before retrying.

The MCP host communicates with Scold over a local Windows named pipe and authenticates requests with a random token in the Scold user-data profile. It does not open a network listener. The host can submit and track tasks, run saved workflows, search app names and read open window titles. The bridge enforces configured read, task and capture scopes. Prompts and replies appear in Scold's conversation. Desktop actions still use Scold's task mode, screen-sharing consent and sensitive-action checks. Window titles can contain private information and are returned only when the MCP client calls the window discovery tool. An MCP screenshot request opens a separate Windows confirmation showing the exact app title and returns no image when declined. An approved image is resized locally to at most 1024 × 640 and sent to that connected MCP client.

Before native desktop input, Scold checks proposed actions against the captured Windows accessibility controls. A mapped high-impact control such as Send, Submit, Delete, Purchase, or Share gets a Windows confirmation for that single action. Scold rereads the control and checks its name, role, and bounds after confirmation; it stops if the target changed. Detected password, access-code, payment-credential, and secret-key fields, and text that matches common secret formats, are blocked. If Scold cannot ground a sensitive action to a current control, it pauses for the user to handle the action. Unlabeled controls may not be classified reliably, so review the visible target before continuing.

The Google Meet connector retrieves transcript entries from conference records accessible to the connected account. Scold limits the amount kept in a connector result and shows transcript text for review before sending it to the configured model. The Teams connector can resolve an accessible meeting link and retrieve its generated transcript as capped VTT text. Both transcript connectors are read-only; they do not join a meeting or transmit audio. Microsoft Graph access requires the relevant delegated permissions and tenant consent.

Use **Settings → Local conversation data → Manage history** to clear chats and archives. Other task records, memories, settings, connector credentials and files remain. Review and remove those records separately in the relevant controls. To remove the entire local profile, quit Scold and remove its application data folder after backing up anything you need. Removing the profile also removes locally saved keys. External services retain their own copies under their own policies.

For help, see [Support](../SUPPORT.md).

## Input monitoring and voice options

While a task runs on Windows, a small helper (`FluffyGuard.exe`) watches for Escape pressed twice and for mouse or keyboard use. It reports only that input happened, never which key or where the pointer is, saves nothing, and closes shortly after the task ends.

During a voice conversation Scold measures microphone loudness so you can talk over a reply. That audio is not recorded or sent. Recognition audio stays on this PC with Windows speech or a local Whisper server, goes to Groq with Groq, and streams continuously to OpenAI while OpenAI Live is on.

When a task could send, delete or pay and a button's name is unclear, the request and the button's name go to your configured model to decide whether to ask you.

Password manager windows are left out of the window list. A full-screen preview can still show them.
