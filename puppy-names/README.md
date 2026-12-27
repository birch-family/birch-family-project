# Puppy Names

A cozy family honor-system vault and interactive **Couch Reveal Show** for choosing a girl name for our future Golden Retriever puppy.

## How it works

1. **Four clickable blurred lists:** **Dad**, **Mom**, **Boy**, and **Girl** are shown blurred right on the starting page. Click any card to smoothly zoom in and type **10 or more** favorite girl dog names, then submit to zoom back out and re-blur.
2. **Red / Green readiness indicators:** Each list (and the top readiness strip) glows **red** while under 10 names and flips to **green** as soon as it has 10+ names—so you can glance from the couch and know when all four lists are ready for Act 1.
3. **Non-reversible blurred length hints:** While hidden, each entered name is shown as a blurred placeholder whose width and word breaks reflect only the name's length—never its actual letters—so it is impossible to decrypt from the screen or DOM.
4. **3-Act Couch Reveal Show** (with optional **Gemini API** host & live **Gemini TTS** voice + cute synthesized meadow music):
   - **Act 1 · Mystery Clues (No Spoilers!):** Explores exact overlap counts, sneaky multi-hop nickname links (e.g., *Hazel → Hazelnut → Nut ← Butternut ← Buttercup*), shared themes, and wordplay—without revealing a single real dog name!
   - **Couch Checkpoint:** Asks the family if everyone is ready to hear the actual lists, keeping who wrote each list completely anonymous.
   - **Act 2 · Anonymous Scrambled Parade:** Mixes up all 40(+) picks in random order with no owner labels so everyone hears them jumbled together, cheering whenever a duplicate pops up!
   - **Act 3 · Graphical Connection Web:** Walks step-by-step through animated SVG diagrams showing exactly how every nickname hop, theme cluster, and exact match from Act 1 connected!
4. **Optional Gemini AI Host (`🎙 Gemini Host`):** Paste a Gemini API key (stored only in this browser's `localStorage`; automatically detects an existing Crawl Night key on the same device) to power custom detective scripting (`gemini-helium`) and expressive voice narration (`gemini-3.8-flash-tts`). Works 100% offline too with a built-in nickname/theme detective and browser speech!
5. **Animated Golden Retriever Meadow:** Slow, subtle animated Golden Retriever puppies and playful grown goldens roam the sunlit (or twilight dark-mode) meadow in the background, with a one-tap **Meadow On / Calm** toggle and `prefers-reduced-motion` support.

## Demo & tests

- Open `?demo` (or click **Try Sample Lists**) to preview 40 safe sample names in blurred vault mode, or `?demo=reveal` for the full board.
- Run unit tests: `node --test puppy-names/tests/*.test.js`
