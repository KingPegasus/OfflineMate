# OfflineMate Instagram pack (0.15.0)

Eight Reels for the Rhyme Solutions Instagram account: the 30-second gold promo and the seven gold shorts from the website. Every video is a real recording of the final 0.15.0 release build. Prepared on 2026-12-06. **Nothing has been posted.**

**Start after 0.15.0 is live on Google Play**, so the link in your bio leads to the version these videos show.

| # | Day (suggested) | Video | Cover |
| --- | --- | --- | --- |
| 1 | Mon 7 Dec | `../promo/offlinemate-promo-1080x1920.mp4` (30 s) | `01-promo-cover-1080x1920.png` |
| 2 | Wed 9 Dec | `../shorts/offlinemate-photo-short-1080x1920.mp4` (15 s) | `02-photo-cover-1080x1920.png` |
| 3 | Fri 11 Dec | `../shorts/offlinemate-alarm-short-1080x1920.mp4` (14 s) | `03-alarm-cover-1080x1920.png` |
| 4 | Mon 14 Dec | `../shorts/offlinemate-note-recall-short-1080x1920.mp4` (15 s) | `04-note-recall-cover-1080x1920.png` |
| 5 | Wed 16 Dec | `../shorts/offlinemate-calendar-short-1080x1920.mp4` (15 s) | `05-calendar-cover-1080x1920.png` |
| 6 | Fri 18 Dec | `../shorts/offlinemate-note-add-short-1080x1920.mp4` (15 s) | `06-note-add-cover-1080x1920.png` |
| 7 | Mon 21 Dec | `../shorts/offlinemate-contact-short-1080x1920.mp4` (15 s) | `07-contact-cover-1080x1920.png` |
| 8 | Wed 23 Dec | `../shorts/offlinemate-weather-short-1080x1920.mp4` (15 s) | `08-weather-cover-1080x1920.png` |

The days are only a suggestion: two or three a week leaves time to answer comments. Post when your Instagram Insights say your followers are online.

## Before you post

1. **Post from the Instagram app on your phone.** Instagram's help says the AI label [isn't available on computers](https://help.instagram.com/761121959519495).
2. **Turn on "Label as made with AI" for every Reel.** The voice in all eight is AI-generated (Kokoro). Instagram's help gives "a reel narrated with a realistic AI-generated voiceover" as an example that needs the label. The screens are real recordings; the label is only for the voice.
3. **Put the Play link in your bio** (links in captions can't be tapped): `https://play.google.com/store/apps/details?id=com.offlinemate.app`, or `offlinemate.com`.
4. **Cover:** tap Edit cover → Add from camera roll and pick the matching PNG. The profile grid shows only the middle 3:4 of the cover; all the words and the phone's screen are inside it.
5. **Captions:** turn on auto captions, or check them after posting. The voice lines are in each video's `.srt` file if you need to fix a word.
6. Copy the caption below, including the hashtags (5 at most).

## Captions

### 1. Promo

```
No signal? Still got answers. ✈️

OfflineMate is a private AI assistant that runs on your Android phone. Ask about a photo, scan a code, set reminders, plan your week. No internet, no account, no cloud.

Free on Google Play. Link in bio.

#OfflineAI #PrivateAI #AndroidApps #AIAssistant #OfflineMate
```

### 2. Ask about a photo

```
What's on the menu? 📷

Snap it, ask it. OfflineMate reads the photo on your phone, so it's never uploaded. This was in airplane mode.

Free on Google Play. Link in bio.

#OfflineAI #PrivateAI #AndroidApps #TravelTips #OfflineMate
```

### 3. Alarm

```
Up early tomorrow? ⏰

Just ask: "Wake me up at 6:30 tomorrow." OfflineMate sets a real alarm in your Clock app. No internet needed.

Free on Google Play. Link in bio.

#OfflineAI #AndroidApps #Productivity #AIAssistant #OfflineMate
```

### 4. Find a note

```
What did I save? 📝

Ask about your notes and OfflineMate finds them on your phone. Nothing is sent anywhere.

Free on Google Play. Link in bio.

#OfflineAI #PrivateAI #Productivity #AndroidApps #OfflineMate
```

### 5. Calendar

```
What's on tomorrow? 📅

OfflineMate reads your calendar on your phone, only after you allow it. No internet needed.

Free on Google Play. Link in bio.

#OfflineAI #AndroidApps #Productivity #AIAssistant #OfflineMate
```

### 6. Save a note

```
Don't let it slip. 💡

Say it, and OfflineMate saves it as a note. Find it later in Notes, even in airplane mode.

Free on Google Play. Link in bio.

#OfflineAI #Productivity #AndroidApps #PrivateAI #OfflineMate
```

### 7. Contacts

```
Need a number fast? 📇

Ask "What's Ali's number?" and OfflineMate finds it in your contacts. It only reads them, and it stays on your phone.

Free on Google Play. Link in bio.

#OfflineAI #PrivateAI #AndroidApps #AIAssistant #OfflineMate
```

### 8. Weather

```
Heading out? 🌦️

When you're online, OfflineMate can check the weather for you. Don't want it to use the internet? One switch in Settings turns weather and web search off.

Free on Google Play. Link in bio.

#AIAssistant #AndroidApps #PrivateAI #WeatherApp #OfflineMate
```

Weather is the one feature here that needs the internet, so its caption doesn't say "offline".

## Checked

- Flashes and dark blinks: none in any of the eight (`tools/check_flashes.py`, 2026-12-06).
- Loudness: all eight at −14 LUFS.
- Covers: words and the phone screen inside the middle 3:4 (y 240–1680). Made with `node stills.mjs ig-covers.json` in `tools/` (layout `reel` in `video/thumb.html`).
- **Not done:** nobody has watched all eight with sound since they were made. Watch each one once before posting.
