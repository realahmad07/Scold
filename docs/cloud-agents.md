# Cloud tasks and mobile control

The optional cloud runner runs in Google Apps Script. It can work with Gmail, Google Calendar, Drive and Docs while the Windows PC is off. It has its own task store and model configuration. The existing Windows chat, companion and desktop controls remain unchanged.

Google Sheets supplies the mobile control surface. The script creates a spreadsheet with Requests, Tasks and Runs tabs. Open it in the Google Sheets mobile app to submit work, steer it, review actions, pause, resume or cancel. The script uses the spreadsheet as a durable queue and records results there.

## Set up

1. Open [Google Apps Script](https://script.google.com/) and create a project.
2. Add every `.gs` file from [cloud/apps-script](../cloud/apps-script) with the same names and contents. Use the included appsscript.json manifest if you manage the project manifest. The files are also bundled under cloud/apps-script in the Windows application's resources folder.
3. In the project's script properties, set MODEL_API_KEY. Optionally set MODEL_BASE to an OpenAI-compatible API base such as https://api.openai.com/v1 and MODEL_NAME to a model available to that provider. The default model is gpt-4.1-mini.
4. Run setupScoldCloud in the script editor. Follow Google's authorization prompts for the services used by the script. The execution log contains the new spreadsheet link.
5. Open that spreadsheet on your phone. The setup function creates an edit trigger for incoming commands and a one-minute clock trigger for scheduled work. Run setupScoldCloud again if a trigger needs to be restored or updated.

This cloud project is deployed separately from the Windows app. The desktop provider settings and API key are not copied to Google. Google Workspace policies and service quotas can affect availability. The script is not active until you complete setup.

## Send a mobile command

Append a new row to Requests. Fill the other cells first and enter Action last. The Processing cell reports the outcome. Do not edit a processed row to issue another command. Add a new row.

| Column | Meaning |
| --- | --- |
| Task ID | Leave blank for start. Copy the ID from Tasks for other actions. |
| Action | start, status, steer, pause, resume, cancel, share, approve, reject, retry or skip. |
| Message | The goal for start, new instructions for steer, or the exact Action ID for share, approve, reject, retry and skip. |
| Repeat | For start, use once, daily, weekly, or every 15m, every 2h, every 3d or every 1w. Leave blank for once. |
| Start UTC | Optional ISO date-time with a timezone, such as 2027-01-02T09:00:00Z. Leave blank to start now. |
| Read policy | For start, review asks before sharing each connector result with the model. task allows connector results to be shared automatically for this task and its repetitions. The default is review. |
| Processing | Written by Scold. |

For example, start a daily task with Message set to “Summarize unread messages from the last day and list the meetings on my calendar today.” Use daily in Repeat. Choose review if you want to approve each result before it is sent to the model, or task if you authorize that sharing on every run. Review the result in Tasks or Runs.

When Tasks shows an Action ID, copy it into Message in a new Requests row. Use share to send a preview to the configured model, approve to perform a proposed write, or reject to decline. Every write needs approval on every run. A pending action is discarded when you steer the task.

Pause and resume preserve the current task. Cancel stops future repetitions. An action already submitted to Google cannot be undone by canceling. If an action was interrupted, the task enters needs_review. Inspect the real Gmail, Calendar or Docs result before choosing retry or skip with that Action ID. Retry may repeat the action.

Commands are picked up after an edit or on the next one-minute clock tick. Google may delay triggers, so this is not a real-time guarantee. A model call already in progress can delay steering or cancellation until the next checkpoint. There is no push notification service.

Repeat rules include `once`, `daily`, `weekly`, interval forms such as `every 15m` and `every 2h`, and daily local-time rules such as `daily@09:00[America/New_York]`. Daily local-time rules accept IANA timezones. Missed interval occurrences are skipped; this runner does not replay every missed run.

To watch for Gmail or Drive changes, add a row to **Watches**. Set Type to `gmail` and Query to a Gmail search, or Type to `drive` and Query to part of a file name. Enter a Task goal and set Enabled to `yes`. The first check saves a baseline; later new or modified matches create ordinary review-policy tasks. The watcher polls on the one-minute trigger, so it is not an immediate notification service.

## Connectors

| Tool | Behavior |
| --- | --- |
| computer.run | Queue a bounded read-only browser workflow for an optional independently hosted Chromium worker. |
| gmail.search, gmail.read | Search Gmail threads and read a message by ID. |
| gmail.draft, gmail.send | Create an unsent draft or submit an email after approval. |
| calendar.list, calendar.events | List calendars and search a date range of up to 90 days. |
| calendar.create, calendar.update, calendar.delete | Create, edit or delete an event after approval. Updates and deletion exclude recurring events. |
| drive.list, docs.read, docs.create | List a bounded set of accessible files, read a Google document, or create one after approval. |

Calendar timestamps require an explicit timezone. Google Calendar events use the default calendar unless a calendar ID is supplied. Invite sending is off by default and can be included in the approved event request. Gmail and Calendar use the Google account that runs the script and the calendars available to it.

The connector catalog lives in Connectors.gs. New tools declare whether they read or write, and the coordinator uses that catalog when planning. A new write is always staged for approval by the runner.

## Parallel agents

The coordinator can delegate two to four independent subtasks. Each worker has its own goal, notes and up to six model rounds. Workers can request read-only connectors, and model requests for ready workers are submitted together. Each read follows the task's sharing policy. Workers cannot write to Google services. The coordinator receives the findings and can request an approved write or prepare the final result.

## Runtime and privacy

- The cloud runner operates on Google's hosted Apps Script runtime. It can continue while Windows is off, within Google and model-provider quotas. Its installable triggers run with the authorization of the account that created them, and Apps Script may delay trigger execution. Worker requests use Google's [UrlFetch service](https://developers.google.com/apps-script/reference/url-fetch/url-fetch-app) to submit model requests together; [installable triggers](https://developers.google.com/apps-script/guides/triggers/installable) handle edits and recurring work.
- It does not provide a cloud desktop, browser VM, or access to local Windows apps and files while the PC is off. Desktop tasks and cloud tasks have separate histories.
- Task prompts and approved connector content go to the configured model provider. With the task read policy, read results are shared automatically. The spreadsheet contains goals, previews and results. Anyone who can edit it can issue commands on the script owner's behalf.
- Each occurrence has up to 24 coordinator rounds. Failed planning is retried up to three times. Recurring tasks pause after failure. Missed intervals are skipped and the next due time stays on the original UTC interval.
- Apps Script has execution and service quotas. A tick advances at most 12 steps and stops starting new steps after three minutes. Remaining work continues on a later trigger. Final results and run history are stored in the spreadsheet.

## Optional cloud computer worker

`computer.run` uses a separate Apps Script queue and a Node worker. The Apps Script runner can continue waiting for the result while the Windows PC is off. The worker supports bounded public web navigation, search, page reading, ordinary link clicks and workspace history. It cannot access the user's everyday browser profile, private Windows apps, local files, or desktop.

1. Finish the Apps Script setup above. Deploy the script as a web app with access allowed to the worker. The endpoint requires a shared token in every request.
2. Create a long random token and save it in Apps Script project properties as `SCOLD_COMPUTER_TOKEN`. Save the same value as the worker environment variable `SCOLD_CLOUD_TOKEN`.
3. Configure `SCOLD_CLOUD_ENDPOINT` to the deployed `/exec` URL and `SCOLD_CHROMIUM_PATH` to a Chromium executable on the worker host.
4. On a machine with Node.js 22 or newer, install the Scold project's locked dependencies and run `node cloud/computer-worker.js` as a supervised long-running process.

The optional `SCOLD_WORKSPACE_DIR` environment variable selects the worker's persistent workspace directory. The default is `.scold-cloud/workspaces` under the worker account's home directory. A named workspace retains its managed browser profile, the last 50 results and up to 100 notes. Use the same workspace name in `computer.run` to continue it. The `history` step reads saved results and notes. The `note` step saves text to that workspace.

The worker polls every ten seconds, handles one job at a time, and returns a bounded text result. Jobs fail if they are not claimed within 30 minutes or finish within 10 minutes. The Apps Script endpoint must use HTTPS, and the token must remain private. The user or operator supplies the host, Chromium installation, service supervision and network access. No cloud computer is hosted by this repository.

## Windows service connectors

The desktop connector panel supports Outlook, OneDrive and Teams through Microsoft Graph, plus Slack, Notion and Dropbox. The user supplies an access token with the required account permissions. Tokens are stored with Windows secure storage and are sent only to their service endpoint. The connector panel does not run OAuth sign-in or token refresh; replace expired tokens manually. Microsoft Graph and each service may require an organization administrator to approve scopes.
- The included model adapter uses the OpenAI-compatible chat completions format. Local-only model endpoints cannot be reached from Google's runtime.
