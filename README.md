# steps-tracer

Chrome extension that records a tab's network traffic to a `.har` file, **including the secrets DevTools' "Export HAR (sanitized)" strips**: `Cookie` / `Set-Cookie` headers, `Authorization` headers, request and response bodies, plus a dump of all browser cookies and the page's localStorage / sessionStorage.

Start a flow, click through it, pause the parts you don't want, finish, download.

## Install

Not on the Chrome Web Store; load it unpacked. Works in Chrome, Edge, Brave and Arc (any Chromium, version 118+).

1. Get the code:
   ```bash
   git clone https://github.com/YashKumarVerma/steps-tracer.git
   ```
   No git? On the GitHub page click **Code → Download ZIP** and unzip it.
2. Open `chrome://extensions` (Edge: `edge://extensions`, Brave: `brave://extensions`).
3. Turn on **Developer mode** (toggle, top right).
4. Click **Load unpacked** and select the `steps-tracer` folder (the one containing `manifest.json`).
5. Pin it: click the puzzle-piece icon in the toolbar → pin **Observer**.

Chrome will show a "debugger" permission on the card; that's what lets it read cookies and bodies.

**Update:** `git pull` in the folder, then click the reload ↻ icon on the extension's card in `chrome://extensions`.

**Uninstall:** **Remove** on the extension's card. Keep the folder in place while installed; deleting it breaks the extension.

## Use

| Button | What it does |
| --- | --- |
| **Start** | Attaches to the active tab and starts recording. Chrome shows a "started debugging this browser" bar; leave it open. |
| **Pause / Resume** | While paused, new requests are ignored. Requests already in flight still complete. |
| **Finish** | Stops, grabs cookies + storage, downloads the HAR. Name it in the **File name** box (defaults to `<host>-<date>-<time>`; `.har` is added, existing files aren't overwritten). Enter also downloads. |
| **Download** | After finishing, downloads the same capture again. |
| **Reset** | Stops and discards everything (click twice to confirm). |

The toolbar badge shows `REC`, `||` (paused) or `!` (debugger detached: tab closed or infobar dismissed; what was captured can still be downloaded).

## What's in the HAR

- Standard HAR 1.2 `entries`, one per request and per redirect hop, with real request/response headers and cookies, query string, post data and response body (base64 for binary).
- `log._cookies`: every cookie in the browser profile (including HttpOnly), from `Network.getAllCookies`.
- `log._storage`: `{ origin, localStorage, sessionStorage }` of the tab's page at finish time.
- `entry._resourceType`, and `response._error` for failed requests.
- Images, fonts, stylesheets and media are **not recorded**, to keep the file small. The popup shows how many were skipped and the approximate capture size so far.

Opens in Chrome DevTools (Network → import), Charles, Fiddler, or any HAR viewer.

## How it works

Uses `chrome.debugger` (Chrome DevTools Protocol `Network` domain) rather than `webRequest`, because only CDP's `requestWillBeSentExtraInfo` / `responseReceivedExtraInfo` events expose the raw cookie headers. Browser cache is disabled while recording so every request hits the network and is captured in full.

## Limitations

- Only the tab you started on. Popups / new tabs (e.g. OAuth windows) aren't followed.
- Timings are total duration only (no DNS/connect/SSL breakdown).
- WebSocket frames aren't recorded.
- Capture lives in memory; very large captures (hundreds of MB of bodies) may fail on finish.

## Security

**A capture is a credential.** It contains live session cookies and tokens that let anyone holding the file act as you. Don't attach it to tickets, chats or repos (`*.har` is gitignored here). Log out or rotate sessions after sharing one if you must.

## Test

```bash
node har.test.mjs
```
