# Competitive review: Scold, Skydive, Dots, Meta Muse, and Claude Cowork

**Research checked:** December 25, 2026. Product capabilities, access and platform availability change frequently; use the official sources at the end of this document for current eligibility.

The latest Scold update adds bounded loading recovery for desktop tasks and recorded workflows, along with first-action dispatch metrics. [Skydive](https://openai.com/index/meet-skydive/) describes live steering and real-time interaction. [Claude](https://support.claude.com/en/articles/14128542-let-claude-use-your-computer-in-cowork) documents background windows on supported Macs, [Gemini](https://support.google.com/gemini/answer/18263854) documents Windows tasks, and [Microsoft](https://learn.microsoft.com/microsoft-copilot-studio/use-cloud-pc-pool) offers Cloud PC pools in preview. Scold still needs matched end-to-end measurements to establish a performance lead.

Scold now combines Windows workflow demonstrations across up to four selected windows. Its two-window native smoke test passed on disposable WinForms fixtures with simulated selection and approval. This establishes a local replay path. [Skydive](https://openai.com/index/meet-skydive/) documents continuous desktop video, and [Claude Cowork](https://support.claude.com/en/articles/15520349-use-claude-cowork-on-web-desktop-and-mobile) documents cloud sessions that follow an account across surfaces. Scold still uses checkpointed previews and its separately hosted browser worker has a narrower scope than a general cloud computer.

The latest review confirms that [Skydive](https://openai.com/index/meet-skydive/) reports roughly two minutes per OSWorld task against eleven for its prior interface. Its live screen and audio streams support interruption while actions run. [Claude Cowork](https://support.claude.com/en/articles/14128542-let-claude-use-your-computer-in-cowork) documents background windows on macOS 15 or later. [Gemini for Windows](https://support.google.com/gemini/answer/18263854) documents shared app windows and ongoing tasks, with device and availability requirements. [Copilot Studio](https://learn.microsoft.com/microsoft-copilot-studio/use-cloud-pc-pool) documents preview Cloud PC pools. Scold's local fixture timings and Office helper timings cannot establish a win against these products. A matched task corpus, equal starting conditions and independent outcome checks are still needed.

## Executive summary

These products are not interchangeable:

- **OpenAI Skydive** is a live computer-control interface. It can see the desktop in real time, click, type, navigate, show annotations, and let the user steer or take over while it works.
- **OpenAI Dots** is an always-on cloud agent with its own computer/browser. It can also connect to one or more local computers for local files, apps and skills while those computers are online and the ChatGPT app is open. It supports background task threads, follow-up instructions, activity/progress, memory, connectors and task scheduling.
- **Meta Muse** combines an always-available agent, a persistent secure VM/browser, connected services, Spaces and memory. Its current computer-use help describes direct computer interaction on **Mac** with macOS permissions. Its cloud VM is a separate capability.
- **Claude Cowork** combines local app/file interaction, connectors and scheduled recurring tasks. It can use the computer directly when a connector or dedicated tool is unavailable.
- **Scold** is a Windows-first local desktop agent. It can now inspect a user-selected full display or one app window, operate across visible apps, switch apps, receive new directions at checkpoints, pause for manual takeover, and resume saved computer tasks after an app restart.

Scold's differentiator should be **transparent, Windows-native control with user ownership of the computer**, paired with reliable tools for browser, files, Office and project work. Its next leap is to extend reliable background control across more app frameworks, approach Skydive's live responsiveness, reduce connector setup and add more durable cloud task continuity.

## Feature comparison

| Capability | Scold | Skydive | Dots | Meta Muse | Claude Cowork |
| --- | --- | --- | --- | --- | --- |
| Computer target | Selected Windows display or app window; no hosted Windows desktop | Mac or Windows desktop | Own cloud computer plus optional connected local computer(s) | Persistent Secure VM; direct computer use currently documented for Mac | Mac and Windows computer use |
| Visual control | Approved screenshots followed by validated action batches; strict background mode supports standard native controls | Real-time screen/video interaction | Cloud computer and local computer interaction | Browser VM and Mac app control | Computer use when connectors/tools are unavailable |
| Cross-app work | Yes, on the selected display; Alt+Tab and keyboard/pointer actions | Across desktop apps | Cloud apps plus permitted local apps | Connected apps, VM and Mac apps | Installed apps and local files |
| User steering | Queue directions at checkpoints; take control; return and re-inspect | Steer live while it is acting; manual mouse or typing may pause it, but some actions may continue | Keep chatting, update tasks, Take over/Return control | Intervene in persistent VM/browser; use connector/app approvals | Continue or redirect Cowork tasks |
| Task recovery | Local checkpoints and inspect-before-resume after app restart | Interactive session; not a separate persistent cloud VM | Cloud tasks continue when own PC is off; local tasks need connected PC | Persistent Secure VM | Scheduled tasks can run in cloud |
| Task scheduling | Optional separately configured Apps Script cloud tasks | Not a scheduler | Recurring/scheduled tasks and event-based workflows | Long-term goals and proactive tasks | Scheduled recurring tasks |
| Connected services | Managed browser, local tools and Office; manual-token connectors plus optional Gmail/Calendar cloud actions | ChatGPT apps/connectors available separately | Plugins/apps such as Gmail, Drive, GitHub | Connectors, including Gmail, Calendar and partners | Connectors and skills |
| Memory/context | Local Spaces, editable memory and task checkpoints | ChatGPT context features separately | Memory, past conversations, preferences, connected services | Memory and Spaces | Projects, context and skills |
| Workflow learning | Browser recorder, selected Windows accessibility recorder, portable JSON skills | User-steered live work; separate context/automation tools | Feedback-based memory and reusable connected workflows | Goals, memory and Spaces | Skills and repeatable Cowork workflows |
| Mobile/messaging | Cloud tasks can be controlled from Google Sheets; no native mobile Scold app | Desktop-focused interface | ChatGPT app and messaging channels supported by account | Muse app, web and WhatsApp rollout | Cowork web/mobile follow-up, depending on plan |
| Data/runtime | Local Windows machine; selected text/screens can go to chosen API provider; optional separately deployed Google cloud services | Desktop app; permissions and plan/region gates | Separate cloud computer plus optional local computer connection | Secure VM; optional Confidential VM; direct Mac access uses macOS permissions | Cloud tasks plus local desktop interaction |

## What Scold can now do

### Full desktop and multi-app workflows

Scold's existing screen-control mode now has two target scopes: a selected app window or an entire selected display. The user reviews every full-display preview before it is sent to the model. The model can reason about multiple visible applications, use Alt+Tab, click/type/scroll, and take a fresh screenshot after each action batch.

The user can queue a new direction while Scold is waiting for its next decision. A direction arriving while a model request is underway causes the stale plan to be discarded and a fresh decision to be requested. The user can select **Take control**, work directly in Windows, then select **Return control to Fluffy** so it re-captures and inspects the current display.

Computer tasks are checkpointed locally. If the app closes during an action batch, Scold offers **Inspect and resume** and tells the model not to repeat an uncertain action without checking the current screen. This is a checkpointed screenshot/action workflow, not a live video stream.

For selected app windows, strict background mode uses native window messages for supported controls and stops if the foreground window changes. Other framework controls may need normal foreground input. Learned Windows workflows record labeled click/type steps, replace user values with parameters, and verify a recorded completion control. They require usable Windows accessibility labels and do not learn arbitrary gestures.

### Existing structured tools remain important

Scold should not use vision for everything. Its managed Chrome/Edge profile, semantic browser DOM operations, file picker, selected-folder workflow, Office connector, artifact exporters and clipboard integration are more deterministic than clicking by coordinates when a structured tool exists.

Use structured tools first; use full-display vision when the task crosses apps, requires understanding visual context, or no specific connector/tool exists.

## Competitor strengths and tradeoffs

### OpenAI Skydive

**Strengths**
- Live computer interaction by voice or text, with real-time screen awareness.
- User can guide it while it is working. OpenAI says moving the mouse or typing may pause Skydive, but some actions may continue; the current Help Center does not promise that every in-flight action stops immediately.
- It can point to controls, display text, add annotations and draw directly on screen.
- Official OpenAI material announced Windows desktop availability on December 18, 2026.

**Tradeoffs**
- Availability is subject to plan, seat, OS and region requirements; the current Help Center contains time-limited promotion details.
- It is an interactive desktop interface, not the same thing as a persistent cloud VM or general-purpose scheduler.
- It still requires the user to monitor sensitive account actions and use Stop when needed.

**What Scold should build next**
1. Continuous low-latency screen capture with adaptive frame sampling rather than one full screenshot per batch.
2. A transparent overlay for target boxes, cursor location, proposed clicks, typed text and step state.
3. True mid-action pause/cancel where the native input helper releases held keys/buttons safely and stops between individual actions.
4. A “follow my cursor / watch what I’m doing” mode with clear recording indicators and explicit consent.

### OpenAI Dots

**Strengths**
- Own cloud computer/browser keeps working when the user's local computer is off.
- Optional local computer connections give access to that computer's files, apps, browser and local skills while it is online with ChatGPT open.
- Multiple task threads, background work, activity/progress, follow-up instructions and task continuation.
- Uses memory and relevant past conversations/preferences; can use permitted plugins and connected services.
- Task actions that affect accounts or share information can be routed through approval or human handoff.

**Tradeoffs**
- Cloud computer and local computer are separate execution environments. Connecting a messaging channel does not automatically authorize inbox, other apps or local computer access.
- Local work depends on the connected computer being online and the ChatGPT app being open.
- Access to plugins, local skills and computer connections depends on account settings, permissions, plan and region.

**What Scold should build next**
1. A durable task inbox with separate threads, owner, target, status, last checkpoint, outputs and follow-up instructions.
2. A task activity timeline that shows what Scold observed, planned, changed, verified and needs from the user.
3. An optional cloud runner so a task can continue when the Windows PC is unavailable.
4. A connector/plugin bridge with per-service OAuth grants, scoped permissions and revocation.
5. Memory with provenance, edit/delete/export, retention and Space-specific rules.

### Meta Muse

**Strengths**
- Persistent Secure VM and browser for long-running tasks and user intervention.
- Connected services and partner integrations, plus Spaces, memory and proactive goal/task support.
- Optional Confidential VM mode is documented for more private cloud execution.
- Muse's Mac app can use Accessibility and screen/system recording permissions to read, click, type and operate installed apps. Users can revoke those permissions by app or capability.

**Tradeoffs**
- Meta's current computer-use help describes direct app control on Mac; do not assume it means native Windows computer control.
- Cloud VM work and local Mac app control are different execution paths and trust boundaries.
- Working through the screen is documented as slower and less reliable than using a Connector.
- Access to the app, VM and connectors is staged by market, platform and service partner.

**What Scold should build next**
1. An optional isolated browser/desktop VM, separate from the Windows local executor.
2. Encrypted OAuth credentials and short-lived connector tokens; never expose passwords or payment details to model prompts.
3. A connector permission centre with individual service/app scopes and a visible audit trail.
4. Long-term goals, project memory and proactive reminders, each editable and revocable.

### Claude Cowork

**Strengths**
- Computer use on Windows and macOS can click, type and open apps when no connector or dedicated tool is available.
- Connectors are preferred when available; reusable context and skills support repeatable work.
- Scheduled recurring tasks can run independently of the desktop session.

**Tradeoffs**
- Screen interaction is slower and more error-prone than an available connector or purpose-built tool.
- Computer use can reach beyond connected folders and needs careful app permissions.
- Some app categories have restrictions and computer use still requires a supported desktop environment.

**What Scold should build next**
- More native connectors and accessibility/UI Automation before falling back to screenshots.
- Reusable task skills/workflows with testable preconditions and postconditions.
- Scheduler with run history, missed-run policy, retries and approval-required states.

## Scold roadmap: compete on capability, not imitation

| Priority | Feature | Why it matters | Engineering direction |
| --- | --- | --- | --- |
| P0 | Live desktop stream and overlay | Match Skydive's fluidity | Adaptive capture, annotations, target highlighting, current action HUD, low-latency steering and safe mid-action stop |
| P0 | Broader Windows UI Automation | Make computer use more reliable | Extend strict background input beyond standard native controls; test Win32, WinForms, WPF, Chromium, Office, dialogs and custom controls with real apps |
| P0 | Durable task centre | Match Dots continuity | SQLite task store, event log, resumable threads, task inbox, outputs, user updates, idempotency and inspect-before-retry |
| P1 | Scheduler | Recurring work like Dots/Cowork | Windows Task Scheduler for local tasks, then cloud scheduler; explicit timezone, recurrence, missed-run and approval policy |
| P1 | OAuth connector hub | Match service breadth | Connector SDK, least-privilege scopes, encrypted tokens, refresh/revoke, audit trail, action confirmation |
| P1 | Memory centre | Match Dots/Muse context | Source attribution, approval, edit/delete/export, retention, per-Space/project boundaries |
| P1 | Parallel agents | Faster research/build tasks | Separate bounded workers, shared task artifacts, dependency graph and one approval broker |
| P2 | Optional secure remote runner | Continue when Windows is off | Isolated per-user VM/container, short-lived credentials, outbound network policy, secrets broker, audit and cleanup |
| P2 | Mobile handoff | Follow tasks away from PC | Authenticated mobile/web client, pairing, notification, remote steer/approve/stop |
| P2 | Skills marketplace | Repeatable specialist workflows | Versioned workflows, permission manifest, sandbox, test fixtures, signed install/update and user review |

## Current boundaries

Scold uses discrete screenshots and action batches, so it does not match Skydive's continuous video/audio stream, live target overlay, or direct voice-token loop. User directions are applied at model checkpoints, and a native action already sent to Windows may finish before a stop takes effect.

Scold's Windows control runs on the user's PC. The optional Google Apps Script cloud runner can schedule Google-service work while that PC is off, and the separately deployed hosted Chromium worker can run bounded read-only browser jobs. Neither provisions a persistent Windows desktop. Parallel workers are bounded to supported analysis tasks, connectors require user-supplied tokens, and the product has no native mobile client.

Full-display previews are sent to the chosen model provider after the user approves sharing. Scold hides its own chat and companion during full-display capture/actions. Strict background mode supports selected-window controls with known native handles; other apps, elevated or protected surfaces, and inaccessible controls may require foreground input or manual work. Desktop tasks require the Windows machine, Scold and the configured model provider to be running.

## Sources

- [OpenAI: Meet Skydive](https://openai.com/index/meet-skydive/)
- [OpenAI Help: Using Skydive on Mac and Windows](https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows)
- [OpenAI: Introducing dots](https://openai.com/index/introducing-dots/)
- [OpenAI Learn: Skydive](https://learn.chatgpt.com/docs/features/skydive)
- [OpenAI Learn: Meet dots](https://learn.chatgpt.com/docs/dots)
- [OpenAI Help: Getting started with your dot](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot)
- [Meta Help: How Muse works with your Mac](https://www.meta.com/help/superintelligence/1126304576638594/)
- [Meta AI: Muse overview](https://ai.meta.com/muse)
- [Meta Help: Confidential VM for Muse](https://www.meta.com/help/superintelligence/947796291517569/)
- [Claude Help: Let Claude use your computer in Cowork](https://support.claude.com/en/articles/14128542-let-claude-use-your-computer-in-cowork)
- [Claude Help: Schedule recurring tasks in Cowork](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork)
- [Claude Help: Use Cowork on web, desktop and mobile](https://support.claude.com/en/articles/15520349-use-claude-cowork-on-web-desktop-and-mobile)
- [Google: Gemini computer use on Mac](https://blog.google/innovation-and-ai/products/gemini-app/computer-use-mac/)
- [Microsoft Learn: Choose a computer-use environment](https://learn.microsoft.com/en-us/microsoft-copilot-studio/configure-where-computer-use-runs)
