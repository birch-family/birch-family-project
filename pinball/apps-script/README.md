# Pinball family leaderboard (Google Apps Script)

A tiny web app that keeps the shared high-score list in a Google Sheet. The game on GitHub Pages
talks to it with `fetch()`. Until it is deployed and its URL is added to
`pinball/src/leaderboard-config.js`, the game simply keeps scores on each device.

**Nothing private goes in this repository.** The spreadsheet's id and the family passcode live in
the script's *Script Properties*; `.clasp.json` (your script id) is git-ignored.

## One-time setup (about 5 minutes)

From the repo root, signed in to clasp as the family Google account:

```powershell
cd pinball/apps-script
clasp create --type standalone --title "Birch Arcade Leaderboard" --rootDir .
git checkout -- appsscript.json   # clasp create may overwrite the manifest; restore ours
clasp push --force                # --force so the manifest (web app + Sheets scope) is pushed too
clasp open                        # opens the script in the browser (clasp 3: clasp open-script)
```

In the Apps Script editor:

1. **Create the sheet:** pick `setup` in the function dropdown and press **Run**. Approve the
   permission prompt (it only asks for Google Sheets). The log prints the new
   "Birch Arcade Leaderboard" spreadsheet's link; it is in your Drive.
2. **Set the passcode:** ⚙️ **Project Settings → Script properties → Add script property**:
   `FAMILY_PASSCODE` = something the family will remember (it is typed once per device).
3. **Deploy:** **Deploy → New deployment → ⚙️ Web app**
   - Execute as: **Me**
   - Who has access: **Anyone** (the passcode is what keeps strangers out)
   - Press **Deploy** and copy the **Web app URL** (ends in `/exec`).
4. **Check it:** open `<Web app URL>?action=ping&passcode=<your passcode>` in a browser; you
   should see `{"ok":true}`.
5. **Connect the game:** put the URL in `pinball/src/leaderboard-config.js`
   (`export const LEADERBOARD_URL = 'https://script.google.com/macros/s/…/exec';`) and merge it
   through a pull request. (Or just send the URL to Claude to do it.)

Then on each device: Pinball menu → **Join family board** → enter the passcode. Scores already
saved on that device are uploaded too.

## Updating the script later

```powershell
cd pinball/apps-script
clasp push --force
```

Then **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**. Editing the
existing deployment keeps the same URL; a *new* deployment would get a different URL.

## How it behaves

- `GET ?action=top&game=pinball&passcode=…` returns the top 10 per table;
  `POST {action:'submit', …}` adds scores (sent as `text/plain` to avoid a CORS preflight).
- Each score has a random entry id, so a retried upload (e.g. after being offline) never counts twice.
- Names are cleaned to 3 letters/digits; scores and tables are validated.
- Top lists are cached for 60 s and the game only talks to the script when the menu opens, after a
  game, or when you join — well inside the free Apps Script quotas.
- 25 wrong passcodes within 10 minutes pause the leaderboard for 10 minutes.
- To remove a mistaken score, delete its row in the sheet (the board catches up within a minute).
- To change the passcode, edit `FAMILY_PASSCODE`; each device will show "Family passcode changed ·
  reconnect".

## Preview without a Google account

Open `pinball/?lb=demo` and join with passcode `demo`: the game uses a built-in fake server with
made-up scores (stored separately from your real scores). The script's logic is also covered by
`node --test pinball/tests/leaderboard.test.js`, which runs `Code.js` against mocked Google services.
