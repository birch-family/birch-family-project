# Foam Blitz — Nerf Gun Fight Arena

Top-down tactical Nerf blaster arena (`2640×1760` expanded arenas) for solo play or **Living-Room TV + Phone Multiplayer**.

## Game Modes

- **Squad 3v3:** Blue vs Orange team battle, first to 15 tags.
- **Zone Control (A • B • C):** Stand inside Zones A, B, and C across the expanded arena to capture and hold them. The longer a team holds a zone continuously, the faster it scores (**1×** → **1.5×** at 15s → **2× Fortified** at 35s), plus a **+1 pt/s Triple-Cap Bonus** for holding all three. First to 200 points wins!
- **Free-For-All:** Every nerfer for themselves, first to 10 tags.
- **Wave Defense / Co-op Waves:** Survive escalating waves + Mega Bosses (in TV Party Mode, all joined phones team up on Blue Squad!).

## Screens

| Page | Role |
| --- | --- |
| `index.html` | Main menu + full offline **Solo Battle** (keyboard/mouse, touch twin-stick, or PS5 DualSense). Also links to Host TV Party & Join Room. |
| `tv.html` | **TV Party Host & Announcer Mode**: generates a 4-letter room code and scannable QR code, runs the authoritative 60 fps battle, frames the action with an automatic Broadcast Director Camera, plays studio-recorded Gemini male announcer voice callouts (`audio/*.wav`, recorded with `node nerf-gun-fight/tools/record-announcer.mjs`), shows **Picture-in-Picture Instant Replays** on Key Plays, and plays a full-screen slow-mo **Play of the Game** at match end. |
| `play.html` | **Phone Controller & Full-Screen Fighter View**: scan the TV QR code (or enter the 4-letter code), pick your callsign/color/team, and get full-screen personal camera & twin-stick touch controls over your fighter. |

## Networking (Firebase RTDB + WebRTC P2P)

- **Live Multiplayer (GitHub Pages, zero local server):**
  1. `js/net-config.js` already points to the family Firebase Realtime Database (`https://rpg-gamemaster-default-rtdb.firebaseio.com`) under its own `/nerf/rooms/<CODE>` namespace (separate from Crawl Night's `/gms`, `/logs`, and `/rooms`).
  2. Run `node nerf-gun-fight/tools/firebase-rules.mjs`: it prints the database's **complete** rules (Crawl Night's plus Foam Blitz's `"nerf"` block Open Roadster's `"roadster"` block and Space Trio's `"spacetrio"` block; the same text is committed as `firebase-database.rules.json` at the repo root). Paste all of it into Firebase Console → **Realtime Database** → **Rules** and click **Publish**. Do this again whenever any of those apps' `firebase-rules.json` changes. v0.3.0 needs the new rules: with the old ones the TV can't open a room.
  3. Phones connect via Firebase RTDB REST/SSE (zero CDN/SDK) and automatically upgrade to direct **WebRTC DataChannels** (~5 ms latency on home Wi-Fi), falling back cleanly to RTDB if a network blocks P2P.

### Staying inside Firebase's free plan

The database is on the free Spark plan, shared with Crawl Night: 100 simultaneous connections, 1 GB stored and **10 GB downloaded a month**, after which the database switches off until the month ends. Downloads are the limit that matters, so the cloud path is built to use as little as possible (`js/net-cloud.js`):

- **While every phone is on P2P, Firebase carries no game traffic at all**: no state and no events, just the lobby and the WebRTC handshake.
- **Only a phone without P2P downloads the game state**, through its own `/state` stream; P2P phones don't open it. The TV writes it about 8 times a second, deflated (about 38% of the JSON), and deletes it once no phone needs it.
- **Writes never echo**: every write asks Firebase for no reply body (`?print=silent`).
- **Rules cap every value** (`firebase-rules.json`): a stranger who finds the database address can't store large blobs, and anything unexpected is refused.
- **Rooms carry a server-time heartbeat** (`/alive`, every 10 minutes). A room idle for 2 hours can be reopened whole by the next TV that draws its code (ghost players and all go). A TV deletes its room when its page closes, and remembers the rooms it opened, so after a crash it deletes the old one on its next start. Firebase rules can't safely let anyone list rooms, so a room abandoned on a device that never opens the TV again stays until you delete it in the console (a few KB each).

Measured with `node nerf-gun-fight/tools/measure-net.mjs` (the real simulation, 4 phones plus bots): a snapshot is about 4.6 KB of JSON (about 1.8 KB deflated). An hour of a match costs about **265 MB** with all 4 phones on the cloud (it was about 770 MB before v0.3.0), **75 MB** with one phone on the cloud (was about 720 MB), and **0** with every phone on P2P (was about 12 MB). So the budget covers roughly 35 hours a month of everyone-on-the-cloud play, or over 100 hours with one phone off the Wi-Fi.

**Testing the cloud path** (needs Java and `firebase-tools`; nothing touches the real database):

```sh
node nerf-gun-fight/tools/firebase-rules.mjs <dir>/rules.json     # both apps' rules, combined
# <dir>/firebase.json: { "database": { "rules": "rules.json" } }
cd <dir> && npx firebase-tools emulators:start --only database --project demo-crawl
node nerf-gun-fight/tools/test-firebase-rules.mjs http://127.0.0.1:9000   # who may write what, and how big
node nerf-gun-fight/tools/test-cloud.mjs --emulator http://127.0.0.1:9000 # TV + P2P phone + cloud phone, end to end
```
- **Same-Browser Demo Mode (no Firebase needed):**
  When `DEFAULT_DB_URL` is empty (or `?demo=1` is in the URL), `tv.html` and `play.html` communicate over `BroadcastChannel`. Open `tv.html` and click **📱 Open Phone Tab** to try the full lobby, live battle, PiP replays, and Play of the Game locally.
