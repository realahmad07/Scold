# Performance and decision quality

## Latest bounded checks

The saved Groq Qwen 3.8 27B configuration passed 8 of 8 synthetic planning cases at corpus offset 80 on 25 December 2026. Three cases made a model request and five used local routes. Median planning time was below 1 ms and p95 was 446 ms, with no retries or provider failures. No planned actions were executed. This small sample does not establish full-task speed or general accuracy.

The local automated suite passed 226 checks and the isolated Electron profile launch and restart passed. A strict WPF fixture run stopped on its first case because the text field lacked a native background handle. An exploratory UI Automation value-set activated the target window and was discarded. Strict background mode still stops on this case. See [launch readiness](launch-readiness.md) for the packaged build and comparison procedure.

An extended 24-case run stopped after seven attempts when Groq returned HTTP 429. Six plans were correct and one attempt failed due to provider capacity. The observed median and p95 were 260 ms and 4,441 ms, including the failed attempt and a retry. The remaining 17 cases were not run. This measures planning only. New reports include `attemptedSuccessRate` alongside accuracy for completed decisions, so provider failures remain visible in the overall rate.

Strict background planning now receives a support flag for each accessible control. Unsupported controls stop before input is sent. A four-case WinForms recheck and a one-case WPF preflight are reported in the launch notes.

## Additional Windows checks

The final automated suite passed 146 checks. A repeated live browser run exposed a redundant planning round after the page heading had already been read. Explicit managed page-heading requests now use a local navigation route and return the observed heading after the existing preview approval. The focused Windows recheck passed in 3.8 seconds. The Groq account reached its daily request limit during that recheck, so the local route was verified without a model call. Earlier live chat, document, stop, and desktop tests used Groq.

The live Scold interface handled synthetic voice stop and redirect events with Groq in 37.4 seconds, including a 35-second pacing wait. The native Windows recognizer initialized separately. Spoken recognition accuracy was not measured.

The native Office helper passed disposable Word, Excel and PowerPoint tests in 14.7, 12.2 and 14.1 seconds respectively. Each test listed and read its fixture, prepared and applied an edit, rejected a stale edit, saved and read the result. These timings include starting Office. No existing Office documents were used.

Run the Office check with .\scripts\smoke-office.ps1 -Live after closing other Office applications. The script creates disposable documents under work/. Live cloud and connector checks still require configured external accounts.

## Windows integration recheck

The isolated Windows integration run passed all six scenarios with the saved Groq configuration. It exercised the workspace menu, chat through the Windows composer, an editable document, a managed browser against a local page, stopping a plan and sending a follow-up, and clicking and verifying a button in a disposable window. The Windows speech recognizer initialized in 1.5 seconds. No speech transcript was stored or sent for that initialization check.

| Scenario | Elapsed |
| --- | ---: |
| Workspace menu | 5.6 s |
| Groq chat through the composer | 5.2 s |
| Editable document | 40.0 s |
| Managed browser task | 48.8 s |
| Stop and follow-up | 81.9 s |
| Desktop click and verification | 87.3 s |

The harness waits 35 seconds between selected live requests to reduce rate-limit pressure. These waits are included in the table. Scold reported 3.2 seconds of capture, 1.5 seconds of analysis and 2.7 seconds of actions across two desktop previews, excluding review waits. The run used synthetic content and a local browser fixture. It did not test spoken recognition accuracy or access a personal account.

Earlier attempts exposed a Groq stream failure, invalid vision JSON, a missing manual handoff method and a mismatch between window previews and input coordinates. Scold now retries a failed Groq stream without streaming, repairs invalid desktop plans once, uses the native window frame, and retries an accessibility scan that contains only window controls. The automated suite passed 144 of 144 checks after these changes.

The measurements below describe earlier revisions and runs. They do not include the latest background UI Automation, connector, cloud worker, skill portability and CI changes. The latest working tree has not been run through that historical benchmark, so these numbers are not a claim about the new features.

## Current scenario pass

The latest local suite passed **135/135 tests** in 26.0 seconds while the isolated browser and Electron export checks were also running. A four-worker run took 25.6 seconds, so the test concurrency setting was left unchanged. The native Windows helpers compiled. The latest browser smoke pass covered navigation and reading (1,607 ms), typing and clicking (170 ms), following a link (139 ms), and tab lifecycle (193 ms). The latest artifact smoke pass rendered TXT, Markdown, DOCX, PDF, PPTX and XLSX successfully. A live Scold task opened the installed Notepad window, and the launch regression verifies Windows receives only Notepad's fixed AppsFolder identifier.

The credential-persistence test encountered a transient Windows `EPERM` during atomic key replacement. Provider keys, settings and agent-state writes now share a bounded retry for short `EPERM`, `EBUSY` and `EACCES` rename locks without deleting the prior file. The lock-recovery case passed, and the persistence tests passed ten consecutive repeat runs. Text file replacement now stages a sibling temporary file and renames it into place; a simulated write failure left the previous file intact. Three full-suite repeats before the newest scenario coverage passed 116/116 in 3.81–4.15 seconds; the latest expanded suite passed 135/135.

Eager document-parser loading added 719 ms to requiring `documents.js`. Mammoth and ExcelJS now load only when importing DOCX or XLSX. The same module require took 14 ms afterward; in-memory DOCX and XLSX import fixtures both passed. This measures module load time, not full application startup.

Additional deterministic coverage checks streaming response chunks and error sanitization, decision-cache read-only eligibility and expiry, offline command parsing, browser task isolation and tab bounds, and connector HTTPS routes, validation and token handling. These tests use local fixtures and mocked network responses; they are not live provider or account tests.

## Latest Groq and Windows recheck

The saved Groq key passed minimal live JSON requests in 306 ms and 381 ms after the latest relaunch. An initial unpaced pass accepted 7 of 11 scenarios: three requests hit the account's reported 1,000 output-tokens-per-minute limit, and the visual model described a visible `DRAFT` label as “likely saved.” The verifier now rejects hedged draft evidence. Ordinary planner output is capped at 384 tokens, recovery at 512, and long writing or multi-slide requests at 768; generic Groq calls default to 512, with smaller caps for fast decisions, visual checks and media selection. The presentation cap was raised after a live 384-token plan returned only two of three slides.

In the latest paced stress pass, all 11 scenarios were correct with no provider errors. Requests were spaced 35 seconds apart, outside the timings below. The run used a local controlled browser and rendered artifacts in memory. On a separate held-out pass, chat, song planning, document export, desktop routing, visual verification and media selection passed. Search returned an empty model response once; the isolated retry passed with one request. These are single samples, not percentile claims; song results were synthetic and nothing was played.

| Live stress scenario | Result | Elapsed | Model HTTP requests |
| --- | ---: | ---: | ---: |
| Explanation | 1/1 | 1,469 ms | 1 |
| Web search plan and local browser | 1/1 | 623 ms | 1 |
| Three-slide presentation and render | 1/1 | 3,474 ms | 1 |
| Spreadsheet and render | 1/1 | 718 ms | 1 |
| Document and render | 1/1 | 498 ms | 1 |
| App-open route | 1/1 | 1 ms | 0 |
| Clipboard plan | 1/1 | 544 ms | 1 |
| Selected-desktop route | 1/1 | 1 ms | 0 |
| Task recovery | 1/1 | 563 ms | 1 |
| Browser navigation plan | 1/1 | 431 ms | 1 |
| Visual check | 1/1 | 448 ms | 1 |

Held-out single-sample timings were chat 530 ms, song planning 429 ms, document plus DOCX export 3,565 ms, desktop routing 1 ms, visual verification 414 ms and synthetic media selection 12 ms. The initial search sample failed after two model calls with an empty response; a focused retry completed correctly in 1,797 ms and one model request. This was not a rate limit and did not reproduce on retry.

The native Windows helper was exercised against a disposable local window: UI Automation filled its test textbox and invoked its test button while the target stayed in the background, and the window-capture command returned a valid PNG. This validates the helper in isolation. Live Scold composer input remains unverified because the Computer Use helper repeatedly mapped clicks to the foreground ChatGPT Chrome window, even after fresh capture and recovery. No live Scold task or microphone input was sent.

An earlier Windows UI inspection confirmed the key appeared saved in Settings. After the latest relaunch, the Computer Use helper would not open the chat or focus its composer: it mapped companion clicks outside the window or onto the foreground ChatGPT Chrome window, even after activation and a fresh capture. No prompt was sent and no live desktop action or microphone test was performed in that pass. This is a window-focus blocker in the test environment, so these results do not establish end-to-end Windows task completion.

A five-sample local planner run with a simulated 100 ms model delay returned correct plans in every case. Explanations measured 103.9 ms current versus 105.8 ms baseline; document planning plus DOCX render measured 114.3 versus 120.0 ms. Repeated search averaged 0.2 requests per run after decision caching (0.1 ms median, 102.1 ms p95). The explicit desktop route used zero fixture requests and completed in 0.1 ms p95. These fixture timings do not measure live inference or real desktop execution.

The local execution runner used ten repetitions and a simulated 100 ms model delay. These timings compare the runner before and after its terminal verification shortcut. They do not represent real provider latency or Windows action time.

| Local scenario | Previous median / p95 | Current median / p95 | Calls per run |
| --- | ---: | ---: | ---: |
| Document | 205.6 / 232.0 ms | 101.9 / 102.8 ms | 2 → 1 |
| Verified playback | 201.5 / 202.3 ms | 101.0 / 103.0 ms | 2 → 1 |
| Multi-step | 201.0 / 201.7 ms | 201.0 / 202.2 ms | 2 → 2 |
| Interrupt | 0.2 / 0.5 ms | 0.3 / 0.5 ms | 1 → 1 |

The baseline live Groq stress sweep used synthetic prompts, one sample per case and no private screen data. All 11 decisions were judged correct. Planning and in-memory exports ranged from 1 ms for the no-call desktop route to 2,812 ms for the presentation case. Presentation and spreadsheet plans used two HTTP requests; the benchmark does not record whether that was a plan repair or another provider request. The web case also navigated a local headless browser fixture. The app, clipboard and desktop cases measured route planning only and did not open an application, read the clipboard, or click the desktop. Later repeats exposed a visual false positive and provider quota sensitivity; see the follow-up below.

| Live scenario | Time | HTTP requests | Result |
| --- | ---: | ---: | --- |
| Chat | 465 ms | 1 | Correct |
| Web search plus local fixture | 476 ms | 1 | Correct |
| Presentation and PPTX render | 2,812 ms | 2 | Correct |
| Spreadsheet and XLSX render | 1,348 ms | 2 | Correct |
| Document and DOCX render | 558 ms | 1 | Correct |
| Open-app route | 574 ms | 1 | Correct route only |
| Clipboard route | 267 ms | 1 | Correct route only |
| Desktop route | 1 ms | 0 | Correct route only |
| Recovery | 514 ms | 1 | Correct |
| Navigation | 366 ms | 1 | Correct route only |
| Visual verification | 479 ms | 1 | Correct |

This one-run provider sample is useful for finding obvious failures, not for a stable median or a head-to-head speed claim. Real microphone interaction, an actual app-window action, external playback, and the hosted cloud worker were not exercised.

### Follow-up stress rechecks

A five-second-paced repeat returned 9 correct decisions out of 11. It exposed the visual verifier marking a screen that only said “DRAFT” as saved. The verifier now treats a draft label alone as insufficient evidence. A live rerun returned `complete: false` in 1,576 ms. The saved-draft affirmative case remains valid in a local regression test.

The same repeat's Notepad planning request failed once, then passed in isolation in 1,454 ms. Scold now recognizes “Open Notepad on Windows.” as an explicit app launch and routes it locally in 3 ms with zero model calls. A benchmark sweep at 1.2-second pacing exceeded the account's reported 1,000 output-token-per-minute limit: Groq returned HTTP 429, with 800 tokens used and 768 requested. The long retry was over Scold's task deadline. That fast sweep is not an accuracy measurement.

Two other apparent failures were test expectation errors. The planner selected `research_sources` for a research request, which is a supported tool; the benchmark now accepts it alongside browser search. The recovery prompt omitted the library name, and Scold correctly asked for clarification; the benchmark now names the New York Public Library. A full live sweep has not been repeated after these harness corrections because the current quota makes a rapid pass unreliable. No private screen data was sent. After relaunch, a compact-window Settings close button overlapped the Windows title-bar control area. The dialog now marks its controls as non-drag regions and reserves the title-bar strip in its heading. Pointer close was verified in both compact and maximized layouts; maximize, restore, minimize, and shortcut restore also worked.

## December 24 execution and interruption testing

The execution loop now skips an additional model verification call for a single completed artifact or verified playback when the plan explicitly ends there. Multi-step work and contradictory evidence still require verification. Desktop inputs are dispatched individually, with a stop or redirect check between inputs. An input already dispatched to Windows may finish before the stop takes effect. This improves interruption boundaries at the cost of extra native-helper launches for batches.

Explicit commands targeting the selected Windows app or Windows desktop can enter the screen agent without a routing-model call. Screen selection, preview, and action checks still apply. General requests continue through the planner.

Groq planning uses a 768-token output limit for routine calls. Invalid JSON gets one locally validated repair, and short reported rate-limit waits of up to six seconds may be retried once. Longer waits and requests exceeding the reported token limit are surfaced to the user. Provider latency and quota remain outside the app's control.

### Results

The complete automated suite passed 104 of 104 tests. A real headless browser passed local navigation, typing, clicking and tab lifecycle checks. In-memory TXT, Markdown, DOCX, PDF, PPTX and XLSX exports passed format smoke checks.

The local execution benchmark used ten runs with a simulated 100 ms model delay. These are fixture timings, not live API timings.

| Scenario | Previous median | Updated median | Model calls per run |
| --- | ---: | ---: | --- |
| Document | 203.2 ms | 101.3 ms | 2 → 1 |
| Verified playback | 202.3 ms | 101.7 ms | 2 → 1 |
| Multi-step | 203.1 ms | 202.8 ms | 2 → 2 |
| Interrupt | 1.1 ms | 1.0 ms | 1 → 1 |

The live stress pass covered 11 synthetic decisions. Seven passed on that pass. Clipboard, recovery and navigation each passed a subsequent single recheck. The desktop model route was inconsistent and sometimes returned an invalid plan or refused the route. The explicit desktop fast route then passed three local routing checks with zero API calls. This does not measure completion of a real Windows action.

Live requests also encountered HTTP 429 responses, including a reported 1,000-token-per-minute limit, and HTTP 400 JSON-generation failures. Runs used different code revisions and pacing, so they do not establish an overall live speed or accuracy improvement. Synthetic visual verification and in-memory document exports were tested. Real microphone recognition, physical desktop actions and external playback were not exercised in this stress pass.

Reproduce the local checks from the repository root with

~~~powershell
npm test
node scripts/benchmark-execution.js
node scripts/smoke-browser.js
.\node_modules\electron\dist\electron.exe scripts/smoke-artifacts.js
~~~

The opt-in live stress runner uses the saved provider key locally and may incur charges. Reports are written to the ignored work directory.

~~~powershell
.\node_modules\electron\dist\electron.exe scripts/benchmark-groq.js --live --phase=after --suite=stress --runs=1 --pace=10000 --diagnostics
~~~

## Groq Qwen speed upgrade

The Windows app defaults to Groq Qwen 3.8 27B on new installations. Existing installations keep their selection until changed in Settings. The Groq path uses JSON responses, a compact planner prompt and fast inference for routine decisions and visual verification. Recovery uses low reasoning. Recent history and observations have bounded character budgets. Plans are validated before execution, with one repair attempt for invalid output. A long Groq rate-limit wait is surfaced promptly. Provider keys remain separate.

The planner instructions measured 3,053 bytes before and 2,175 bytes after on the same local prompt. Actual request size also depends on history and observations.

### SQLite and held-out evaluation

Chat messages and archives now use a local SQLite database. The renderer batches changes for 250 ms and skips unchanged snapshots. Clearing chat history leaves provider keys and settings intact. Groq planning limits recent context and retains the beginning and end of shortened entries. Invalid plans receive one repair request containing the previous output.

The new held-out prompts cover chat, search, song planning, document creation, desktop routing, visual verification and media selection. Both live arms stopped after three consecutive provider-busy results. Groq returned HTTP 429 for chat, search and song in each arm. No successful task latency or decision accuracy could be measured in this run. The older arm used commit `13300cb` and the updated arm used the working tree before the final context-shortening and chat-write changes.

| Live arm | Completed decisions | HTTP attempts | Median / p95 failed-request time |
| --- | ---: | ---: | ---: |
| Original Groq | 0/3 | 9 | 4,065 / 4,146 ms |
| Updated Groq | 0/3 | 3 | 389 / 706 ms |

Each arm attempted one request per task, with a 10-second pause between tasks excluded from timings. The original arm retried HTTP 429. These figures measure failure handling only. The remaining tasks were skipped when the benchmark stopped. Local scripted workflow tests separately exercise planning, document rendering, visual uncertainty and media selection. They do not measure model decision quality.

Use `--suite=heldout` with the commands below to repeat the held-out comparison when quota is available. The benchmark sends synthetic prompts and images and can incur provider charges.

### Live key recheck

The saved Groq key returned HTTP 200 for the model listing and a minimal completion. The listed model was Qwen 3.8 27B. The following two-run held-out suite used a five-second pause between cases, excluded from latency. HTTP 429 responses are included in the timing percentiles.

| Task | Correct | Errors | Median / p95 |
| --- | ---: | ---: | ---: |
| Chat | 1/2 | 1 | 406 / 502 ms |
| Search plan | 2/2 | 0 | 514 / 604 ms |
| Song plan | 1/2 | 1 | 214 / 306 ms |
| Document and DOCX | 0/2 | 2 | 176 / 235 ms |
| Desktop route | 2/2 | 0 | 316 / 334 ms |
| Visual verification | 0/2 | 0 | 697 / 698 ms |
| Media selection | 2/2 | 0 | 1 / 2 ms |

The visual diagnostic found a contradictory completion flag despite evidence that the document was unsaved. The verifier now rejects that contradiction. Two live rechecks passed at 433 and 415 ms. A separate document retry passed and rendered a DOCX in memory in 2,206 ms, including 649 ms of rendering. The media fixture selected the matching artist locally without an API call. Desktop results measure routing only. These tests did not operate the user's desktop or measure full task completion.

### Live measurements

The comparison used the same Windows PC, synthetic prompts and saved provider credentials. The old planner came from commit `13300cb`. Each Groq case ran twice, with a 10-second pause before each request to reduce rate limiting. Pauses are excluded from the times below. Times include planning and, for documents, in-memory DOCX rendering. These small samples are illustrative and cannot establish a reliable speedup.

| Task | Old Groq median / p95 | Updated Groq median / p95 | Correct old / updated |
| --- | ---: | ---: | ---: |
| Chat | 804 / 1,162 ms | 438 / 585 ms | 2/2 / 2/2 |
| Search plan | 289 / 303 ms | 404 / 434 ms | 2/2 / 2/2 |
| Song plan | 253 / 260 ms | 525 / 559 ms | 2/2 / 2/2 |
| Document and DOCX export | 1,010 / 1,466 ms | 1,013 / 1,387 ms | 2/2 / 2/2 |
| Desktop route | 214 / 224 ms | 446 / 601 ms | 2/2 / 2/2 |
| Visual verification | 529 / 752 ms | 491 / 510 ms | 2/2 / 2/2 |
| Song result selection | 67 / 126 ms | 190 / 201 ms | 0/2 / 2/2 |

The old song selector chose the wrong artist without calling the model in this fixture. The updated selector checked the artist and made one model request per run. Other cases used one HTTP request per run in the paced comparison. Percentiles use linear interpolation and have only two observations each.

The initial Gemini chat returned in 12.6 seconds once. Subsequent Gemini attempts returned HTTP 429 or timed out, so a dependable Gemini median and a general speedup could not be established. An earlier unpaced Groq run also hit HTTP 429. Provider quotas, network conditions and model availability affect these timings.

A separate controlled search opened a local fixture in a headless managed browser. One run took 497 ms with the old Groq planner and 1,041 ms with the updated planner, including browser navigation. Navigation itself took 67 ms and 65 ms respectively. Browser startup was prewarmed. These runs do not measure real web search or Windows desktop execution.

### Reproduce the live benchmark

The commands below send fixed synthetic prompts and a generated image to the selected provider. They may use paid quota. Keys are read inside Electron from the existing Windows profile and are never printed. The benchmark does not capture private screen content.

~~~powershell
Start-Process .\node_modules\electron\dist\electron.exe -ArgumentList 'scripts/benchmark-groq.js','--live','--phase=before','--arm=original','--baseline-provider=gemini','--baseline-model=gemini-3.5-flash','--ref=13300cb','--runs=2','--label=gemini-before' -Wait
Start-Process .\node_modules\electron\dist\electron.exe -ArgumentList 'scripts/benchmark-groq.js','--live','--phase=before','--arm=groq-original','--ref=13300cb','--runs=2','--pace=10000','--label=groq-before' -Wait
Start-Process .\node_modules\electron\dist\electron.exe -ArgumentList 'scripts/benchmark-groq.js','--live','--phase=after','--ref=13300cb','--runs=2','--pace=10000','--label=groq-after' -Wait
~~~

Reports are written to `work/groq-benchmark-<label>.json`. Use `--case=search --controlled` to include local headless browser navigation, or `--case=document` for DOCX rendering. The baseline Git revision must exist locally. The report counts HTTP attempts including retries and records failures and timeouts.

## Earlier measurements

## Skydive reference

OpenAI's current Help Center lists Skydive for both Windows and Mac. OpenAI reports 17x and 26x faster action response on Default and Fastest compared with its earlier computer-use interface using GPT-6.1 Terra. Its OSWorld 2.1 result was about 2 minutes per task versus 11 minutes, with similar accuracy. These are OpenAI's published results on its own system. See [Skydive availability](https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows) and [Meet Skydive](https://openai.com/index/meet-skydive/).

Skydive streams live video and audio to its model while actions run. Scold currently uses approved still previews, optional Windows accessibility labels and a configurable external model. Scold has no equivalent continuous video model integration. The published page does not give an absolute action-response time suitable for a direct comparison here.

## Changes

- Shorter planner and desktop prompts keep tool schemas, context, approval checks and evidence requirements.
- Explicit /desktop commands route directly to desktop control. The screen agent still validates commands and obtains the required preview approval.
- Desktop analysis can be cancelled when stopping the task. Planning and desktop calls have 30-second overall deadlines, and independent visual checks have a 15-second deadline.
- Matching voice previews can be reused while the model is still responding. Actions wait for the final transcript.
- Electron model requests use its network stack when ready, including system proxy support. Node-only tools retain their normal fetch implementation.

## Local benchmark

The local fixture used a 100 ms simulated model delay and 10 runs per case on this PC. The document case also rendered a DOCX in memory. Browser and desktop actions were not executed. Values are median milliseconds, including the fixture response and document rendering where applicable.

| Task | Previous planner | Current planner | Requests per run |
| --- | ---: | ---: | ---: |
| Explain a rainbow | 113.7 | 106.3 | 1 / 1 |
| Create a document | 145.7 | 142.2 | 1 / 1 |
| Search request | 108.2 | 106.6 | 1 / 1 |
| Explicit desktop command | 107.5 | 0.1 | 1 / 0 |

For the three model-routed cases, request bodies fell from roughly 10.2 KB to 3.4 KB. All fixture routes matched their expected route. The fixture returns predetermined responses, so these results measure local overhead and routing behavior. They do not measure model reasoning quality or full Windows task duration.

The configured live provider did not finish either version of a short test within the 20-second benchmark deadline. The reason was not established. A direct Skydive run was unavailable in this environment, so there is no measured head-to-head speed or decision-quality score.

## Reproduce

From the repository root on Windows

~~~powershell
node scripts/benchmark-local.js --delay=100 --iterations=10
~~~

To exercise Electron's network stack with the local fixture

~~~powershell
Start-Process .\node_modules\electron\dist\electron.exe -ArgumentList 'scripts/benchmark-local.js','--delay=100','--iterations=3' -Wait
~~~

For an opt-in live comparison using the configured provider and fixed synthetic prompts

~~~powershell
Start-Process .\node_modules\electron\dist\electron.exe -ArgumentList 'scripts/benchmark-planning.js','--live','dba70d7' -Wait
~~~

Live calls may incur provider charges. The script stops after two consecutive timeouts. Reports are written under work/ and contain timing and route checks only. The live benchmark does not operate the desktop or send personal screen content.

## December 25, 2026: launch-readiness recheck

The same first 24 synthetic WinForms cases ran on the prior native helper and on strict background mode on this Windows 11 PC (Intel Core i5-10210U). Both runs passed 24/24. The prior helper activated the fixture 84 times. The strict background helper recorded zero activations and reduced median fixture time from 6.158 seconds to 4.639 seconds. p95 changed from 7.954 seconds to 7.563 seconds. These are single-run, fixture-only measurements; the slower repeat showed substantial environment variability. They exclude model time and do not predict arbitrary app performance.

An earlier 240-case run paused at case 2 because Windows foreground focus changed to another window. Scold stopped and reported the change. This was an expected safety pause; a later 240-unique-case run completed across resumed fixture sessions below.

A strict-background WPF smoke case stopped before typing because Windows exposed no native child window handle. A test-only UI Automation Value-pattern fallback was later tried; it changed the fixture field but also activated the background target, so the fallback was reverted. A foreground-mode WPF smoke case completed 1/1 synthetic workflows, verified the fixture's written state, and recorded one activation. This remains a narrow control-path check, not broad WPF coverage.

A later 240-case strict-background WinForms run covered all 240 unique synthetic case IDs across three resumed fixture sessions. Cases 81 and 181 paused when Windows foreground focus changed to another window; each passed after restarting with a fresh fixture. Every record's reference, description, checkbox and review state matched. Across the 240 successful cases, the fixture was never activated. Aggregate elapsed time was 2.218 s median / 3.124 s p95, and time to first action was 1.035 s / 2.038 s. This measures native UI Automation against one disposable WinForms app on one Windows 11 PC (Intel i5-10210U). It excludes model inference and does not establish arbitrary app support or a direct comparison with Skydive.

Short desktop plans now go through one native helper process instead of starting a helper for each action. The helper reports action completions as they happen, so Scold can retain per-action checkpoints and cancel remaining actions on stop or redirect. A three-action plan therefore uses one helper launch instead of three. The expected two-launch reduction is structural; no valid before/after end-to-end latency measurement is available yet. A new strict-mode fixture comparison was stopped at its first case by the foreground-change guard, so it did not produce comparable timing data.

One live Groq Qwen 3.8 27B planning request returned a valid `browser_start` plus `browser_search` plan for the synthetic `search-01` prompt in 729 ms (one HTTP request). The first scorer rejected the setup step; the benchmark now accepts `browser_start` as a valid browser prerequisite. Re-scoring the captured plan passed. No desktop or browser action was executed. The 240-case live model set was not run, so this is not a decision-accuracy claim.

Two additional live samples each requested 16 prompts, one per decision family. At 1.5-second pacing the model scored 16/16, with median 518 ms, p95 6.638 s and five retries. At 3-second pacing it scored 15/16, with median 399 ms, p95 6.619 s and four retries. The telemetry showed HTTP 429 responses followed by 6.1-second retry waits. The failed decision added a page read after a request that only asked to open a URL. The planner now says to stop after navigation in that case; a targeted live rerun returned only `browser_navigate` in 472 ms. These are small synthetic planning samples, no UI actions ran, and the 16-case regression has not yet been repeated after the instruction change.

After compressing Groq-specific planner instructions, fresh saved-key checks passed: chat in 344 ms (1,404 input / 80 output tokens), search in 343 ms (1,402 / 70), research in 1,034 ms, and document creation in 469 ms. Each used one request and no retry. The chat prompt was 2,354 input tokens before compaction, so the new sample is 40% smaller. A desktop plan initially took three rounds and 2,364 ms because Groq rejected a constrained JSON repair with HTTP 400. Repairs now use a compact JSON-only instruction without response-format constraints; the same desktop case then passed in 356 ms with one request. These are single planning samples, not a measured general speedup or end-to-end Windows benchmark. The benchmark captures streamed token usage, HTTP statuses, retry waits and transport errors without recording prompts or credentials.

A 30-second-paced live run of the first disjoint topic block completed 16/16 correct. Its median was 292 ms and p95 1.473 s, with 18 model requests and no retries or HTTP 429 responses. Pacing delay is excluded from per-task latency. This is planning and argument selection only; no actions were executed.

The benchmark now accepts `--offset` to draw a different block from the 240-case corpus. The second topic block at offset 16 stopped after six cases on HTTP 429. Four of its five non-throttled plans scored correct; the other returned a valid research step for a document-creation request. The Groq instructions now distinguish editable artifact creation from research, and a targeted rerun of `document-02` passed in 453 ms with one request. A continuation at offset 21 was immediately throttled. Earlier 6.5- and 15-second samples also hit rate limits. The complete second block and other corpus offsets remain unverified.

Planner validation now returns concise schema-specific feedback to a single repair attempt. The feedback names the missing field or route rule, not the rejected plan's contents. Invalid plans are still stopped before any tool can execute. The offline suite covers this repair guidance, but the live research variation still needs a quota-safe repeated evaluation.

The latest offline suite passed 196/196 and the scripted planner regression set passed 20/20. These results are local checks, not a matched Skydive or competitor run. OpenAI's current Help Center documents Skydive for Windows as well as Mac. OpenAI reports 17x faster screen response on Default and 26x on Fastest than its previous computer-use interface, and about two minutes per OSWorld task versus eleven minutes at similar accuracy. These are OpenAI's measurements on its own system; Scold has no equivalent matched OSWorld score. [Skydive availability](https://help.openai.com/en/articles/20001745-using-skydive-on-mac-and-windows), [OpenAI Skydive report](https://openai.com/index/meet-skydive/)

## Latest saved-key evaluation and benchmark reporting

An earlier Groq key passed a minimal JSON request in 418 ms. Before the user's latest key update, eight disjoint slices had 54 completed correct plans among 55 attempts that were not blocked by provider capacity. One three-slide plan was safely rejected and passed on a targeted rerun. Another slice stopped after five correct cases and one HTTP 429; its final two cases were not run, and a targeted calendar retry also received 429. After the latest key update, chat/search/research passed 3/3 with no 429. The provider-paced delay is 30 seconds between cases and is excluded from decision latency.

| Case block | Correct / completed | Median / p95 decision latency | Request rounds |
| --- | ---: | ---: | ---: |
| offset 40, eight cases | 8/8 | 423 / 1,471 ms | 10 |
| offset 48, eight cases | 8/8 | 343 / 532 ms | 7 |
| offset 56, eight cases | 8/8 | 267 / 939 ms | 9 |
| offset 33, two cases | 2/2 | 503 / 529 ms | 2 |
| offset 64, eight cases | 7/7 completed; one plan rejected | 316 / 1,111 ms on completed plans | 9 |
| offset 72, eight cases | 8/8 | 374 / 866 ms | 10 |
| offset 80, eight cases | 8/8 | 294 / 480 ms | 7 |
| offset 88, six of eight attempted | 5/5 completed; one provider 429 | 266 / 665 ms across attempts | 7 |
| offset 0, three-case key smoke | 3/3 | 452 / 847 ms | 3 |
| offset 96, eight cases | 8/8 | 409 / 738 ms | 11 |
| offset 104, final run after planner fixes | 8/8 | 225 / 912 ms | 9 |
| offset 112, eight cases | 8/8 | 273 / 1,152 ms | 9 |
| offset 120, eight cases | 8/8 | 234 / 333 ms | 8 |
| offset 128, six of eight attempted | 5/5 completed; one provider 429 | 269 / 457 ms across attempts | 7 |
| latest-key retry of slides-09 | 1/1 | 498 / 498 ms | 1 |
| offset 128 after planner fixes | 8/8 | 325 / 780 ms | 8 |

After the latest key update, a targeted chat case passed in 502 ms and the paced chat/search/research smoke passed 3/3 (452 ms median / 847 ms p95, one request per case, no 429). Those cases repeat existing topics. Offsets 96, 104 after planner fixes, 112 and 120 each passed 8/8; offset 128 then stopped after five correct plans and one provider 429, leaving two cases unrun. After another key update, the same failed `slides-09` case passed in one request in 498 ms. Its response headers reported 100 request capacity and an 8,000 token-per-minute limit; 99 requests and 6,165 tokens remained immediately after that call. This confirms that model throughput is still bounded even when a key rotates. Offset 104 exposed three intent mistakes: a broad misspelled search got a fabricated route/date, a file-content request selected the open-file tool, and an unresolved “that thing” reference guessed an app lookup. Planner guidance now keeps broad searches broad, distinguishes reading from opening files, and asks about unresolved references without tool steps. The targeted cases then passed in one request each (353 ms, 385 ms and 451 ms), and the entire offset-104 block passed 8/8 afterward. These are planning and argument-selection checks only; no file, browser, mail or calendar actions ran.

The refreshed-key repeat at offset 128 passed 8/8 with a 325 ms median and 780 ms p95, using one request per case and no provider retries. Its first pass had exposed three overreaches: a page read after the research tool had already gathered page content, an Office save after creating a new presentation artifact, and a refusal to launch Windows Settings despite the available app launcher. The planner now makes the research tool's returned evidence explicit, treats artifact creation as a completed save, and routes explicit `open`, `launch`, or `start ... on Windows` commands directly through app discovery. A focused test covers known and arbitrary app names. The successful benchmark only checked model plans and arguments; it did not launch apps or create files.

After the user's latest saved Groq key update, a disjoint eight-case sample at offset 176 completed with 6/8 decisions correct, 326 ms median / 1.506 s p95, nine model requests including one repair, and no provider failures. It exposed two errors: asking for records when only spreadsheet headers were requested, and sending a selected Windows app tab to managed-browser click. The planner now treats named columns as a complete header-only spreadsheet request and routes controls in a selected Windows app through desktop. Exact synthetic reruns passed for both cases in one request each (541 ms and 504 ms). No real app or browser actions ran. This small sample is useful for regression discovery, not a market comparison or a broad accuracy claim.

Repeating the same eight-case slice after those prompt fixes produced seven valid, correct decisions in one request each; a three-slide presentation case returned an invalid plan and used its one repair attempt. A targeted repeat of that presentation case then passed in 625 ms with one request. The slice's p95 was 868 ms including the invalid plan (471 ms among valid decisions). This leaves one observed format failure to keep in the regression record; no application actions were executed.

The decision benchmark now stores the bounded schema-validation reason only for invalid-plan failures; it does not store the malformed model response. The planner parser also accepts one structurally valid plan object when a model wraps it in prose, while rejecting outputs with multiple JSON objects. Unit tests passed for both cases. A further live presentation retry could not complete because Groq returned HTTP 429, so this parser change has not yet been shown to fix that exact live failure.

The offset-16 block passed 8/8 on a paced repeat (336 ms median / 1,373 ms p95). An earlier run of the same slice had one transient planner failure; `desktop-02` then passed in a one-request targeted rerun. Offset 24 first scored 7/8 because the model asked for a selected desktop before reading the clipboard. After clarifying the clipboard route, `clipboard-02` passed in 467 ms and later clipboard cases passed in new slices. A British Library search/research pair and the clipboard case passed after making search-versus-navigation guidance explicit (483 ms, 503 ms and 467 ms respectively). The revised British Library topic and current instructions passed together in the offset-33 repeat.

At offset 64, seven decisions passed and one three-slide plan was rejected after its bounded repair also failed schema validation. A targeted rerun of the same case passed in 477 ms with one model request. This was not a 429, and no invalid action was executed.

The decision benchmark now reports completed model decisions separately from provider or request failures. Its `decisionAccuracy` denominator excludes provider-busy, timeout and request-failure rows, while those failures and their latencies remain separately counted. Each HTTP response also records only a fixed allowlist of rate-limit headers, so the next 429 can be classified as a request or token limit without storing request content or credentials. This prevents a Groq quota response from being reported as an incorrect tool choice. The case corpus also now specifies the British Library for the library-hours topic instead of using an ambiguous generic library.

The native fixture verifier now waits for a complete parseable record after UI Automation invokes a save control. A WPF check had exposed a race where the UIA call returned before the fixture finished appending its result; the saved values were correct on disk after the write completed. A new test covers partial result lines. With the wait in place, a WPF fixture passed 20/20 (3,358 ms median / 6,031 ms p95; first action 2,531 / 3,521 ms) and strict WinForms passed 20/20 (2,972 / 5,894 ms; first action 2,352 / 3,541 ms). Both ran on the same Windows 11 PC and exercised only disposable fixtures.

The WPF ordinary UIA path activated the target during all 20 cases (one activation per case from a zero-activation baseline). WPF strict background mode stopped before the first action because its controls had no safe background window handle; the fixture recorded zero activations. This confirms the strict path fails closed on this WPF fixture. No claim is made that Scold can control arbitrary WPF controls in the background.

After adding phase timings, a current strict WinForms 20-case profile passed 20/20 without target activation. Its median / p95 end-to-end time was 1,369 / 2,330 ms. Control discovery took 535 / 1,296 ms and action dispatch took 471 / 584 ms. This separates most of the first-action delay from the native input itself. The larger 240-case run had higher p95 latency under foreground-window churn; five cases paused safely and resumed with a fresh fixture. Its aggregate is 2,268 / 8,486 ms end-to-end and 1,094 / 4,175 ms to first action. The two samples show environment variability and should not be combined into a single speed claim.

After the Windows workflow recorder change, the current native helper passed all 240 unique strict WinForms cases across seven sliced sessions on this PC (Windows build 10.0.26300, Intel i5-10210U). Three runs paused on an external foreground change; each uncertain case passed in a fresh-fixture retry. Across the 240 unique successful cases, elapsed time was 2,009 ms median / 5,785 ms p95; time to first action was 911 / 3,554 ms. Control discovery was 476 ms median and action dispatch was 435 ms median. The fixture remained inactive in every case. This result covers one disposable WinForms app on one machine, excludes model inference and startup, and does not establish arbitrary app or cross-PC success.

### Same-slice live routing recheck

After the replacement Groq key was saved, the first eight-case offset-0 sample scored 6/8 correct (236 ms median / 518 ms p95, seven requests). It exposed two routing mistakes: a clear introductory document request and a header-only spreadsheet request were sent to chat. Scold now produces a neutral short introduction or exactly the requested column headers in a direct artifact step. It also creates a clearly labelled starter presentation when the prompt gives only a title and slide count, and routes “find the tab … and select it” to desktop when a target app is selected.

Repeating the identical eight-case sample after those changes passed 8/8 with no provider failures, 0 retries, and three Groq requests. Measured planning latency was 1 ms median / 334 ms p95. Five cases used deterministic local routes; therefore this small result is mainly evidence that the planner avoided unnecessary model calls for those clear forms. It does not measure file creation, Windows execution, outcome verification, or full-task completion. The broader 240-case live sweep remains incomplete.

## Desktop decision simulator

Run `npm run benchmark:interactions -- --runs=30` to exercise the production desktop decision parser, action validation, sensitive-action review and task state machine against six simulated scenarios. The scenarios cover scrolling, finding, searching, answering, selecting text and reviewing a send action. The command writes raw per-run results to `work/interaction-benchmark-*.json` and exits unsuccessfully if a fixture outcome fails.

The report records local time from the start of each fixture to simulated feedback, target, action, answer and completion, with p50 and p95. Model calls and frames are simulated. Use `--model-ms=300` to add a fixed delay to the scripted model. The harness sends no input, renders no UI, uses no API and measures no actual speech, screenshot capture or application response time. These timings cannot establish real-world task speed.

[Freefall’s published benchmarks](https://github.com/walidboulanouar/freefall/blob/main/BENCHMARKS.md) use different timing boundaries, scenarios and hardware. Compare products only after matching the task, model delay, device, safety policy and measurement boundaries. The Windows and Office benchmarks provide separate live fixture checks.
