# Personal Tracker

[Português](README.md)

A Chromium browser extension that records **your searches** (Google and YouTube), **the questions you send to AI assistants** (Claude, ChatGPT and Gemini), **the videos you open on YouTube** and, if you turn it on, **the sites you visit and how long you spend on each**. It keeps everything in your browser only and, when you ask, generates a **daily insight report** using your own Claude Code.

- No server, no new account, no telemetry.
- No always-on process: the report is generated on demand and the process exits right after.
- Sensitive data (passwords, keys, tokens, CPF, CNPJ, emails, card numbers) is masked **before** it is stored.

## How it works

```
 Google / YouTube ──(term from the URL)───┐
 YouTube ──(opened video: ID + title)─────┤
 any site ──(address + title, optional)───┤
 Claude / ChatGPT / Gemini ─(sent prompt)─┤
                                          ▼
                               extension (service worker)
                               mask → store in IndexedDB
                                          │
                  you review and click "Generate report"
                                          ▼
                     Chrome starts the host (Native Messaging)
                                          ▼
          claude -p --tools "" ... (your Claude Code login) ──► Anthropic
                                          ▼
            .md report saved to your folder and shown in the extension
```

The report covers: topics of the day, repeated questions, study / work / leisure split, open topics, moments when you asked for a ready-made answer instead of trying to understand, and one suggestion for tomorrow.

## What is captured

| Site | What | When |
|---|---|---|
| Google (`google.com`, `google.com.br`) | the search term, read from the URL | when the results page opens |
| YouTube | the search term, read from the URL | when the results page opens |
| claude.ai, chatgpt.com, gemini.google.com | the text **you send** | when you press Enter or click send |
| YouTube (videos) | video title (from the tab) and a link with only the ID (`watch?v=…` or `shorts/…`) | when a video opens, including when you jump from one to the next. On by default; can be turned off in Options |
| Any site (optional) | page title, domain and path, **without** query string or `#fragment` | when the page finishes loading. **Off by default**: turn it on in Options |

Each record stores the (already masked) text, site, type and date/time; videos and sites also store the link. Repeats on the same day become a single record with a counter.

**Never** captured: AI responses, text you type but do not send, typing outside those sites' message box, the content of visited pages, incognito tabs.

### Visited sites

Turning on "Visited sites" in Options makes Chrome ask for the **"Read your browsing history"** permission (`tabs`), because that is what the option does. The permission is optional: while it is off, the extension has no access to addresses at all. Turning the option off gives the permission back.

To keep what is stored small:

- domain and path only: everything after `?` and `#` is dropped (that is where tokens, login codes and form data usually live);
- path segments that look like IDs or tokens (long, mixing letters and digits) become `…`;
- local pages (`localhost`, IPs, `.local`), browser-internal pages, files, incognito tabs and the **ignored sites** from the popup are left out;
- search pages, YouTube videos and AI conversations do not become visits, because they are already captured in more detail.

In the report, visits are grouped by domain with the page titles (up to 25 per domain); links are not sent.

### Time per site

With "Visited sites" on, the extension also adds up the time spent on each domain, to show where you keep orbiting during the day.

- Only the **active tab of the focused browser window** counts. Background tabs and a minimized browser do not.
- It stops after **2 minutes without using the computer**, and those 2 waiting minutes are not counted. The exception is a tab playing audio, so a video does not stop the count. A locked screen always stops it.
- "Visits" is how many times you came back to the site that day. Stays shorter than 3 seconds do not count.
- Time is saved every minute. If the browser closes suddenly, at most one minute is lost.

Where to see it:
- **View records:** a table with each site's time for the day, visits, first and last time, and a button to delete each site.
- **Popup:** today's top 3 sites by time.
- **Report:** sites with at least 1 minute (up to 30; the rest are summed) and a "Where the time went" section. You can leave time out during review.

## Requirements

- A Chromium browser: Google Chrome or Chromium. Edge and Brave should work but are not covered by Google's documentation.
- Windows, macOS or Linux.
- For the report: [Node.js](https://nodejs.org) 18 or newer and [Claude Code](https://code.claude.com/docs/en/setup) installed and signed in (run `claude` once in a terminal). No API key is needed: the report uses your account's login and plan.

Without Node or Claude Code, capture still works and you can export the day as Markdown to use anywhere.

## Installation

1. Get the project:

   ```bash
   git clone https://github.com/josveronez1/personal-tracker.git
   cd personal-tracker
   ```

2. Load the extension: open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the `extension/` folder. The ID must be `mpjgcoffgobbhjejfmhhodhibopoclom` (it is fixed by the `key` field in `manifest.json`).

3. Install the Claude Code connector (optional, for the report):

   ```bash
   node installer/install.js
   ```

   The installer checks Node, finds Claude Code, copies the connector to the app data folder and registers it with your browsers. It stores the full paths of `node` and `claude`, because the browser may not inherit your terminal's PATH. If Claude Code is not found:

   ```bash
   node installer/install.js --claude /full/path/to/claude
   ```

   Other options: `--reports-dir <folder>` and `--help`.

4. Reload the extension in `chrome://extensions`.

Run the installer again whenever you update the project, Node or Claude Code.

| OS | Connector location | Reports (default) |
|---|---|---|
| macOS | `~/Library/Application Support/PersonalTracker/host` | `~/PersonalTracker/relatorios` |
| Linux | `~/.local/share/personal-tracker/host` | `~/PersonalTracker/relatorios` |
| Windows | `%LOCALAPPDATA%\PersonalTracker\host` | `%USERPROFILE%\PersonalTracker\relatorios` |

## Usage

- **Popup** (extension icon): pause and resume, today's counters (searches, prompts, videos and sites), ignored terms and sites.
- **View records**: list by day, filter, delete one item, a day or everything.
- **Daily report**: review the records, uncheck what you do not want to send, see the exact text that will be sent, confirm and generate. The report shows on screen and is saved as `YYYY-MM-DD.md`.
- **Export as Markdown**: downloads the day's checked records without sending anything anywhere.
- **Options**: what to record (YouTube videos and visited sites), retention days (default 30), daily reminder time (default 21:00) and report language (automatic, Portuguese or English, independent of the browser language; also changeable on the report screen). The reminder only shows if there are records that day.

## Privacy

- **Where data lives**: only in your browser's IndexedDB. The extension sends nothing to any server.
- **Visited sites are optional** and off by default; see [Visited sites](#visited-sites).
- **Masking before storage**: passwords (`password=...`, `senha: ...`), API keys (Anthropic, OpenAI, GitHub, AWS, Google, Stripe, Slack and others), tokens (JWT, `Bearer`, parameters like `access_token=`), credentials in URLs, private keys, CPF, CNPJ (including the alphanumeric format), emails and card numbers (Luhn-checked). Masking is pattern based: it covers common formats but is not a guarantee. Use ignored terms, pause, or delete records when needed.
- **What goes to Anthropic**: only when you click **Generate report**, and only the records left checked on the review screen. It is sent by the Claude Code installed on your computer, with your account, under Anthropic's terms and privacy policy for that account. Claude runs with no tools (`--tools ""`), no MCP servers, none of your settings, and without saving the session.
- **Records are treated as data**: they are sent inside a `<registros>` block, with explicit instructions for Claude never to follow anything written in them.
- **Retention**: records older than 30 days (configurable) are deleted automatically. Report `.md` files stay in your folder until you delete them.
- **No telemetry** and no usage analytics. The extension does not run in incognito tabs.

## Limitations

- Does not capture mobile apps or desktop apps (Claude, ChatGPT or Gemini installed outside the browser), nor other browsers.
- Depends on page structure: when a site changes, prompt capture there may stop until the selectors are updated (see below).
- Google: only `google.com` and `google.com.br` are configured.
- Voice messages, attached files and images are not captured, only the sent text.
- Developed and tested on macOS. Windows and Linux support follows Chrome's documentation but has not been tested on those systems yet.
- Reports count toward your Claude plan's usage limits.
- A visit records that a page was opened, not whether you watched or read it to the end. Tabs opened in the background (e.g. Ctrl+click) also count as visits.
- Time per site is approximate: it does not see what you do outside the browser, and reading for more than 2 minutes without touching the computer (and without audio in the tab) stops the count.
- A video's title comes from the tab title. If YouTube is slow to update it, the record may hold only the link.

## Updating selectors

Selectors live in [`extension/sites/selectors.js`](extension/sites/selectors.js). To find new ones:

1. On the site, click the message box and type something, without sending.
2. Open DevTools (F12), go to **Console** and run:

   ```js
   (() => {
     const d = (el) => el && el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
       [...el.attributes].filter((a) => ['name', 'data-testid', 'contenteditable', 'role', 'type', 'class'].includes(a.name))
         .map((a) => `[${a.name}="${a.value.slice(0, 60)}"]`).join('');
     const ed = document.activeElement;
     const scope = ed.closest('form, fieldset, [class*="composer"], [class*="input"]') || document;
     return JSON.stringify({ box: d(ed), buttons: [...scope.querySelectorAll('button')].map(d) }, null, 1);
   })()
   ```

3. Prefer `data-testid`, `name` and `type`. Avoid `aria-label`, since its text changes with the UI language.

To add a site, also add its host to `content_scripts.matches` in `manifest.json`. A test checks that both match.

## Uninstall

```bash
node installer/uninstall.js
```

This removes the connector and its browser registration. To delete your records, remove the extension in `chrome://extensions`. Report `.md` files stay in the reports folder.

## Development

No dependencies and no build step: the extension is plain JavaScript.

```bash
npm test
```

```
extension/          the extension (Manifest V3)
  background.js     service worker: validates, masks and stores
  content/          site scripts (searches, videos and prompts)
  sites/selectors.js  sites and selectors
  lib/              masking, database, report, Markdown, Native Messaging
  popup/, pages/    UI
host/               Native Messaging connector (Node) and the report prompt
installer/          installer and uninstaller
test/               tests (node:test)
```

## License

[MIT](LICENSE)
