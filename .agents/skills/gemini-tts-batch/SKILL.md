---
name: gemini-tts-batch
description: >-
  Generate high-quality pre-recorded voice clips (narration and NPC dialogue) using the
  Gemini TTS Free Tier without wasting daily request quota. Use this skill whenever generating
  multiple TTS audio clips for Crawl Night or any other app in this repo.
---

# Smart Gemini TTS Batching (Free Tier)

Free Tier Gemini TTS models have tight **per-request** daily limits (~10 requests/day and 3 RPM per
model), while each single request can synthesize up to **8,192 input tokens** (several minutes of
audio). Maximize quality and stay inside Free Tier by **batching many lines into one call per voice
and splitting the WAV locally** instead of making one API call per sentence.

## 1. Core Strategy: Batch per Voice, Split on Silence

1. **Group lines by voice/character** (for example, 1–2 calls for the GM narrator, 1 call per NPC).
   An entire RPG adventure with 35+ lines across 7 voices takes only **7–8 API calls** total—fitting
   inside a single day's quota on the flagship `gemini-3.8-flash-tts` model.
2. **Insert explicit silence markers between lines** in the batched transcript so each boundary is
   easy to detect cleanly in PCM samples:
   - On Gemini 3.8 TTS, use angle-bracket pause tags between segments (for example,
     `...end of line one. <long pause> <long pause> Start of line two...`), or pass each line as a
     separate turn in `input[0].content` with a brief pause marker between them.
   - Keep each batch under ~2,500–3,500 characters (~2.5–4 minutes) so output stays well within the
     audio output token limit and pacing stays consistent.
3. **Split the returned WAV locally in Node (zero dependencies):**
   - Gemini 3.8 TTS returns 24 kHz, 16-bit signed little-endian mono WAV (`48,000 bytes/sec` after the
     44-byte RIFF header).
   - Scan 20 ms windows (`960` bytes / `480` samples) for RMS amplitude below a silence threshold
     (e.g., RMS < `250` on 16-bit int16 scale).
   - Merge contiguous silent windows into silent spans, pick the `N - 1` longest silent spans (at
     least ~0.6 s each) to split `N` lines, trim outer silence keeping ~80–120 ms padding at start/end,
     and write each slice with a valid 44-byte RIFF WAV header.
4. **Sanity-check every split before saving:**
   - Assert exact segment count === `N`.
   - Compare each segment's duration against `text.length / 15` seconds (typical speaking speed).
     Flag any clip shorter than `0.4×` or longer than `2.5×` expected length (minimum 0.8 s) and
     re-record **only** flagged clips individually.
   - Always skip files that already exist on disk (`size > 1000` bytes) so retries never waste quota.

5. **Better: listen, then cut at the words (Crawl Night does this).** Long dramatic pauses inside a
   line can be longer than the gap between lines, so "longest pauses" alone mis-cuts. With a local
   speech-to-text model (`pip install faster-whisper`; `crawl/tools/hear.py` prints each word with
   its start/end time, all on this computer) line the heard words up with the script by edit
   distance (`crawl/src/align.js`), cut in the quiet between one line's last word and the next
   line's first, and keep a clip only if its words match (≤ 1 word in 5 missing/wrong/extra).
   `node crawl/voices.mjs check` re-checks every clip already on disk. Don't prime the listener
   with names (Whisper `hotwords` / `initial_prompt`): it then invents text in silent tails
   ("Subs by www…"); forgive misspelt names in the matcher instead. Without the model, fall back
   to pauses weighted by each line's share of the characters, plus the length check above.

## 2. Model Priority & Quota Failover

Use models in this order, failing over immediately on a daily cap (`per day` / `Retry-After > 120s`)
and backing off briefly on RPM `429`s:

| Priority | Model | API & Audio Format | Voice Catalog |
| --- | --- | --- | --- |
| 1 | `gemini-3.8-flash-tts` | `POST /v1beta/interactions` (`speech_metadata.style`), returns RIFF WAV | 30 Prebuilt + Extended Voice Library (e.g. `en-us-tari`) |
| 2 | `gemini-3.8-flash-lite-tts` | Same Interactions API + RIFF WAV (separate daily quota) | 30 Prebuilt + Extended Voice Library |
| 3 | `gemini-3.1-flash-tts-preview` | `generateContent` (`responseModalities: ["AUDIO"]`), returns raw 24 kHz PCM (`audio/l16`) — wrap with 44-byte WAV header | 30 Prebuilt Studio voices only (`Fenrir`, `Algenib`, `Gacrux`, `Puck`, `Kore`, `Sulafat`, etc.) |
| 4 | `gemini-2.5-flash-preview-tts` | Same `generateContent` + raw PCM WAV wrapper | 30 Prebuilt Studio voices only |

- Always pass `signal: AbortSignal.timeout(45000)` on `fetch` so a stalled request doesn't hang.
- Never sleep for hours on a daily quota `429`—check for `/per day/i` or `retry-after > 120` and
  immediately fail over to the next model or stop cleanly with a summary of remaining clips.
- Discover voices live with `GET /v1beta/voices?language_code=en-US&gender=female&type=prebuilt`.

## 3. Privacy, Secrets & Repo Conventions

- **Never commit API keys or private adventure text/audio to `birch-family-project` (public repo).**
- Load the key from `process.env.GEMINI_API_KEY` or `~/.config/gemini-api/api-key.txt` (outside all
  git repos).
- For **Crawl Night**, write generated WAVs into the **private** content repo at
  `../rpg-gamemaster/audio/`:
  - Scene Read Aloud paragraphs: `<sceneId>-<paraIndex>.wav` (e.g. `prologue-0.wav`)
  - NPC scripted lines: `npc-<npcId>-<lineIndex>.wav` (e.g. `npc-rosie-0.wav`)
- When pushing large batches of WAVs to the private repo over HTTPS, set
  `git -c http.postBuffer=524288000 -c http.version=HTTP/1.1 push origin main` to avoid curl
  disconnects.

## 4. Browser Playback & Caption Sync Checklist

- Every `.wav` must have an accurate 44-byte RIFF header (`chunkSize = 36 + pcmBytes`,
  `dataSize = pcmBytes`).
- Local static/party servers serving audio to `<audio>` **must** send `Content-Length` and
  `Accept-Ranges: bytes` (and handle HTTP `Range` / `206 Partial Content`); otherwise Chromium treats
  the clip as an infinite stream (`audio.duration === Infinity`) and breaks caption sync.
- Verify finished clips against the running app (`GET /api/info` lists every expected filename, and
  a `Range: bytes=0-43` request returns HTTP `206` with `RIFF`).
