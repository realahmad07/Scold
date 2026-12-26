# Privacy guide

Scold stores conversations in local SQLite and keeps agent memory, task checkpoints, metrics, skills and settings on the PC. Provider keys and connector tokens are stored separately using Windows-backed Electron storage. Local data can contain sensitive material from your work.

Model requests send your prompt and relevant context to the selected provider. Depending on the task, context can include selected files, browser content, clipboard text or window previews. Review the preview before sharing. Permission to share fresh previews of the same target can last for the task. Continuous voice mode can send stable interim transcripts to the provider. Windows speech recognition runs locally.

Desktop previews are resized locally to at most 1024 × 640 pixels and encoded at JPEG quality 70. Scold also includes available accessibility labels and control bounds. Lower image quality can reduce upload size, but provider quota accounting varies. Previewing a window locally does not share it with a model until the sharing permission is granted.

Connected services receive the requests you authorize using their configured accounts. Calendar monitoring is opt-in and checks accessible calendars while Scold is open. The optional Google Apps Script runner and hosted browser have separate deployments and data handling. Review their settings and service policies before enabling them.

The MCP host communicates with Scold over a local Windows named pipe and authenticates requests with a random token in the Scold user-data profile. It does not open a network listener. The host can submit and track tasks, run saved workflows, search app names and read open window titles. The bridge enforces configured read, task and capture scopes. Prompts and replies appear in Scold's conversation. Desktop actions still use Scold's task mode, screen-sharing consent and sensitive-action checks. Window titles can contain private information and are returned only when the MCP client calls the window discovery tool. An MCP screenshot request opens a separate Windows confirmation showing the exact app title and returns no image when declined. An approved image is resized locally to at most 1024 × 640 and sent to that connected MCP client.

The Google Meet connector retrieves transcript entries from conference records accessible to the connected account. Scold limits the amount kept in a connector result and shows transcript text for review before sending it to the configured model. The Teams connector can resolve an accessible meeting link and retrieve its generated transcript as capped VTT text. Both transcript connectors are read-only; they do not join a meeting or transmit audio. Microsoft Graph access requires the relevant delegated permissions and tenant consent.

Use **Settings → Local conversation data → Manage history** to clear chats and archives. Other task records, memories, settings, connector credentials and files remain. Review and remove those records separately in the relevant controls. To remove the entire local profile, quit Scold and remove its application data folder after backing up anything you need. Removing the profile also removes locally saved keys. External services retain their own copies under their own policies.

For help, see [Support](../SUPPORT.md).
