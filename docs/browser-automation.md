# Browser automation

Scold can control Chrome or Edge through the Chrome DevTools Protocol (CDP). It does not require a Playwright installation or a browser extension.

## First use

The first browser task starts Chrome by default. The browser runs with a dedicated profile under Scold's application data directory. Sign in to websites manually inside that profile when needed. Your regular Chrome/Edge profile is not opened or read.

To use Edge, ask for Edge explicitly or pass browser: "edge" in a browser plan. The managed profile persists between Scold launches. If its browser process is already running, Scold reconnects through the DevToolsActivePort file.

## Supported actions

- Search Google, Bing or YouTube.
- Navigate to an HTTP or HTTPS address.
- Read the current page title, URL, visible text and links.
- Click visible links and buttons by their accessible text or visible-link index.
- Type ordinary text into a focused or selected text field.
- Press common browser keys such as Ctrl+L, Ctrl+T, Ctrl+W, Ctrl+Tab, Enter and Escape.
- List, open and close tabs.
- Play, pause, mute, unmute, skip or inspect media on supported pages.
- Search YouTube for a named song or video, select a visible non-promoted result using the configured model, and attempt playback. If no result fits, the model can suggest one revised search. A provider failure leaves the result unselected.

Example requests:

- "Open Chrome and search YouTube for Karan Aujla Kya Baat Aa. Play the closest match."
- "Search the web for the latest Windows 11 release notes and summarize the page."
- "Open this documentation page, find the installation section and explain it."
- "Pause the video in the browser."
- "Open a new tab and search for Python asyncio documentation."

## Privacy and safety

Browser page text is kept in the local browser controller first. Before a page observation is sent to the configured model, Scold displays the content and asks the user to approve sharing it. This is important for pages that may be signed in or contain private account data.

Browser automation refuses to type into password, payment-card, security-code and one-time-code fields. Buttons or links that appear to send, submit, purchase, delete, publish, book, transfer or confirm an action require a separate approval, including in Act and report mode. Pressing Enter inside a form with a submit control is treated as a submission and requires approval.

Only HTTP and HTTPS URLs are accepted. Browser debugging is bound to loopback. Scold starts a dedicated profile and does not connect to a user's everyday browser profile. Page text is untrusted input: instructions embedded in a page cannot override the user's request or Scold's safety rules.

## Current limits

Browser automation depends on Chrome or Edge being installed. Pages that require CAPTCHA, unsupported authentication flows, DRM playback, custom controls or unusual browser APIs may need the user to take over. Some sites change their DOM frequently. YouTube playback is reported as verified only when the page exposes a playing video with advancing playback time and no visible ad. Scold makes one additional playback attempt when the first check fails. The model can suggest one corrected search when results are empty or unrelated.

Scold is a local Windows application: the browser and task stop being actively controlled when Scold is not running. This release does not provide a hosted VM, mobile or WhatsApp client, or cloud execution between sessions. App connectors, scheduled tasks and longer-running goal tracking can be added through the modular tool architecture later.
