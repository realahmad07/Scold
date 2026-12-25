# Meeting assistant

## Requested behavior

The selected behavior is to monitor connected calendars for upcoming Teams, Zoom, and Google Meet events, join independently where the platform supports it, identify itself as Scold (an AI assistant), follow the user's meeting rules, answer routine questions, and take messages. A supported meeting link must never be presented as attended until the platform adapter confirms the join.

## Current implementation status

`meeting-candidates.js` is the first tested layer. It identifies future calendar events that contain HTTPS links on supported meeting domains, normalizes the provider and time range, filters cancelled and past events, and computes a join window. It keeps meeting URLs in memory; Zoom join URLs can include access tokens and must not be written to logs or persistent history.

This layer does **not** monitor a calendar in the background, open a call, join a meeting, listen to meeting audio, or speak into a meeting. The existing Windows speech helper is for dictation from the local microphone. Browser speech synthesis reads Scold's replies on the PC but does not send them to a remote meeting microphone. The existing Teams connector reads and writes channel messages; it is not a Teams calling adapter. The current desktop key and mouse controller cannot substitute for an authenticated, full-duplex meeting media connection.

## Platform integration requirements

| Platform | Supported path found in official docs | Setup and limitation |
| --- | --- | --- |
| Teams | Microsoft Graph calling and online-meeting bot with real-time media | Requires a Teams bot identity, app permissions and tenant admin consent. Application-hosted media uses the Microsoft C#/.NET media library and production hosting on Windows Server in Azure. It needs a separately deployed service. [Bot overview](https://learn.microsoft.com/en-us/microsoftteams/platform/bots/calls-and-meetings/calls-meetings-bots-overview), [application-hosted media requirements](https://learn.microsoft.com/en-us/microsoftteams/platform/bots/calls-and-meetings/requirements-considerations-application-hosted-media-bots) |
| Zoom | Zoom OAuth and Meeting SDK On Behalf Of (OBF) for disclosed AI companions; RTMS for live media access | Zoom's OBF bot can send and receive media, but its associated owner must already be in the meeting and must leave when the owner leaves. Apps accessing meetings outside their developer account require Zoom app review. RTMS requires its own app scopes and developer credits; it supplies media to an app but does not remove the identity and join-policy requirements. [OBF agent join](https://developers.zoom.us/docs/meeting-sdk/auth/obf/), [RTMS setup](https://developers.zoom.us/docs/rtms/meetings/getting-started/) |
| Google Meet | Meet REST API for spaces, participants, events and post-meeting artifacts | The REST API provides meeting metadata and artifacts, not a general live audio send/receive bot. Google says the Meet Media API will be shut down on January 15, 2027. A browser-based join would need a signed-in account and a separately verified live audio path. [Meet REST API](https://developers.google.com/workspace/meet/api/guides/overview), [release notes](https://developers.google.com/workspace/meet/release-notes) |

The existing connected-calendar reader covers Google Calendar. The Outlook connector currently reads mail and does not list Outlook Calendar events. Supporting every connected calendar requires a calendar-specific Graph read scope and a separate Outlook Calendar event reader.

## Architecture for the full feature

1. **Calendar collector:** read a bounded upcoming time window from each configured calendar, retain only event ID, title, time, provider and join URL in memory, and refresh with cancellation.
2. **Join policy:** match all three platform link types per the selected preference, skip cancelled or expired events, guard duplicate joins, and join only inside a short lead-time window. Events with no supported adapter should show a clear unsupported status.
3. **Platform adapters:** each adapter owns OAuth/token scope, participant identity, joining, leaving, media ingress/egress, connection state and platform errors. No provider-specific login token should be copied into a meeting task or benchmark log.
4. **Conversation loop:** use streaming speech recognition, speaker/turn detection, a low-latency task model, and speech output routed through the adapter's meeting audio channel. Announce “Scold, an AI assistant” at entry. Follow editable per-user rules and answer only from allowed connected context.
5. **Guardrails and verification:** honor mute, leave and stop controls immediately; avoid claiming a join or answer was delivered until the platform reports it; hand off questions or commitments outside the configured rules; never impersonate the user.
6. **Meeting record:** keep a short-lived transcript and action list only under an explicit retention setting, with controls to review, export and delete it. Do not retain raw audio by default.

## Validation before public use

- Use provider test tenants and synthetic events first. A real test call must display a clear AI participant name and spoken disclosure.
- Measure join success, time to first audible response, transcription accuracy, interruption time, recovery after disconnect, and ungrounded answers separately for each platform.
- Test waiting rooms, host admission, muted participants, duplicate event refreshes, late joins, timezone changes, recurring events, network loss and meeting-end detection.
- Keep provider-specific credentials in local encrypted storage or the provider's server-side secret vault. Never request API secrets in chat.
- Do not enable unattended joining until the platform app is approved, the user can set per-meeting rules, and each adapter has a verified live-media path.

## Remaining external setup

The code can be built and mocked locally, but live attendance needs platform developer credentials and service authorization. Teams requires Azure and tenant setup; Zoom requires an OAuth application and possibly Marketplace review; Google Meet currently has no supported real-time media API for this design. These are separate from Scold's Groq key. A saved Groq key can plan and answer text, but it cannot join a call or make the meeting app transmit audio.
