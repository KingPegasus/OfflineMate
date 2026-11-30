"""Cut a timeline's screen track from the raw emulator clips.

usage: python uc_screen.py <timeline.json>
Reads timeline["clips"]: [{"src": "raw/uc/alarm.mp4", "from": 1.2, "to": 9.8, "hold": 2.5, "holdEnd": 0}],
in playback order. "hold" freezes the clip's first frame for that many seconds before it plays (used under the
hook line); "holdEnd" freezes the last frame. "fade" fades into the clip from the one before it, over that many
seconds and without changing the length, for example so the photo picker doesn't flash when it closes. Clips play at real speed unless "speed" is set. Writes timeline["screen"] as all-intra
H.264 so the page can seek any frame exactly. Env: FFMPEG.
"""
import json, os, pathlib, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
FF = os.environ.get("FFMPEG", "ffmpeg")


def cfr(src):
    """screenrecord writes variable frame rate; convert once to constant 30 fps so trims keep time."""
    src = ROOT / src
    out = src.with_name(src.stem + "-cfr.mp4")
    if not out.exists() or out.stat().st_mtime < src.stat().st_mtime:
        subprocess.run([FF, "-y", "-loglevel", "error", "-i", str(src), "-vf", "fps=30,format=yuv420p",
                        "-c:v", "libx264", "-preset", "fast", "-crf", "12", str(out)], check=True)
    return out


def duration(c):
    return (c["to"] - c["from"]) / c.get("speed", 1) + c.get("hold", 0) + c.get("holdEnd", 0)


def main(tl_path):
    tl = json.loads(pathlib.Path(tl_path).read_text(encoding="utf-8"))
    inputs, parts = [], []
    for i, c in enumerate(tl["clips"]):
        inputs += ["-i", str(cfr(c["src"]))]
        # "speed" (optional, default 1) plays the clip faster, e.g. 2 for typing in a fast reel.
        f = f"[{i}:v]trim={c['from']}:{c['to']},setpts=(PTS-STARTPTS)/{c.get('speed', 1)}"
        nxt = tl["clips"][i + 1].get("fade", 0) if i + 1 < len(tl["clips"]) else 0
        start, stop = c.get("hold", 0), c.get("holdEnd", 0) + nxt  # nxt: the last frame, while it fades out
        if start or stop:
            # Constant frame rate first, and both ends in one tpad: otherwise ffmpeg drops the end one.
            f += f",fps=30,tpad=start_mode=clone:start_duration={start}:stop_mode=clone:stop_duration={stop}"
        parts.append(f + f",fps=30,settb=1/30,setpts=N[s{i}]")
    joined, length = "s0", duration(tl["clips"][0])
    for i, c in enumerate(tl["clips"][1:], 1):
        if c.get("fade"):
            parts.append(f"[{joined}][s{i}]xfade=transition=fade:duration={c['fade']}:offset={length:.3f},fps=30,settb=1/30,setpts=N[j{i}]")
        else:
            parts.append(f"[{joined}][s{i}]concat=n=2:v=1:a=0,fps=30,settb=1/30,setpts=N[j{i}]")
        joined, length = f"j{i}", length + duration(c)
    graph = ";".join(parts) + f";[{joined}]fps=30,format=yuv420p[v]"
    out = ROOT / tl["screen"]
    out.parent.mkdir(parents=True, exist_ok=True)
    # All-intra (-g 1) so the browser seeks straight to each frame.
    subprocess.run([FF, "-y", "-loglevel", "error", *inputs, "-filter_complex", graph, "-map", "[v]",
                    "-c:v", "libx264", "-preset", "fast", "-crf", "16", "-g", "1", "-pix_fmt", "yuv420p", str(out)], check=True)
    print("wrote", out.relative_to(ROOT))


if __name__ == "__main__":
    main(sys.argv[1])
