# Meeting assistant

Scold can attend a Google Meet, Microsoft Teams or Zoom meeting for you. It joins as your AI assistant, writes down what is said, answers questions, and tells you afterwards what needs your decision.

> **How far this is tested.** The whole path (joining, hearing, answering, leaving) is checked in a real browser against a pretend meeting page with a true two-way call, on Linux and in the Windows checks. It has not been tested inside a live Google Meet, Teams or Zoom call. Those services change their pages without notice, so try it in a test meeting before you rely on it.
>
> **Is everything ready?** in the Meeting window checks the browser, speech and voice. It also shows, for each service, what has really worked in a call on your PC: joined, heard people, answered, wrote the notes. A service without an entry is unproven there.

## Send Scold to a meeting

1. Choose **Meeting** in the rail, or say "join this meeting for me" and give the link. For a meeting in your calendar, choose **Send Scold** in the calendar monitor.
2. Enter your name and what Scold may tell people, for example "the report comes on Thursday". Scold answers only from this and from what was said in the meeting.
3. Choose when **Scold answers**: any question, which suits one-to-one calls, or only when it hears "Scold" or your name, which suits groups. Without a name it lets the speaker finish first, and stays quiet when the question was for somebody else.
4. Tick the notice about how the meeting is processed, then press **Join for me**.
5. Follow the conversation in the same window. The line under **In the meeting** shows whether Scold hears the call, and why it cannot write it down if something is wrong. **Only listen** stops it answering, **Say it** speaks a message from you, and **Leave meeting** ends it. Closing Scold also leaves.
6. When a question needs you, it appears under **Waiting for your answer**, and Windows shows a notice if you are in another app. Type your answer there and Scold says it as yours.
7. **Catch me up** sums up the meeting so far.

When you ask by chat or voice, Scold joins at once only if you agreed to the notice before and there is nothing under **What Scold may tell people**. Otherwise it opens the window so that you can check the text first.

If only signed-in people can join, open **Sign in and other names** and sign in to Google, Microsoft or Zoom once. You type your password yourself on that company's own page. Scold does not see it. The sign-in stays in a browser profile used only for meetings, on this PC.

If the connection drops, Scold joins again, up to twice, and introduces itself again.

When the meeting ends, the notes appear in the window, with **Copy notes**, and stay under **Meeting notes** with a summary, decisions, tasks and the questions waiting for you. If the notes cannot be written, or Scold closes during the call, open **Meeting** and press **Write the notes**.

## Commands during a meeting

Say or type these to Scold while it is in a meeting for you. They run at once, without opening the window.

| Say | What happens |
| --- | --- |
| "Catch me up" or "What did I miss" | Scold sums up the meeting so far |
| "Any questions for me" | It reads the questions waiting for you |
| "My answer is …" | It passes your answer on, if one question is waiting |
| "Tell them …" | It speaks your message in the meeting, as a message from you |
| "Note that …" | It adds a private note to the meeting notes. Nobody in the call hears it |
| "Only listen" / "You can answer again" | It stops or starts answering |
| "Leave the meeting" | It leaves and writes the notes |

Anyone in the call can say "Scold, write down that …". Scold confirms with "Noted".

If you are at the same PC as the call, mute yourself there first, so that the others do not hear you talking to Scold.

## What it will not do

- **Pretend to be you.** Its name in the call is "Scold, AI assistant for" and your name, and it introduces itself aloud on joining. If it cannot do that, it leaves.
- **Agree to anything for you.** Prices, dates, contracts and promises are refused and passed on. This is checked by code after the model answers, not only requested in the prompt. The check looks for English wording, so in other languages it rests on the model's instructions.
- **Speak for you without a label.** Text you type is spoken as "A message from" and your name.
- **Use your real microphone or camera.** The meeting page gets a computer-made voice and a still picture.
- **Stay when people object.** Anyone can say "Scold, please leave" or "Scold, stop recording" and it goes. "Scold, be quiet" makes it only listen; questions for you still reach you. These work in English.
- **Get around a host.** If the host refuses it or a passcode is missing, it stops and tells you. It does not solve robot checks.
- **Take phone, WhatsApp, Discord or Slack calls.**

Recording or transcribing people needs their agreement in many places, and some organisations do not allow assistants in meetings. Check before you send it.

## What is sent where

The sound of the meeting goes to your speech service (Gemini or Groq). The recent conversation and your notes for Scold go to your main model. The Windows voice speaks on this PC; Gemini speaks for languages the Windows voice cannot read. The window names these services before you agree. The sound is not saved. The transcript is kept in memory during the meeting, and only the notes are saved.

## Speed

In a live run with Gemini and a pretend meeting, the reply began 4.0 and 4.5 seconds after the question ended. Most of that is waiting for the end of the sentence, transcription and the model. When the AI service is slow it can take 10 seconds or more. If no answer comes, Scold says so and passes the question on.

## Files

| File | Role |
| --- | --- |
| `meeting-service.js` | Connects the parts to the app, speech and notes |
| `meeting-assistant.js` | The session: listens, decides when to answer, stops when interrupted, leaves |
| `meeting-brain.js` | Whether it was addressed, what to say, and the check against promises |
| `meeting-join.js` | Which button to press on each service's page |
| `meeting-page.js` | Runs in the meeting page: hears the call, and stands in for the microphone and camera |
| `meeting-window.js` | The separate browser profile and sign-in |

`npm test` covers these with stand-ins. `node scripts/check-meeting.js` runs the call in a real browser.

## Meeting notes and follow-ups

Open **Agent memory and tasks → Meeting notes and follow-ups**. Enter a title and paste a transcript, or retrieve an available Google Meet or Teams transcript using its meeting and transcript IDs. Connect the corresponding account first. For Google Meet, use the conference record ID and transcript ID without the resource prefixes. For Teams, use the IDs returned by the meeting and transcript lookup.

Review the transcript and confirm the displayed model destination before selecting **Draft notes**. Scold sends the transcript only to that provider, with fallback disabled for this request. Drafts contain an editable summary, decisions, action items with owners and due dates, and a follow-up message. Review and save locally, or enter notes manually without using a model. Follow-up drafts are never sent by this feature.

Search, edit or delete saved notes in the same panel. Up to 100 notes are kept in the local agent state file, which is not encrypted by this feature. The transcript is not saved with the notes. Transcript retrieval can return partial results, especially for long meetings. Google Meet retrieval uses the first page and reports when more entries are available. Paste a relevant section when needed. The draft limit is 24,000 characters.

Scold can look up a Google Meet space by its meeting code, report whether it has an active conference, and list participant metadata for an active conference. It can also retrieve conference records and generated transcript entries. The connected account must have access to the meeting. Connect a Google Meet access token with the `meetings.space.readonly` scope, then ask Scold to check a Meet code, show who is currently listed in an active conference, or summarize an available transcript. Participant and transcript results are bounded before entering the conversation. Transcript text is previewed before it is sent to the configured model. Space responses omit phone dial-in PINs and SIP access details. Meet REST metadata does not provide live audio; Scold does not yet join the call, listen to its audio, or speak into it. See Google's [space lookup](https://developers.google.com/workspace/meet/api/reference/rest/v2/spaces/get), [participant list and active filter](https://developers.google.com/workspace/meet/api/reference/rest/v2/conferenceRecords.participants/list), and [authorization scopes](https://developers.google.com/workspace/meet/api/guides/authenticate-authorize).

For Teams, Scold can resolve an HTTPS `teams.microsoft.com` meeting link, list its available transcript artifacts, and fetch a selected transcript as capped VTT text. Connect a Microsoft Graph delegated access token with `OnlineMeetings.Read` and `OnlineMeetingTranscript.Read.All`. The signed-in account must have access to the meeting, tenant policy must permit transcripts, and a transcript is generally available after the meeting. Ask Scold to review the link or meeting and summarize its transcript. The returned transcript is shown for review before model sharing. This path is read-only and does not join the call, receive live audio, or speak. See Microsoft's [online meeting lookup](https://learn.microsoft.com/en-us/graph/api/onlinemeeting-get) and [transcript list](https://learn.microsoft.com/en-us/graph/api/onlinemeeting-list-transcripts) documentation.

## Calendar monitor

Open **Agent memory and tasks → Meeting calendar monitor** and select **Choose calendars** to limit monitoring to specific Google Calendar or Outlook calendars. Until you save a selection, all calendars available to each connected account are included. The selected IDs are stored in the local agent settings; Scold does not save calendar event descriptions or join URLs there. Start monitoring to check the selected calendars once per minute for meetings in the next 23 hours, including meetings already in progress. It expands recurring events, follows bounded pages and reports connection failures. Calendar discovery refreshes every ten minutes. If a saved selection cannot be verified, Scold skips that provider rather than falling back to a different calendar. Select **Stop monitoring** to cancel a refresh and clear the displayed results. Monitoring starts again only when selected.

`meeting-candidates.js` identifies supported meeting links and filters cancelled, expired and all-day events. `meeting-calendar.js` reads the calendar windows and `meeting-monitor.js` manages refresh and status. The interface receives titles, providers and times. Join URLs stay in the temporary processing path and are omitted from monitor results. Zoom links can contain access codes.

The Outlook token needs calendar read permission such as `Calendars.Read`. Microsoft documents the [calendarView endpoint and permissions](https://learn.microsoft.com/en-us/graph/api/user-list-calendarview). The Google token needs calendar event and calendar list read access. Discovery is limited to 30 calendars per provider. Hidden calendars are excluded.

During the 60-second pre-start window and while the meeting is in progress, select **Open meeting** to launch its validated Teams, Zoom or Meet URL in the registered desktop app or browser. Scold releases the URL only after that explicit click; access codes are not included in calendar results or displayed in the UI. This opens the meeting for the user to join. To have Scold attend instead, select **Send Scold**.

## Official platform routes

Scold joins through the meeting's web page, as a guest or with your sign-in. The services also offer routes for companies, which Scold does not use:

| Platform | Supported path | Setup and limitation |
| --- | --- | --- |
| Teams | Microsoft Graph calendar and transcript artifacts | Scold can read an accessible meeting's transcript after it has been generated with the delegated permissions described above. Live calling and media still require a separate Teams bot identity, app permissions and tenant consent. Application-hosted media uses Microsoft C#/.NET media libraries and production Windows Server hosting in Azure. [Bot overview](https://learn.microsoft.com/en-us/microsoftteams/platform/bots/calls-and-meetings/calls-meetings-bots-overview), [media requirements](https://learn.microsoft.com/en-us/microsoftteams/platform/bots/calls-and-meetings/requirements-considerations-application-hosted-media-bots) |
| Zoom | Zoom OAuth and Meeting SDK On Behalf Of (OBF), RTMS for live media access | The OBF owner must already be present and the bot must leave when the owner leaves. External use can require app review. RTMS needs its own scopes and developer credits. [OBF agent join](https://developers.zoom.us/docs/meeting-sdk/auth/obf/), [RTMS setup](https://developers.zoom.us/docs/rtms/meetings/getting-started/) |
| Google Meet | Meet REST API for spaces, participants and artifacts | The REST API supports conference records and transcript entries when the account is a participant or organizer and transcript artifacts exist. It does not provide a general live audio bot. Google says the Meet Media API will shut down on January 15, 2027. A browser join would need an account and a verified live audio path. [Meet REST API](https://developers.google.com/workspace/meet/api/guides/overview), [transcript artifacts](https://developers.google.com/workspace/meet/api/guides/artifacts), [release notes](https://developers.google.com/workspace/meet/release-notes) |

## Still open

- Tests in live meetings on all three services, with waiting rooms, recurring events and network loss.
- Names of the people speaking. The transcript currently says "Participant".
- Faster replies, by transcribing while someone is still talking.
