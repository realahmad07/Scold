# Competitive review: Scold, Claude Cowork, OpenAI Skydive, and Meta Muse

**Research checked:** December 23, 2026. Features, regional rollout and plan eligibility can change.

## Executive summary

These products are built around different agent experiences:

- **Claude Cowork** is a task-oriented desktop workspace with local file access, connectors, reusable context, skills and scheduled work. Computer use fills gaps where a dedicated tool or connector is unavailable.
- **OpenAI Skydive** emphasizes live interaction with the user's desktop: voice or text, real-time screen awareness, visible actions, annotations and the ability to interrupt or redirect the agent.
- **Meta Muse** emphasizes an always-available personal agent: persistent work in a hosted secure VM, connected services, WhatsApp, long-running goals, memory and proactive suggestions.
- **Scold** is a local-first Windows desktop companion. It works with local files and Office, a dedicated Chrome/Edge profile, and an explicitly selected app window. It now has an animated corner companion, a frameless chat workspace, local project Spaces, recent activity and a global stop shortcut.

The current Scold update improves the everyday experience and project context. It does **not** make Scold equivalent to the cloud execution, service integrations or live desktop overlays offered by the other products.

## Feature comparison

| Capability | Scold | Claude Cowork | OpenAI Skydive | Meta Muse |
| --- | --- | --- | --- | --- |
| Desktop interface | Frameless Windows chat + animated corner companion | Claude Desktop workspace | ChatGPT desktop interface/overlay | Muse app and WhatsApp chat |
| Local desktop interaction | Selected-window preview, approval loop and Windows input helper | Computer use can operate approved local apps | Live visual desktop control | Work happens in a dedicated cloud VM, not directly on the user's Windows desktop |
| Browser interaction | Dedicated Chrome/Edge profile; DOM actions | Computer use when no connector/tool exists; connectors preferred | Visual control of desktop/browser | Browser in Muse Secure VM |
| Files and Office | Local files, document exports and Word/Excel/PowerPoint COM workflows | Local files, connectors and generated artifacts | Desktop app interaction; workflow varies by app | Connected services and hosted VM workspace |
| Project context | Local Spaces, separate conversations and user-written instructions | Projects/context, skills and connectors | ChatGPT project/context features are separate from Skydive | Spaces and persistent memory |
| Scheduled/long-running work | Not yet; local task loop while Scold runs | Scheduled tasks can run in the cloud | Skydive is an interactive desktop session, not a general scheduler | Persistent work can continue in Muse Secure VM |
| Mobile/WhatsApp handoff | Not implemented | Cowork tasks can be followed up on mobile | Skydive itself is desktop-focused | Muse app and WhatsApp in announced rollout markets |
| Connected services | No general OAuth connector hub yet | Connector and plugin ecosystem | ChatGPT apps/connectors | Gmail, Google Calendar, Instagram and regional partners announced |
| Safety | Ask/Act/Plan modes, local content review, protected browser fields and approval gates | App permissions and task controls; computer use can access files beyond connected folders | User permission, visible execution and Stop control | Connector-level permission, action approval, credential separation and activity history |

## Product strengths and documented tradeoffs

### Claude Cowork

**Strengths**

- Computer use can interact with approved apps, browser pages and files on Windows and macOS.
- Cowork prefers connectors and dedicated tools when available, and can use screen interaction for apps without a connector.
- Projects/context, reusable skills and scheduled recurring work support longer-running workflows.
- Scheduled tasks can run in the cloud without the user's computer being awake.

**Documented tradeoffs and constraints**

- Claude's own guidance says screen interaction is slower and more error-prone than using an available connector.
- On Windows, the desktop app and an available computer session are part of the computer-use setup; do not assume that macOS background-window behavior is identical on Windows.
- Computer use is not limited to connected folders. An approved app can expose or modify files outside those folders, and Claude notes that Cowork's deletion protection does not cover computer use.
- Permissions differ by app category. Claude documents restrictions for browsers, terminals, code editors and finance apps.

**What Scold should learn**

Use structured tools and browser DOM methods first, with selected-window vision as a fallback. Keep screen previews explicit, label external actions and add per-app permission profiles before broadening desktop access.

### OpenAI Skydive

**Strengths**

- Real-time visual desktop control by voice or text.
- The user can watch actions, interrupt the task and redirect the agent while it works.
- Skydive can point to controls, display text, add annotations and draw on the screen.
- OpenAI announced Windows desktop availability on December 18, 2026. Access is subject to plan and region eligibility.

**Documented tradeoffs and constraints**

- Access depends on eligible ChatGPT plans/seat types and supported regions; the current Help Center describes plan-specific usage and a temporary promotional allowance.
- Skydive is an interactive desktop experience, not a general-purpose always-on scheduler or persistent cloud VM.
- App-specific latency, custom controls and permission requirements can affect live computer control. Users are encouraged to watch sensitive steps and use Stop when needed.

**What Scold should learn**

The current numbered click markers appear in a preview inside chat; they are not a live overlay on the desktop. A future overlay should show the current target, proposed click/typing regions, step status and Stop/Pause controls over the desktop, with explicit screen-capture permission.

### Meta Muse

**Strengths**

- Muse Secure VM provides a persistent, dedicated cloud computer for agent work.
- Announced connected services include Gmail, Google Calendar and Instagram, along with regional partner connectors.
- WhatsApp access and task continuity are core parts of the product direction.
- Muse supports memory, long-running goals and proactive suggestions, and offers Spaces as personalized experiences.
- Meta describes credential separation, connector-level access controls, action approvals and an activity trail.

**Documented rollout and architectural tradeoffs**

- Availability is staged by market and platform. Meta's December 15, 2026 announcement describes availability in India on iOS and WhatsApp, with Android coming soon; it does not establish availability in every country.
- Connector breadth depends on the market and service partners.
- A hosted VM can keep work running while the user's PC is off, but it is a different trust model from controlling the user's own Windows desktop.

**What Scold should learn**

Keep local Windows control as Scold's differentiator, then add an optional isolated remote execution service only after building a separate credential vault, outbound network policy, audit trail, per-connector OAuth grants and explicit approval broker. Never put account passwords into prompts or ordinary browser automation.

## Prioritized Scold roadmap

### Delivered in this branch

1. **Corner companion:** smaller always-on-top Fluffy icon, orbital glow, idle float and distinct thinking/planning/working/listening/success states.
2. **Frameless chat workspace:** rounded custom chat UI, responsive layout, sidebar, quick-start prompts and cleaner composer. Chat can be hidden or minimized while the companion stays visible.
3. **Local Spaces:** up to 20 named Spaces with user-written instructions, separate conversations and local history. Instructions are included in browser/file planning and selected-window analysis.
4. **Recent activity:** last twelve prompts and their Space/time appear in the sidebar.
5. **Stop control:** in-chat task controls remain; a global Ctrl+Shift+Backspace shortcut and tray action request a stop.
6. **Documentation:** current boundaries and future milestones are recorded in this review.

### Next engineering milestones

| Priority | Capability | Why it matters | What must be built |
| --- | --- | --- | --- |
| P0 | Persistent task scheduler | Match scheduled Cowork/Muse follow-through | Windows Task Scheduler integration first; explicit schedules, task store, run history, pause/resume, missed-run policy |
| P0 | Live desktop overlay | Close the Skydive interaction gap | Transparent overlay window, explicit screen-capture permission, annotations, cursor/target markers, visible plan, pause/stop and user takeover |
| P1 | Secure connector hub | Match email/calendar and service workflows | OAuth per-service connectors, scoped grants, encrypted tokens, revoke UI, audit events and action approval |
| P1 | Task continuation | Resume interrupted multi-step work | Durable task state, checkpoints, recovery and idempotency keys; do not replay uncertain writes |
| P1 | Better memory controls | Keep long-term context safe and useful | Space-level memory approval, edit/delete/export, source attribution and retention controls |
| P2 | Optional remote runner | Match hosted VM/background execution | Isolated per-user VM/container, short-lived credentials, outbound network policy, browser profile isolation, audit log and approval broker |
| P2 | Mobile/WhatsApp handoff | Follow up away from the PC | Authenticated mobile client or messaging integration, device pairing, notifications and remote stop |

## Current boundaries

This release does **not** yet provide:

- cloud tasks that continue after the Windows app and PC are off;
- a recurring schedule manager;
- OAuth connectors for Gmail, Google Calendar, Instagram or other third-party services;
- a WhatsApp/mobile companion;
- a hosted secure VM;
- real-time desktop streaming or annotation overlays comparable to Skydive;
- cloud memory synced between multiple devices.

The new Spaces are local and user-authored. They do not automatically scan project folders, infer project state or sync to a cloud service. Recent activity and Space histories are stored on this PC. Browser and screen tasks still execute on the local Windows machine.

## Sources

- [Claude computer use in Cowork](https://support.claude.com/en/articles/14128542-let-claude-use-your-computer-in-cowork)
- [Claude Cowork across web, desktop and mobile](https://support.claude.com/en/articles/15520349-use-claude-cowork-on-web-desktop-and-mobile)
- [Claude scheduled recurring tasks](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork)
- [Claude Cowork safety guidance](https://support.claude.com/en/articles/13364135-use-claude-cowork-safely)
- [OpenAI: Meet Skydive](https://openai.com/index/meet-skydive/)
- [OpenAI Help: Using Skydive on Mac and Windows](https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows)
- [Meta: Introducing Muse](https://about.fb.com/news/2026/09/introducing-muse-personal-ai-agent/)
- [Meta: Muse is now available in India](https://about.fb.com/news/2026/12/muse-is-now-available-in-india-the-worlds-first-personal-ai-agent-built-for-everyone/)
