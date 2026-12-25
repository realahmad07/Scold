# Scold capability roadmap and delivery status

This roadmap follows the requested order: core agent items 1–10, intelligence items 19–24, desktop and browser items 11–18, then productivity and product quality items 25–39. “Implemented” means the code path is present. “Partial” means it has a working first version with a stated boundary. “Setup required” means the source is ready but a separate deployment or account authorization is needed.

## Ordered status

| # | Capability | Status | Current behavior and boundary |
|---:|---|---|---|
| 1 | Background computer use | Partial | Browser tasks use isolated background Chromium profiles. Selected app windows use supported Windows UI Automation patterns; apps such as Chromium/Electron may expose only labels and bounds, so Scold verifies the target and falls back to native input that brings the selected app forward. |
| 2 | Real-time screen understanding | Partial | Selected-window frame signatures are sampled during analysis and stale work is cancelled. This is not continuous video processing. |
| 3 | Faster action execution | Partial | Reuses browser targets and observations, limits each plan to three steps, and executes one interruptible input at a time. Provider and app response time still dominate many tasks. |
| 4 | Continuous voice interaction | Partial | Speech can stop or redirect active work and can speak short progress. Recognition depends on Windows Speech; this is not full-duplex streaming audio. |
| 5 | Persistent agent memory | Implemented | User-managed memories, writing preferences, skills, checkpoints and bounded measurements persist locally. |
| 6 | Independent cloud computer | Setup required | Apps Script queue and read-only Chromium worker source are included. The Apps Script web app and an always-on Node/Chromium host must be configured separately. It cannot operate Windows apps. |
| 7 | Autonomous task recovery | Implemented | Read-only transient failures can retry within bounds. Uncertain writes are inspected before retry, with durable task checkpoints. |
| 8 | Natural-language understanding | Partial | Context, saved corrections, spelling recovery and deterministic simple routes reduce avoidable planning. Accuracy still depends on model and task. |
| 9 | Parallel task execution | Implemented | Two to six analysis or read-only browser workers can run with dependencies and up to three concurrent workers. |
| 10 | Long-running task management | Implemented | The task panel lists local tool and desktop checkpoints and their states. Cross-task dependencies use the worker graph and cloud recurrence. |
| 19 | Adaptive model selection | Implemented | Optional fast and complex-task models handle simple decisions and recovery respectively. The main model remains the default. |
| 20 | Model latency benchmarking | Partial | Request latency, provider, task type, success and retries are kept locally. Task success and price are not yet measured reliably. |
| 21 | Streaming responses | Partial | Compatible Groq streams can surface chat text while arriving. Structured plans wait for a complete valid response; other providers may return complete responses only. |
| 22 | Decision caching | Partial | Short-lived context-keyed cache applies only to read-only browser search and navigation plans. |
| 23 | Independent outcome verification | Implemented | Desktop completion requires current visual evidence and can invoke a separate vision verifier. Tool observations are checked before reporting. |
| 24 | Research with citations | Implemented | Research gathers page URLs and content and instructs the model to cite observed sources. Source quality still needs evaluation per topic. |
| 11 | Background browser sessions | Implemented | Task-isolated browser sessions and tabs use a managed profile separate from the user's everyday browser. |
| 12 | Windows accessibility support | Partial | Visible enabled controls include names, roles, bounds, Automation IDs and help text. UIA behavior varies by application. |
| 13 | Cross-application workflows | Partial | Browser, files, Office, connectors and desktop actions are available to the planner. App-specific flows still need their connector or visible UI. |
| 14 | Live task timeline | Partial | Current action, progress, checkpoint state and errors appear in task cards. A unified event timeline across every service is not present. |
| 15 | Screen highlighting | Implemented | Screen plans show markers and the desktop cursor overlay displays a temporary target and action label. |
| 16 | Workflow recording | Partial | Managed Chrome and selected Windows app windows record supported accessibility actions with parameterized fields. Windows segments can be combined across up to four windows. Arbitrary gestures and unstable controls remain unsupported. |
| 17 | Reusable skills | Implemented | Skills can be saved, invoked by name and imported or exported as validated JSON. |
| 18 | Broader application integrations | Partial | Local Office, PDF, file workflows and nine token-based service connectors are present. Each service requires user credentials and API permissions. |
| 25 | Personalized writing | Implemented | A user-editable writing preference is included in bounded model context. |
| 26 | Event-triggered tasks | Setup required | Optional Apps Script watches can poll Gmail and Drive changes and create tasks. Google authorization, deployment and trigger timing are external. |
| 27 | More connectors | Partial | Gmail drafts, Calendar events and Drive text files complement Outlook, OneDrive, Teams, Slack, Notion and Dropbox. Users supply and renew tokens and can test connections in the panel. |
| 28 | Advanced scheduling | Partial | Cloud recurrence supports intervals and daily local-time rules with an IANA timezone. Trigger delays, conditional schedules and extensive missed-run policies remain limited. |
| 29 | Proactive assistance | Implemented | Optional connected-activity checks propose tasks while Scold is open. Users start or dismiss suggestions. |
| 30 | Live artifacts | Partial | Documents, slides and spreadsheets can be edited and previewed in conversation. Fully interactive in-thread Office editing is not present. |
| 31 | Automatic regression testing | Implemented | Windows CI runs the existing automated suite and compiles native helpers on pushes and pull requests. |
| 32 | Task success metrics | Partial | Provider request success, latency and retries are measured. Whole-task success and reliable per-task cost accounting are not. |
| 33 | Provider fallback | Partial | A configured alternate provider can handle bounded transient provider failures. Credentials must already exist; auth and validation failures do not fall back. |
| 34 | Crash recovery | Implemented | Chat data uses SQLite and active work keeps local checkpoints. Resuming an uncertain action requires fresh inspection. |
| 35 | Offline basic commands | Implemented | Supported local slash commands and explicit open-app/open-URL routes avoid an AI request. |
| 36 | Importable skills and plugins | Partial | Skills have JSON import/export and server-side validation. A general third-party plugin API and sandbox are not present. |
| 37 | Automatic updates | Partial | Packaged Windows builds check configured GitHub releases and can download and install. Source builds cannot self-update; releases still need publishing and signing. |
| 38 | Resource optimization | Partial | Browser sessions, caches and job counts are bounded. Performance and memory behavior need measurement across real Windows workloads. |
| 39 | Task-level controls | Implemented | Stop, redirect, checkpoint, inspect, resume and manual takeover are available. An OS call already in progress can finish before cancellation takes effect. |

## Architecture and workflow

The Electron main process owns provider requests, encrypted credentials, SQLite chat storage, local agent state, connector calls and Windows helper processes. The renderer shows the compact chat, selected-window previews, live task progress, settings and editable artifacts. The task loop plans, validates, executes one bounded step, records its observation and replans. A stop or new direction discards later steps. Browser read tasks may use a separate managed background Chromium profile. Native actions use supported Windows accessibility patterns when available and validated foreground input when the chosen application exposes labels without action patterns.

For cloud tasks, Google Apps Script owns a separate spreadsheet queue and model key. Scheduled tasks, Gmail or Drive watches and mobile spreadsheet commands run there. Optional computer jobs are placed in a separate queue and picked up by `cloud/computer-worker.js`, which needs its own Node 22+ host and Chromium binary. Neither worker is hosted by the desktop app, and neither can control the user's Windows desktop while it is off.

## Setup still needed

- To use cloud computer jobs, deploy the Apps Script web app, set `SCOLD_COMPUTER_TOKEN`, and run the Node worker on an HTTPS-connected host with Chromium. Keep the worker token private.
- To use a connector, create an access token with the specific service permissions and save it in Agent memory and tasks → Connected services. Tokens are encrypted with Windows secure storage. Expired tokens must be replaced manually.
- To receive app updates, build and publish a packaged release to the configured GitHub repository. Update distribution depends on release availability and signing configuration.

## Verification boundary

This roadmap records implemented code and deployment requirements, not benchmark claims. Native background behavior depends on the target app's UI Automation support. Cloud, speech-device, connector and packaged-update paths need their corresponding external services and accounts. CI is configured for subsequent changes; do not infer live-provider timing or task success from request-level metrics.
