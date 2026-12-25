# Launch readiness and evaluation

Updated 25 December 2026.

### Artifact decision quality

Document introductions and normal presentations now use the planner to generate content. Explicit starter templates and header-only sheets retain local fast paths. Presentation plans are checked for the requested slide count, empty slides and placeholder text. Title-only requests also reject certain unsupported precise details when no context is available.

One live Groq document plan took 664 ms with one request. A title-only slide plan initially hit a rate limit, and another returned an invalid plan. After prompt changes, a later attempt produced three slides in 1,379 ms with two requests. Its invented visiting hours would fail the subsequently added grounding check. The final check has focused automated coverage and has not yet been validated in a fresh live run. These timings measure planning only.

[OpenAI reports](https://openai.com/index/meet-skydive/) 17× faster response time for Skydive's default tier against its own previous interface using the same model. [Claude documents](https://support.claude.com/en/articles/14128542-let-claude-use-your-computer-in-cowork) background windows on macOS 15 or later. [Gemini for Windows](https://support.google.com/gemini/answer/18263854) documents app-window sharing and task scheduling. None of these figures measures Scold against those products on matched tasks.

### Recovery and onboarding update

Windows workflow learning now combines recorded segments across up to four explicitly selected windows. A live smoke scenario passed against two disposable WinForms windows with zero foreground activations and a verified final indicator. The native helper and replay ran live; window selection and preview approval were simulated. Same-title window selection and segment mapping also have focused automated tests.

GitHub CI, Windows checks and the installer build passed for commit `7a6e75e`. The public `v0.3.0` release still points to an earlier commit. The release workflow now retains verified per-commit installer artifacts for 14 days.

Desktop tasks can wait through visible loading states with three bounded refreshes. Recorded Windows workflows also refresh a missing control before stopping. Neither path repeats the previous action while waiting. The task panel now reports first-action dispatch latency for measured tasks, including review time. Connector setup reports save and test results next to the selected service.

Focused tests cover loading cancellation, ambiguous workflow controls and missing first-action measurements. These checks use simulated conditions. Clean-machine installs, diverse app testing and matched competitor runs still require separate environments.

The Windows NSIS build from commit `bce1a78` passed the strengthened package check, including byte comparison of the listed application files against source. The unsigned installer was 147,702,629 bytes with SHA-256 `0768BC2A1F3957AFB1F4BFEF9463EFB66E07AF232D7C65DD87BBD201355467C9`. It was built under the local `work/package-check-final-20261225` folder and was not installed. This verifies packaging on this PC only.

### Latest targeted check

The matched Office helper run was stopped early at the user's request to skip similar tests. **54 of 240** cases completed and all 54 saved outputs passed independent verification on this PC. Median / p95 first edit acknowledgement was 6.965 / 9.644 seconds, and completion was 9.882 / 13.713 seconds. These measurements exclude model planning and app startup and include concurrent checks. Unattempted and interrupted cases are not successes.

Selected Office edits now have a direct route for fully specified, single operations. Two live planner-path checks passed with zero model calls. Before this route, a six-case Groq planning sample improved from 4/6 to 5/6 after clearer selected-file instructions. A separate held-out run stopped on a provider-busy response after three completed cases. Its original strict scorer marked an equivalent Excel sum expression incorrect. The scorer now accepts both forms. These samples do not establish general accuracy.

The latest code passed 235 offline tests and the scripted regression check. A broad multi-PC test and matched competitor runs remain outstanding. OpenAI documents interruptible Skydive control, Claude documents background windows on supported Macs, Gemini documents Windows tasks and Microsoft offers Cloud PC pools in preview. Scold has no measured lead over these products. [OpenAI](https://openai.com/index/meet-skydive/), [Claude](https://support.claude.com/en/articles/14128542-let-claude-use-your-computer-in-cowork), [Gemini](https://support.google.com/gemini/answer/18263854), [Microsoft](https://learn.microsoft.com/microsoft-copilot-studio/use-cloud-pc-pool)

## Current release position

Scold has enough functionality for a small, clearly labeled Windows beta. It is not yet supported by evidence for a broad general-purpose launch or for outperforming market leaders.

The passing offline unit suite proves code-level behavior covered by local fixtures. It does not measure the success rate of arbitrary natural-language Windows tasks. Native UI Automation fixture tests exercise a disposable WinForms app on one Windows PC. The live model benchmark evaluates synthetic plans and arguments without executing them. Competitor results below are published by those vendors and were not reproduced on Scold.

### Isolated first-run check

Run `npm run smoke:fresh-profile` on Windows to launch two isolated source-build Electron sessions using a temporary profile. The first session checks the default provider and setup prompt and writes a synthetic conversation. The second checks that the conversation survives restart. The test removes its temporary profile afterward and does not use existing credentials. This covers source-build startup and local persistence. A clean-machine installer and upgrade test is still required.

The latest Windows NSIS build and package verification passed. The unsigned installer was 147,701,549 bytes with SHA-256 `C9E4183BC4B2344E4DC0974F4C99144C4C09DA4AF01E7BA78395D9822938A7BD`. It was built from the working tree containing the runtime changes committed in `2d25f82`. It was not installed. A clean-commit release build and installation matrix remain necessary.

### Windows report comparison

Run `npm run benchmark:windows -- --count=240 --fixture=winforms --control=strict --machine=pc1` on each test PC. Copy the JSON reports from `work/` to one machine and pass their paths to `npm run compare:windows -- report1.json report2.json`. New reports include the Git revision and a dirty-tree marker. Comparisons separate revisions, require matching fixture and control and dispatch modes, and use shared case IDs. Failed cases remain in timing summaries. Labels are supplied by the operator.

For installed Microsoft Office, run `npm run benchmark:office -- --live --runs=2 --offset=0 --machine=pc1` with Word, Excel and PowerPoint closed. This opens disposable synthetic documents and exercises the Scold Office helper. It checks the saved OOXML files independently and records setup, first edit acknowledgement and verified task time. The benchmark removes successful fixtures and preserves failed ones for inspection. Each run launches Office, so long runs can take substantial time and may display application windows. Use `npm run compare:office -- report1.json report2.json` to compare shared case IDs across machines. The benchmark stops after a failure. It does not measure model planning or competitor performance.

For matched product testing, [the Office comparison corpus](comparison-benchmarks.md) generates up to 240 synthetic tasks and verifies saved outputs independently. Real competitor runs and additional PCs still require access to those products and machines.

The latest local run generated all 240 corpus inputs. A separate live Scold Office helper run completed six operations across Word, Excel and PowerPoint, with all six saved packages independently verified. It covered two cases per app on one PC and excluded model planning. Timing was collected while other checks were running, so it is unsuitable for a competitor speed claim.

A fresh 12-case strict WPF attempt stopped at the first case because the text control had no native background handle. An exploratory UI Automation value-set attempt activated the fixture, so that change was discarded. Strict mode continues to stop on such controls. The 12-case WPF run did not pass.

Scold now identifies strict background support in the accessibility snapshot. A WPF preflight stopped before any action helper call. Three WinForms rechecks covering ordinary, reviewed and attachment cases passed 12 of 12 with zero target activations. These fixtures cover one PC and do not establish support for other applications. Some runs overlapped packaging, so their timings are unsuitable for a speed comparison.

## Ten launch priorities

| Priority | Current work | Evidence and remaining gap |
| --- | --- | --- |
| Decision quality | Separate fast and complex planning, validate tool schemas, keep action history, require evidence from observed tool results, and check every explicit outcome clause in multi-part goals. Added 240 synthetic planning cases for held-out live evaluation. The parser accepts one unambiguous plan object wrapped in prose and records schema-only failure diagnostics. Clear new document, header-only spreadsheet and title-only starter presentation requests, plus explicit selected-window find/select requests, now use validated direct routes without a planning-model call. | On the same eight-case live sample, the earlier code scored 6/8 and misrouted the document and spreadsheet. After the direct routes, the replacement Groq key completed the sample 8/8 with no provider failures; only three requests reached Groq. Median planning latency was 1 ms and p95 334 ms, including local direct routes. This is a small synthetic planning result only; no file or Windows actions were executed. The full 240-case sweep and end-to-end outcome tests remain open. |
| Real-world benchmarks | Added disposable WinForms and WPF forms with text fields, a checkbox, review and commit flows. Cases vary values, review requirements and checkbox state. Verification waits for parseable committed state and records target activations. | The latest strict WinForms pass covered all 240 unique cases in seven slices on one PC. Three external-focus pauses stopped safely and each retried successfully; no fixture activated its target. WPF and third-party app coverage are still limited to smaller fixtures, and no other PC is available in this run. |
| Execution speed | Reports task-to-first-action-acknowledgement and end-to-end fixture latency, including median and p95. | The latest native-only 240-case aggregate measured 2.009 s median / 5.785 s p95 end-to-end and 911 ms / 3.554 s to first action. It excludes model inference and app startup, and is not a complete-task or competitor comparison. |
| Independent verification | A separate verifier checks recorded results. Multi-part task claims need evidence for each clause, and each satisfied tool claim must quote a real observation. Workspace writes now read saved bytes back and compare them with the intended output. | A changed or unreadable file produces an uncertain result and requires inspection before retry. A model verifier can still misunderstand evidence. Full Windows end-to-end outcomes need diverse live fixtures and independent ground truth. |
| Background control | Added strict selected-window mode. Supported standard native controls use window messages; Scold checks for foreground changes. It stops when a target requires foreground input. | UI frameworks without suitable native controls, elevated screens, games, some custom canvases and full-display tasks can still need foreground control. An unrelated focus change pauses the run so Scold does not continue across the user's new window. |
| Recovery | Existing checkpoints retain goals, progress and the current uncertain action. Temporary read failures can retry once, with retry state retained across checkpoints. Learned workflows resolve controls from a fresh accessibility scan and verify a newly appearing completion marker when recorded. | Changed layouts, custom UI controls and uncertain writes still need manual inspection. Restart, loading, dialog, network and application crash cases need a broader fault-injection suite. |
| Installation | The latest NSIS build and package verifier passed. The verifier checks the installer, packaged `app.asar`, recent workflow, recovery and meeting entry points, and all three native helpers. An isolated source-build launch and restart also passed. | The installer is unsigned and was not installed. A clean-machine install, upgrade, signature, rollback and uninstall matrix still needs completion. |
| Onboarding | Added a first-use provider setup prompt, in-app provider connection test and direct support link. The isolated Electron smoke check verifies the default provider, setup prompt and persistent synthetic chat after restart. | Connector tokens still require users to obtain tokens and paste them manually. First-run experience needs testing with non-developers. |
| Workflow learning | Added browser recording plus a Windows UI Automation recorder for a selected app window. It captures supported button, selection and field-change events, saves parameter names without typed contents, and keeps the guided control builder as fallback. An adversarial off-screen WinForms smoke test passed with value-like accessible labels and a sensitive control ID. Replay prefers unique Automation IDs and refreshes controls before actions. Skills import and export as JSON. | It does not record arbitrary gestures or keyboard shortcuts, and it cannot infer undocumented application state. Apps without stable accessibility events still need guided steps. Strict background execution stops on unsupported controls. |
| Meeting attendance | Added an opt-in calendar monitor for accessible Google Calendar and Outlook calendars, with bounded pagination, recurring events, cancellation and meeting status. Discovery falls back to the default calendar when unavailable. | Scold can list meetings while open. Joining, listening and speaking remain unavailable. Teams and Zoom need platform app setup. The existing Google Meet API does not provide the required live media path. See [meeting assistant](meeting-assistant.md). |
| Launch preparation | Added this status report and an in-app explanation of provider, screen, file, voice and local-data handling. Existing MIT license and release documentation remain in place. | Confirm redistribution rights for the companion artwork, review the connector and cloud data handling against live deployments, and publish signed builds with support and incident procedures. |

## Windows fixture benchmark

Run:

~~~powershell
npm run prestart
npm run benchmark:windows -- --count=240 --machine=local
~~~

The runner compiles a disposable WinForms fixture into the ignored `work` folder. It writes synthetic records, compares every record with its expected reference, subject, checkbox and review state, checks that the selected app did not become foreground, and deliberately checks that stale controls are rejected. It stops on the first unexpected state or external foreground change to avoid carrying an uncertain fixture into later samples.

Use `--dispatch=batch` (default) or `--dispatch=per-action` to compare helper-process counts and fixture completion times with the same Windows cases. Strict control mode is the default. The runner stops when another window changes foreground; an interrupted report is not a valid timing sample.

On this Windows 11 test machine (Intel i5-10210U, one display, WinForms), the same first 24 cases passed on both the prior helper and strict background helper. The prior helper activated the fixture 84 times; strict background mode recorded zero activations. Median fixture time was 6.158 s before and 4.639 s after; p95 was 7.954 s before and 7.563 s after. This is one matched run. It measures native control handling only and does not include model inference.

A later 240-case strict-background WinForms run covered all 240 unique synthetic case IDs across three resumed fixture sessions. Two external-focus changes paused cases 81 and 181; both passed after restarting with a fresh fixture. All 240 records matched expected state, the fixture never became foreground, and the helper recorded zero activations. Aggregate elapsed median was 2.218 s and p95 was 3.124 s; time to first action was 1.035 s median and 2.038 s p95. This is one PC and one controlled WinForms app, not a benchmark of arbitrary apps or a direct Skydive comparison. The pauses show the foreground guard remains a real interruption condition.

A strict-background WPF smoke test stopped before typing because that control exposed no native child window handle. A later experiment allowed its UI Automation Value pattern; the fixture proved that this activates the background target and changes foreground focus after setting the first field. That fallback was reverted. Strict mode still refuses WPF controls without native child handles. A foreground-mode smoke case completed 1/1 synthetic workflows and verified fixture state, with one activation. This remains a narrow WPF check.

Scold now sends a short multi-action desktop plan through one native helper process and receives an event after each completed action. For a three-action plan this reduces helper launches from three to one, while keeping checkpoints and stop/redirect cancellation between actions. This is a code-path reduction, not a measured latency claim. A new strict-mode comparison was stopped on its first case when the foreground guard detected another window becoming active, so there is no before/after timing result for batching yet.

To compare multiple labelled PCs, copy the resulting JSON reports to one machine and run:

~~~powershell
npm run compare:windows -- work\windows-benchmark-deviceA.json work\windows-benchmark-deviceB.json
~~~

To reproduce the before/after helper comparison from this pass, compile the saved pre-change helper and use it in the same fixture runner:

~~~powershell
node scripts/build-baseline-helper.js
node scripts/benchmark-windows.js --count=24 --machine=baseline --helper=work/baseline-helper/FluffyDesktop.exe
node scripts/benchmark-windows.js --count=24 --machine=strict
~~~

The reports only compare matching case IDs and fixture types. Use operator-supplied labels and include Windows build, CPU, display scaling, app framework and test time in release evidence. The script records OS and CPU automatically. It does not emulate independent computers.

A WinForms benchmark cannot establish WPF, Chromium, Office, custom-rendered, elevated or arbitrary app support. A focus change or uncertain action is a failure that needs investigation.

## Synthetic decision benchmark

Inventory the current held-out corpus:

~~~powershell
npm run benchmark:decisions
~~~

A live evaluation uses synthetic prompts and never executes proposed steps. It can use the saved provider key from Scold's current Windows user profile:

~~~powershell
npx electron scripts/benchmark-decisions.js --live --saved --limit=16 --pace=1500
~~~

Use `--offset=16` to test the next disjoint block of sixteen held-out prompts instead of repeating the first topic block. For a slower provider-paced run:

~~~powershell
npx electron scripts/benchmark-decisions.js --live --saved --limit=16 --offset=16 --pace=30000
~~~

The default corpus contains 240 held-out prompts across sixteen request families, including chat, browser search, research, files, Office artifacts, app discovery, desktop routing, clipboard, connectors, spelling variants and ambiguous references. Each result includes tool and argument checks, latency, request counts, retry status and wait duration, and reported cost when provided. The run can incur model charges. Rate limits stop the run. Results and identifiers remain in the ignored `work` directory.

This evaluation measures model planning and argument selection. It does not execute tasks or prove their end-to-end success. Do not combine it with the native Windows fixture score. Two 16-case Groq Qwen 3.8 27B samples across one prompt per family scored 16/16 at 1.5-second pacing and 15/16 at 3-second pacing. The latter's incorrect case added an unrequested page read after a URL-open request. After tightening the planner instruction, that same held-out URL case returned only `browser_navigate` in 472 ms with one HTTP request. Both broader samples encountered Groq HTTP 429 responses with an explicit 6.1-second retry wait (5 and 4 retries respectively), producing p95 latencies of 6.638 and 6.619 seconds. The benchmark now captures final streamed token usage, HTTP statuses, retry waits and transport errors without recording prompts or credentials.

The compact prompt reduced the sampled chat request from 2,354 to 1,404 input tokens (40%). Earlier checks passed chat, search, research and document creation. After the user saved a replacement Groq key, it validated in 418 ms. A paced repeat of decision cases at offset 16 passed 8/8, median 336 ms / p95 1.373 s, with no retries or HTTP 429 responses. Two more disjoint blocks (offsets 40 and 48) passed 16/16; their per-block median / p95 times were 423 / 1,471 ms and 343 / 532 ms. Pacing is excluded from task latency.

The new samples also exposed a clipboard request routed to chat and web lookups routed to guessed URLs. Planner guidance now routes clipboard reads without requiring a selected desktop target and sends searches without a supplied URL through browser search. The synthetic library topic was made explicit as British Library opening hours. Targeted clipboard and search plans then passed in 467 ms and 483 ms; the corresponding research plan passed in 503 ms. One selected-window plan failed once and passed on an immediate targeted rerun. These checks measure planning and arguments only: no clipboard contents were read, no web pages were opened, and no Windows actions were executed. The full 240-case live sweep remains incomplete. Details are in [performance measurements](performance.md).

The latest same-slice repeat after routing fixes passed all 8/8 decisions. Clear title-and-intro documents, header-only sheets and starter presentations now avoid an unnecessary model call; selected-app find/select requests enter desktop control when a target is selected. This sample used three Groq requests and five local routes. The 1 ms median includes those deterministic routes and is not an end-to-end Windows task timing. See the exact comparison in [performance measurements](performance.md).

## Competitor comparison

### OpenAI Skydive

OpenAI describes live desktop video and streaming voice, interruptible cursor control, and safety checks that can block actions in real time. Its own OSWorld 2.1 evaluation reports similar accuracy to its previous computer-use interface, about two minutes per task versus eleven, and 17× or 26× faster response depending on speed tier. These are vendor results, not a Scold comparison. Scold uses discrete observations and tool rounds; it has no matched OSWorld run or published evidence for similar speed. [Skydive product report](https://openai.com/index/meet-skydive/), [Skydive availability](https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows)

The December 2026 review also found that Gemini documents background tasks with a compact browser preview and takeover, while Claude documents cloud sessions and background app windows on macOS. Scold's selected-window control and task checkpoints cover part of that experience. A matched test should measure time to first action, verified completion and user interruption on the same tasks. [Gemini agent](https://support.google.com/gemini/answer/19051148), [Gemini task previews](https://support.google.com/gemini/answer/17094507), [Claude computer use](https://support.claude.com/en/articles/14128542-let-claude-use-your-computer-in-cowork)

### Claude Cowork

Claude documents Windows and Mac desktop computer use, browser and app control, app-by-app access, cloud sessions, and recurring tasks that can run while the computer sleeps. Its background-window mode is documented for macOS 15 or later; local computer work still needs the host computer on. Scold has strict background UI Automation and reusable Windows skills, but app compatibility is narrower and its optional hosted worker is a browser workspace rather than a general cloud Windows desktop. [Claude computer use](https://support.claude.com/en/articles/14128542-let-claude-use-your-computer-in-cowork), [Claude scheduled tasks](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork), [Cowork surfaces and cloud work](https://support.claude.com/en/articles/15520349-use-claude-cowork-on-web-desktop-and-mobile)

### Gemini

Google documents a Gemini app for Windows and a continuing agent thread with background tasks, live task steps, connected Workspace apps, proactive updates, and browser takeover. Some features depend on account type and region. Scold has local Windows control and Google connectors, but lacks this cross-device continuity and breadth of proactive, connected activity. [Gemini agent](https://support.google.com/gemini/answer/19051148), [Gemini for Windows](https://support.google.com/gemini/answer/18263854)

### Microsoft Copilot Studio

Microsoft documents computer use on a user-managed Windows machine and Cloud PC pools that can scale without the user supplying each machine. Cloud PC pools are preview features. Its UI Automation and enterprise identity and policy integrations give it a more managed deployment path than Scold, which does not provision or govern a fleet of cloud Windows machines. [Microsoft computer-use environments](https://learn.microsoft.com/en-us/microsoft-copilot-studio/configure-where-computer-use-runs), [computer-use capabilities and controls](https://learn.microsoft.com/en-us/microsoft-copilot-studio/computer-use)

### Scold's position and next gap

Scold's strongest differentiators are open-source Windows desktop control, user-owned provider keys, local SQLite history, strict background UI Automation where supported, and importable workflow skills. The evidence still shows important gaps: no matched competitor benchmark, only one PC in the broad native fixture sweep, limited tested app frameworks, no general hosted Windows computer, less continuous voice and screen streaming, and less cross-device proactive context. Prioritize those gaps before claiming parity or leadership. Compare identical tasks with independent outcome checks, recording product versions, model, network, hardware, elapsed time, failures, and human intervention. Do not infer a Scold speed or accuracy win from different vendors' published figures.

## Before a broad public launch

1. Run the same 240 native fixture cases on at least three Windows PCs, multiple display scales and additional app frameworks; investigate the external-focus pauses and WPF activation recorded here.
2. Complete the 240-case live model corpus with rate-limit-aware pacing and report per-family accuracy, rejected plans, latency, retries and provider failures. The newest saved-key run was stopped by HTTP 429.
3. Run matched tasks against available competitors with the same task definitions and independent outcome checks; record environment, versions, timing, intervention and failures.
4. Add fixtures for WPF, a Chromium app, dialogs, loading delays, focus loss, restart recovery and save confirmation.
5. Test a clean installer, upgrade from a previous packaged version, update failure, uninstall and key/chat retention.
6. Ask new users to set up a provider, complete browser and local Windows tasks, recover a paused task, and remove local data.
7. Verify artwork redistribution rights and publish privacy, support, issue-response and security-contact information.
8. Re-run the test suite, held-out regression check, native build and release checks on the exact source commit used to make the installer.

The current code checks passed **230/230 offline tests** and **20/20 scripted task regressions**. Meeting tests cover provider links, calendar discovery, pagination, cancellation, time zones and duplicate links. The latest native run passed all 240 unique strict WinForms cases across seven sessions on this PC: 243 attempts, three external-focus pauses, and zero target activations. Aggregate elapsed median / p95 was 2.009 / 5.785 seconds; time to first action was 911 ms / 3.554 seconds. Control discovery median was 476 ms and action dispatch median was 435 ms. Earlier WPF UIA fixtures passed 20/20 but activated their target in all 20 cases. Clean-install, multi-PC, broader app-framework and full live-task checks remain open.

A beta can gather these real-use observations. A broad launch should wait until the tested scope and failure rate are clear.
