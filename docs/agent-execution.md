# Agent decisions and verification

## How a task runs

1. The planner interprets the entire request and conversation. It prefers a connected service or local tool that directly supports the operation, then the managed browser, then Windows control when visible state is needed or explicitly requested.
2. For desktop work, Scold captures the selected window or display and collects available Windows accessibility labels and bounds. Approximate label matches are hints for the model. They do not select or execute controls by themselves.
3. A fast decision request chooses the next grounded action. Complex requests, failed actions and redirects use the more deliberate decision setting. Scold checks action arguments before passing them to Windows.
4. Window tasks use accessibility patterns for invoking, selecting, expanding, toggling and editing controls where supported. Applications without suitable patterns may require native input and may come to the foreground. Full-display control uses native input.
5. After meaningful changes Scold captures a fresh observation. A separate verification request checks the original goal and current visible evidence before accepting a desktop completion claim. Tool workflows also check recorded results before accepting a planner's final reply. Directly verified playback and simple completed artifacts can finish without another model request.
6. If evidence is incomplete, Scold replans or pauses with a checkpoint. A temporary read failure can retry once. Repeated failures stop the same action, and uncertain writes require inspection before another attempt. Workspace writes read the saved bytes back to verify the result.

Direct completion shortcuts are limited to requests that match the observed action. Creating one artifact or starting playback cannot establish completion of a compound request. Those requests continue through the independent outcome check.

## Spreadsheet artifacts

New Excel exports support numeric cells and typed formulas with same-sheet references, arithmetic, SUM, AVERAGE, MIN, MAX and COUNT. Enter a formula beginning with `=` in the artifact editor. The exporter calculates a bounded subset locally, rejects circular references and unsupported expressions, and reopens the generated workbook to check formula text and cached results. Existing text cells remain text. These checks do not implement the full Excel calculation engine.

## Coordinating independent work

The planner can start up to three independent workers at once. A worker can analyze supplied context, read an authorized connector, or use an isolated browser session for search and reading. A task can name dependencies by ID. Scold starts it after those dependencies succeed and supplies their results to analysis workers. Failed dependencies prevent the dependent task from running.

Connector and browser results require a sharing review before they become available to analysis. Reviews appear one at a time so each can be approved or declined. Stop releases the coordinator immediately and cancels pending model requests. A connector read already sent to a service may still finish locally. Workers cannot write to connected accounts or control the desktop. The main task runner handles changes and approvals.

Connector changes require a separate confirmation in the Windows app in either task mode. The app displays the destination and content before sending the request. Cancelling while the confirmation is open prevents sending. If a request was already sent, inspect the service before retrying.

## Observation and consent

During a desktop model request, Scold samples small local images of the selected target to detect substantial changes. Two changed samples cancel stale analysis. This is local change detection, and does not stream video to the model. Small changes, animations, inaccessible windows and background rendering can limit detection.

The default is to review each preview before it is shared. The optional **Share fresh previews of this same target for this task** checkbox permits subsequent previews for that task after the user selects Share. **Require review for each preview** revokes the permission. Manual takeover and provider failures also reset it. A full-display preview can contain other visible applications. Select an app window when that broader view is unnecessary.

## Interruption and voice

Stop and redirect cancel pending model requests and signal the Windows input helper. Pointer motion and text input check for cancellation between chunks. An input already delivered to Windows can have partially completed, so resuming requires a fresh observation. Some application accessibility calls cannot be interrupted mid-call.

Continuous conversation uses Windows speech recognition and a local speech voice concurrently when available. Stable partial speech can interrupt spoken output, while final transcripts determine task directions. Speaker echo filtering is approximate. This is not a streaming audio model, and microphone quality and installed Windows speech components affect behavior.

An explicit stop command remains available during an active task even if the current spoken reply contains the same words. A repeated partial or a final stop transcript stops the task. Because echo detection cannot reliably distinguish speakers, a matching spoken stop can also stop a task.

If the recognizer stops unexpectedly, continuous conversation reconnects to the default microphone up to three times with increasing delays. The status shows each attempt. Unfinished speech is discarded during recovery, and the same conversation stays open. Stop cancels pending retries. A missing speech language stops immediately and requires installing a matching Windows recognizer.

## Verification and model settings

The verifier receives the user goal and observations in a separate request without the planner's completion claim. It requires specific evidence for each reported criterion and rejects uncertainty or explicit contradictions. It can still make mistakes, and the default verifier may use the same underlying model as the planner. Configure a distinct vision model in Settings to separate the desktop verifier's model where supported. Tool verification uses the configured main model in a separate request. A distinct request alone does not guarantee statistical independence.

## Research and limits

The following public documentation informed the design. It describes observable capabilities and examples, and does not establish competitors' private implementations.

- [OpenAI Skydive](https://openai.com/index/meet-skydive/) describes live visual and audio interaction and user steering.
- [Claude Cowork computer use](https://support.claude.com/en/articles/14128542-let-claude-use-your-computer-in-cowork) describes using connectors and browser tools before computer interaction.
- [Meta voice computer-use example](https://dev.meta.ai/docs/cookbook/voice-computer-use-macos) illustrates accessibility-first targeting with screenshot fallback and separate voice and action handling.
- [Gemini computer use](https://ai.google.dev/gemini-api/docs/generate-content/computer-use) describes an iterative observation and action loop.

Scold uses discrete model requests and Windows automation. It does not reproduce Skydive's proprietary real-time model or guarantee equivalent latency. Measure capture, analysis and action time using the task timing panel. Compare task success and latency on the same tasks and provider before drawing conclusions about speed.

## Windows integration check

The disposable-window Groq smoke test passed on this machine. It took 96.7 seconds end to end, including two intentional 35-second waits in the test harness. The remaining time includes startup, planning, capture, provider requests and execution. This single run is not a before-and-after speed benchmark. Run the opt-in check with `npx electron scripts/smoke-live-windows.js --live --desktop-only` from the project folder.

The live interface test for synthetic voice stop and redirect also passed. It injects transcripts and does not test microphone recognition or speaker echo on this machine. Run it with `--live --voice-only`.
