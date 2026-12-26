# Development checkpoint

## State at checkpoint

The existing Scold project is preserved. The last pushed commit at this checkpoint is [8fc77ac](https://github.com/realahmad07/Scold/commit/8fc77ac) on `main`. The full development directive remains open. The repository's [capability roadmap](implementation-roadmap.md) describes deployment boundaries. [Launch readiness](launch-readiness.md) and [benchmark scope](comparison-benchmarks.md) describe the limits of the evidence.

An uncommitted `spreadsheet-formulas.js` is being developed. It contains a bounded local formula evaluator and is not yet connected to artifact export or the editor. It is not a shipped spreadsheet feature at this checkpoint.

## Implemented capabilities and files

| Area | Working implementation | Main files |
| --- | --- | --- |
| Desktop experience | Floating animated companion, compact chat, settings, Spaces, conversation history and local persistence | `main.js`, `companion.js`, `app.js`, `index.html`, `chat-store.js`, `sessions.js` |
| Models and planning | Provider settings and encrypted credentials, Groq and other providers, optional model routing and fallback, bounded planning, decision cache and tool validation | `model-client.js`, `model-routing.js`, `decision-models.js`, `provider-keys.js`, `planner.js`, `decision-cache.js`, `plan-validation.js` |
| Execution | Task states, action ledger, checkpoints, stop and redirect, recovery and independent outcome checks | `agent-tools.js`, `task-state-machine.js`, `decision-policy.js`, `outcome-verification.js`, `recovery-policy.js`, `goal-coverage.js`, `agent-state.js` |
| Windows control | Selected windows or displays, preview consent, accessibility labels and supported actions, native input fallback, stale-screen checks, cursor overlay and foreground safeguards | `screen-agent.js`, `desktop.js`, `desktop-actions.js`, `desktop-safety.js`, `desktop-wait.js`, `frame-observer.js`, `window-preview.js`, `window-targets.js`, `cursor-overlay.js`, `native/` |
| Voice | Windows speech input, spoken replies, interruption and redirect with task context, recognizer recovery | `voice.js`, `agent-voice.js`, `voice-conversation.js`, `voice-supervisor.js`, `native/` |
| Browser and research | Managed Chrome/Edge sessions, navigation, search, media checks, page reading and source collection | `browser.js`, `browser-sessions.js`, `media-selection.js` |
| Productivity | Editable document, slide and spreadsheet artifacts, file export, selected Office editing, Excel chart and PivotTable operations with checks, selected-folder writes with preview and readback | `artifacts.js`, `artifact-ui.js`, `office.js`, `office-ui.js`, `office-pivot-command.js`, `workspace.js`, `documents.js` |
| Workflow learning | Browser and selected Windows workflow recording, parameterized replay, bounded conditions and loops, skill discovery, typed inputs, revision history and import/export | `workflow.js`, `desktop-workflow.js`, `desktop-workflow-ui.js`, `skill-inputs.js`, `skill-revisions.js`, `skill-discovery.js`, `agent-tools-panel.js` |
| Connected work | Token-based service reads and approved writes, read-only parallel workers, local MCP host with authentication and scoped task control, contributor tool SDK | `connectors.js`, `parallel-analysis.js`, `mcp-host.js`, `mcp-server.js`, `mcp-task-manager.js`, `plugin-sdk.js` |
| Meetings | Calendar monitoring and validated link opening, Google Meet metadata and transcript retrieval, Teams transcript retrieval, reviewed local notes and follow-up drafts | `meeting-monitor.js`, `meeting-calendar.js`, `meeting-candidates.js`, `meeting-notes.js`, `meeting-notes-ui.js` |
| Memory | User-managed records, scoped local retrieval, editing, disabling, deletion and configurable retention, writing preferences | `memory-policy.js`, `agent-state.js`, `agent-tools-panel.js`, `planner.js` |
| Cloud | Apps Script queue, schedules and watches, optional separately hosted read-only Chromium worker | `cloud/apps-script/`, `cloud/computer-worker.js` |
| Quality and distribution | Task metrics and charts, latency and reported cost coverage, synthetic benchmarks, Windows CI, installer packaging and updates | `quality-metrics.js`, `scripts/`, `.github/workflows/`, `package.json`, `docs/product-quality.md` |

The table groups the implemented code paths. It does not establish that every app, provider, or external account works in every environment.

## Verification recorded

| Check | Result | Scope |
| --- | --- | --- |
| `npm test -- --test-reporter=spec` | 335 passed, 0 failed | Before the scoped-memory increment, with meeting notes and workflow changes present |
| `node --test test/memory-retrieval.test.js test/agent-roadmap.test.js test/roadmap-features.test.js` | 12 passed, 0 failed | Focused memory and related tests after the memory increment |
| `npm run smoke:fresh-profile` | First launch and restart passed | Isolated Electron source profile, including memory visibility, notes and skill persistence. No live provider calls |
| `git diff --check` and JavaScript syntax checks | Passed | Changed files at the memory increment |

The full suite has not been rerun after the memory increment. The in-progress formula evaluator has no test result yet. No fresh live model, meeting, competitor or clean-machine installer test was run for these increments.

## Regressions and limitations

No regression was observed in the checks above. Those checks do not establish absence of regressions in live Windows applications or connected services. The memory policy intentionally stops sending unrelated saved notes and stops automatically saving workflow activity as memory. Existing records remain editable.

Live meeting attendance, audio capture and speech into calls remain unfinished. Background control depends on application accessibility support. Cloud execution requires external deployment. Full-duplex voice, broad cross-application reliability, general plugin isolation and matched competitor superiority remain unverified or incomplete. Provider and connector permissions remain necessary for live use.

## Current task and priorities

Finish typed spreadsheet formulas, calculate a bounded supported subset locally, expose them in the editor and planner, and verify the exported workbook. Test valid formulas, bad references, cycles and invalid arithmetic. Preserve existing plain text and numeric cells.

Next priorities are cross-application dependency execution and verification, live meeting media integration where platform access permits it, and matched end-to-end benchmarks. External platform setup and independent competitor measurements are still required. Keep the full objective active until evidence covers it.

## Follow-up verification

After this checkpoint, typed spreadsheet formulas were integrated into the planner, editor and Excel export. Export verifies the formula text and cached results in the generated workbook. A direct-completion guard now routes compound goals through independent verification. The Windows package verifier checks the new runtime files.

The full suite passed 341 tests. The live two-window WinForms workflow passed with zero foreground activations and a verified indicator. Its first run exposed a stale test harness, which was corrected before the successful run. The Windows NSIS build and package verification passed. The installer is unsigned and was not installed on a clean machine. The live workflow used simulated selection UI and does not establish general application coverage.
