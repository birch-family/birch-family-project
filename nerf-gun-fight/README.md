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
| `tv.html` | **TV Party Host & Announcer Mode**: generates a 4-letter room code and scannable QR code, runs the authoritative 60 fps battle, frames the action with an automatic Broadcast Director Camera, speaks optional play-by-play callouts, shows **Picture-in-Picture Instant Replays** on Key Plays, and plays a full-screen slow-mo **Play of the Game** at match end. |
| `play.html` | **Phone Controller & Full-Screen Fighter View**: scan the TV QR code (or enter the 4-letter code), pick your callsign/color/team, and get full-screen personal camera & twin-stick touch controls over your fighter. |

## Networking (Firebase RTDB + WebRTC P2P)

- **Live Multiplayer (GitHub Pages, zero local server):**
  1. In Firebase Console → **Realtime Database** → **Rules**, paste the rules from `nerf-gun-fight/firebase-rules.json` (merge the `"nerf"` block under `"rules"` if your database already has other top-level keys) and click **Publish**.
  2. Put your public Realtime Database root URL (e.g. `https://your-project-default-rtdb.firebaseio.com`) into `DEFAULT_DB_URL` in `nerf-gun-fight/js/net-config.js` (or click **⚙️ Firebase** in the TV lobby once to save it locally).
  3. Phones connect via Firebase RTDB REST/SSE (zero CDN/SDK) and automatically upgrade to direct **WebRTC DataChannels** (~5 ms latency on home Wi-Fi), falling back cleanly to RTDB if a network blocks P2P.
- **Same-Browser Demo Mode (no Firebase needed):**
  When `DEFAULT_DB_URL` is empty (or `?demo=1` is in the URL), `tv.html` and `play.html` communicate over `BroadcastChannel`. Open `tv.html` and click **📱 Open Phone Tab** to try the full lobby, live battle, PiP replays, and Play of the Game locally.
