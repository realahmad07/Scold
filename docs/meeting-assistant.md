# Meeting assistant

Scold is intended to attend eligible calendar meetings as a disclosed AI assistant, follow the user's rules, answer routine questions and take messages. A meeting is attended only after a platform adapter confirms the join.

Scold can retrieve Google Meet conference records and transcript entries when the connected account is a participant or organizer and the meeting has generated a transcript. Connect a separate Google Meet access token with the meetings.space.readonly scope, then ask Scold to find recent Meet conferences or summarize a named conference transcript. Scold fetches up to 40 entries per page and caps transcript text before it enters the conversation. Transcript text is previewed for review before it is sent to the configured model. Scold does not yet join the call or speak into its audio.

For Teams, Scold can resolve an HTTPS `teams.microsoft.com` meeting link, list its available transcript artifacts, and fetch a selected transcript as capped VTT text. Connect a Microsoft Graph delegated access token with `OnlineMeetings.Read` and `OnlineMeetingTranscript.Read.All`. The signed-in account must have access to the meeting, tenant policy must permit transcripts, and a transcript is generally available after the meeting. Ask Scold to review the link or meeting and summarize its transcript. The returned transcript is shown for review before model sharing. This path is read-only and does not join the call, receive live audio, or speak. See Microsoft's [online meeting lookup](https://learn.microsoft.com/en-us/graph/api/onlinemeeting-get) and [transcript list](https://learn.microsoft.com/en-us/graph/api/onlinemeeting-list-transcripts) documentation.

## Calendar monitor

Open **Agent memory and tasks → Meeting calendar monitor** and select **Start monitoring**. While Scold is open, it checks accessible Google Calendar and Outlook calendars once per minute for meetings in the next 23 hours, including meetings already in progress. It expands recurring events, follows bounded pages and reports connection failures. Calendar discovery refreshes every ten minutes and falls back to the default calendar if discovery fails. Select **Stop monitoring** to cancel a refresh and clear the displayed results. Monitoring starts again only when selected.

`meeting-candidates.js` identifies supported meeting links and filters cancelled, expired and all-day events. `meeting-calendar.js` reads the calendar windows and `meeting-monitor.js` manages refresh and status. The interface receives titles, providers and times. Join URLs stay in the temporary processing path and are omitted from monitor results. Zoom links can contain access codes.

The Outlook token needs calendar read permission such as `Calendars.Read`. Microsoft documents the [calendarView endpoint and permissions](https://learn.microsoft.com/en-us/graph/api/user-list-calendarview). The Google token needs calendar event and calendar list read access. Discovery is limited to 30 calendars per provider. Hidden calendars are excluded.

During the 60-second pre-start window and while the meeting is in progress, select **Open meeting** to launch its validated Teams, Zoom or Meet URL in the registered desktop app or browser. Scold releases the URL only after that explicit click; access codes are not included in calendar results or displayed in the UI. This opens the meeting for the user to join. It does not confirm attendance, join as an AI participant, listen to meeting audio or speak into the call. A calling adapter still needs a platform identity and a verified media connection.

## Platform integration requirements

| Platform | Supported path | Setup and limitation |
| --- | --- | --- |
| Teams | Microsoft Graph calendar and transcript artifacts | Scold can read an accessible meeting's transcript after it has been generated with the delegated permissions described above. Live calling and media still require a separate Teams bot identity, app permissions and tenant consent. Application-hosted media uses Microsoft C#/.NET media libraries and production Windows Server hosting in Azure. [Bot overview](https://learn.microsoft.com/en-us/microsoftteams/platform/bots/calls-and-meetings/calls-meetings-bots-overview), [media requirements](https://learn.microsoft.com/en-us/microsoftteams/platform/bots/calls-and-meetings/requirements-considerations-application-hosted-media-bots) |
| Zoom | Zoom OAuth and Meeting SDK On Behalf Of (OBF), RTMS for live media access | The OBF owner must already be present and the bot must leave when the owner leaves. External use can require app review. RTMS needs its own scopes and developer credits. [OBF agent join](https://developers.zoom.us/docs/meeting-sdk/auth/obf/), [RTMS setup](https://developers.zoom.us/docs/rtms/meetings/getting-started/) |
| Google Meet | Meet REST API for spaces, participants and artifacts | The REST API supports conference records and transcript entries when the account is a participant or organizer and transcript artifacts exist. It does not provide a general live audio bot. Google says the Meet Media API will shut down on January 15, 2027. A browser join would need an account and a verified live audio path. [Meet REST API](https://developers.google.com/workspace/meet/api/guides/overview), [transcript artifacts](https://developers.google.com/workspace/meet/api/guides/artifacts), [release notes](https://developers.google.com/workspace/meet/release-notes) |

## Remaining architecture

1. Add a calendar selection interface for users who want to limit monitoring to particular calendars.
2. Implement platform adapters that own joining, leaving, connection state and media ingress and egress. Guard duplicate joins and expose unsupported states.
3. Route streaming speech recognition and speech output through the adapter. Announce Scold as an AI assistant and follow editable meeting rules. Honor mute, leave and stop immediately.
4. Verify joins and delivered responses through platform events. Hand off commitments outside the configured rules. Retain transcripts only under an explicit retention setting.

Use platform test tenants and synthetic events first. Measure join success, time to first audible response, transcription accuracy, interruption time and recovery from disconnects. Test waiting rooms, host admission, duplicate refreshes, recurring events and network loss. Live attendance requires platform setup beyond the Groq key.
