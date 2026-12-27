# Puppy Names

A cozy family honor-system vault and interactive **Couch Reveal Show** for choosing a girl name for our future Golden Retriever puppy.

## How it works

1. **Four clickable blurred lists + Special Guests:** **Dad**, **Mom**, **Boy**, and **Girl** are shown blurred right on the starting page, and you can click **`+ Add Special Guest`** to include 1 or more extra lists (e.g., Grandma, Grandpa, Aunt). Click any card to smoothly zoom in and type **10 or more** favorite girl dog names, then submit to zoom back out and re-blur.
2. **Red / Green readiness indicators & Ready Early override:** Each list (and the top readiness strip) glows **red** while under 10 names and flips to **green** at 10+ names—or whenever a list owner clicks **`Call My List Ready Early`** inside their list.
3. **Non-reversible blurred length hints:** While hidden, each entered name is shown as a blurred placeholder whose width and word breaks reflect only the name's length—never its actual letters—so it is impossible to decrypt from the screen or DOM.
4. **3-Act Couch Reveal Show — Two Complete AI Pathways:**
   - **Pathway A (Instant In-App · `gemini-4-carbon` default):** Connect a Gemini API key in `🎙 Gemini Host` (saved only in browser `localStorage`, auto-detects Crawl Night's key) to run live `gemini-4-carbon` show scripting + expressive `gemini-3.8-flash-tts` narration + cute synthesized music (with a `🎲 Dig Deeper` button to brainstorm fresh clues anytime!).
   - **Pathway B (Zero-Deploy Chat AI Handoff · `✨ Chat AI Studio`):** Click **`Copy Anonymous Prompt for Chat`** (copies only shuffled `List A, List B, …` with zero owner spoilers), paste into your favorite chat AI, then paste the returned JSON show script straight back into the live app to play with full music, Gemini TTS narration, Act 1 spoiler-free clues, Act 2 anonymous scrambled parade, and Act 3 animated SVG connection webs!
   - **Act 1 · Mystery Clues (No Spoilers!):** Explores exact overlap counts, sneaky multi-hop nickname links (e.g., *Hazel → Hazelnut → Nut ← Butternut ← Buttercup*), shared themes, and wordplay—without revealing a single real dog name!
   - **Couch Checkpoint:** Asks the family if everyone is ready to hear the actual lists, keeping who wrote each list completely anonymous.
   - **Act 2 · Anonymous Scrambled Parade:** Mixes up all 40(+) picks in random order with no owner labels so everyone hears them jumbled together, cheering whenever a duplicate pops up!
   - **Act 3 · Graphical Connection Web:** Walks step-by-step through animated SVG diagrams showing exactly how every nickname hop, theme cluster, and exact match from Act 1 connected!
4. **Optional Gemini AI Host (`🎙 Gemini Host`):** Paste a Gemini API key (stored only in this browser's `localStorage`; automatically detects an existing Crawl Night key on the same device) to power custom detective scripting (`gemini-helium`) and expressive voice narration (`gemini-3.8-flash-tts`). Works 100% offline too with a built-in nickname/theme detective and browser speech!
5. **Animated Golden Retriever Meadow:** Slow, subtle animated Golden Retriever puppies and playful grown goldens roam the sunlit (or twilight dark-mode) meadow in the background, with a one-tap **Meadow On / Calm** toggle and `prefers-reduced-motion` support.
6. **List History & Restore (`🕘 History`):** Every saved change is logged with the time, the kind of device, and the names before and after. Open **History** at the top for all lists, or inside a list for just that one. Names stay hidden until you tap **Show names**, and **Restore** brings a version back (including a removed guest list) after a confirmation. The newest 80 changes are kept in Family Cloud, separately from the lists.
7. **Merging sync:** Each device remembers the lists as it last saw them in Family Cloud and sends only what changed on that device. Names typed before a device was connected, or before tapping **Submit**, are added to the shared list instead of being replaced by it.
8. **Save status:** The box under the progress bar turns green with **All lists saved to Family Cloud** only when the names on screen match the copy Family Cloud last sent back, with the time it was confirmed. Otherwise it says what isn't saved and offers **Try again** or **Enter passcode**. Each card shows the same for its own list.
9. **Two people at once:** Edits to different lists never affect each other. If two devices save the *same* list at the same moment, each device re-checks its own changes for the next minute and puts back any that were overwritten, unless History shows the other person removed them on purpose.
10. **From other devices:** A dismissible note says when another device changed a list, with the kind of device and how many names were added or removed, but never the names. Changes are picked up about every 30 seconds while the app is on screen and no list is open.

## Demo & tests

- Open `?demo` (or click **Try Sample Lists**) to preview 40 safe sample names in blurred vault mode, or `?demo=reveal` for the full board.
- Run unit tests: `node --test puppy-names/tests/*.test.js`
