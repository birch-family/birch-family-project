#!/usr/bin/env python3
"""Listen to WAV clips and say which words were spoken, and when. Used by crawl/voices.mjs to cut a
batch recording between lines (at the gap after a line's last word) and to check each clip says
its line before keeping it. Optional: without it, voices.mjs falls back to cutting at pauses.

    pip install faster-whisper          (once; the first run also downloads a ~0.5 GB model)
    python3 crawl/tools/hear.py a.wav b.wav [--hint "Names To Expect"]

Prints one JSON line per file: {"file", "sec", "words": [[word, start, end], ...]}. Runs on this
computer: no audio leaves it. CRAWL_ASR_MODEL picks another model (default small.en).
"""
import json, os, sys, wave
import numpy as np
from faster_whisper import WhisperModel


def load(path):
    """16 kHz float mono from a 16-bit PCM WAV (decoded here so no audio library is needed)."""
    with wave.open(path) as w:
        rate, ch = w.getframerate(), w.getnchannels()
        a = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
    if ch > 1:
        a = a.reshape(-1, ch).mean(axis=1)
    n = int(len(a) * 16000 / rate)
    return np.interp(np.arange(n) * rate / 16000, np.arange(len(a)), a).astype(np.float32)


def main(argv):
    hint = None
    if "--hint" in argv:
        i = argv.index("--hint")
        hint = argv[i + 1] if i + 1 < len(argv) else None
        argv = argv[:i] + argv[i + 2:]
    model = WhisperModel(os.environ.get("CRAWL_ASR_MODEL", "small.en"), device="cpu", compute_type="int8",
                         cpu_threads=os.cpu_count() or 4)
    for path in argv:
        audio = load(path)
        segs, _ = model.transcribe(audio, language="en", beam_size=5, word_timestamps=True,
                                   condition_on_previous_text=False, hotwords=hint)
        words = [[w.word.strip(), round(w.start, 3), round(w.end, 3)] for s in segs for w in (s.words or [])]
        print(json.dumps({"file": path, "sec": round(len(audio) / 16000, 3), "words": words}), flush=True)


if __name__ == "__main__":
    main(sys.argv[1:])
