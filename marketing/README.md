# OfflineMate marketing media

Source and build scripts for the demo video, website images and Play Store graphics. Everything is made from real emulator recordings of the release build, plus code-generated backgrounds, captions and music.

## What's here

| Path | What it is |
| --- | --- |
| `video/overlay.html` | The video's branded background, phone frame, captions and end card. Open it with `?f=vertical`, `?f=landscape` or `?f=square`, plus `&t=12` to see a moment. The screen area is transparent; the recording goes underneath. |
| `video/stills.html` | Gold theme since 0.15.0 (navy and blue on #ffcf3f, like the feature graphic), except the framed screens for the still-dark website (`device`, `tablet-device`). Template for store screenshots (`layout=store`, `tablet`), the social image (`og`), framed phone screens (`device`) and framed tablet screens (`tablet-device`). |
| `video/feature.html` | The Play feature graphic. Its layout rules are at the top of the file, and `tools/check-feature-graphic.mjs` checks most of them. |
| `video/shots/` | Clean emulator screenshots (1080×2400) used by the stills. |
| `video/shots/tools-chat.png` | One Lite chat using four tools (reminder, calendar, note, note search), for the website's "One chat, four tools" block. Captured with the emulator's display size reduced (`adb shell wm density 360`; undo with `wm density reset`) so all four exchanges fit, and status bar demo mode (9:41, battery only). It needs a calendar event tomorrow and a saved note that mentions "dentist". |
| `video/vo/` | Voiceover lines (Kokoro `af_heart`, Apache-2.0). |
| `tools/ui.sh` | adb helpers that tap the emulator by on-screen text. |
| `tools/build-screen.sh` | Cuts the 48.6-second screen track from the raw recordings. It plays at real speed, with pauses and waits for replies cut. The end card says "Waiting times shortened". |
| `tools/vo.py`, `tools/audio.py` | Voiceover and soundtrack (music and effects are generated in code, no samples). |
| `tools/render.mjs` | Renders the overlay with Playwright and composites the screen track with ffmpeg. |
| `tools/build-video.sh` | Renders all three formats and adds the soundtrack. |
| `tools/stills.mjs`, `tools/stills-jobs.json` | Renders the stills listed in the jobs file. |
| `tools/web_assets.py` | Makes the website and README copies: `images` (screenshots, OG image), `video` (the website's full tour: the gold promo, poster, captions), `uses` (short use-case videos, posters, captions), `readme` (`docs/media/` images and GIF), or `all`. |
| `out/` | The videos and captions. `out/store/` and `out/web/` are render intermediates (git-ignored) that `web_assets.py` and the copy step put into `website/` and `assets/play-store-listing/`. |
| `video/shots/tablet-*.png`, `video/shots/tablet7-*.png` | Tablet screenshots used by the 10-inch and 7-inch store stills: 2560×1600 on the Pixel Tablet emulator, and 1920×1200 on the same emulator set to a 7-inch size (`adb shell wm size 1920x1200` and `wm density 320`; undo with `wm size reset` and `wm density reset`). |
| `video/shots/settings.png`, `tablet-settings.png`, `tablet7-settings.png` | Settings with the info buttons (0.11.0): phone at the top of the screen, tablets scrolled so every option shows. Airplane mode on (it hides Android's satellite icon), status bar demo mode. |
| `video/shots/photo-chat.png` | Photo question on Standard (LFM 2.5 VL 1.6B), airplane mode on, battery-only demo status bar (0.12.0). The photo is a café menu board drawn with Pillow (`raw/cafe-menu.jpg`, 1200×900: "Corner Cafe", five hot drinks with prices), pushed to the emulator with `adb push … /sdcard/Pictures/` and a media scan, then picked in the photo picker. Question: "Which drink is cheapest, and how much is a latte?" |
| `video/shots/picker-lite.png`, `onboarding.png` | Retaken for 0.12.0: the Lite picker shows the image icon on LFM 2.5 VL 450M; setup shows sizes in GB. Airplane mode on (hides the satellite icon). |
| `video/shots/chat.png`, `tools-chat.png`, `tablet-chat.png`, `tablet7-chat.png` | Retaken for 0.12.0 so the composer shows the image button. Phone chat: Standard, Gemma 4 E2B. Tools chat: Lite, SmolLM2 135M, density 360 (move the "Dentist appointment" event to tomorrow 3–4 PM first). Tablets: Lite, LFM 2.5 350M. Airplane mode on, demo status bar. |
| `video/shots/tablet-photo-chat.png`, `tablet7-photo-chat.png` | Photo question on the tablet, Lite with LFM 2.5 VL 450M (0.12.0): "What drinks are on this menu, and how much is a latte?" The phone's "Which drink is cheapest…" got a wrong answer from the 450M model. The 7-inch shot is scrolled so the answer shows. |
| `video/shots/*` (0.14.0) | Retaken on the 0.14.0 release build, airplane mode on, demo status bar. Phone (`ops_pixel`, Balanced, LFM 2.5 VL 1.6B): `chat`, `chat-new` (Try asking), `photo-chat`, `notes`, `onboarding` (Choose a different model open), `picker` (Light: choose a model, Use Light), `help` (replaces `tools`), `settings`, `tools-chat` (density 360; needs an event tomorrow and the "Dentist" note). Tablet: `tablet-chat` (Light, LFM 2.5 350M), `tablet-photo-chat` and `tablet-picker` (LFM 2.5 VL 450M), `tablet-notes`, `tablet-settings`. Foldable (`ops_fold`, Light): `fold-open-photo` and `fold-half-notes` (inner screen, 2208×1840; half-open with `adb shell cmd device_state state 1`) and `fold-cover-photo` (cover screen, 1080×2092, `state 0`). The fold has two displays, so `screencap` needs `-d <id>` from `dumpsys SurfaceFlinger --display-id`. |
| `video/shots/*` (final 0.14.0) | Retaken with the final 0.14.0 release build. The shots in the row above were taken before deleting models and On-time reminders were added. Replaced: `picker`, `tablet-picker` (file sizes and Delete), `tablet-settings` (On-time reminders) and the three `fold-*` website shots (Balanced, LFM 2.5 VL 1.6B). New: `settings-options` (Settings scrolled to the options). The Play tablet and foldable screenshots are plain screens kept only in `assets/play-store-listing/screenshots/`, so the `tablet7-*`, `tablet-onboarding` and `tablet-settings-options` shots were removed. To take them, use `wm size` and `wm density` (see that folder's README). The app and its chats stay open when the size changes. On `ops_fold`, use `wm size 2208x1656` (4:3), `1840x1840` (1:1) or `1656x2208` (3:4) unfolded. For the cover screen, use `cmd device_state state 0`, then `wm size 1080x1728` (10:16). Reset everything afterwards, and convert the PNGs to RGB. Chat, photo, Notes, Help, phone Setup and the top of phone Settings look the same in the final build. The model list needs LFM 2.5 VL 450M downloaded but not in use: select it, take the screenshot, then Cancel. Tablet chat uses LFM 2.5 350M; photo, Setup and Settings use LFM 2.5 VL 450M. |
| `video/shots/tools-chat.png` (2026-12-01) | Retaken on the final 0.14.0 build, with On-time reminders on and "Team lunch" on the calendar for tomorrow. Ask about the dentist **first**. After the calendar question, the final build answered "1 event saved: dentist appointment…" in 4 of 4 tries. Notes, Help, the top of Settings, new chat and Setup (all phone) matched the final build (0 pixels more than 24 out of 255 apart), so they weren't replaced. Phone chat and photo chat differ only in the AI's wording, so they weren't replaced either. |
| `video/shots/tablet-chat.png`, `tablet-photo-chat.png`, `tablet-notes.png` (2026-12-01) | Retaken on the final 0.14.0 build (`ops_tablet`, 2560×1600, density 320, airplane mode on), with the three sample notes. Chat uses LFM 2.5 350M: "What did I save about the dentist?", then "Add a note to call Mom". Don't go back to the jet-lag question: its three answers were too weak for the top of the homepage. The photo question uses LFM 2.5 VL 450M and was right on the first try. Before using a picture, check that no message bubble cuts off its last word (see Known issues in the changelog). Taken at 16:10 to fit the website's tablet frame; the Play tablet pictures are 16:9. |
| `video/shots/chat.png`, `photo-chat.png`, `help.png`, `qr-chat.png`, `memories.png`, `notes.png`, `settings.png`, `settings-options.png` (2026-12-04) | Retaken on the 0.15.0 release build for the gold Play phone screenshots (`ops_pixel`, Balanced, LFM 2.5 VL 1.6B, airplane mode, demo status bar, Gboard disabled so no keyboard shows). New: `qr-chat` (a Wi-Fi QR code read in Chat) and `memories` (Notes → Memories with three memories: "I am vegetarian", the locker code, the sister's birthday). `settings-options` now shows Delete data and Backup. Save screenshots to `/data/local/tmp`, not `/sdcard`, or the photo picker lists them as the newest photo. Type "I am", not "I'm": the typing helper drops text before an apostrophe. |
| `../docs/foldable/*.webp` (2026-12-01) | The README's foldable screenshots, retaken on the final 0.14.0 build (`ops_fold`, Balanced, airplane mode on): unfolded (`state 2`), half-open (`state 1`; tabletop also needs `user_rotation 1` with auto-rotate off) and closed (`state 0`). The photo is attached and the question typed while closed, then it's unfolded and sent. Use Gboard: with it turned off, Android opens a full-screen voice keyboard that swallows the typing. Check each box's text before saving or sending. |
| `video/shots/*`, `../docs/foldable/*.webp` and the Play tablet and foldable screenshots (2026-12-05) | Retaken on the 0.15.0 release build (5c85955), airplane mode on, demo status bar. Why: the 0.14.0 chats still had the Send button, Notes showed the old numeric date, and the model lists had Cancel and Use Light (now one Close button) or Gemma. Phone (`ops_pixel`, Balanced): `chat-new`, `tools-chat` (density 360, "Team lunch" tomorrow 1–2 PM), `picker` (Balanced: choose a model). Tablet (`ops_tablet`, Light): `tablet-chat` (dentist, then "Add a note to call Mom"), `tablet-photo-chat`, `tablet-notes`, `tablet-settings`, `tablet-picker`, and the Play `tab10-01`…`03` (`wm size 2560x1440`, density 320) and `tab7-01`…`03` (`wm size 1920x1080`, density 280). Foldable (`ops_fold`, Balanced): `fold-open-photo`, `fold-cover-photo`, `fold-half-notes`, the six README pictures, and Play `fold-01`…`05` and `fold-07` (`fold-06` Settings was still current). On the fold, Gboard's "Try out your stylus" tutorial opens the first time the message box is tapped and takes the typing; tap Next to the end once. Close the keyboard with `input keyevent 111` before each screenshot, and tap Send by its content description. `stills.mjs` needs `PW_MODULE` and `PW_EXECUTABLE` set when Playwright isn't installed here. |
| `raw/` | Recordings and intermediates (git-ignored). |

## Outputs

- `out/offlinemate-demo-1080x1920.mp4`: vertical, for Reels, Shorts and Stories.
- `out/offlinemate-demo-1920x1080.mp4`: 16:9, for YouTube. Since 0.15.0 the website's full tour is the 30-second gold promo instead (`out/promo/offlinemate-promo-1920x1080.mp4`, poster from the frame at 8 s, captions from `out/promo/offlinemate-promo.en.srt`); `web_assets.py video` copies it to `website/media/offlinemate-demo.*`, keeping those file names.
- `out/offlinemate-demo-1080x1080.mp4`: square, for LinkedIn.
- `out/offlinemate-demo.en.srt`: captions, for all three.
- `out/ads/*-portrait-1200x1500.png`: 4:5 images for Google Ads, made from the `video/shots/` and `video/usecases/shots/` screenshots with `video/thumb.html` (`layout=portrait`). Not kept in git: run `node stills.mjs ad-portrait.json` in `tools/` to make them (last made 2026-12-06, from the 0.15.0 screenshots).
- `out/instagram/`: the Instagram Reels pack for 0.15.0: eight Reel covers (1080×1920, layout `reel` in `video/thumb.html`, which keeps the words and phone screen inside the profile grid's middle 3:4) and `README.md` with the posting order, captions and the AI-label steps. To remake the covers, run `node stills.mjs ig-covers.json` in `tools/`.
- `../assets/play-store-listing/`: Play Store graphics (copied from `out/store/`; see its README).
- `../website/media/`, `../website/screenshots/*.webp` (phone and `tablet-*`), `../website/og-image.jpg`: the website copies.
- `../website/media/uses/`: the seven gold shorts on the website's Videos page (720×720 H.264 from `out/shorts/`, posters from the frame at 7.5 s, captions converted from the SRTs). Made by `web_assets.py uses`. Also update their dates and lengths in `website/videos.html`.
- `../docs/media/`: README images. `social-preview.jpg` (1280×640, the `github-social-preview` job in `tools/stills-jobs.json`) is uploaded by hand in GitHub **Settings → General → Social preview**. `web_assets.py readme` makes the rest. `demo.gif` is from the vertical demo video: 5.4–17 s (airplane mode on, then an answer) and 19.3–26.6 s (a photo question), at 480 px (shown at 320), 10 fps. It skips the bright photo picker and fades between the two parts, because brightness changes look more sudden at 10 fps; the old GIF had two flashes. `phones.png` joins `out/web/frame-chat`, `frame-photo-chat` and `frame-tools-chat` at 520 px each; `tablet.png` is `frame-tablet-photo-chat` at 1400 px; `foldable.png` joins `frame-fold-open-photo` and `frame-fold-cover-photo`. They're larger than they're shown, so they stay sharp. Keep them in full colour: with 256 colours, the message cards and button outlines disappear.

## Script (48.6 s)

| Time | Caption | Voiceover | Screen |
| --- | --- | --- | --- |
| 0–5 | Your AI assistant, on your phone | "Meet OfflineMate. An AI assistant that runs right on your phone." | Chat screen |
| 5–9.6 | 01 Works in airplane mode | "Turn on airplane mode. It keeps working." | Quick settings, Airplane mode on |
| 9.6–17.2 | 02 Ask anything | "Ask anything. The answer is written on your device, not in the cloud." | "Give me 3 tips to beat jet lag" and the answer |
| 17.2–26.8 | 03 Ask about a photo | "Ask about a photo, like a menu. It's read right on your phone." | A menu is chosen; "Which drink is cheapest, and how much is a latte?" and the answer |
| 26.8–32 | 04 Set a reminder | "Set a reminder, just by asking." | "Remind me in 20 minutes to stretch" and the reply |
| 32–37.2 | 05 Notes stay private | "Save a note, and it stays on your phone." | A trip checklist is saved |
| 37.2–42.8 | 06 A size for your phone | "Pick the size that fits your phone, and delete models you don't need." | Sizes in Settings, then Light's model list with Delete |
| 42.8–48.6 | End card | "OfflineMate. Private A.I. that works offline. By Rhyme Solutions." | offlinemate.com, "Get it on Google Play", "Waiting times shortened" |

Every claim matches the app: the answers, reminder and note were all made with airplane mode on. Recorded on the final 0.15.0 release build (`ops_pixel`, Balanced, LFM 2.5 VL 1.6B, 2026-12-05). **On-time reminders** was on; when it's off, the reply also says Android may show the reminder late. The model list needs LFM 2.5 VL 450M downloaded but not in use. Clear the emulator's notifications first, and make sure the photo picker shows only test photos. Afterwards, delete the test reminders (force-stop the app, then remove its `expo.modules.notifications.SharedPreferencesNotificationsStore.xml` **only if it has nothing but your test reminders**) and restore the settings. **No flashes:** Android's quick settings panel and photo picker flash white while they open or close, so `build-screen.sh` cuts those moments and fades between the screens instead. The end card also stays just under fully opaque: otherwise Chrome saves those frames as RGB instead of RGBA, and ffmpeg outputs one black frame when the format changes. The old 35-second video had that blink and two flashes. Run `tools/check_flashes.py` on every finished video, and watch it too. On YouTube at https://youtu.be/ZSucbvOmYVk (uploaded 2026-12-06), replacing the 35-second video (https://youtu.be/_3OGRtLmc1U).

## Rebuild

Requirements: Node 24 with `playwright` (`npm i playwright && npx playwright install chromium`), and Python with `kokoro-onnx soundfile scipy imageio-ffmpeg pillow`. Set `PW_MODULE` to the playwright package if it isn't installed here, `PW_EXECUTABLE` to a Chrome or Chromium binary if that package's own browser isn't downloaded, and `FFMPEG` to an ffmpeg binary (imageio-ffmpeg ships one).

```bash
python tools/vo.py <kokoro-models-dir> video/vo     # kokoro-v1.0.onnx + voices-v1.0.bin
tools/build-screen.sh                               # needs raw/v1.mp4 to v5.mp4
python tools/audio.py video/vo raw/soundtrack.wav
tools/build-video.sh
python tools/check_flashes.py out/offlinemate-demo-*.mp4   # must find no flashes or dark blinks
python tools/make_icons.py   # every app, Play and website icon, and the feature graphic's white logo, from ../assets/logo-mark.png
rm -rf out/store   # stale renders with old file names would otherwise be copied below
cd tools && node stills.mjs stills-jobs.json && cd ..
# If a file was renamed or removed, delete its old copy from ../assets/play-store-listing/screenshots/ too.
# Look at the finished image too. It's copied only if the check passes.
(cd tools && node check-feature-graphic.mjs) && cp out/store/feature-graphic-1024x500.png ../assets/play-store-listing/
cp out/store/phone/*.png ../assets/play-store-listing/screenshots/phone/
# The tablet and foldable screenshots aren't made here: they're plain screens in ../assets/play-store-listing/screenshots/.
cd tools && node stills.mjs demo-thumb.json && cd ..   # YouTube thumbnail
python tools/web_assets.py all
python tools/check_flashes.py ../website/media/*.mp4 ../website/media/*.webm ../website/media/uses/*.mp4 ../docs/media/demo.gif
```

## Recording notes

- Emulator: AVD `ops_pixel` (Pixel 7 profile, 1080×2400, 8 GB RAM) with the release APK, app data cleared and the Lite model files restored.
- Status bar: demo mode (`settings put global sysui_demo_allowed 1`, then `com.android.systemui.demo` broadcasts for a 9:41 clock, full battery, Wi-Fi and hidden notifications).
- Gboard's floating toolbar covers the chat on the emulator, so the Gboard package was disabled during recording (`pm disable-user com.google.android.inputmethod.latin`) and text was typed with `adb shell input text`. Re-enable it with `pm enable`.
- Clips: `adb shell screenrecord --bit-rate 16000000`. screenrecord writes variable-frame-rate video, so `build-screen.sh` converts each clip to 30 fps before cutting.

## Gold promo video (0.15.0)

A fast 30-second promo for the Play listing and YouTube, in the gold, navy and blue of the feature graphic: "No signal?" with the signal bars dropping out, then a drop on "Still got answers." and one feature every few beats (photo question, QR code, reminder, calendar, memory), a quick montage, "No account needed." and an end card. Every clip is a real recording of the 0.15.0 release build on `ops_pixel` (Balanced, LFM 2.5 VL 1.6B), airplane mode on, On-time reminders on. Waiting times are cut, and the video says so.

| Output (`out/promo/`) | For |
| --- | --- |
| `offlinemate-promo-1920x1080.mp4` | Play promo video (YouTube), website |
| `offlinemate-promo-1080x1920.mp4` | Shorts, Reels, Stories |
| `offlinemate-promo-1080x1080.mp4` | LinkedIn, Instagram feed |
| `offlinemate-promo.en.srt` | Captions (the voiceover), for all three |
| `promo-thumb-youtube-1280x720.png` | YouTube thumbnail (`tools/promo-thumb.json`, from `video/shots/promo-menu.png`, a frame of the photo clip) |

- `tools/promo-record.sh <name> <new\|same> <none\|/sdcard/photo> "<prompt>"` records one clip into `raw/promo/`. Each clip is converted to 30 fps all-intra (`<name>-cfr.mp4`) so any frame can be sought. The photos (`raw/promo/cafe-menu.jpg`, `qr-wifi.png`) are drawn in code.
- `video/promo.html?f=<landscape|vertical|square>` is the template. `SCENES` holds each scene's beat, words and cut points in the clips (seconds in the `-cfr` files). Scenes start on the beat: 128 bpm, drop at 2.5 s.
- `tools/promo_audio.py <kokoro-models> <out.wav> <out.srt>` makes the soundtrack (generated in code, no samples) and the captions. The voice is Kokoro `af_bella` at about normal speed (faster lines were hard to follow), cached in `video/vo-promo/`. Its scene times must match `SCENES`.
- `tools/render-promo.mjs - <format> raw/promo/video-<format>.mp4 30` renders one format (paths are relative to `marketing/`). Then mux with `-af "loudnorm=I=-14:TP=-1:LRA=9" -c:v copy -c:a aac -b:a 256k -shortest -movflags +faststart` and run `tools/check_flashes.py`. Keep the phone in frame through every cut: an all-gold frame between two dark screens counts as a flash.

## Gold shorts (0.15.0)

The website's seven short videos, in the promo's gold style: a hook (a question and an icon), three scenes on the beat (128 bpm, drop at 2.5 s) and the end card, 14–15 s. Each uses one real recording from `raw/uc/` (see Use-case videos below for recording), made seekable as `raw/short/<id>-cfr.mp4` (`ffmpeg -i raw/uc/<id>.mp4 -vf fps=30,format=yuv420p -c:v libx264 -crf 14 -g 1`).

| Output (`out/shorts/`) | For |
| --- | --- |
| `offlinemate-<id>-short-1080x1920.mp4` | Reels, Shorts, Stories |
| `offlinemate-<id>-short-1080x1080.mp4` | LinkedIn, Instagram feed, the website (`web_assets.py uses`) |
| `offlinemate-<id>-short.en.srt` | Captions (the voice lines) |

- `video/shorts/<id>.json` holds the hook, each scene's words and cut points (`[clip, from, length]`, seconds in the `-cfr` file; add `"low"` to show the bottom of the screen while typing), the end card and the voice lines (`"b7"` means just after beat 7).
- `video/short.html?s=<id>&f=<vertical|square|landscape>` is the template, made from `video/promo.html`. The hook icons are in `ICONS`.
- `tools/short-build.sh <id>` makes the soundtrack (`promo_audio.py --spec`: the promo's sounds without its break, plus a double beep for the alarm), renders vertical and square (`render-promo.mjs short:<id>`) and muxes them. Then run `check_flashes.py`.
- Pick cut points from frames, not just the `.events` file. The Clock app scrolls for about 0.9 s after it opens, and going back from it shows a white frame.

## Use-case videos

Short videos that each show one real request from start to finish: the prompt typed on the phone, the real reply, and the result (the alarm in the Clock app, the note in the Notes tab). They're for Instagram Reels, YouTube (Shorts and the main channel) and LinkedIn. Big captions repeat the prompt and the reply word for word, because the phone screen is too small to read on a phone feed.

| Output (`out/usecases/`) | Size | For |
| --- | --- | --- |
| `offlinemate-<id>-1080x1920.mp4`, seven shorts (14–18 s) | vertical | Reels, Shorts, Stories |
| `offlinemate-<id>-1080x1080.mp4` | square | LinkedIn feed |
| `offlinemate-compilation-1920x1080.mp4` (92 s) | 16:9 | YouTube, website |
| `offlinemate-compilation-1080x1080.mp4`, `-1080x1920.mp4` | square, vertical | LinkedIn, Instagram |
| `offlinemate-reel-1080x1920.mp4`, `-1080x1080.mp4` (16 s) | vertical, square | The fast "No internet? No problem." hook cut |
| `offlinemate-<id>.en.srt` | | Captions (the voiceover), one per video |
| `thumbs/` | 1280×720, 1200×627, 1080×1920, 1080×1080 | YouTube thumbnail, LinkedIn image, Reels/Shorts covers, square covers |

`<id>` is `alarm`, `note-add`, `note-recall`, `calendar`, `contact`, `tech` or `weather` (what each one says is in `video/usecases/cases.json`). Weather was recorded online (Wi-Fi on) because it needs the internet, so it isn't in the compilation, whose outro says everything was recorded in airplane mode.

How it's put together:

- `tools/uc-record.sh <id> "<prompt>" <longest wait> [return|notes|clock]` records one clip: a new chat, the prompt typed word by word, the reply (it waits for the Copy button, except with `return`), then the result. Before recording, empty the message box and allow every permission the request needs. Afterwards, check the exact text sent in the app's log. Otherwise, a permission prompt or leftover text can spoil the clip. It writes `raw/uc/<id>.mp4` and an `.events` file of timestamps. The video runs about 1.2 s ahead of the events (screenrecord starts before the first mark).
- `video/usecases/cases.json` has each use case's text: hook, prompt, the reply as it appears on screen, the "after" line and the two voiceover lines.
- `tools/uc_timelines.py` holds the cut points for each clip and writes the timelines (`video/usecases/<id>.json`, `compilation.json`, `reel.json`). Clips play at real speed. Only the idle wait while the model works is shortened, to about 1.7 s.
- `tools/uc_screen.py` cuts each timeline's screen track (all-intra H.264, so any frame can be sought). A clip's `fade` fades in from the clip before it without changing the length: the photo clip uses it after the white photo picker, and the alarm clip when going to the Clock app and back. Check that each track's length matches its timeline's `end`: both ends of a held clip must be in one `tpad`, or ffmpeg drops the end one and the fade is skipped.
- `video/usecases.html` is the template: the phone plays the screen track in a `<video>`, and the captions, kinetic words, flashes and end card are driven by the timeline. `tools/render-uc.mjs` seeks it frame by frame in Chrome and pipes the frames to ffmpeg.
- `tools/uc_audio.py vo` makes the voiceover lines (Kokoro `af_heart`, cached in `video/vo-uc/` by text). `uc_audio.py mix` makes the soundtrack and writes the SRT: calm pads at 100 bpm, or a 124 bpm kick-and-clap mix for the reel.
- `video/thumb.html` and `tools/uc-thumbs.json` make the thumbnails from frames in `video/usecases/shots/`.

```bash
PY=python KOKORO=<kokoro-models-dir> tools/uc-build.sh alarm "vertical square"
PY=python tools/uc-build.sh compilation "landscape square vertical"
cd tools && node stills.mjs uc-thumbs.json
```

### Photo Short

`out/usecases/offlinemate-photo-short-1080x1920.mp4` (47 s) is a music-only YouTube Short of six real photo questions on Standard (LFM 2.5 VL 1.6B), airplane mode on: a water-cycle diagram, a nutrition label, an event poster, a Japanese sign, a Bluetooth error and a fridge. The music is the 128 bpm `beat` style in `uc_audio.py`: kick, offbeat bass, claps, pumping chords, a lead hook, and a snare-roll build into the first scene. The model's wait (50–70 s on the emulator) is cut, and the end card says so.

- `video/photo-uc.html?s=<scene>` draws the photos. Render them to `raw/photo-uc/`, then `adb push` them to `/sdcard/Pictures/` and run a media scan.
- `tools/uc-photo-record.sh <clip> <x> <y> "<prompt>"` records one clip. `<x> <y>` is the photo's position in the picker grid (dismiss the picker's cloud banner first).
- `tools/uc_photo_detect.py <clip>...` prints the cut points, including when the answer starts streaming and when it finishes.
- `tools/uc_photo_timeline.py` writes `video/usecases/photo-short.json`. Then run `uc_screen.py`, `uc_audio.py mix`, `render-uc.mjs` and the ffmpeg mux as in `uc-build.sh`.

Math scenes (a homework equation, a bill split) were tried and dropped: the 1.6B model got the arithmetic wrong.

**Re-recorded on 2026-12-05 (final 0.15.0 build):** all eight clips, the demo scenes and the compilation, with the emulator in America/Los_Angeles time (restart the app after changing the time zone) and Wi-Fi and data off except for weather. Every tool request waited 20 s for the planner on the emulator; the wait is cut. 0.15.0 shows Send only after typing, so `uc-record.sh` types a letter to find it. The website now uses the gold shorts made from these recordings.

**Re-recorded on 2026-12-01 (final 0.14.0 build):** all seven website clips (`ops_pixel`, Balanced, LFM 2.5 VL 1.6B), because the alarm reply now names the day ("Alarm set for tomorrow at 6:30 AM."). The end card says "Waiting times shortened". After midnight, the app refuses "6:30 tomorrow", because the Clock app would ring that same morning. Set the emulator to a time zone where it's afternoon, then change it back. Check every raw recording for black frames: one alarm take had 268. The cause isn't known. It didn't happen in three test recordings or the next take, and that take was used. The compilation, reels, "What is RAG?" short and Photo Short weren't remade.

Recording setup (0.11.0): release build on `ops_pixel`, Standard tier with Gemma 4 E2B, **airplane mode on** (`cmd connectivity airplane-mode enable`), location off (it hides the satellite icon), status bar demo mode, Gboard disabled. Seed data: contacts Ali Khan (+92 300 1234567) and Sara Ahmed, a local calendar with "Dentist appointment" tomorrow 3–4 PM, and one note, "dentist appointment is Friday at 3pm". Delete leftover alarms in the Clock app first, because the alarm tool opens the Clock app on the new alarm, and the script scrolls that list to the top. Gemma ran at about 26 tokens/s on the emulator (host CPU). A phone is usually slower.

## 1,000+ downloads celebration (2026-12-08)

A poster and a 13-second video for passing 1,000 downloads on Google Play, in `out/milestone/` (captions for each platform in its `README.md`).

- `video/milestone.html?f=<poster|portrait|vertical|square>` is the template: the counter runs to 1,000, a "+" lands with confetti, then three phone screens from `video/shots/`, "Thank you!" and the end card. `poster` (1080×1350) is a still with the words kept clear of confetti.
- `tools/render-promo.mjs page:video/milestone.html <format> raw/milestone/video-<format>.mp4 30` renders a video; `--stills <dir> 0` renders the poster.
- `tools/milestone_audio.py <kokoro-models> raw/milestone/soundtrack.wav out/milestone/offlinemate-1000-downloads.en.srt` makes the soundtrack (bells, pops and soft plucked chords, no hard beat) and captions. Mux as for the promo, and also make a `-no-audio` copy for adding a sound in the app.
