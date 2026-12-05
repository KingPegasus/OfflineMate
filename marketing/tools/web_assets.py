"""Export marketing renders into website/ (screenshots, OG image, videos) and docs/media/ (README images).

usage: python web_assets.py [images|video|uses|readme|all]
  images  website screenshots and OG image        video   the demo video, its poster and captions
  uses    the short use-case videos               readme  docs/media/ images and demo.gif
Run from anywhere; paths are relative to the repo. Needs Pillow (with WebP) and ffmpeg (FFMPEG env var,
else imageio-ffmpeg's bundled binary).
"""
import os, pathlib, subprocess, sys
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / "marketing" / "out"
WEB = ROOT / "website"

FRAMES = ["chat", "chat-new", "notes", "onboarding", "picker", "help", "settings", "tools-chat", "photo-chat"]
TABLET_FRAMES = ["chat", "notes", "picker", "settings", "photo-chat"]
# Foldable (0.14.0): unfolded and half-opened inner screen (2208x1840), and the cover screen (1080x2092).
FOLD_FRAMES = {"fold-open-photo": (1320, 1200), "fold-half-notes": (1320, 1200), "fold-cover-photo": (480, 930)}


USES = ["photo", "note-add", "note-recall", "alarm", "calendar", "contact", "weather"]
# The GIF, from the vertical demo video: airplane mode and an answer, then a photo question. It skips the bright photo
# picker and fades between the two parts, because brightness changes look more sudden at 10 frames a second.
GIF_PARTS = [(5.4, 17.0), (19.3, 26.6)]
GIF_FADE = 0.6


def ffmpeg():
    if os.environ.get("FFMPEG"):
        return os.environ["FFMPEG"]
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def images():
    (WEB / "screenshots").mkdir(exist_ok=True)
    for name in FRAMES:
        im = Image.open(OUT / "web" / f"frame-{name}.png").convert("RGBA")
        im = im.resize((480, 990), Image.LANCZOS)          # shown at ~300-460 CSS px; 480 covers 1.5x screens
        dst = WEB / "screenshots" / f"{name}.webp"
        im.save(dst, "WEBP", quality=82, method=6)
        print("wrote", dst.relative_to(ROOT), dst.stat().st_size // 1024, "KB")
    for name in TABLET_FRAMES:
        im = Image.open(OUT / "web" / f"frame-tablet-{name}.png").convert("RGBA")
        im = im.resize((1600, 1100), Image.LANCZOS)        # shown up to ~1000 CSS px wide (chat) or ~500 (pair)
        dst = WEB / "screenshots" / f"tablet-{name}.webp"
        im.save(dst, "WEBP", quality=82, method=6)
        print("wrote", dst.relative_to(ROOT), dst.stat().st_size // 1024, "KB")
    for name, size in FOLD_FRAMES.items():
        im = Image.open(OUT / "web" / f"frame-{name}.png").convert("RGBA").resize(size, Image.LANCZOS)
        dst = WEB / "screenshots" / f"{name}.webp"
        im.save(dst, "WEBP", quality=82, method=6)
        print("wrote", dst.relative_to(ROOT), dst.stat().st_size // 1024, "KB")
    og = Image.open(OUT / "web" / "og-image.png").convert("RGB")
    og.save(WEB / "og-image.jpg", "JPEG", quality=86, optimize=True, progressive=True)
    print("wrote website/og-image.jpg", (WEB / "og-image.jpg").stat().st_size // 1024, "KB")


def video():
    media = WEB / "media"; media.mkdir(exist_ok=True)
    # The website's tour video is the 30-second gold promo (out/promo/); the file names stay "offlinemate-demo".
    src = OUT / "promo" / "offlinemate-promo-1920x1080.mp4"
    ff = ffmpeg()
    run = lambda *a: subprocess.run([ff, "-y", "-loglevel", "error", *a], check=True)
    # 1280x720 is plenty for the page's video box; keep audio (the player starts muted).
    # The promo is full-range (yuvj420p); Chrome couldn't decode a full-range VP9 file, so convert to TV range.
    vf = "scale=1280:-2:flags=lanczos:out_range=tv,format=yuv420p"
    run("-i", str(src), "-vf", vf, "-c:v", "libx264", "-preset", "slow", "-crf", "24",
        "-profile:v", "high", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
        str(media / "offlinemate-demo.mp4"))
    run("-i", str(src), "-vf", vf, "-c:v", "libvpx-vp9", "-pix_fmt", "yuv420p", "-b:v", "0", "-crf", "36",
        "-row-mt", "1", "-deadline", "good", "-cpu-used", "2", "-c:a", "libopus", "-b:a", "96k",
        str(media / "offlinemate-demo.webm"))
    # Poster: the photo answer ("Snap it. Ask it." and the latte's price).
    run("-ss", "8.0", "-i", str(src), "-frames:v", "1", "-vf", "scale=1280:-2", "-q:v", "3", str(media / "demo-poster.jpg"))
    # WebVTT captions for the <track> element, converted from the .srt.
    to_vtt(OUT / "promo" / "offlinemate-promo.en.srt", media / "offlinemate-demo.en.vtt")
    for f in ("offlinemate-demo.mp4", "offlinemate-demo.webm", "demo-poster.jpg", "offlinemate-demo.en.vtt"):
        print("wrote", f"website/media/{f}", (media / f).stat().st_size // 1024, "KB")


def to_vtt(srt, vtt):
    text = srt.read_text(encoding="utf-8")
    lines = [l.replace(",", ".") if "-->" in l else l for l in text.splitlines()]
    vtt.write_text("WEBVTT\n\n" + "\n".join(lines) + "\n", encoding="utf-8", newline="\n")


def uses():
    """The gold shorts (out/shorts/, tools/short-build.sh), square. The poster is a frame of the reply scene."""
    dst = WEB / "media" / "uses"; dst.mkdir(parents=True, exist_ok=True)
    src = OUT / "shorts"
    for name in USES:
        video = src / f"offlinemate-{name}-short-1080x1080.mp4"
        subprocess.run([ffmpeg(), "-y", "-loglevel", "error", "-i", str(video),
                        "-vf", "scale=720:720:flags=lanczos:out_range=tv,format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-crf", "24",
                        "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart",
                        str(dst / f"{name}.mp4")], check=True)
        frame = dst / f"{name}-poster.png"
        subprocess.run([ffmpeg(), "-y", "-loglevel", "error", "-ss", "7.5", "-i", str(video), "-frames:v", "1",
                        "-update", "1", str(frame)], check=True)
        Image.open(frame).convert("RGB").resize((720, 720), Image.LANCZOS).save(
            dst / f"{name}-poster.webp", "WEBP", quality=82, method=6)
        frame.unlink()
        to_vtt(src / f"offlinemate-{name}-short.en.srt", dst / f"{name}.en.vtt")
        print("wrote", f"website/media/uses/{name}.mp4", (dst / f"{name}.mp4").stat().st_size // 1024, "KB")


def readme():
    docs = ROOT / "docs" / "media"
    frame = lambda n: Image.open(OUT / "web" / f"frame-{n}.png").convert("RGBA")
    fit = lambda im, w: im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)

    def save(im, name):
        im.save(docs / name, optimize=True)  # full colour: 256 colours lose the cards and button outlines
        print("wrote", f"docs/media/{name}", im.size, (docs / name).stat().st_size // 1024, "KB")

    def row(images, name, gap=24):
        h = max(i.height for i in images)
        out = Image.new("RGBA", (sum(i.width for i in images) + gap * (len(images) - 1), h))
        x = 0
        for i in images:
            out.paste(i, (x, (h - i.height) // 2)); x += i.width + gap
        save(out, name)

    row([fit(frame(n), 520) for n in ("chat", "photo-chat", "tools-chat")], "phones.png")
    save(fit(frame("tablet-photo-chat"), 1400), "tablet.png")
    row([fit(frame("fold-open-photo"), 1080), fit(frame("fold-cover-photo"), 480)], "foldable.png")
    (a, b), (c, d) = GIF_PARTS
    subprocess.run([ffmpeg(), "-y", "-loglevel", "error", "-i", str(OUT / "offlinemate-demo-1080x1920.mp4"),
                    "-filter_complex",
                    f"[0:v]split[x][y];[x]trim={a}:{b},setpts=PTS-STARTPTS[p1];[y]trim={c}:{d},setpts=PTS-STARTPTS[p2];"
                    f"[p1][p2]xfade=transition=fade:duration={GIF_FADE}:offset={b - a - GIF_FADE:.2f},"
                    "fps=10,scale=480:-1:flags=lanczos,split[g][h];[g]palettegen=max_colors=160:stats_mode=full[p];"
                    "[h][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle", str(docs / "demo.gif")], check=True)
    print("wrote docs/media/demo.gif", (docs / "demo.gif").stat().st_size // 1024, "KB")


if __name__ == "__main__":
    what = sys.argv[1] if len(sys.argv) > 1 else "all"
    if what in ("images", "all"): images()
    if what in ("video", "all"): video()
    if what in ("uses", "all"): uses()
    if what in ("readme", "all"): readme()
