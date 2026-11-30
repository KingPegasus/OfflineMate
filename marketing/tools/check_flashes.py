"""Check finished videos for flashes, dark blinks (such as a single black frame) and sudden jumps in brightness.

usage: python check_flashes.py video.mp4 [more videos]
Needs numpy and ffmpeg (FFMPEG env var, else "ffmpeg"). Exits with 1 if it finds a flash or a dark blink.
It compares each frame's average brightness (0-255), so it can miss small flashes. Watch the video as well.
"""
import os
import subprocess
import sys

import numpy as np

FPS = 30
FLASH = 12  # brighter than both the half second before and the half second after
BLINK = 2.5  # darker than the frames on both sides
JUMP = 6  # a big change between two frames (listed, but doesn't fail the check)


def brightness(path):
    run = subprocess.run(
        [os.environ.get("FFMPEG", "ffmpeg"), "-loglevel", "error", "-i", path,
         "-vf", f"fps={FPS},scale=48:48,format=gray", "-f", "rawvideo", "-"],
        capture_output=True, check=True)
    frames = np.frombuffer(run.stdout, np.uint8).reshape(-1, 48 * 48).mean(1)
    if len(frames) < 3:
        sys.exit(f"{path}: no video frames found")
    return frames


def check(path):
    a, half = brightness(path), FPS // 2
    at = lambda i: round(i / FPS, 2)
    flashes, blinks = [], []
    for i in range(1, len(a) - 1):
        before, after = a[max(0, i - half):i], a[i + 1:i + 1 + half]
        if a[i] >= max(before.max(), after.max()) and min(a[i] - before.min(), a[i] - after.min()) > FLASH:
            flashes.append(at(i))
        if min(a[i - 1], a[i + 1]) - a[i] > BLINK:
            blinks.append(at(i))
    jumps = [at(i + 1) for i, d in enumerate(np.abs(np.diff(a))) if d > JUMP]
    print(f"{path}: {len(a)} frames | flashes at {flashes} | dark blinks at {blinks} | jumps at {jumps}")
    return not flashes and not blinks


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    sys.exit(0 if all([check(p) for p in sys.argv[1:]]) else 1)
