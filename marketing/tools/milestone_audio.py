"""Soundtrack and captions for the 1,000+ downloads video (video/milestone.html, 13 s).

    python milestone_audio.py <kokoro-models-dir> <out.wav> <out.srt> [voice]

Warm and light on purpose (no hard beat): ticks that rise with the counter, a confetti pop and bell chord on
the "+", a soft 110 bpm groove of plucked chords under the thank-you, and a second pop on the end card.
Everything is generated here (no samples); the voice is Kokoro (Apache-2.0), cached in video/vo-promo/.
The times must match T in video/milestone.html. Loudness is set when muxing (ffmpeg loudnorm, -14 LUFS).
"""
import hashlib
import os
import sys

import numpy as np
import soundfile as sf
from scipy.signal import butter, resample_poly, sosfilt

SR = 48000
DUR = 13.0
COUNT0, PLUS, SUB, THANKS, END = 0.6, 2.8, 3.25, 5.9, 8.9
BEAT = 60 / 110
rng = np.random.default_rng(11)
N = int(SR * DUR)
L = np.zeros(N)
R = np.zeros(N)


def t_(n):
    return np.arange(n) / SR


def lp(x, fc):
    return sosfilt(butter(2, fc, "low", fs=SR, output="sos"), x)


def hp(x, fc):
    return sosfilt(butter(2, fc, "high", fs=SR, output="sos"), x)


def bp(x, lo, hi):
    return sosfilt(butter(2, [lo, hi], "band", fs=SR, output="sos"), x)


def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def place(sig, at, pan=0.0, gain=1.0):
    i = int(at * SR)
    if i >= N or i < 0:
        return
    sig = sig[: N - i] * gain
    L[i : i + len(sig)] += sig * (1 - max(0, pan))
    R[i : i + len(sig)] += sig * (1 + min(0, pan))


def bell(m, length=2.5, bright=1.0):
    n = int(SR * length)
    t = t_(n)
    f = hz(m)
    s = np.sin(2 * np.pi * f * t) * np.exp(-t * 2.2)
    s += 0.45 * bright * np.sin(2 * np.pi * f * 2.76 * t) * np.exp(-t * 5)
    s += 0.25 * bright * np.sin(2 * np.pi * f * 5.4 * t) * np.exp(-t * 9)
    return s * np.minimum(1, t / 0.004)


def pluck(m, length=0.9):
    n = int(SR * length)
    t = t_(n)
    f = hz(m)
    s = sum(np.sin(2 * np.pi * f * k * t) / k * np.exp(-t * (3 + k * 2.5)) for k in range(1, 6))
    return s * np.minimum(1, t / 0.003)


def pad(ms, length):
    n = int(SR * length)
    t = t_(n)
    s = np.zeros(n)
    for m in ms:
        for d in (-0.004, 0.004):
            ph = np.cumsum(np.full(n, hz(m) * (1 + d)) / SR)
            s += 2 * (ph % 1) - 1
    s = lp(s, 1400) / len(ms) / 2
    env = np.minimum(1, t / 0.4) * np.minimum(1, (length - t) / 0.5)
    return s * np.clip(env, 0, 1)


def popper():
    n = int(SR * 0.5)
    t = t_(n)
    crack = bp(rng.standard_normal(n), 900, 6000) * np.exp(-t * 28)
    thump = np.sin(2 * np.pi * (90 * np.exp(-t * 8) + 40) * t) * np.exp(-t * 12)
    fizz = hp(rng.standard_normal(n), 5000) * np.exp(-t * 6) * 0.25
    return crack * 0.9 + thump * 0.7 + fizz


def kick():
    n = int(SR * 0.35)
    t = t_(n)
    return np.sin(2 * np.pi * (48 + 70 * np.exp(-t * 30)) * t) * np.exp(-t * 9)


def clap():
    n = int(SR * 0.2)
    t = t_(n)
    return bp(rng.standard_normal(n), 900, 3500) * (np.exp(-t * 30) + 0.3 * np.exp(-t * 9))


def shaker():
    n = int(SR * 0.08)
    t = t_(n)
    return hp(rng.standard_normal(n), 6000) * np.exp(-t * 50)


# ---- counter ticks: one per 50 downloads, rising in pitch, following the counter's ease-out
scale = [0, 2, 4, 7, 9]
for k in range(1, 21):
    target = k / 20
    cp = 1 - (1 - target) ** 0.25  # inverse of n = 1 - (1 - cp)^4
    at = COUNT0 + cp * (PLUS - COUNT0)
    if at >= PLUS - 0.03:
        continue
    m = 72 + 12 * (k // 5) + scale[k % 5] - 12
    place(bell(m, 0.35, 0.6), at, pan=0.3 * np.sin(k), gain=0.22)
place(pad([60, 64, 67], PLUS - COUNT0 + 0.3), COUNT0, gain=0.18)
sw = int(SR * (PLUS - COUNT0))
swell = bp(rng.standard_normal(sw), 400, 4000) * np.linspace(0, 1, sw) ** 2.5
place(swell, COUNT0, gain=0.07)

# ---- the "+": confetti pop and a bell chord
place(popper(), PLUS - 0.01, -0.4, 0.8)
place(popper(), PLUS + 0.02, 0.4, 0.8)
for i, m in enumerate([72, 76, 79, 84, 88]):
    place(bell(m, 3.0), PLUS + i * 0.035, pan=(i - 2) * 0.25, gain=0.2)

# ---- groove under the words and the thank-you: I - V - vi - IV, plucked, with a soft kick
chords = [[60, 64, 67], [55, 59, 62], [57, 60, 64], [53, 57, 60]]
start = PLUS + BEAT
bar = 0
while start + bar * 4 * BEAT < END:
    c0 = start + bar * 4 * BEAT
    ch = chords[bar % 4]
    place(pad([m - 12 for m in ch] + [ch[0]], 4 * BEAT + 0.3), c0, gain=0.16)
    place(pluck(ch[0] - 24, 1.6), c0, gain=0.35)
    for beat in range(4):
        at = c0 + beat * BEAT
        if at >= END - 0.05:
            break
        place(kick(), at, gain=0.45)
        if beat % 2:
            place(clap(), at, 0.1, 0.18)
        for half in (0, 0.5):
            place(shaker(), at + half * BEAT, -0.3 if half else 0.3, 0.06)
        arp = [ch[0] + 12, ch[1] + 12, ch[2] + 12, ch[1] + 12][beat]
        place(pluck(arp, 0.6), at + 0.5 * BEAT, pan=0.35 * (1 if beat % 2 else -1), gain=0.16)
    bar += 1

# ---- end card: bells and a second pop with the second burst
for i, m in enumerate([60, 67, 72, 76, 79, 84]):
    place(bell(m, 3.2), END + i * 0.05, pan=(i - 2.5) * 0.2, gain=0.2)
place(pad([48, 55, 60, 64], DUR - END), END, gain=0.2)
place(popper(), END + 0.5, -0.4, 0.6)
place(popper(), END + 0.53, 0.4, 0.6)


# ---- voice
def voice(models, text, name, speed, cache):
    key = hashlib.sha1(f"{name}|{speed}|{text}".encode()).hexdigest()[:12]
    path = os.path.join(cache, f"{key}.wav")
    if os.path.exists(path):
        s, _ = sf.read(path)
    else:
        from kokoro_onnx import Kokoro

        k = Kokoro(f"{models}/kokoro-v1.0.onnx", f"{models}/voices-v1.0.bin")
        s, sr = k.create(text, voice=name, speed=speed, lang="en-us")
        s = resample_poly(s, SR, sr)
        idx = np.where(np.abs(s) > 0.02)[0]
        s = s[max(0, idx[0] - 200) : idx[-1] + 2400]
        os.makedirs(cache, exist_ok=True)
        sf.write(path, s, SR)
    s = s + 0.35 * hp(s, 2500)
    return np.tanh(s / (np.max(np.abs(s)) + 1e-9) * 1.4) * 0.6


models, out_wav, out_srt = sys.argv[1], sys.argv[2], sys.argv[3]
name = sys.argv[4] if len(sys.argv) > 4 else "af_bella"
cache = os.path.join(os.path.dirname(__file__), "..", "video", "vo-promo")
LINES = [
    ("We just hit one thousand downloads on Google Play!", SUB, 1.0, "We just hit 1,000+ downloads on Google Play!"),
    ("Thank you, everyone!", THANKS + 0.1, 1.0, None),
    ("OfflineMate. Private A.I. that works offline.", END + 0.3, 1.0, "OfflineMate. Private AI that works offline."),
]
cues = []
prev_end = 0
for text, at, speed, shown in LINES:
    v = voice(models, text, name, speed, cache)
    at = max(at, prev_end + 0.15)
    i, j = int(at * SR), min(N, int(at * SR) + len(v))
    L[i:j] *= 0.7
    R[i:j] *= 0.7
    place(v, at)
    prev_end = at + len(v) / SR
    cues.append((at, prev_end, shown or text))

fade = np.ones(N)
fs = int((DUR - 0.8) * SR)
fade[fs:] = np.linspace(1, 0, N - fs) ** 2
mix = np.stack([L * fade, R * fade], axis=1)
mix = np.tanh(mix / (np.max(np.abs(mix)) + 1e-9) * 1.2) * 0.85
sf.write(out_wav, mix, SR, subtype="PCM_24")


def ts(x):
    ms = int(round(x * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


with open(out_srt, "w", encoding="utf-8", newline="\n") as f:
    for k, (a, e, text) in enumerate(cues, 1):
        f.write(f"{k}\n{ts(a)} --> {ts(max(e, a + 1.0))}\n{text}\n\n")
print("wrote", out_wav, out_srt)
for a, e, text in cues:
    print(f"{a:6.2f}-{e:6.2f} {text}")
