# Workflow learning and agent capabilities

## Record a browser workflow

1. Open **Agent memory and tasks** and select **Record browser workflow**.
2. In the separate managed Chrome window, navigate and demonstrate the workflow. Text-field changes record the field location and label. The entered values are excluded. Password and payment fields are excluded.
3. Select **Finish recording** in Scold. Review the recorded JSON, give the skill a name and save it.
4. Run `/skill Name`. Scold asks for each field parameter. You can also provide a JSON object, for example `/skill Name -- {"field_1":"example"}`.

Replay uses the managed browser, checks the visible target before each click and requests approval for sensitive controls. Ask mode reviews each step. Plan mode makes no changes. A changed page can invalidate a selector. Stop, inspect the page and edit or record the skill again if needed. Browser recordings cover managed Chrome. Windows workflows use local accessibility events in the selected app, with a guided builder fallback. Navigation query strings and fragments are removed from browser recordings.

Skills can be exported and imported from the same panel. Successful replays add an editable workflow memory without storing parameter values. Explicit messages beginning with “Remember”, “I prefer” or “Correction:” also create editable memory records. Review or remove records in the memory panel.

## Skill versions and discovery

Editing a skill creates a new version when its definition changes. Expand **Versions and runs** to inspect retained definitions, restore an earlier version as a new version, or review recent execution status and duration. Scold retains the latest ten definitions per skill and 200 run records across skills. Run records contain the skill ID and version, outcome and elapsed time. They exclude supplied field values.

When a request clearly matches a saved recorded workflow, Scold can offer it as an option. Choose the saved workflow to run its recorded steps, or continue with the original request. Scold does not automatically execute a suggested skill. Ambiguous matches are not offered. Browser action completion is marked **finished unverified** because dispatch alone does not prove the final page outcome. Windows workflows require a newly visible completion indicator to be marked **verified**.

## Typed inputs and instruction skills

For a recorded skill, add an **Input types** JSON object keyed by the recorded parameter names. For example, `{"field_1":{"type":"number","required":false},"field_2":{"type":"choice","choices":["East","West"],"default":"East"}}`. Supported types are `text`, `number`, `boolean`, `date` and `choice`. Dates use `YYYY-MM-DD`. A default is saved with the skill, so avoid secrets in defaults. Required inputs are checked before any action. An empty optional input skips the corresponding field action. Supply values with `/skill Name -- {"field_1":3}` or fill the form when prompted.

Save a skill without recorded steps to reuse its instructions. `/skill Name` sends those instructions through the regular planner and its existing action permissions. Optional JSON after `--` is provided as input data to the planner. This mode can adapt to a new request, but does not guarantee a fixed sequence. Its run history excludes the supplied inputs.

## Record a Windows workflow

Windows workflows use accessibility events from one selected app window. The recorder captures supported button, selection and field-change events while you demonstrate a task. It keeps the control identity and replaces field contents with a parameter such as `field_1`; typed text and keystrokes are not saved. Sensitive controls are skipped. Apps with unavailable or unstable accessibility events can use the guided step builder. Arbitrary pointer movement, drag gestures, and keyboard shortcuts are not recorded.

1. Open **Agent memory and tasks**, expand **Record a Windows workflow**, and select **List windows**.
2. Choose the target app window and select **Record demonstration**. Only UI Automation events from that selected window are observed locally; Scold's own window is excluded.
3. Perform the workflow in the app, then select **Finish recording**. Review the generated JSON. Field changes become named parameters and never retain the typed values. The recorder skips sensitive labels and password controls.
4. If the app exposes too few accessibility events, use **Inspect controls** and add steps manually. You can set a final indicator on a control that should appear only after success.
5. Name the skill and select **Save skill**. Export the skill from the same panel to share or back it up.
6. Run `/skill SkillName`. Scold asks for missing field values, asks you to select the app window, and shows a local preview before execution. The selected window uses strict background controls and stops if a control cannot be operated safely without activating the app.

Recorded steps store control names, roles, optional automation IDs, and parameter names. The Windows helper compares field contents with labels in memory to prevent apps that expose entered text as an accessibility name from recording that content. Replays refresh accessibility data before actions and prefer a unique Automation ID within the recorded control role, so label changes can be tolerated. If that ID is missing, replay falls back to a unique role and name; duplicate IDs or names stop the workflow instead of guessing. A completion indicator verifies success only if it was absent from the initial preview and appears afterward. Controls without stable accessibility identities, custom drawing surfaces, and WPF controls without native child handles may need the guided builder or standard desktop workflow; strict mode fails closed on unsupported controls.

Windows workflow steps can include `"optional": true` in the editable skill JSON. Scold waits for the named control, then skips that step if the control is still absent. Required steps still stop on a missing or ambiguous target. This supports simple branches such as dismissing an occasional banner only when it appears; it does not add unbounded loops or guess what a missing control means.

For a bounded loop, wrap one to ten actions in a `repeat` step and set `count` from 1 to 10. For example, `{"type":"repeat","count":3,"steps":[{"type":"click","name":"Next page","role":"Button","optional":true}]}` checks for the button again on every iteration and stops each missing optional action without clicking a different control. Nested repeats are rejected, and the whole workflow is capped at 40 expanded actions. Each iteration gets a fresh accessibility observation and retains the workflow's normal approval and stop behavior.

If a recorded control or completion indicator is still loading, replay refreshes the selected window up to three times with short delays. It stops on ambiguous controls and never repeats the previous action just to make a control appear.

## Record across Windows apps

Finish the first demonstration, choose another open window and select **Record or append demonstration** again. Repeat for up to four windows. The guided control builder can also append steps from another selected window. Each segment keeps its window identity and uses named parameters for typed fields. Review the combined JSON and set a final indicator on the window where the result appears.

For two windows with the same title, choose **Add a distinct window** before appending the second one. The destination selector can also append a segment to a specific recorded window.

When replaying, select a distinct open window for each recorded window and review the local previews. Scold refreshes the selected window before each step and verifies the final indicator when one was recorded. Open the required windows first. Scold does not automatically launch them or track a newly created dialog as the same window.

Run `npm run smoke:multiwindow-workflow` on Windows after `npm run prestart` to check replay against two disposable WinForms windows. It uses the native helper and independently checks the fixture results. Window selection and preview approval are simulated.

## Other capabilities

- **Task manager** lists local task and desktop checkpoints, including completed and paused work. Desktop checkpoints retain their selected target and progress. Switch to the original Space before resuming.
- **Parallel work** coordinates two to six analysis or read-only browser workers with dependencies and up to three concurrent workers. Browser results require review before model sharing. Failed dependencies prevent dependent work.
- **Proactive suggestions** can be enabled in the task panel. While Scold is open, it checks supported connected activity every 15 minutes. Suggestions contain counts and a proposed task. Starting a task remains a user action.
- **Connectors** include Gmail, Google Calendar and Google Drive alongside Outlook, OneDrive, Teams, Slack, Notion and Dropbox. Google writes create an email draft, a calendar event or a text file. Select a service, save its access token and test the connection in the panel. Tokens must be supplied and renewed by the user. The separate Apps Script deployment can also access Google Workspace services under its owner’s authorization.
- **Live artifacts** include editable spreadsheet cells and document and slide previews. The exports remain Word, Excel and PowerPoint files. These previews do not implement every Office formatting feature.
- **Cursor overlay** shows a temporary target ring and action label on the desktop. Toggle it in the task panel. Windows applications and display scaling can affect positioning.
- **Model routing** uses the main model by default. Optional fast, complex-task and vision models can be configured per provider in Settings. Recovery and complex requests use the configured complex-task model.

## Cloud workspaces

The optional hosted browser worker retains a separate browser profile and up to 50 result records for each named workspace. The cloud planner can pass `workspace` to `computer.run` and use a `history` step to read earlier results. Without a name, the cloud task ID is used. See [Cloud tasks](cloud-agents.md) for deployment and worker setup. The worker must run on an independently hosted machine while the PC is off. It supports bounded browser reads and navigation, and does not provide a general Windows VM.

## Verification

Run `npm test` for the automated suite and `node scripts/smoke-browser.js` for the isolated browser recording and replay check. On Windows, run `npm run prestart` then `npm run smoke:workflow-recording` to exercise real UI Automation field and button events against a disposable off-screen WinForms app. Cloud deployment and live connector accounts require separate setup.
