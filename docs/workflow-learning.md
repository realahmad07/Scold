# Workflow learning and agent capabilities

## Record a browser workflow

1. Open **Agent memory and tasks** and select **Record browser workflow**.
2. In the separate managed Chrome window, navigate and demonstrate the workflow. Text-field changes record the field location and label. The entered values are excluded. Password and payment fields are excluded.
3. Select **Finish recording** in Scold. Review the recorded JSON, give the skill a name and save it.
4. Run `/skill Name`. Scold asks for each field parameter. You can also provide a JSON object, for example `/skill Name -- {"field_1":"example"}`.

Replay uses the managed browser, checks the visible target before each click and requests approval for sensitive controls. Ask mode reviews each step. Plan mode makes no changes. A changed page can invalidate a selector. Stop, inspect the page and edit or record the skill again if needed. Browser recordings cover managed Chrome; Windows workflows use the separate guided accessibility-control builder below. Navigation query strings and fragments are removed from recordings.

Skills can be exported and imported from the same panel. Successful replays add an editable workflow memory without storing parameter values. Explicit messages beginning with “Remember”, “I prefer” or “Correction:” also create editable memory records. Review or remove records in the memory panel.

## Build a Windows workflow

Windows workflows use named accessibility controls in one selected app window. The recorder is a guided step builder: you choose each control and add a click or parameterized field. It does not capture arbitrary mouse gestures, keystrokes, or text values.

1. Open **Agent memory and tasks**, expand **Record a Windows workflow**, and select **List windows**.
2. Choose the app window, select **Inspect controls**, and review the locally listed control names and roles.
3. Demonstrate the next step in the app, then select **Inspect controls** again to refresh the accessibility tree. Choose the control and select **Add click** or **Add field**. For fields, enter a parameter name such as `customer_name`; typed values are never recorded.
4. Repeat for each step. After the final action, inspect the app again and choose **Set final indicator** on a control that should appear only when the workflow succeeds.
5. Review the generated JSON and workflow instructions, name the skill, and select **Save skill**. Export the skill from the same panel to share or back it up.
6. Run `/skill SkillName`. Scold asks for missing field values, asks you to select the app window, and shows a local preview before execution. The selected window uses strict background controls and stops if a control cannot be operated safely without activating the app.

Recorded steps store control names, roles, optional automation IDs, and parameter names. They do not store field contents. Replays refresh accessibility data before actions and prefer a unique Automation ID within the recorded control role, so label changes can be tolerated. If that ID is missing, replay falls back to a unique role and name; duplicate IDs or names stop the workflow instead of guessing. A completion indicator verifies success only if it was absent from the initial preview and appears afterward. Controls without stable accessibility identities, custom drawing surfaces, and WPF controls without native child handles may need the standard desktop workflow instead; strict mode fails closed on unsupported controls.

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

Run `npm test` for the automated suite and `node scripts/smoke-browser.js` for the isolated browser recording and replay check. Windows native helpers are compiled by `npm run prestart`. Cloud deployment and live connector accounts require separate setup.
