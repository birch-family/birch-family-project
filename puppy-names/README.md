# Puppy Names

A cozy family honor-system vault and interactive **Couch Reveal Show** for choosing a girl name for our future Golden Retriever puppy.

## How it works

1. **Four clickable blurred lists + Special Guests:** **Dad**, **Mom**, **Boy**, and **Girl** are shown blurred right on the starting page, and you can click **`+ Add Special Guest`** to include 1 or more extra lists (e.g., Grandma, Grandpa, Aunt). Click any card to smoothly zoom in and type **10 or more** favorite girl dog names, then submit to zoom back out and re-blur.
2. **Red / Green readiness indicators & Ready Early override:** Each list (and the top readiness strip) glows **red** while under 10 names and flips to **green** at 10+ names—or whenever a list owner clicks **`Call My List Ready Early`** inside their list.
3. **Non-reversible blurred length hints:** While hidden, each entered name is shown as a blurred placeholder whose width and word breaks reflect only the name's length—never its actual letters—so it is impossible to decrypt from the screen or DOM.
4. **3-Act Couch Reveal Show:** A slow, full-screen show over photographs of real golden retrievers and quiet acoustic guitar. It takes about 15 minutes for 40 names, plus however long you talk. Every scene has the same rhythm: the photo, then the title, then the host speaks, then quiet time. **Pause**, **Say It Again**, **Back** and **Next** work anywhere, and the arrow keys do too.
   - **Act 1 · Clues:** Shared nicknames (e.g., *Hazel → Hazelnut → Nut ← Butternut ← Buttercup*), themes, wordplay and exact matches, with a question to talk over after each one. No real name appears anywhere.
   - **A little break:** The show waits until someone taps **We're Ready**.
   - **Act 2 · Names:** Every pick on its own, in random order, with no owners shown. A name that comes around again gets a quiet remark. Afterwards the full list stays up until you move on.
   - **Act 3 · Connections:** Each clue is answered in turn, and the names join up on screen as the host says them.
   - **Who writes the clues:** a built-in detective (works offline), live Gemini (`gemini-4-carbon`, through Family Cloud or a key saved only in this browser), or any chat AI: open **✨ Chat AI Studio**, copy the anonymous prompt, and paste the JSON reply back. Each connection in the JSON may include `couchQuestion` and `photoMood` (`playful`, `sleepy`, `outdoors`, `curious`, `together`, `cozy`), and the script may include `finaleNarration`. All three are optional, so older scripts still play.
   - **Voice:** `gemini-3.8-flash-tts` when Gemini is connected, otherwise the browser's own voice. **Voice On/Off** in the show (or in settings) turns all speech off, so it plays as photos, words and guitar; the choice is remembered on that device.
   - **Changing the pace:** every pause is in `src/pacing.js`.
   - **Photos and music:** every scene gets its own photo, so no dog comes around twice in a show, and each device remembers which it has shown so the next show starts with new ones. To add one, put a WebP in `photos/`, a line in `src/photos.js` (`focus` is where the face is) and a credit in `photos/CREDITS.md`. The guitar pieces are original, played with CC0 recordings of a real nylon-string guitar; `music/render-guitar.py` makes the track.
5. **Animated Golden Retriever Meadow:** Slow, subtle animated Golden Retriever puppies and playful grown goldens roam the sunlit (or twilight dark-mode) meadow in the background, with a one-tap **Meadow On / Calm** toggle and `prefers-reduced-motion` support.
6. **List History & Restore (`🕘 History`):** Every saved change is logged with the time, the kind of device, and the names before and after. Open **History** at the top for all lists, or inside a list for just that one. Names stay hidden until you tap **Show names**, and **Restore** brings a version back (including a removed guest list) after a confirmation. The newest 80 changes are kept in Family Cloud, separately from the lists.
7. **Merging sync:** Each device remembers the lists as it last saw them in Family Cloud and sends only what changed on that device. Names typed before a device was connected, or before tapping **Submit**, are added to the shared list instead of being replaced by it.
8. **Save status:** The box under the progress bar turns green with **All lists saved to Family Cloud** only when the names on screen match the copy Family Cloud last sent back, with the time it was confirmed. Otherwise it says what isn't saved and offers **Try again** or **Enter passcode**. Each card shows the same for its own list.
9. **Two people at once:** Edits to different lists never affect each other. If two devices save the *same* list at the same moment, each device re-checks its own changes for the next minute and puts back any that were overwritten, unless History shows the other person removed them on purpose.
10. **From other devices:** A dismissible note says when another device changed a list, with the kind of device and how many names were added or removed, but never the names. Changes are picked up about every 30 seconds while the app is on screen and no list is open.

## Demo & tests

- Open `?demo` (or click **Try Sample Lists**) to preview 40 safe sample names in blurred vault mode, or `?demo=reveal` for the full board.
- Run unit tests: `node --test puppy-names/tests/*.test.js`
