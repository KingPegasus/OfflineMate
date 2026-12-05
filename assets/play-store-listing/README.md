# Google Play listing assets

Upload these in **Play Console → Grow users → Store presence → Main store listing**. The screenshots are real screens from the release build (Android emulator). **Phone** screenshots have a short headline on the OfflineMate background. They're made by [`marketing/`](../../marketing/README.md), so edit the headlines in `marketing/tools/stills-jobs.json` and make them again rather than editing the PNGs. **Tablet and foldable** screenshots are the plain screen, with no headline or frame.

| Play Console slot | File | Size | Notes |
| --- | --- | --- | --- |
| App icon | `store-icon-512.png` | 512×512 PNG | The white bubble and lock on a 3D blue orb on yellow (#ffcf3f), full square, matching the feature graphic: Play adds its own rounded mask and shadow, and the shading is inside the artwork. Made by `marketing/tools/make_icons.py` from `assets/logo-mark.png`, with the app and website icons. New in 0.15.0: **upload it in Play Console** with the 0.15.0 release. |
| Feature graphic | `feature-graphic-1024x500.png` | 1024×500 PNG | "No signal? Still got answers." on gold, with our logo in white surrounded by Wi-Fi off, no signal and airplane mode. Made from `marketing/video/feature.html`. See [Feature graphic](#feature-graphic). **On 2026-12-01, Play was still showing the plain one from April 2026.** |
| Phone screenshots | `screenshots/phone/phone-01-…phone-08-*.png` | 1080×1920 (9:16) | Upload in number order; the first three show in search results. Delete the old set in Play Console first. Since 0.15.0 they use the gold background of the feature graphic. |
| 7-inch tablet screenshots | `screenshots/tablet/tablet7/*.png` | 1920×1080 (16:9) | Plain screens. Taken on the Pixel Tablet emulator with `wm size 1920x1080` and `wm density 280` (about 1097×617 dp), so the tablet layout still shows. |
| 10-inch tablet screenshots | `screenshots/tablet/tablet10/*.png` | 2560×1440 (16:9) | Plain screens. Taken on the Pixel Tablet emulator with `wm size 2560x1440` and `wm density 320` (1280×720 dp). |
| Foldable screenshots | `screenshots/foldable/fold-01-…fold-07-*.png` | See below | **Foldable Screenshots** section. Delete the 7 old images (0.13.0) first. |
| Promo video | New video: not on YouTube yet | 1920×1080, 30 s | The gold 0.15.0 promo: upload `marketing/out/promo/offlinemate-promo-1920x1080.mp4` to YouTube as a new video, with the thumbnail `marketing/out/promo/promo-thumb-youtube-1280x720.png` and the captions `marketing/out/promo/offlinemate-promo.en.srt`. Paste its link in Play Console and here. Keep it public or unlisted, with ads off, and don't make it age-restricted (Play's rules). It replaces the 48.6-second demo (`marketing/out/offlinemate-demo-1920x1080.mp4`), which is still used on the website. The old video, https://youtu.be/_3OGRtLmc1U, shows the old app and "Coming soon to Google Play". |

## Feature graphic

**Alt text** (140 characters at most): `The OfflineMate logo surrounded by crossed-out Wi-Fi, crossed-out signal bars and an airplane. Text: No signal? Still got answers.`

After uploading it, search for OfflineMate on Play and check that the new one shows. On 2026-12-01, Play was still showing the first one, even though newer ones had been in this repo since November.

**Google's advice**, checked on 2026-12-02 ([Google's page](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en)). Only the size and format are required, but Google says not following the rest can limit where it shows the app:
- **Required:** 1024×500, JPEG or 24-bit PNG with no transparency.
- **Show what the app does.** Don't use branding too similar to the app icon, because they can appear together. Avoid pictures of devices and small details.
- **Use vivid colours,** not pure white, black or dark grey.
- **Keep the main parts near the centre,** and only background near the edges. The page doesn't mention search results or a crop size. In our screenshot of Play search on 2026-12-01, the graphic was cropped to about 16:9, which removes about 67 px from each side.
- **Leave room for a play button.** Play puts one over the graphic when there's a promo video.
- **Don't use** words about rankings, awards, prices or promotions (such as "Best", "#1", "New" or "Free"), testimonials, store badges, or anything that will go out of date.
- **Don't repeat the same message** in the description, screenshots, graphic and video.

`marketing/tools/check-feature-graphic.mjs` checks the text's position and size, the space for the play button, and the image's size and format. **Look at the finished image too**, at full size, cropped and small. Weather and web search need the internet, so don't say or show that they work offline. **Text must stay dark on the gold:** navy is 10.3:1 and the blue line 5.9:1; white on gold or orange is under 3:1, too hard to read. **The logo in the middle is the app icon's bubble and lock, in white** (`marketing/video/feature-logo.png`, a copy of `assets/logo-mark.png` made by `marketing/tools/make_icons.py`). Since 0.15.0 the app icon is the same orb on yellow. Google advises against branding similar to the app icon, because they can appear together. The owner chose it anyway on 2026-12-02, so people learn to recognise the logo, over an AI sparkle (which could be compared with Google's Gemini logo), a light bulb, a reply bubble and typing dots (which looked like Quick Chat's icon). Everything else is drawn in `feature.html`, so there's no outside artwork to license (the airplane is the Material "flight" symbol, Apache 2.0). Chosen by the owner (draft T) on 2026-12-02 after comparing drafts in Play's search grid: gold stands out among other offline chat apps, which are mostly dark, blue or purple, and "answers" tells people looking for a messenger that this is an AI. Two competitors also start with "No signal?" ("Keep talking.", "No problem."). Its message is close to the short description and the first phone screenshot (no internet needed); working offline is the app's main point, so that overlap is accepted.

## Phone screenshot order

1. `phone-01-offline-chat.png`: "Your AI assistant, no internet needed" (chat answered on the phone)
2. `phone-02-ask-about-a-photo.png`: "Ask about any photo, offline" (a café menu photo answered by LFM 2.5 VL 1.6B in airplane mode)
3. `phone-03-built-in-tools.png`: "More than chat" (Help, with examples of what to ask)
4. `phone-04-reads-qr-codes.png`: "Reads QR codes, offline" (a Wi-Fi QR code read in Chat)
5. `phone-05-remembers.png`: "It remembers for you" (Notes → Memories, with Delete)
6. `phone-06-private-notes.png`: "Notes stay on your device" (the three sample notes)
7. `phone-07-pick-a-size.png`: "A size that fits your phone" (Settings, with Light, Balanced and Smartest)
8. `phone-08-privacy.png`: "You control your privacy" (Settings, scrolled to the options and Backup)

All eight were taken on the 0.15.0 release build (`ops_pixel`, Balanced, airplane mode, demo status bar) on 2026-12-04. The Notes, Memories and Settings screens changed in 0.15.0, and "Choose your model" was dropped for the QR code and memory shots.

Tablet screenshots (`screenshots/tablet/tablet7/` and `tablet10/`): `tab7-01-offline-chat` … `tab7-06-privacy` and `tab10-01-offline-chat` … `tab10-06-privacy` (`01-offline-chat`, `02-ask-about-a-photo`, `03-private-notes`, `04-pick-a-size`, `05-choose-a-model`, `06-privacy`). The chat and photo shots show 0.14.0, which looks the same; Notes (with the Notes/Memories switch), setup (with "Needs 6 GB+"), the model list and Settings (with Delete data and Backup) were retaken on the 0.15.0 release build on 2026-12-04, on Light (LFM 2.5 VL 450M in use). The tablet photo shot uses LFM 2.5 VL 450M on Light and asks "What drinks are on this menu, and how much is a latte?"; the phone's harder question ("Which drink is cheapest…") got a wrong answer from the 450M model, so it isn't used on tablets.

The first three show in search results, so they carry the pitch: offline chat, photo questions and the tools. The setup screens come after. The listing text (title, descriptions, What's new) and the keyword research are in [`listing.md`](listing.md).

## Foldable screenshots

Play needs 3–8, including at least one unfolded **1:1**, one unfolded **4:3** and one folded **10:16** cover screen. Others can be 4:3, 3:4, 16:10, 10:16, 1:1, 16:9 or 9:16.

1. `fold-01-photo-1x1.png`: photo question, unfolded (1840×1840, **1:1**)
2. `fold-02-photo-4x3.png`: photo question beside the chat list, unfolded (2208×1656, **4:3**)
3. `fold-03-cover-10x16.png`: the same chat on the cover screen (1080×1728, **10:16**)
4. `fold-04-notes-4x3.png`: Notes (4:3)
5. `fold-05-models-4x3.png`: Balanced's model list (4:3)
6. `fold-06-settings-4x3.png`: Settings, scrolled to the options and Backup (4:3)

Shots 4–6 were retaken on the 0.15.0 release build on 2026-12-04 (Notes/Memories switch, Delete data, Backup); the photo and cover shots look the same in 0.15.0.
7. `fold-07-photo-3x4.png`: photo question, upright (1656×2208, 3:4)

## Play's image rules

Checked on 2026-11-30 ([Google's page](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en)). Check it again before each release.

| Type | Number | Size and shape |
| --- | --- | --- |
| Phone | 2–8 | 16:9 or 9:16, each side 320–3840 px |
| Tablet (7- and 10-inch) and Chromebook | At least 4 | 16:9 or 9:16, 1080–7680 px, **without extra text**. The page also gives a general limit of 3840 px, so stay under that |
| Foldable | 3–8 | The shapes above, each side 960–3840 px, with no stretching or black bars |

Use PNG or JPEG files up to 8 MB each. PNGs must be 24-bit, with **no transparency channel** (`adb` screenshots have one, so convert them to RGB).
