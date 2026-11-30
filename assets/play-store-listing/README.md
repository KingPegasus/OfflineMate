# Google Play listing assets

Upload these in **Play Console → Grow users → Store presence → Main store listing**. The screenshots are real screens from the release build (Android emulator). **Phone** screenshots have a short headline on the OfflineMate background. They're made by [`marketing/`](../../marketing/README.md), so edit the headlines in `marketing/tools/stills-jobs.json` and make them again rather than editing the PNGs. **Tablet and foldable** screenshots are the plain screen, with no headline or frame.

| Play Console slot | File | Size | Notes |
| --- | --- | --- | --- |
| App icon | `store-icon-512.png` | 512×512 PNG | Made by `scripts/generate-play-store-assets.ps1` from `assets/icon.png` (full-bleed tile; Play adds the rounded mask). |
| Feature graphic | `feature-graphic-1024x500.png` | 1024×500 PNG | Logo, name and tagline sit well inside the edges; the phones bleed off the bottom on purpose. |
| Phone screenshots | `screenshots/phone/phone-01-…phone-07-*.png` | 1080×1920 (9:16) | Upload in number order; the first three show in search results. Delete the old set in Play Console first. |
| 7-inch tablet screenshots | `screenshots/tablet/tablet7/*.png` | 1920×1080 (16:9) | Plain screens. Taken on the Pixel Tablet emulator with `wm size 1920x1080` and `wm density 280` (about 1097×617 dp), so the tablet layout still shows. |
| 10-inch tablet screenshots | `screenshots/tablet/tablet10/*.png` | 2560×1440 (16:9) | Plain screens. Taken on the Pixel Tablet emulator with `wm size 2560x1440` and `wm density 320` (1280×720 dp). |
| Foldable screenshots | `screenshots/foldable/fold-01-…fold-07-*.png` | See below | **Foldable Screenshots** section. Delete the 7 old images (0.13.0) first. |
| Promo video | New video: not on YouTube yet | 1920×1080, 48.6 s | Upload `marketing/out/offlinemate-demo-1920x1080.mp4` to YouTube as a new video, with the thumbnail `marketing/out/demo-thumb-youtube-1280x720.png` and the captions `marketing/out/offlinemate-demo.en.srt`. Paste its link in Play Console and here. Keep it public or unlisted, with ads off. The old video, https://youtu.be/_3OGRtLmc1U, shows the old app and "Coming soon to Google Play". |

## Phone screenshot order

1. `phone-01-offline-chat.png`: "Your AI assistant, no internet needed" (chat answered on the phone)
2. `phone-02-ask-about-a-photo.png`: "Ask about any photo, offline" (a café menu photo answered by LFM 2.5 VL 1.6B in airplane mode)
3. `phone-03-built-in-tools.png`: "More than chat" (Help, with examples of what to ask)
4. `phone-04-private-notes.png`: "Notes stay on your device"
5. `phone-05-pick-a-size.png`: "A size that fits your phone" (Setup, with Light, Balanced and Smartest)
6. `phone-06-choose-a-model.png`: "Choose your model" (Light's model list, with file sizes and Delete)
7. `phone-07-privacy.png`: "You control your privacy" (Settings, scrolled to the options)

Tablet screenshots (`screenshots/tablet/tablet7/` and `tablet10/`): `tab7-01-offline-chat` … `tab7-06-privacy` and `tab10-01-offline-chat` … `tab10-06-privacy` (`01-offline-chat`, `02-ask-about-a-photo`, `03-private-notes`, `04-pick-a-size`, `05-choose-a-model`, `06-privacy`). All the images show 0.14.0. The tablet photo shot uses LFM 2.5 VL 450M on Light and asks "What drinks are on this menu, and how much is a latte?"; the phone's harder question ("Which drink is cheapest…") got a wrong answer from the 450M model, so it isn't used on tablets.

The first three show in search results, so they carry the pitch: offline chat, photo questions and the tools. The setup screens come after. The listing text (title, descriptions, What's new) and the keyword research are in [`listing.md`](listing.md).

## Foldable screenshots

Play needs 3–8, including at least one unfolded **1:1**, one unfolded **4:3** and one folded **10:16** cover screen. Others can be 4:3, 3:4, 16:10, 10:16, 1:1, 16:9 or 9:16.

1. `fold-01-photo-1x1.png`: photo question, unfolded (1840×1840, **1:1**)
2. `fold-02-photo-4x3.png`: photo question beside the chat list, unfolded (2208×1656, **4:3**)
3. `fold-03-cover-10x16.png`: the same chat on the cover screen (1080×1728, **10:16**)
4. `fold-04-notes-4x3.png`: Notes (4:3)
5. `fold-05-models-4x3.png`: Balanced's model list (4:3)
6. `fold-06-settings-4x3.png`: Settings, scrolled to the options (4:3)
7. `fold-07-photo-3x4.png`: photo question, upright (1656×2208, 3:4)

## Play's image rules

Checked on 2026-11-30 ([Google's page](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en)). Check it again before each release.

| Type | Number | Size and shape |
| --- | --- | --- |
| Phone | 2–8 | 16:9 or 9:16, each side 320–3840 px |
| Tablet (7- and 10-inch) and Chromebook | At least 4 | 16:9 or 9:16, 1080–7680 px, **without extra text**. The page also gives a general limit of 3840 px, so stay under that |
| Foldable | 3–8 | The shapes above, each side 960–3840 px, with no stretching or black bars |

Use PNG or JPEG files up to 8 MB each. PNGs must be 24-bit, with **no transparency channel** (`adb` screenshots have one, so convert them to RGB).
