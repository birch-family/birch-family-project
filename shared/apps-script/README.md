# Birch Family Cloud Backend (`shared/apps-script/`)

A single reusable Google Apps Script Web App (`jaybeecpsu@gmail.com`) that gives **every app in `birch-family-project`** both:

1. **Cross-device synced JSON storage** (namespaced by `app` + `key`, with automatic chunking and lock-protected partial updates via `kv-patch` so multiple devices never overwrite each other).
2. **Server-side Gemini API & TTS proxy** (`gemini-generate` and `gemini-tts`) using ONE `GEMINI_API_KEY` stored privately in Apps Script **Script Properties**—so no browser ever needs to enter an API key and no secret is ever committed to GitHub.

## One-time setup (already created & pushed via `clasp`)

1. Open the Apps Script project in your browser (under `jaybeecpsu@gmail.com`).
2. Go to **Project Settings → Script Properties** and add:
   - `GEMINI_API_KEY` — your Google AI Studio / Gemini API key
   - `FAMILY_PASSCODE` *(recommended)* — a short family passcode (e.g. `birch2026`) so random internet traffic cannot read your family data or call your Gemini quota.
3. No redeployment is needed after changing Script Properties—they take effect immediately!

## Using it from any app in this repo

```js
import { createAppCloud } from '../shared/family-cloud.js';

const cloud = createAppCloud('my-new-app');
const loaded = await cloud.get('state');
await cloud.patch('state', [{ op: 'set', path: ['items', '1'], value: { done: true } }]);
const ai = await cloud.geminiGenerate({ model: 'gemini-4-carbon', userPrompt: 'Hello!' });
const tts = await cloud.geminiTts({ text: 'Welcome home!', voice: 'laomedeia' });
```
