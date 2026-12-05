"""Soundtrack and captions for the gold promo video (video/promo.html): a riser, a drop on the first cut,
a 128 bpm beat with a whoosh on every cut, short voice lines and an end hit.

    python promo_audio.py <kokoro-models-dir> <out.wav> <out.srt> [voice] [--spec video/shorts/alarm.json]

With --spec, it makes the soundtrack for a short in video/short.html instead: same sounds, the spec's cuts,
end card and voice lines, and no break.

Everything is generated here (no samples). The voice is Kokoro (Apache-2.0); lines are cached in
video/vo-promo/ by text and voice. Loudness is set when the video is muxed (ffmpeg loudnorm, -14 LUFS).
The scene times must match SCENES in video/promo.html.
"""
import hashlib
import os
import sys

import numpy as np
import soundfile as sf
from scipy.signal import butter, resample_poly, sosfilt

SR = 48000
DUR = 30.0
BPM = 128
BEAT = 60 / BPM
DROP = 2.5


def b(n):
    return DROP + n * BEAT


CUTS = [b(n) for n in (0, 6, 13, 19, 25, 31, 38, 42)]  # scene changes after the hook
END = b(47)  # end card
# (text, start, speed). Each starts just after its scene's cut.
LINES = [  # speeds slowed about 10% on 2026-12-04: the first cut was too fast to follow
    ("No signal?", 0.32, 0.95),
    ("Still got answers!", b(0) + 0.1, 1.0),
    ("Snap a photo. Ask about it.", b(6) + 0.1, 1.03),
    ("Scan a code.", b(13) + 0.1, 1.0),
    ("Set reminders.", b(19) + 0.1, 1.0),
    ("Plan your week.", b(25) + 0.1, 1.0),
    ("It remembers for you.", b(31) + 0.1, 1.0),
    ("All on your phone.", b(38) + 0.1, 1.0),
    ("No account needed.", b(42) + 0.1, 1.0),
    ("OfflineMate.", END + 0.4, 0.92),
]

BREAK = (b(34), b(38))  # the kick drops out for a bar before "All on your phone"
RING = False
if "--spec" in sys.argv:
    import json

    k = sys.argv.index("--spec")
    spec = json.load(open(sys.argv[k + 1], encoding="utf-8"))
    del sys.argv[k : k + 2]
    CUTS = [b(sc["beats"][0]) for sc in spec["scenes"]]
    END = b(spec["end"]["beat"])
    DUR = END + spec["end"]["length"]
    at = {"end": END + 0.4, **{f"b{n}": b(n) + 0.1 for n in range(64)}}
    LINES = [(text, at[when] if isinstance(when, str) else when, speed) for text, when, speed in spec["lines"]]
    BREAK = (END, END)
    RING = spec.get("icon") == "alarm"

rng = np.random.default_rng(7)
N = int(SR * DUR)
L = np.zeros(N)
R = np.zeros(N)


def t_(n):
    return np.arange(n) / SR


def lp(x, fc, order=2):
    return sosfilt(butter(order, fc, "low", fs=SR, output="sos"), x)


def hp(x, fc, order=2):
    return sosfilt(butter(order, fc, "high", fs=SR, output="sos"), x)


def bp(x, lo, hi, order=2):
    return sosfilt(butter(order, [lo, hi], "band", fs=SR, output="sos"), x)


def place(sig, at, pan=0.0, gain=1.0, bufL=None, bufR=None):
    bufL = L if bufL is None else bufL
    bufR = R if bufR is None else bufR
    i = int(at * SR)
    if i >= N or i < 0:
        return
    sig = sig[: N - i] * gain
    bufL[i : i + len(sig)] += sig * (1 - max(0, pan))
    bufR[i : i + len(sig)] += sig * (1 + min(0, pan))


def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def saw(f, n, detune=0.0):
    ph = np.cumsum(np.full(n, f * (1 + detune)) / SR)
    return 2 * (ph % 1) - 1


def sweep_noise(length, f0, f1, power=1.5):
    n = int(SR * length)
    src = rng.standard_normal(n)
    out = np.zeros(n)
    for k in range(0, n, 1200):
        seg = slice(k, min(n, k + 1200))
        fc = f0 + (k / n) ** power * (f1 - f0)
        out[seg] = bp(src, max(40, fc * 0.6), min(fc * 1.6, 20000))[seg]
    return out


def riser(at, length, gain):
    if length <= 0:
        return
    n = int(SR * length)
    r = sweep_noise(length, 300, 9000, 2.2) * (t_(n) / length) ** 2
    place(r, at, -0.2, gain)
    place(r, at + 0.01, 0.2, gain)


def whoosh(at, gain=0.45):
    ln = 0.3
    w = sweep_noise(ln, 400, 8400) * np.sin(np.pi * np.linspace(0, 1, int(SR * ln))) ** 2
    place(w, at - ln, -0.4, gain)
    place(w, at - ln + 0.02, 0.4, gain)


def boom(at, gain=0.7):
    ln = int(SR * 1.6)
    f = 34 + 36 * np.exp(-t_(ln) * 9)
    place(np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t_(ln) * 2.4), at, 0, gain)
    ln = int(SR * 1.8)
    for pan in (-0.3, 0.3):
        place(hp(rng.standard_normal(ln), 5000) * np.exp(-t_(ln) * 2.8), at, pan, 0.11)


def kick():
    ln = int(SR * 0.4)
    f = 48 + 110 * np.exp(-t_(ln) * 32)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t_(ln) * 7)
    click = hp(rng.standard_normal(ln), 3000) * np.exp(-t_(ln) * 300) * 0.3
    return np.tanh((body + click) * 1.6)


def clap():
    ln = int(SR * 0.25)
    env = np.zeros(ln)
    for d in (0, 0.011, 0.022):
        i = int(d * SR)
        env[i:] += np.exp(-t_(ln - i) * 38)
    return bp(rng.standard_normal(ln), 900, 6000) * env * 0.5


def hat(open_=False):
    ln = int(SR * (0.18 if open_ else 0.05))
    return hp(rng.standard_normal(ln), 8000) * np.exp(-t_(ln) * (18 if open_ else 90))


# ---- intro (0 to the drop): riser, a pulsing synth climbing, faster ticks, the signal dropping out
riser(0, DROP, 0.22)
n = int(SR * DROP)
pulse = np.zeros(n)
for k in range(int((DROP - 0.05) / (BEAT / 2)) + 1):
    at = k * BEAT / 2
    ln = int(SR * BEAT / 2 * 0.8)
    f = hz(45) * 2 ** ((at / DROP) * 7 / 12)
    s = (saw(f, ln) + saw(f, ln, 0.006)) * np.exp(-t_(ln) * 7)
    i = int(at * SR)
    pulse[i : i + ln] += s[: max(0, n - i)]
place(lp(pulse, 2500) * 0.16 * (0.4 + 0.6 * t_(n) / DROP), 0)
for at in np.concatenate([np.arange(0, DROP - BEAT, BEAT / 4), np.arange(DROP - BEAT, DROP - 0.02, BEAT / 8)]):
    ln = int(SR * 0.03)
    place(hp(rng.standard_normal(ln), 7000) * np.exp(-t_(ln) * 160), at, 0.3 if int(at / (BEAT / 4)) % 2 else -0.3, 0.09 + 0.1 * at / DROP)
ln = int(SR * 0.45)
blip = np.sin(2 * np.pi * np.cumsum(np.linspace(1400, 180, ln)) / SR) * np.exp(-t_(ln) * 6)
place(blip, 1.3, 0, 0.16)
place(blip, 1.42, 0.5, 0.06)
if RING:  # an alarm clock's double beep while the icon rings
    ln = int(SR * 0.07)
    beep = np.sin(2 * np.pi * 2100 * t_(ln)) * np.minimum(1, (ln - np.arange(ln)) / 300) * np.minimum(1, np.arange(ln) / 100)
    for at in (0.75, 0.88, 1.35, 1.48, 1.95, 2.08):
        place(beep, at, 0.15, 0.09)

# ---- cuts: a whoosh into every scene, the big drop at the first, a lighter hit at the others
for c in CUTS:
    whoosh(c)
boom(DROP, 0.7)
for c in CUTS[1:]:
    ln = int(SR * 0.5)
    place(np.sin(2 * np.pi * np.cumsum(46 + 30 * np.exp(-t_(ln) * 14)) / SR) * np.exp(-t_(ln) * 7), c, 0, 0.3)

# ---- beat from the drop to the end card. A short break before "All on your phone": the kick drops out
# for a bar while a riser builds, then comes back on the cut.
beats = np.arange(DROP, END - 0.01, BEAT)
pump = np.ones(N)
for j, t0 in enumerate(beats):
    in_break = BREAK[0] <= t0 < BREAK[1]
    if not in_break:
        place(kick(), t0, 0, 0.62)
        i = int(t0 * SR)
        ln = min(int(SR * BEAT), N - i)
        pump[i : i + ln] = np.minimum(pump[i : i + ln], 0.35 + 0.65 * np.clip(t_(ln) / (BEAT * 0.7), 0, 1))
        if j % 2 == 1:
            place(clap(), t0, 0, 0.5)
    else:
        if j % 2 == 1:
            place(clap(), t0, 0, 0.3)
    place(hat(open_=True), t0 + BEAT / 2, 0.25, 0.1)
    place(hat(), t0 + BEAT / 4, -0.25, 0.06)
    place(hat(), t0 + 3 * BEAT / 4, -0.25, 0.06)
riser(BREAK[0], BREAK[1] - BREAK[0], 0.2)
# snare roll into the break's end
for k in range(16 if BREAK[1] > BREAK[0] else 0):
    at = BREAK[1] - BEAT * 2 + k * BEAT / 8
    place(clap(), at, 0, 0.12 + 0.02 * k)

# music bed (ducked by the kick): offbeat bass and chord stabs, Am - F - C - G
mL = np.zeros(N)
mR = np.zeros(N)
roots = [45, 41, 48, 43]
chords = [[57, 60, 64, 69], [53, 57, 60, 65], [55, 60, 64, 67], [55, 59, 62, 67]]
for j, t0 in enumerate(beats):
    bar = int(j // 4) % 4
    ln = int(SR * BEAT * 0.45)
    bs = lp(saw(hz(roots[bar]), ln) + saw(hz(roots[bar]) * 2, ln, 0.004) * 0.4, 600) * np.exp(-t_(ln) * 5)
    place(bs, t0 + BEAT / 2, 0, 0.32, mL, mR)
    if j % 4 in (0, 3):
        ln = int(SR * BEAT * (1.5 if j % 4 == 0 else 0.4))
        st = np.zeros(ln)
        for m in chords[bar]:
            for d in (-0.008, 0, 0.008):
                st += saw(hz(m), ln, d)
        st = lp(st, 3200) * np.exp(-t_(ln) * 3.5) * 0.045
        place(st, t0, -0.1, 1.0, mL, mR)
# a lead hook every other bar (A minor pentatonic), off in the break
hook = [69, 72, 74, 76, 74, 72]
for j, t0 in enumerate(beats):
    if (j // 4) % 2 == 1 and j % 4 == 0 and not (BREAK[0] <= t0 < BREAK[1]):
        for k, m in enumerate(hook):
            ln = int(SR * BEAT / 2 * 0.9)
            nt = lp(saw(hz(m), ln) + saw(hz(m), ln, 0.005), 4200) * np.exp(-t_(ln) * 4) * 0.05
            place(nt, t0 + k * BEAT / 2, 0.15, 1.0, mL, mR)
L += mL * pump
R += mR * pump

# ---- end card: a big hit and a held chord that fades out
boom(END, 0.65)
whoosh(END)
ln = int(SR * (DUR - END))
hold = np.zeros(ln)
for m in [57, 60, 64, 69, 72]:
    for d in (-0.006, 0, 0.006):
        hold += saw(hz(m), ln, d)
hold = lp(hold, 2400) * 0.03 * np.minimum(1, t_(ln) / 0.05) * np.exp(-t_(ln) * 0.5)
place(hold, END, -0.1)
place(hold, END + 0.012, 0.1)
ln = int(SR * 0.4)
place(lp(saw(hz(33), ln), 300) * np.exp(-t_(ln) * 3), END, 0, 0.4)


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
    s = s + 0.35 * hp(s, 2500)  # presence
    return np.tanh(s / (np.max(np.abs(s)) + 1e-9) * 1.4) * 0.6


models, out_wav, out_srt = sys.argv[1], sys.argv[2], sys.argv[3]
name = sys.argv[4] if len(sys.argv) > 4 else "af_bella"
cache = os.path.join(os.path.dirname(__file__), "..", "video", "vo-promo")
cues = []
for text, at, speed in LINES:
    v = voice(models, text, name, speed, cache)
    i, j = int(at * SR), min(N, int(at * SR) + len(v))
    L[i:j] *= 0.75
    R[i:j] *= 0.75
    place(v, at)
    cues.append((at, at + len(v) / SR, text))

fade = np.ones(N)
fs = int((DUR - 1.2) * SR)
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
