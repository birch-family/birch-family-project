#!/usr/bin/env python3
"""Renders the Couch Show's background music: two slow, original fingerpicked guitar pieces.

The notes come from FreePats' "Spanish Classical Guitar", recordings of a real nylon-string
guitar released as CC0: https://freepats.zenvoid.org/Guitar/acoustic-guitar.html
Only this script's output (couch-guitar.mp3) is used by the app; you need this file only to change
the music.

Usage: python3 render-guitar.py <folder with the FreePats .flac samples> <output.mp3>
Needs: numpy, ffmpeg
"""
import re
import subprocess
import sys
from pathlib import Path

import numpy as np

RATE = 44100
rng = np.random.default_rng(7)  # fixed seed: same tiny timing/strength variations every render
SEMITONE = {'C': 0, 'C#': 1, 'D': 2, 'D#': 3, 'E': 4, 'F': 5, 'F#': 6, 'G': 7, 'G#': 8, 'A': 9, 'A#': 10, 'B': 11}

# A few recordings are slightly sharp (measured, in cents); they are pulled back into tune.
SHARP = {47: 9, 56: 9, 57: 9, 58: 9, 59: 15, 60: 9, 61: 15, 63: 9, 69: 6, 71: 15, 72: 9, 73: 12, 74: 12}


def load_samples(folder):
    out = {}
    for f in Path(folder).glob('*.flac'):
        name, octave = re.fullmatch(r'([A-G]#?)(\d)', f.stem).groups()
        raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(f), '-ac', '1', '-ar', str(RATE), '-f', 'f32le', '-'],
                             capture_output=True, check=True).stdout
        x = np.frombuffer(raw, dtype=np.float32).copy()
        x = x[max(0, int(np.argmax(np.abs(x) > 0.02 * np.abs(x).max())) - 60):]
        # The recordings differ in loudness; even them out by the level of their first second.
        x /= np.sqrt(np.mean(x[:RATE] ** 2)) + 1e-9
        out[12 * (int(octave) + 1) + SEMITONE[name]] = x
    return out


def pluck(samples, midi, strength):
    """One plucked note. Softer notes are also darker, as on a real guitar."""
    src = min(samples, key=lambda m: abs(m - midi))
    x = samples[src]
    if src != midi or src in SHARP:
        step = 2 ** ((midi - src - SHARP.get(src, 0) / 100) / 12)
        x = np.interp(np.arange(0, len(x) - 1, step), np.arange(len(x)), x)
    spec = np.fft.rfft(x)
    freq = np.fft.rfftfreq(len(x), 1 / RATE)
    cutoff = 1500 + 2600 * strength
    return np.fft.irfft(spec / np.sqrt(1 + (freq / cutoff) ** 4), len(x)) * strength


# Chord shapes: (string, midi note) low to high. String 6 is the thickest.
CHORDS = {
    'G':     [(6, 43), (4, 50), (3, 55), (2, 59), (1, 67)],
    'G/B':   [(5, 47), (4, 50), (3, 55), (2, 62), (1, 67)],
    'Em7':   [(6, 40), (4, 52), (3, 55), (2, 62), (1, 64)],
    'Cadd9': [(5, 48), (4, 52), (3, 55), (2, 62), (1, 64)],
    'C':     [(5, 48), (4, 52), (3, 55), (2, 60), (1, 64)],
    'D':     [(4, 50), (4, 50), (3, 57), (2, 62), (1, 66)],
    'Dsus':  [(4, 50), (4, 50), (3, 57), (2, 62), (1, 67)],
    'Am7':   [(5, 45), (4, 52), (3, 55), (2, 60), (1, 64)],
    'Am':    [(5, 45), (4, 52), (3, 57), (2, 60), (1, 64)],
    'F':     [(4, 53), (4, 53), (3, 57), (2, 60), (1, 65)],
    'Fmaj7': [(4, 53), (4, 53), (3, 57), (2, 60), (1, 64)],
    'C/E':   [(6, 40), (4, 52), (3, 55), (2, 60), (1, 67)],
    'G7':    [(6, 43), (4, 50), (3, 55), (2, 59), (1, 65)],
}
# Which chord tone (0 = bass) falls on each eighth note.
ROLL_4 = [0, 2, 3, 2, 1, 2, 3, 2]
ROLL_4_OPEN = [0, None, 2, 3, None, 2, 3, None]
ROLL_3 = [0, 2, 3, 4, 3, 2]
ROLL_3_OPEN = [0, None, 2, 3, None, None]

# Each bar: (chord, melody as {eighth: midi}). Melody rides on string 1.
FIRST = dict(eighth=0.50, roll=ROLL_4, open_roll=ROLL_4_OPEN, bars=[
    ('G', {}, True), ('Cadd9', {}, True), ('G', {}, True), ('Dsus', {}, True),
    ('G', {0: 71, 6: 69}), ('Em7', {0: 67}), ('Cadd9', {0: 64, 4: 67}), ('D', {0: 69}),
    ('G/B', {0: 71, 6: 74}), ('C', {0: 72, 4: 71}), ('Am7', {0: 67, 4: 64}), ('Dsus', {0: 67, 4: 66}),
    ('G', {0: 71, 6: 69}), ('Em7', {0: 67}), ('Cadd9', {0: 64, 4: 67}), ('D', {0: 69}),
    ('Em7', {0: 71}), ('C', {0: 67, 4: 64}), ('G/B', {0: 62}), ('D', {2: 66}),
    ('Am7', {0: 72, 6: 71}), ('C', {0: 67}), ('G', {0: 62, 4: 67}), ('Dsus', {4: 66}),
    ('Em7', {0: 71}), ('C', {0: 67, 4: 64}), ('G/B', {0: 62, 4: 67}), ('D', {0: 69}),
    ('G', {0: 71, 6: 69}), ('Em7', {0: 67}), ('Cadd9', {0: 64}, True), ('Dsus', {4: 66}, True),
    ('G', {0: 67}, True), ('Cadd9', {}, True),
], last=[(0, 6, 43), (0.09, 4, 50), (0.18, 3, 55), (0.27, 2, 59), (0.38, 1, 67)])

SECOND = dict(eighth=0.48, roll=ROLL_3, open_roll=ROLL_3_OPEN, bars=[
    ('C', {}, True), ('Am', {}, True), ('Fmaj7', {}, True), ('G7', {}, True),
    ('C', {0: 67}), ('C/E', {4: 64}), ('Fmaj7', {0: 69}), ('F', {4: 67}),
    ('Am', {0: 64}), ('Em7', {0: 67}), ('Fmaj7', {0: 65, 4: 64}), ('G7', {0: 62}),
    ('C', {0: 67}), ('C/E', {4: 72}), ('Fmaj7', {0: 69}), ('Am', {0: 72}),
    ('Fmaj7', {0: 69, 4: 67}), ('G7', {0: 65}), ('C', {0: 64}), ('C', {}, True),
    ('Am', {0: 72}), ('Em7', {0: 71}), ('Fmaj7', {0: 69}), ('C', {0: 67}),
    ('Am', {0: 72}), ('Em7', {0: 71, 4: 67}), ('Fmaj7', {0: 69}), ('G7', {0: 67}),
    ('C', {0: 67}), ('C/E', {4: 64}), ('Fmaj7', {0: 69}), ('G7', {0: 67, 4: 65}),
    ('C', {0: 64}, True), ('Fmaj7', {}, True),
], last=[(0, 5, 48), (0.1, 4, 52), (0.2, 3, 55), (0.3, 2, 60), (0.42, 1, 64)])


def notes_for(piece):
    notes, t, count = [], 1.0, len(piece['bars'])
    for b, (chord, melody, *is_open) in enumerate(piece['bars']):
        shape = CHORDS[chord]
        roll = piece['open_roll'] if is_open else piece['roll']
        # Slow down a little into the last two bars instead of stopping dead.
        step = piece['eighth'] * (1 + 0.09 * max(0, b - (count - 3)))
        swell = 0.9 + 0.1 * np.sin(2 * np.pi * b / 8)
        for i, tone in enumerate(roll):
            at = t + i * step + rng.normal(0, 0.007)
            if i in melody:
                notes.append((at + 0.012, 1, melody[i], 0.74 * swell))
            if tone is None or (tone == 4 and melody):
                continue
            string, midi = shape[tone]
            level = 0.62 if tone == 0 else 0.36
            notes.append((at, string, midi, level * swell * rng.uniform(0.9, 1.06)))
        t += len(roll) * step
    notes += [(t + dt, string, midi, 0.5) for dt, string, midi in piece['last']]
    return notes, t + 6.5


def render(piece, samples):
    notes, length = notes_for(piece)
    out = np.zeros((int(length * RATE) + RATE, 2))
    notes.sort()
    for i, (at, string, midi, strength) in enumerate(notes):
        x = pluck(samples, midi, strength)
        # A string rings until it is plucked again, then stops quickly.
        again = next((n[0] for n in notes[i + 1:] if n[1] == string and n[0] > at + 0.02), length)
        keep = min(len(x), int((again - at) * RATE) + 2200)
        x = x[:keep].copy()
        fade = min(2200, keep)
        x[-fade:] *= np.linspace(1, 0, fade) ** 2
        start = int(at * RATE)
        x = x[:len(out) - start]
        pan = 0.5 + (string - 3.5) * 0.045
        out[start:start + len(x), 0] += x * np.cos(pan * np.pi / 2)
        out[start:start + len(x), 1] += x * np.sin(pan * np.pi / 2)
    return out[:int(length * RATE)]


def room(x):
    """A small wooden living room: short, dark, quiet reverb."""
    n = int(1.5 * RATE)
    wet = np.zeros((len(x) + n - 1, 2))
    size = len(x) + n - 1
    freq = np.fft.rfftfreq(size, 1 / RATE)
    tone = 1 / np.sqrt(1 + (freq / 2300) ** 4) * (freq > 120)
    for c in range(2):
        tail = rng.normal(0, 1, n) * np.exp(-np.arange(n) / (0.32 * RATE))
        tail[:int(0.012 * RATE)] = 0
        tail /= np.sqrt(np.sum(tail ** 2))
        wet[:, c] = np.fft.irfft(np.fft.rfft(x[:, c], size) * np.fft.rfft(tail, size) * tone, size)
    return x + 0.2 * wet[:len(x)]


def main():
    folder, target = sys.argv[1:3]
    samples = load_samples(folder)
    music = np.concatenate([render(FIRST, samples), render(SECOND, samples)])
    music = room(music)
    fade = int(1.5 * RATE)
    music[-fade:] *= np.linspace(1, 0, fade)[:, None]
    music *= 0.8 / np.abs(music).max()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '2', '-i', '-',
                    '-af', 'loudnorm=I=-20:TP=-2:LRA=9', '-ar', str(RATE), '-b:a', '96k', target],
                   input=music.astype(np.float32).tobytes(), check=True)
    print(f'{target}: {len(music) / RATE:.0f}s')


if __name__ == '__main__':
    main()
