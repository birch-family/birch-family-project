# Birch Arcade Pinball

## Family leaderboard

High scores are always saved on the device. Once a device joins the **family board**, its scores
also go to the family's Firebase Realtime Database (the one Foam Blitz, Open Roadster and Crawl
Night use), and every joined device shows the family's top 10 for each table.

### Switching it on (once)

1. **Publish the rules.** `firebase-database.rules.json` at the repo root is the complete rule set
   for the family database, now including the `pinball` block from `pinball/firebase-rules.json`.
   Paste all of it into Firebase console → Realtime Database → **Rules** → **Publish**. Until then,
   joining says the leaderboard "isn't switched on yet". After changing `pinball/firebase-rules.json`,
   regenerate the root file with `node nerf-gun-fight/tools/firebase-rules.mjs firebase-database.rules.json`
   (a test fails if it's out of date).
2. **Start the board.** On any device: Pinball menu → **Join family board** → type a passcode the
   family will remember → **Join**. The first time, the game says no board uses it yet; press
   **Start a new family board**.
3. **Every other device:** **Join family board** → the same passcode → **Join**. Case and spaces at the
   ends don't matter.

Scores a device already has are uploaded when it joins. Scores set offline are uploaded the next
time it syncs (opening the menu, or after a game), and a retried upload never counts twice.

### How it is kept private

- The repository holds no passcode and no key. Each device turns the passcode into the board's
  48-character key (PBKDF2, slow on purpose, so passcodes can't be guessed quickly) and keeps only
  the key. The board lives at `pinball/fam/<key>/` in the database.
- The rules let anyone who knows a key read that board and add scores to it, but nobody can list
  the boards, change or delete a score, or write anything but a 3-letter name, a score, a date and
  a few stats.
- A mistyped passcode doesn't quietly start a second board: starting one takes the extra
  **Start a new family board** press.
- **Removing a score:** delete it in Firebase console → Realtime Database → `pinball/fam/<key>/s/<table>/<id>`.
  The game can't delete scores itself.
- **Changing the passcode** starts a new, empty board; the old one stays in the database until
  deleted in the console. Devices on the old board keep using it until they leave and rejoin.

Traffic is small: each sync uploads waiting scores in one write and downloads only the top 10
of each table (indexed `orderBy="s"&limitToLast=10` queries).

### Preview and tests

- `pinball/?lb=demo` uses a built-in fake database with made-up scores (passcode `demo`), stored
  separately from your real scores.
- `node --test pinball/tests/leaderboard.test.js` covers the client against that fake database.
- `node pinball/tools/test-firebase-rules.mjs` checks the rules against Firebase's own database
  emulator (instructions at the top of the file; needs Java and `firebase-tools`).
