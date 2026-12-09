# Platform, store and library issues

Limits from Android, iOS, Google Play, Expo and other libraries that affect OfflineMate: what we do about each one, and what to check next. Crashes and ANRs are in [CRASHES.md](./CRASHES.md).

## Keeping this up to date

- Read this before changing permissions, reminders, alarms, downloads or contacts, before updating Expo, React Native, native libraries or the target SDK, and before a release.
- Policies and libraries change. **Open the official links again before relying on an entry**, then update its "Checked" date.
- For each entry, include the status, what we do, the source links, the date checked and what to check next. Say what was measured, what a source says and what's only a guess.
- Keep solved entries and mark them **Solved**, so the same problem isn't investigated twice.
- Don't include links to Play Console (they contain the developer account ID).

## Before each release

| Check | Why |
|---|---|
| **Real phone, before starting the production build:** open the keyboard in Chat and check the replies, with the steps below | [Keyboard and Chat replies](#keyboard-and-chat-replies) |
| **Release tests:** run the reminder, calendar, photo, message box and everyday chat tests on the exact build, on emulators, iOS simulators and a real phone | [RELEASE_TESTS.md](./RELEASE_TESTS.md) |
| **Play listing:** before starting the production build, check that the images (phone, tablet and foldable), promo video and text match the final app and [Google's current image rules](https://support.google.com/googleplay/android-developer/answer/9866151?hl=en), and give the user what to upload. Checked 2026-11-30: foldables need 1:1, 4:3 and 10:16 images, and tablet images must be 16:9 or 9:16 without extra text | "Play Listing Rule" in [AGENTS.md](../AGENTS.md) |
| **Foreground service:** complete or check the declaration before sending the release for review | [Steps and answers](#how-to-complete-the-foreground-service-declaration) |
| **Exact alarms:** after uploading, see whether App content asks for a declaration | [Exact alarms](#exact-alarms-schedule_exact_alarm) |
| **`USE_EXACT_ALARM`:** check that it isn't in the app's final manifest | [Exact alarms](#exact-alarms-schedule_exact_alarm) |
| **iOS:** start a real model download, not just the app, after any Expo update | [`expo-file-system`](#expo-file-system-was-pinned-to-58014-removed-in-0150) |
| **Target SDK:** read the Contacts policy before moving to API 37 | [Contacts](#contacts-policy-from-api-37) |
| **32-bit phones:** 0.14.0 includes 32-bit on purpose, so those phones can get its message. **0.15.0 is set to build 64-bit only** ([KingPegasus/OfflineMate#30](https://github.com/KingPegasus/OfflineMate/issues/30)). **Don't release it until 0.14.0 is available to everyone and people have had time to update.** Check which phone types (ABIs) the final app bundle includes | [32-bit Android](#32-bit-android-cant-run-the-ai-models) |
| **Web search:** check that results still have descriptions and real web addresses | [DuckDuckGo's results page](#duckduckgos-results-page-can-change) |
| **Backups:** on a real phone, back up to Google Drive and Dropbox, then restore; check OneDrive appears once signed in | [Backups and Android's Save screen](#backups-and-androids-save-screen) |
| **Privacy:** compare the privacy policy, the website summary, the in-app text and Play's Data safety answers with what the app does | [legal/README.md](./legal/README.md) |
| **Crashes and ANRs:** check Play Console and update the log | [CRASHES.md](./CRASHES.md) |
| **Memory and DEX (Play requirement from 15 Feb 2027):** check Android vitals' memory and DEX figures, and measure anonymous memory with Balanced loaded on a 6–8 GB phone | [Play memory and DEX](#play-memory-and-dex-requirements-from-15-february-2027) |
| **ExecuTorch libraries:** check the APK's arm64 `libexecutorch.so` has no ARMv8.1 atomics in `Module::~Module` | [Older ARM phones](#executorch-libraries-crashed-older-arm-phones) |

## Keyboard and Chat replies

**Status:** fixed after version code 19, which has both bugs. **Don't release version code 19.** **Checked:** 2026-11-30. The maintainer reported on 2026-12-01 that version code 20, which has both fixes, is on Google Play. No results are recorded for the real-phone checks below on that exact build. The final 0.15.0 build passed all six on a Galaxy S23 Ultra on 2026-12-05 ([RELEASE_TESTS.md](./RELEASE_TESTS.md)).

**Real-phone check of the 0.15.0 release build (2026-12-04, Galaxy S23 Ultra, Android 17, Samsung Keyboard, 3-button navigation):** the installed APK was the same file as the build. In a new chat the keyboard opened and Chat's header stayed at the top. The message box's text field ended 70 px above the keyboard (the message bar's own padding; the bug left 686–698 px). Back, reopening straight away and tapping the message box: 10 of 10 the same. In a new long chat, 10 of 10 newest replies ended above the message box with the keyboard open, and the last one also with it closed.

**The keyboard:** in version code 19, opening the keyboard could push Chat's header off the screen and leave a big gap above the keyboard. The app started in Android's `pan` mode. `react-native-keyboard-controller` switches to `resize` while Chat's message box is open, and restores the starting mode when it closes.
- **How to reproduce it:** open Chat, press Back, reopen the app **right away**, then tap the message box. On the Pixel emulator, reopening within 0.1 seconds left the keyboard in `pan` 12 of 12 times. With the keyboard open, Chat was broken every time it was in `pan`, and never in `resize`.
- **Likely cause:** the old screen restores `pan` after the new one has chosen `resize`. Android then moves the whole screen up, and the app also moves the message box up. This order of events hasn't been proven.
- **Fix:** `softwareKeyboardLayoutMode` is `resize` in `app.json`, so the starting mode is the right one. Changing only this fixed it: 0 of 11 checks broke with the keyboard open, compared with 3 of 5 before. `tests/unit/keyboard-mode.test.ts` checks the setting.
- **On the Galaxy S23 Ultra** (Android 17, Samsung Keyboard, 3-button navigation), the message box was 686–698 px above the keyboard before the fix, and 52 px above it after. Its earlier `pan` readings came from a script that could read another app's window, so they're **not confirmed**.
- **Which 0.14.0 change caused it isn't known.** The user reports that 0.13.0 works, but 0.13.0 wasn't tested.
- **Renaming a chat:** the keyboard also covered the title of a chat low on the screen. The list on the Chats screen now scrolls it into view (`KeyboardAwareScrollView`).

**The newest reply:** Chat could stop too soon, with the end of the newest reply behind the message box. On the S23 Ultra, this happened to 2 of 7 replies, about 165 px short. On the Pixel emulator, 1 of 14 replies in a long chat stopped about 90 px short, though it was still visible.
- **Likely cause:** React Native on Android runs scroll commands before that update's layout changes ("execute all ViewCommands first" in `MountItemDispatcher.kt`). A finished reply also gets taller when its Copy button appears. One scroll can therefore stop at the old end.
- **Fix:** Chat scrolls again 32, 100, 250 and 500 ms after a change (`SETTLE_DELAYS_MS` in `src/utils/chat-scroll.ts`). It stops as soon as you touch, drag or fling the chat. After the fix, 0 of 21 new replies on the S23 Ultra and 0 of 17 in a long chat on the Pixel emulator stopped too soon.

**A smaller gap on wide screens (fixed in 0.15.0, not tested on a real foldable or tablet):** with the keyboard open in Chat on an unfolded foldable, there was a gap between the message box and the keyboard, and a strip of the chat showed through. **Version code 20 has the old code, so expect it there.** **Found and fixed:** 2026-12-01. **Issue:** [KingPegasus/OfflineMate#25](https://github.com/KingPegasus/OfflineMate/issues/25).
- **How to reproduce it:** on the foldable emulator (unfolded, Gboard, gesture navigation), open a new chat and tap the message box. The gap was 84 px, the same height as the navigation bar. It was still there after 4 seconds, and after closing and reopening the keyboard.
- **Cause:** on wide screens, Chat already leaves space for the navigation bar (`SafeAreaView`), but `KeyboardStickyView` still moved the message box up by the full keyboard height, which includes that bar. Phones use that space for the bottom tabs instead, so they didn't have this gap.
- **Tabletop was worse:** the message box is at the top of the bottom half there, but it still moved up by the full keyboard height. On 0.14.0, it covered nearly the whole chat, with about 900 px of empty space above the keyboard. Where it started, its bottom edge was already above the keyboard, so it didn't need to move. A fixed `offset.opened` can't fix this.
- **Fix:** the message box moves up only by the part of the keyboard that covers it (`keyboardOverlap` and `spaceBelowComposer` in `src/utils/layout.ts`, `ComposerKeyboardView`). Chat's scroll padding uses the same amount. Don't work this out inside `useKeyboardState`'s selector: it keeps its first selector, so a fold or rotation would be missed (`react-native-keyboard-controller` 1.22.7). `tests/unit/layout.test.ts` and `tests/unit/chat-scroll.test.ts` cover this.
- **Checked on emulators (0.15.0 release build, Gboard open each time, new empty chat):** the gap was 84 px before the fix (unfolded, landscape, gesture navigation), and **0 px** after it in all of these:
  - Foldable, unfolded: landscape and portrait, with gesture and 3-button navigation.
  - Foldable, book and closed: gesture navigation.
  - Tablet: landscape and portrait, with gesture and 3-button navigation. The tablet's gap wasn't measured before the fix.
  - Pixel phone: gesture and 3-button navigation.
  - Tabletop was checked by eye, with gesture navigation. The message box stays below the fold, and the whole chat area is visible. There's still some empty space above the keyboard, but no chat shows through.
  - When the keyboard closed, the message box went back to the right place in every measured layout.
- **iPhone and iPad simulators (iOS 27.2, checked by eye on 2026-12-02):** with the keyboard open, the message box was just above it on the iPhone 18 Pro (portrait) and the 11-inch iPad Pro (portrait and landscape).
- **Not checked:** a real iPhone, iPad, foldable or tablet, or a tabletop layout where the keyboard covers the message box (unit tests only).

**Do these on a real phone before every production build, with the exact build you plan to release:**
1. Open Chat and **tap the message box**. The header must stay on screen, and the message box must be just above the keyboard, with none of the chat showing between them. Also check an unfolded foldable and a tablet (emulators are fine for these two).
2. Press Back, **reopen the app right away** and tap the message box. Do this 10 times. Also try going to the Home Screen and coming back.
3. With the keyboard open, ask enough questions to **fill the screen, and then at least 10 more**. The **end** of every new reply, including its Copy button, must be visible above the message box.
4. Open and close the keyboard several times. The newest reply must stay visible. Scroll up and repeat: Chat mustn't move.
5. Scroll up and send a message: Chat must go to the new reply. Scroll up while a long reply is being written: Chat must stay there.
6. Open the keyboard in both Notes boxes, and when renaming the first and lowest chats on screen.

**How to test this properly:**
- **Tap the message box and check that the keyboard is open.** If it isn't, that check is invalid, not a pass. Checking only the keyboard mode isn't enough.
- **Emulators with `hw.keyboard=yes` in the AVD's `config.ini` don't show Gboard** (Android 16, checked 2026-12-05). The PC's keyboard counts as a physical one, so `dumpsys input_method` says `mInputShown=true` while only Gboard's small floating button shows, and Chat's message box stays at the bottom. `settings put secure show_ime_with_hard_keyboard 1` didn't help. Set `hw.keyboard=no` and restart the emulator (done for the Pixel and Fold AVDs). Read the keyboard's height from `dumpsys window` (`InsetsSource … type=ime frame=… visible=true`), and look at a screenshot.
- **To test scrolling up during a reply, use a slow enough model and a new chat.** Text must be visible before you scroll, and **Stop** must still be showing at the end. Otherwise, the check is invalid. The Pixel emulator passed 3 of 3 valid tries. The S23 Ultra's reply finished too soon, so this hasn't been checked on a real phone.
- **Check where a reply ends, not where it starts.** In a long chat, every reply should stop in the same place. Our first emulator tests checked only where the text started, and missed this bug.
- **An emulator isn't enough.** Also test a real phone with its usual keyboard and navigation. Test tablets with a normal on-screen keyboard (the tablet emulator's Gboard is usually turned off), in portrait and landscape.
- In `dumpsys window`, read only OfflineMate's own window. Other apps' windows have their own keyboard mode.
- Type only when the keyboard is open and the message box is selected and empty. Check the text before sending. Otherwise, the typing can press other buttons; one test script set a real reminder that way.
- Before updating React Native, Expo or `react-native-keyboard-controller`, read this section, then repeat all of these checks.

## Exact alarms (`SCHEDULE_EXACT_ALARM`)

**Status:** used from 0.14.0. A Play declaration may be needed. **Checked:** 2026-11-29.

**The problem:** from Android 12, apps need a permission to show reminders at an exact time. Without it, Android picks a time within a window.

Measured on the foldable emulator (Android 16):

| | Without the permission | With it |
|---|---|---|
| One-minute reminder | Arrived after 105 seconds (45 seconds late) | Arrived 32 ms late |
| Reminder 3 hours away | 1-hour window | Exact |

**What Google says:**
- An inexact alarm arrives within an hour of its time, unless Battery Saver, Doze or another battery limit applies. It can then be later ([alarms guide](https://developer.android.com/develop/background-work/services/alarms), updated 2026-10-28). That's why the app says "sometimes by an hour or more".
- On Android 14 and later, the permission is off by default for new installs of apps that target API 33 or later. It's also off after restoring a backup to a new phone ([Android 14 change](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms)).
- Turning it off stops the app and cancels its future exact alarms. Android tells the app only when the permission is turned **on** ([alarms guide](https://developer.android.com/develop/background-work/services/alarms)).
- It's a special access permission: the user turns it on in the phone's settings, not in a pop-up. Explain why first, and keep working without it ([permission reference](https://developer.android.com/reference/android/Manifest.permission#SCHEDULE_EXACT_ALARM), [special permissions](https://developer.android.com/training/permissions/requesting-special)).

**What Google Play says** ([sensitive permissions policy](https://support.google.com/googleplay/android-developer/answer/16558241?hl=en)):
- **Don't add `USE_EXACT_ALARM`.** It's only for apps whose core function needs exact timing. Google's examples are alarm and timer apps, and calendar apps that show event notifications. Google reviews it and can block the app from being published. OfflineMate is an assistant, so it doesn't clearly fit.
- `SCHEDULE_EXACT_ALARM` counts as a restricted permission. **Google doesn't clearly say whether it needs a declaration.** Don't assume either way: check App content in Play Console after uploading.
- No exact-alarm change was found in the [April](https://support.google.com/googleplay/android-developer/answer/16926792?hl=en), [July](https://support.google.com/googleplay/android-developer/answer/17134731?hl=en) or [October](https://support.google.com/googleplay/android-developer/answer/18100766?hl=en) 2026 announcements, the [deadlines](https://support.google.com/googleplay/android-developer/table/12921780?hl=en) or the [policy preview](https://support.google.com/googleplay/android-developer/answer/16909972?hl=en).
- The Android 16 change pages ([all apps](https://developer.android.com/about/versions/16/behavior-changes-all), [apps targeting 16](https://developer.android.com/about/versions/16/behavior-changes-16)) don't mention alarms. The Android 17 pages ([all apps](https://developer.android.com/about/versions/17/behavior-changes-all), [apps targeting 17](https://developer.android.com/about/versions/17/behavior-changes-17)) mention this permission only for alarm audio.

**What `expo-notifications` does** (from its source, and the [Expo docs](https://docs.expo.dev/versions/v58.0.0/sdk/notifications/)):
- It uses an exact alarm when the permission is on, and an inexact one when it's off. It decides this when each alarm is set, so turning the permission on doesn't change existing alarms.
- It saves reminders with their original times, but sets their alarms again only after a restart or an app update. It doesn't do so when the permission changes, after a force stop or when the app opens.
- **After a restart or an app update, it deletes reminders whose time has passed without showing them.** In 0.14.0, a one-time reminder missed while the phone is off is lost. **Fixed in 0.15.0, tested on an emulator** (see below).

**What OfflineMate does:**
- `modules/reminder-alarms` sets the alarms again at their original times:
  - when the permission is turned on, even if the app is closed
  - when the app starts or comes to the front, which also covers a force stop and turning the permission off
- It reuses each alarm, so there are no duplicates. It must stay native: setting an old "in 20 minutes" reminder again from JavaScript would restart its 20 minutes.
- **After a restart or an app update (0.15.0):** `plugins/with-reminder-restart.js` stops Expo's receiver from getting these events, and `ReminderRestartReceiver` gets them instead. It sets future reminders again, and shows missed ones before removing them. If notifications are off, missed reminders stay saved. **Don't remove one without the other**, or reminders won't be set again after a restart. `tests/unit/reminder-restart-plugin.test.ts` fails if Expo's manifest adds or renames an event. On the Pixel emulator (Android 16, 2026-12-02), the phone was off when a reminder was due, and the app wasn't opened after the restart. The old code deleted it, and the new code showed it. App updates and real phones haven't been tested.
- It doesn't run Expo's own setup, because that deletes overdue reminders. A reminder that's at least a minute overdue is shown once as "Late reminder", and only then removed (`src/utils/reminder-alarms.ts`).
- After the first reminder is saved, the app explains the permission and offers **Open settings** or **Not now**. It asks only once. When reminders may be late, each reply says so. **Settings → On-time reminders** opens the switch later.
- It uses Expo's classes, so check that it still builds, and repeat the device checks below, after every `expo-notifications` update.

**Device checks:** results are in the 0.14.0 section of `CHANGELOG.md`. Repeat these after any reminder change:
1. Set a reminder with the permission off, then turn it on with the app open and with it closed. The alarm should become exact, at the same time, with no duplicate.
2. Turn the permission off. Android closes the app and removes its exact alarms. Opening the app should restore them.
3. Force stop the app, then open it. Its reminders should come back.
4. Let a reminder pass while its alarm is cancelled, then open the app twice. It should appear only once.
5. Restart the phone. Reminders should still be set before the app is opened.
6. Set a 2-minute reminder, then turn the phone off until its time has passed. Turn it on again without opening the app. The reminder should appear once. Check that it wasn't shown before the phone was turned off. Repeat this with an app update.

`adb shell dumpsys alarm` shows each alarm's time and window (0 means exact). `adb shell cmd appops set --uid com.offlinemate.app SCHEDULE_EXACT_ALARM allow` (or `deny`) switches the permission.

**Still limited:**
- Reminders can't go off while the permission has been turned off or the app has been force stopped, until the app is opened again.
- Some phones limit background apps, so even exact alarms could be minutes late. This hasn't been tested on real phones.

## 32-bit Android can't run the AI models

**Status:** 0.14.0 explains the problem and doesn't download or load any models on these phones. The maintainer reported on 2026-12-01 that it's on Google Play as version code 20. **0.15.0 is set to build 64-bit only** ([KingPegasus/OfflineMate#30](https://github.com/KingPegasus/OfflineMate/issues/30)). **Don't release it until everyone can get 0.14.0 and people have had time to update.** Nothing recorded here shows that either has happened yet. **Checked:** 2026-12-01.

**The problem:** 0.13.0 was installed as a 32-bit app on at least two phone models, where its AI models can't run. Some phones use 32-bit Android even if their processor is 64-bit, so check the type of install, not the processor.

**Proof:**
- **Crash reports from 0.13.0:** the Samsung Galaxy J7 Prime2 (Android 9) used `split_config.armeabi_v7a.apk`, and the Stylo AURORA (Android 14) ran a 32-bit process ([crashes 6 and 7](./CRASHES.md#6-crash-while-loading-the-voice-typing-model)). Newer Android versions can be 32-bit too.
- **ExecuTorch, which runs the AI models, is 64-bit only:** `react-native-executorch` 0.11.1 (used in 0.13.0 and 0.14.0) has files only for `arm64-v8a` and `x86_64`. Its `android/build.gradle.kts` says it supports only those two. Its `ETInstallerUnavailable.kt` is a fallback for "32-bit Android devices".
- **Builds up to 0.14.0 include 32-bit:** until 0.15.0, `app.json` didn't choose phone types (ABIs), so Expo used its default: `armeabi-v7a`, `arm64-v8a`, `x86` and `x86_64` ([`buildArchs`](https://docs.expo.dev/versions/latest/sdk/build-properties/)). Expo, React Native and Whisper include 32-bit files, so Play can offer a 32-bit version even though ExecuTorch is missing from it.

**What 0.14.0 does on Android when ExecuTorch's `isAvailable` is false** (`src/ai/ai-support.ts`, set in `app/_layout.tsx`):
- Setup, Chat, Settings and Help explain that the assistant can't run and point to the Notes tab (`UnsupportedPhoneNotice`). The message says this is "usually" because of 32-bit Android, because ExecuTorch can also fail to load for other reasons.
- Chat has no message box, so voice typing isn't loaded either. Earlier chats can still be read.
- Settings can delete every downloaded chat model, including the selected one. The shared voice typing and notes search files (about 170 MB) stay until the app's storage is cleared or it's uninstalled.
- The code also blocks model downloads (`model-manager.ts`), loading a chat model (`llm-engine.ts`) and notes search's own 91 MB download (`embeddings.ts`), even if a screen misses the check. Notes use simpler search data instead. **Keep these checks even after going 64-bit only.** If you add another way to download or load a model, check there too.
- iPhones are never blocked. `tests/unit/unsupported-phone.test.ts` covers this, and its tests fail if one of the three code blocks is removed.

**Emulator tests of this fix (2026-11-29, Android 7.0, 0.14.0 release build with all four phone types):**
- **32-bit, updated from the old build with the model downloaded:** all four screens showed the explanation and no downloads, Whisper didn't load, and the selected model (623 MB) could be deleted.
- **32-bit, new user:** setup went to Notes. After a restart and saving a note, nothing had been downloaded and neither ExecuTorch nor Whisper had tried to load a model.
- **64-bit:** chat, model choices and Whisper still worked. There were no crashes on either emulator.
- **32-bit ARM, on a real phone (Galaxy S23 Ultra, Android 17):** the same 0.14.0 release build was installed as 32-bit (`armeabi-v7a`), then as 64-bit again. On 32-bit, Chat and Settings showed the explanation. Chat had no message box or mic, and Settings offered to delete the models but not to download any. Neither ExecuTorch nor Whisper loaded in any of 4 starts. Before and after, the 64-bit version had no notice, and both libraries loaded. There were no crashes or fatal errors. Help, Setup, Notes and deleting a model weren't tested on this phone.
- The delete message changed after the emulator tests, so on 32-bit it no longer talks about downloading the model again. Only unit tests cover that change.

**What happened before the fix** (tested on a 32-bit x86 emulator, not on a 32-bit phone; photos weren't tested):
- The app opens. ExecuTorch's `isAvailable` value is false there (from its code), but **OfflineMate never checks it**.
- Setup shows "Recommended for your phone: Light · 795 MB". It downloads everything and says "Downloaded and ready to use", but the model can't run.
- **Nothing sent in Chat works, including reminders and notes**, because Chat loads the model before it does anything else. ExecuTorch fails with `TypeError: undefined is not a function`. The app catches this and suggests downloading the model again or choosing a smaller size. **Neither can work**, and downloading it again wastes hundreds of MB.
- Saving a note in the Notes tab works, but its AI model can't load. The code uses a simpler backup for its search data.
- Whisper still loads for voice typing. Crash 6 happened while it was loading on an ARM phone.

**Emulator tests before the fix (2026-11-29):** Android 7.0 (API 24), 0.14.0 release build from commit `8f335a4` with all four phone types, Light (LFM 2.5 VL 450M). Both emulators had 3 GB RAM and used the same APK. In that APK, ExecuTorch was only in the `arm64-v8a` and `x86_64` folders, while Whisper and React Native were in all four.

| | 32-bit (`x86`) | 64-bit (`x86_64`) |
|---|---|---|
| Opens and downloads the model | Yes | Yes |
| "What is the capital of France?" | "The Light assistant couldn't start" | "The capital of France is Paris." |
| Add a note in Chat | Same error | Saved, with search data from the AI model |
| Search notes in Chat | Same error | Found the note |
| Set a reminder in Chat | Same error | Set (we didn't wait for it to go off) |
| Whisper loads | Yes (`librnwhisper.so`) | Yes (`librnwhisper_x86_64.so`) |
| 10 pairs of quick mic presses (no sound input) | No crash | No crash |
| Crashes | None | None |

The 32-bit emulator also got through saving a note in the Notes tab, leaving and returning to the app, and five restarts. **This reproduces the missing AI library, not crash 6:** x86 uses a different Whisper library from 32-bit ARM phones (`librnwhisper_vfpv4.so`).

**Options:**
1. **Build only for 64-bit (set up in 0.15.0, not released).** `app.json` has `"android": { "buildArchs": ["arm64-v8a", "x86_64"] }` in `expo-build-properties`, and `tests/unit/android-64-bit.test.ts` checks it. `x86_64` is for emulators and Intel Chromebooks. **Check the final `.aab` too:** every folder under `base/lib/` should be `arm64-v8a` or `x86_64`.
   - Google requires a 64-bit version for each 32-bit type an app includes, but doesn't require 32-bit files ([64-bit requirement](https://developer.android.com/google/play/requirements/64-bit)). Our reading is that a 64-bit-only app meets this rule. The page doesn't say so directly.
   - We expect Play not to offer the new version to phones that only support 32-bit. **The Google pages we checked don't say this, or what happens to people who already have the app.** They'll probably keep the old version and its bugs, and stop getting updates. Google says existing users keep the app but don't get updates ([device catalog](https://google.play/business/devicecatalog/)). That's in its advice on excluding devices because of crashes. It doesn't mention removing 32-bit (checked again on 2026-12-01). A Play Console warning [quoted by another developer](https://github.com/pavitra14/engram/issues/18) says the same about devices a release no longer supports. A bad upload caused that warning, so it only shows the wording. After uploading, and before publishing, compare the supported devices in Play Console with the previous release.
2. **Check in the app as well (done in 0.14.0).** See above. This helps if an unsupported version gets installed, but **people on 0.13.0 only get it if they can update**. With option 1, Play may not offer them the update.
3. **Exclude phone models in Play Console.** This isn't enough. Exclusions are by model, or by rules for RAM or chip, and apply to the whole app. Excluded phones can't find or install it ([device catalog](https://support.google.com/googleplay/android-developer/answer/7353455?hl=en)). The page doesn't mention excluding 32-bit phones, and some models might have both 32-bit and 64-bit versions.

**Order:** 0.14.0 has option 2 and still includes 32-bit, so people on those phones can get the message when they update. Option 1 is set up in 0.15.0 ([KingPegasus/OfflineMate#30](https://github.com/KingPegasus/OfflineMate/issues/30)). Allow about 2–3 weeks after 0.14.0 is available to everyone. That's our suggestion, not a Google rule. Overall update numbers won't show how many 32-bit users have updated. The website, README and Play listing text now say that 64-bit Android is needed. **The listing in Play Console has to be updated by hand** from `assets/play-store-listing/listing.md`.

**Check next:**
- **32-bit ARM:** the fix was tested on an S23 Ultra running the 32-bit version (see above), but not on a phone with only 32-bit Android, such as the J7 Prime2. Crash 6 itself wasn't reproduced on ARM. To repeat the test on a 64-bit phone that also runs 32-bit apps (`ro.product.cpu.abilist32` isn't empty), use an APK with all four phone types and run `adb install -r --abi armeabi-v7a <apk>`. Check `primaryCpuAbi` in `adb shell dumpsys package com.offlinemate.app`. **Always switch back afterwards** with `--abi arm64-v8a`. An x86 image that can run ARM apps isn't the same as a phone, so no crash there wouldn't prove that crash 6 is fixed. Google's Android 9 (API 28) `google_apis` x86 image needs `android-sdk-arm-dbt-license`, which a person has to read and accept. The Android 11 (API 30) one uses the standard `android-sdk-license`, and Google says [Android 11 images can run ARM apps](https://android-developers.googleblog.com/2020/03/run-arm-apps-on-android-emulator.html). That page doesn't say whether this includes 32-bit ARM. We haven't tried either image.
- **Android 7 (API 24 and 25):** ExecuTorch's `android/build.gradle.kts` says its native files are built for **API 26 (Android 8)**, and that older versions aren't "guaranteed" to load them. On the 64-bit Android 7.0 emulator, they loaded and the tests in the table worked. That's one x86 emulator and one model, and it doesn't cover Android 7 phones, which use ARM. Building only for 64-bit doesn't change this. **Decide whether to keep supporting Android 7 or raise the minimum to API 26.**
- **Android versions:** ExecuTorch's [getting started page](https://docs.swmansion.com/react-native-executorch/docs/fundamentals/getting-started) says "Android 13+" and `minSdkVersion` 26 or higher. These don't match: API 26 is Android 8, and Android 13 is API 33. OfflineMate's minimum is API 24, which is lower than both. Check what the library really needs before changing our minimum. This is a separate question from 32-bit.
- In Play Console, check how many installs are 32-bit, and whether other crash reports are too. Look for `armeabi-v7a`, `/system/lib/` or `dalvik-cache/arm`.
- Repeat this check after every `react-native-executorch` or Whisper update. Since 0.15.0, builds are 64-bit only by default, so they can't show this problem. Don't use `-PreactNativeArchitectures` when checking `app.json`'s setting, because it overrides it. To test 32-bit, build with `-PreactNativeArchitectures=armeabi-v7a,arm64-v8a,x86,x86_64` and use an x86 (not x86_64) emulator. Check it with `adb shell getprop ro.product.cpu.abilist`.

## Contacts policy from API 37

**Status:** doesn't apply yet. OfflineMate targets API 36. **Checked:** 2026-11-29.

- From 2027-01-27, apps that **target API 37 or later** can use `READ_CONTACTS` only if the Android Contact Picker isn't enough for a core feature. They also need a declaration ([policy preview](https://support.google.com/googleplay/android-developer/answer/16909972?hl=en), [contacts policy](https://support.google.com/googleplay/android-developer/answer/16935362?hl=en)).
- Play has required API 36 since 2026-08-31 ([target SDK rules](https://developer.android.com/google/play/requirements/target-sdk)).
- **Before moving to API 37:** decide whether "What's Sarah's number?" can use the picker, or whether looking up a name needs `READ_CONTACTS`. If it does, prepare the declaration. Check the target SDK deadlines before every release.

## Model downloads in the background

**Status:** working. **The Play declaration still has to be done** ([steps](#how-to-complete-the-foreground-service-declaration)). **Checked:** 2026-11-29.

- Android can stop a download soon after the user leaves the app. `modules/download-keepalive` keeps it going with a foreground service (`FOREGROUND_SERVICE_DATA_SYNC`), a notification and a wake lock (`WAKE_LOCK`). It stops when the download finishes, fails or is cancelled.
- **What starts it:** model and voice typing downloads start when the user taps **Download** (or **Try again** or **Re-download**). There's one exception: if an older install is missing its small tokenizer files, sending a chat message downloads them. They show the same progress screen, with Cancel. Downloads ExecuTorch runs itself don't use the service. If this changes, update the answers below.
- Android can still stop a download, so the app says it "may" stop.
- **Time limit:** Android 15 and later allow `dataSync` services 6 hours in 24 hours, and the app then has to stop the service. Ours does, in `onTimeout` ([time limits](https://developer.android.com/develop/background-work/services/fgs/timeout)). Bringing the app to the front resets the limit.
- **Google recommends something else for this:** a user-initiated data transfer (UIDT) job instead of `dataSync`, when the user starts a network transfer ([Play requirements](https://support.google.com/googleplay/android-developer/answer/13392821?hl=en)). The pages we checked don't say `dataSync` is banned or being removed for this, but a reviewer could ask why we use it. UIDT jobs need Android 14 or later, so older versions would still need another way ([UIDT guide](https://developer.android.com/develop/background-work/background-tasks/uidt)). We haven't switched. If Google rejects the declaration, start there.
- The [policy preview](https://support.google.com/googleplay/android-developer/answer/16965181?hl=en) removes geofencing as a foreground service use from 2027-01-27. It lists no change for `dataSync`.

### How to complete the foreground service declaration

Google requires a declaration for each foreground service type used by apps that target Android 14 or later ([requirements](https://support.google.com/googleplay/android-developer/answer/13392821?hl=en), [policy](https://support.google.com/googleplay/android-developer/answer/13315670?hl=en)). Only someone with access to the Play Console account can do this.

**The video:** [foreground-service-download.mp4](./deployment/media/foreground-service-download.mp4) is a real download on the Pixel emulator (0.14.0, 85 seconds, no sound). It shows the user starting it, switching apps, the notification's progress, returning to the app and cancelling. Record it again if these screens change.

1. **Upload the video and copy its link.** The form asks for a link. Google's foreground service page doesn't say where to host it. For its other permission form, Google prefers YouTube and also accepts a cloud storage link to an mp4 ([that form](https://support.google.com/googleplay/android-developer/answer/9214102?hl=en)). We suggest YouTube, set to **Unlisted**, not Private. Open the link in a private browser window to check that it plays without signing in.
2. **Upload the app bundle (`.aab`) to a release, but don't send it for review yet.** Google doesn't say whether the declaration appears before a bundle with the permission is uploaded. If it isn't in App content yet, uploading the bundle should make it appear. Internal testing is a good place to start. Use the release `.aab`, not the local test APK.
3. **Open OfflineMate in Play Console and go to App content.** Google's pages give two paths: **Monitor and improve → App content**, and **Monitor and improve → Policy and programs → App content** ([App content help](https://support.google.com/googleplay/android-developer/answer/9859455?hl=en)). If you can't see either, search Play Console for "App content".
4. **Find the foreground service declaration.** Look under **Needs attention** and choose **Start declaration**. If it was done before, look under **Actioned** and choose **Manage**. Play Console may also show a link to it on the release page. The exact names may be different.
5. **Find the data sync type** (`FOREGROUND_SERVICE_DATA_SYNC`). Under **Network processing**, tick only **Other** (the form's wording on 2026-11-30). Don't tick **Backing up, restoring**, or anything under **Local processing** or **Other tasks**. After that, the form asked only for the video link. Keep the answers below in case Google asks for more. If another foreground service type is listed, stop and find out which library added it.
6. **Add the video link,** and paste the answers below if the form asks for them.
7. **Read everything once more, save, and submit it** if there's a button for that. Check that **Needs attention** no longer lists it, then finish the release. Check **Publishing overview** too, in case the changes still have to be sent for review.
8. **Write down the result** (the date, version and Google's reply) under **Declaration history**.

Google's foreground service page doesn't say how long the video can be, how long the review takes or whether each update needs a new declaration. Check App content again before every release, and update the declaration if the way the service is used changes.

#### Answers to paste

If a field has a character limit, keep the first sentences.

**What does the app use it for?**

> OfflineMate is an AI assistant that runs on the user's phone, so it needs to download AI model files before it can answer. These files can be several hundred MB to several GB. The user chooses a model and taps Download. Voice typing files also download after the user taps Download. The service keeps the download going if the user switches apps or turns off the screen. A notification shows its progress, and tapping it opens the app. The user can stop it at any time with Cancel download in the app. The service stops when the download finishes, fails or is cancelled. In one case, if small support files are missing from an older installation, they download when the user sends a chat message, with the same progress screen and Cancel button. The service isn't used for ads, analytics or regular background syncing, and doesn't start when the phone starts.

**What happens if the task doesn't start right away?**

> The user has just asked for the download and is waiting for it. A new user can't use the AI assistant until its model is downloaded. If the download is delayed, the assistant isn't ready and it looks as if the Download button didn't work.

**What happens if the task is interrupted?**

> These downloads are large and can take many minutes. If the system interrupts one, it stops and the assistant isn't ready when the user expects it. They may have to return to the app and start the download again, which can take more time and may use more data.

**Video link**

> The YouTube link from step 1.

**If Google asks for a description of the video**

> The user opens OfflineMate, goes to Settings, chooses a model, taps Download now and confirms with Download. The user then opens another app. The download continues, and its notification shows the progress. The user taps the notification to return to OfflineMate, then taps Cancel download. The download stops and its notification disappears.

**Before you submit, know this:** the progress screen in the video says "The download may stop if you switch to another app". That's true, because Android can still stop it, but a reviewer may ask about it. If they do, say the service makes this less likely but can't prevent it on every phone.

#### Declaration history

| Date | Version | Result |
|---|---|---|
| Not submitted yet | 0.14.0 | |

## `expo-file-system` was pinned to 58.0.14 (removed in 0.15.0)

**Status:** fixed in the library; the pin is gone.

- 58.0.15 closed the iOS app as soon as a model download started: it looked up a main-thread-only object from its download queue (`FileSystemLegacyModule.backgroundSession`; see [the crash log](./CRASHES.md#found-in-testing)). 0.14.0 pinned 58.0.14 in `package.json` (the dependency, `overrides` and `expo.install.exclude`).
- 58.0.16 fixes it ([expo/expo#54441](https://github.com/expo/expo/pull/54441), which names the legacy `createDownloadResumable` path the app uses). 0.15.0 uses `~58.0.16`, so it also gets 58.0.15's fix that tells iOS when background downloads finish.
- **Checked on 2026-12-03 with 58.0.16:** on the iPhone 18 Pro simulator (iOS 27.2, Release build), Light (LFM 2.5 VL 450M, 649 MB) started downloading, the app was sent to the Home screen at about 190 MB, and the model and its tokenizers finished there. The app kept running, no crash report was written, and the model answered when the app was opened again. On the Pixel emulator (Android 16), the same download finished and the model answered a photo question. Not checked on a real iPhone.
- **If iOS downloads crash again:** look for `_dispatch_assert_queue_fail` in `FileSystemLegacyModule` or `NetworkTaskSessionManager`, and pin the last good version in all three places again.

## Expo version checks in CI

**Status:** set up on purpose.

- Expo releases updates often, which made CI fail without any code change. CI and the Android release workflow set `EXPO_DOCTOR_SKIP_DEPENDENCY_VERSION_CHECK=1`. Other Expo Doctor problems still fail the run.
- A separate `expo install --check` step only warns. Read its warnings before a release.

## Android's Clock has no date

**Status:** handled in 0.14.0.

- Apps can give Android's Clock only a time, so a one-time alarm rings the next time it comes round. At 4 AM, "wake me at 6:30 tomorrow" was set for that same morning.
- If the alarm would ring on the wrong day, the app doesn't set it and explains what to do instead. Replies always say the day (`src/tools/alarm-tool.ts`, `src/tools/alarm-parser.ts`).

## Two Gemma 4 E2B models share a file name

**Status:** no longer applies: Gemma 4 E2B (text and photo) was removed in 0.15.0. **Checked:** 2026-12-05.

- The text and photo versions were published with the same file name, so one could replace the other (0.14.0 stored the photo one separately). Every model now saves under its own published file name, and a test checks that no two models share one (`tests/unit/downloaded-models.test.ts`). When adding a model, check that its file names aren't already used.
- **Why Gemma was removed:** with the `v0.11.5-libs` native libraries (ExecuTorch 1.6.0), used for crash 1's fix, the Vulkan backend lacks `et_vk.gemma_custom_sdpa` and `aten.rms_norm`, which Gemma's Vulkan files need, and the XNNPACK text file crashed in `xnn_weights_cache_alias_data` on the x86_64 emulator. On a Samsung S23 (8 GB) the XNNPACK text file answered but slowed to 0.5 tok/s ([CRASHES.md](./CRASHES.md#found-in-testing)). Startup deletes Gemma's files (`deleteRemovedModelFiles`).
- **Check next:** only if Gemma is added back: a react-native-executorch release whose libraries and Gemma files match.

## LFM3 photo model needs smaller prefill steps

**Status:** patched in 0.15.0. **Checked:** 2026-12-05.

- Software Mansion's LFM3 VL 2B export (v0.11.1) takes at most 256 tokens per step; LFM 2.5 2.6B and Qwen 3 4B take 128. react-native-executorch 0.11.1 splits long text prompts but sent a photo's whole prefill at once, which failed with "Failed to generate multimodal response". `multimodal_prefiller.cpp` in our patch now reads each input's limit from the model file.
- LFM3's chat template opens `<think>` itself, so both LFM3 models are marked `startsInThink`.
- **Check next:** when updating react-native-executorch (1.0 adds LFM3 to its own registry), check whether the patch is still needed, and try a photo on LFM3 VL 2B.

## Requests can get stuck on an address that doesn't answer

**Status:** fixed in 0.15.0, and tested on an emulator. **Not confirmed on the phone that reported it.** **0.14.0 doesn't have the fix.** **Checked:** 2026-12-02.

**The report:** on a Galaxy S20 (Android 13, 12 GB RAM), "What's the weather in London tomorrow?" got "Internet unavailable. Weather needs a connection; check it and try again." Web search and weather were on. The app version, network and cause on that phone aren't known.

**What we found (Android):**
- **No connection timeout:** React Native 0.88.1 sets OkHttp's connection timeout to 0, which means no limit ([source](https://github.com/react/react-native/blob/v0.88.1/packages/react-native/ReactAndroid/src/main/java/com/facebook/react/modules/network/OkHttpClientProvider.kt)). The app uses OkHttp 4.9.2, which tries a server's addresses one at a time. If the first doesn't answer, the next isn't tried before our own 10-second limit ends the request.
- **Why weather:** the place search (`geocoding-api.open-meteo.com`) has an IPv6 and an IPv4 address. The forecast (`api.open-meteo.com`) only has IPv4. A network with broken IPv6 is one possible cause, but **broken IPv6 itself wasn't tested**: the emulator kept using IPv4. We tested the same thing with a dead IPv4 address first.
- **Wrong message:** Expo's fetch starts every connection error with `fetch failed:`. Weather treated any error with "fetch" in it as "Internet unavailable", and never checked whether the phone was online. Web search did the same.
- **No retry:** one place search in 7 failed from a PC (a secure connection error), and the app didn't try again.
- **`isConnected` isn't enough:** on Android, `expo-network` also returns false, with the type `UNKNOWN`, for connections it doesn't recognise (such as USB tethering) and when its own check fails. Use `isOfflineState` in `src/utils/network-status.ts`. Model downloads could be wrongly blocked in this case too. This comes from the library's code and unit tests. USB tethering wasn't tested.

**Proof:**

| Dead address first, then the real one | Result |
|---|---|
| OkHttp 4.9.2 on a PC, no connection timeout, cancelled after 10 s | Failed at 10.0 s without trying the real address |
| OkHttp 4.9.2 on a PC, 3-second connection timeout | Worked in 3.8 s |
| The app before the fix (Pixel emulator) | "Internet unavailable…" after 10.0 s, **the same message as in the report** |
| The app with the fix (Pixel emulator) | London's weather in 5.9 s |

**Fix:** `modules/connect-timeout` gives each address 4 seconds. Weather tries up to 3 times, within 25 seconds in total. It says the phone is offline only when it has no network, and logs the real error (`src/tools/weather.ts`, `src/utils/network-status.ts`). Web search uses the new message and also logs the error, but doesn't retry.
- With every place search address blocked, weather said the phone seemed to be online, and the log had the connection error. In airplane mode, it said the phone was offline.
- **Other requests:** React Native's `fetch` and network client, and Expo's `fetch`, use this timeout. Libraries that make their own OkHttp client don't, unless they use React Native's client factory. On 2026-12-02, a 795 MB model download was tested with it on a new Pixel emulator, using the 0.15.0 build made just before the time, web search and Settings fixes. It continued in the background (15% to 27%). In airplane mode, it waited at 41% and showed "Waiting for internet". Once the connection was back, it resumed by itself and finished, and the model answered questions. Dead addresses weren't tested with downloads.

**How to test this properly:** **clear the app's web cache before every request** (`cache/http-cache`). The place search is cached, so without this, even weather in airplane mode gets past that step. Our first emulator tests missed the bug because of this. Put a dead address first, and count the packets sent to it. If the count doesn't go up, the test is invalid.

**Check next:** after every React Native or Expo update, check which OkHttp version the app uses (`app:dependencyInsight`) and its connection timeout, then repeat the test above. If another report comes in, ask for the network (Wi-Fi or mobile), any VPN, ad blocker or Private DNS, the app version, and the lines that start with `[OfflineMate] Weather failed` in a bug report. A bug report can contain personal data, so don't add the file to the repo.

## DuckDuckGo's results page can change

**Status:** fixed in 0.15.0. **0.14.0 doesn't have the fix.** **Checked:** 2026-12-02.

- Web search reads the normal results page (`html.duckduckgo.com/html/`) when DuckDuckGo has no direct answer. It isn't an API, so its layout can change at any time.
- **If the layout changes, searches can still seem to work.** The page now has each result's web address before its description. Our code stopped there, so it lost every description but still found the titles. The unit test used an older layout, so it still passed. We don't know when the page changed.
- **What the user sees:** replies with only page titles, facts that aren't in the results, or "I don't have the capability to search the web".
- **Check next, before each release:** search for "population of Iceland" and look at the results sent to the model. Each should have a title, a description and the site's own address. If not, save the page and add its layout to `tests/unit/duckduckgo-provider.test.ts` before fixing the code. Don't use real users' searches.

## Text can lose its last word

**Status:** worked around in 0.15.0. **Version code 20 doesn't have the workaround.** **Checked:** 2026-12-01. **Issue:** [KingPegasus/OfflineMate#29](https://github.com/KingPegasus/OfflineMate/issues/29).

**The problem:** on Android 15 and newer (API 35+), in apps that target API 35 or higher (ours targets 36), React Native text can lose its last word. Accessibility information, such as `uiautomator`, still has the whole text, so **check a screenshot**.
- **Cause:** React Native 0.88.1 measures a line by its letters' spacing (advances). By default, Android's `TextView` breaks lines by how far the letters are drawn (bounds), which can be slightly wider. A line that just fits when it's measured can wrap when it's drawn, and the new line has no room.
- **Proof:** on the tablet emulator (Android 16), "Write a short thank-you note to my neighbor" had the same position and width (`[1885,253][2424,301]`) before and after the workaround. "neighbor" was missing before, and showed after. Only the theme setting changed between those two checks for this text.
- **Workaround:** `plugins/with-text-line-breaking.js` sets `android:useBoundsForWidth` to `false` in `AppTheme`. React Native comes prebuilt in our Android builds, so a `patch-package` change to its Java code wouldn't be used. **Trade-off:** letters that reach past the end of a line, such as in some italic or script fonts, could be cut off slightly at the edge, as on Android 14 and older.
- **React Native's fix:** [react/react-native#58280](https://github.com/react/react-native/pull/58280). It's in the 0.89 release candidates, according to [the request to add it to 0.88](https://github.com/reactwg/react-native-releases/issues/1544), which was still open. There was no 0.88.2 on npm.
- **Checked on the tablet emulator:** short, bold (`**like this**`) and two-line messages, short replies, two new chats, switching tabs, and larger (1.3×) bold text in landscape and portrait.
- **Not checked:** the closed or unfolded foldable, a real phone or tablet, iPhone, iPad, emoji, line breaks, photos or long replies. This `TextView` setting is only on Android. Android 14 and older don't have it and are expected to ignore it, but that hasn't been tested.

**Check next:** after every React Native update, see whether it includes #58280. A test in `tests/unit/text-line-breaking-plugin.test.ts` fails when React Native's `ReactTextView.java` starts setting `setUseBoundsForWidth`. Then remove the plugin and that test file, and repeat these checks.

## Escape closes pop-ups without telling the app (Android 16)

**Status:** not fixed. **Checked:** 2026-12-04 on the 10 GB emulator (Android 16, API 36), 0.15.0 release build.

**The problem:** with a keyboard attached, pressing Escape while a pop-up (a React Native `Modal`) is open closes it, but the app still thinks it's open. In Settings, after Escape closes "Balanced: choose a model", none of the three size buttons open anything until the app is restarted. Back and the pop-up's own Cancel work properly.
- **Cause, so far:** React Native 0.88.1's `ReactModalHostView` sends Escape to `onRequestClose` only when the key is released. On Android 16, the log shows the pop-up's window being closed through Android's back handling (`WindowOnBackDispatcher`) and `onRequestClose` doesn't seem to run. This hasn't been confirmed in React Native's code.
- **Who it affects:** people using a hardware keyboard on Android 16: tablets, foldables and phones with a Bluetooth keyboard. Every pop-up in the app may have the same problem; only the size picker has been checked.
- **Why it isn't patched in React Native:** React Native comes prebuilt in our Android builds, so a `patch-package` change to its Kotlin code wouldn't be used. A fix has to be in our code, for example opening each pop-up as a new one every time.

**Check next:** look for a React Native issue or fix, check the other pop-ups with Escape, and check Android 15 and older.

## x86_64 Android without AVX

**Status:** library limit; the affected models were removed in 0.15.0. **Checked:** 2026-12-05.

- react-native-executorch's x86_64 `libexecutorch.so` (both `v0.11.1-libs` and `v0.11.5-libs`) uses AVX in its fast Hadamard transform, so **Llama 3.2 1B and 3B** (SpinQuant) closed the app with SIGILL on an x86_64 CPU without AVX. XNNPACK picks its kernels at run time, but on such a CPU it uses a fallback path, where **Gemma 4 E2B's XNNPACK build** crashed ([CRASHES.md](./CRASHES.md#found-in-testing)). Both were removed in 0.15.0. The models that remain worked on that emulator, only slowly.
- **Affected:** emulators whose CPU has no AVX and Intel Chromebooks without AVX (some Celerons, such as N4000/N4020). arm64 phones aren't affected.
- **Our test PC can't give emulators AVX.** The `ops_redmi` emulator (now 12 GB RAM, 6 cores, the most the emulator allows) shows only SSE4.2 and F16C in `/proc/cpuinfo`. Windows 10's hypervisor (WHPX, build 19045) doesn't pass AVX on: `-qemu -cpu qemu64,+avx,...` was ignored and `-cpu host` hung at boot. Model speeds there are 3–5 times lower than on a Samsung S23, and Qwen 3 4B timed out, so use a phone to judge speed.

**Check next:** whether Windows 11 or another hypervisor gives the emulator AVX, and whether a Chromebook without AVX is in the Play device list.

## Patched and adjusted libraries

| Library | What we change | When updating |
|---|---|---|
| React Native 0.88.1 and OkHttp 4.9.2 | `modules/connect-timeout` sets a 4-second connection timeout, and shares one web cache between the clients it makes ([details](#requests-can-get-stuck-on-an-address-that-doesnt-answer)) | Check OkHttp's version and timeout, then repeat the dead address test |
| React Native 0.88.1 | `plugins/with-text-line-breaking.js` turns off `useBoundsForWidth` in the app's theme ([details](#text-can-lose-its-last-word)) | Remove it once React Native includes [#58280](https://github.com/react/react-native/pull/58280) |
| `expo-notifications` | `plugins/with-reminder-restart.js` sends restart and update events to our code instead, because Expo deletes missed reminders ([details](#exact-alarms-schedule_exact_alarm)) | Compare the events in Expo's manifest, then repeat device check 6 |
| `@fugood/react-native-audio-pcm-stream` 1.1.4 | A patch gives each recording its own recorder ([crash 2](./CRASHES.md#2-voice-recorder-released-twice)) | Check that the new version has the fix, or update the patch |
| `react-native-keyboard-controller` 1.22.7 | A patch removes the old `package` name from its Android manifest and renames two method parameters to match Android's | Check whether the patch is still needed |
| OpenMP in `react-native-executorch` | `modules/openmp-env` sets `KMP_TOPOLOGY_METHOD=flat` ([crash 3](./CRASHES.md#3-openmp-stopped-the-app-on-a-chromebook)) | Keep it until a Chromebook works without it. Emulators don't have this crash |
| `react-native-executorch` 0.11.1 | A patch sets `nativeLibsVersion` to 0.11.5, and `scripts/executorch-native-libs.cjs` downloads those libraries ([details](#executorch-libraries-crashed-older-arm-phones)) | Remove the patch, the script and the `allowScripts: false` once a version names 0.11.5 or newer itself; repeat the `ldaddal` check |

## ExecuTorch libraries crashed older ARM phones

Checked 2026-12-03.

- **Problem:** react-native-executorch 0.11.1 downloads its native libraries from the [`v0.11.1-libs`](https://github.com/software-mansion/react-native-executorch/releases/tag/v0.11.1-libs) release. Their Android arm64 `libexecutorch.so` uses ARMv8.1 atomic instructions (LSE, such as `ldaddal`), so ARMv8.0 phones (Cortex-A53/A73 chips, such as Helio P60, Exynos 9610 and many Snapdragon 4xx/6xx) stop with SIGILL when a model is freed ([crash 1](./CRASHES.md#1-crash-when-a-model-is-freed-on-older-armv80-phones)). Reported upstream as [software-mansion/react-native-executorch#1665](https://github.com/software-mansion/react-native-executorch/issues/1665). The cause was `-march=armv8.2-a+dotprod` reaching other libraries, fixed by [pytorch/executorch#25302](https://github.com/pytorch/executorch/pull/25302).
- **Fixed libraries:** [`v0.11.5-libs`](https://github.com/software-mansion/react-native-executorch/releases/tag/v0.11.5-libs) (published 2026-11-30, ExecuTorch 1.6.0). [PR #1641](https://github.com/software-mansion/react-native-executorch/pull/1641), still open on 2026-12-03, moves the library itself to them.
- **What we do (0.15.0):** `patches/react-native-executorch+0.11.1.patch` changes `nativeLibsVersion` to 0.11.5. npm runs the library's postinstall before our `patch-package`, so `allowScripts` turns it off and `scripts/executorch-native-libs.cjs` runs the library's `download-libs.js` after the patch. The script stops the install if the version is older than 0.11.5. The download is cached in `~/.cache/react-native-executorch/<version>`; the library's `RNET_*` settings still work.
- **How to check a build:** unzip `lib/arm64-v8a/libexecutorch.so` from the APK or AAB, then with the NDK's tools:
  `llvm-nm -D -C --print-size libexecutorch.so | grep "module::Module::~Module()$"` gives the addresses and sizes (`-D`: the library has no other symbols). There are two: use the larger one (about 0x2e8 bytes), not the 0x24-byte one that only calls it. Then
  `llvm-objdump -d --start-address=<address> --stop-address=<address+size> libexecutorch.so | grep -c "ldadd\|swpal\|casal"` must print 0. With the 0.11.1 libraries it found `ldaddal` at `~Module+0x264` (+612), the crash address. Elsewhere in the library, LSE atomics right after a `cbz` on a CPU flag are compiler helpers with an ARMv8.0 fallback and are fine. Among the other arm64 libraries, `librnwhisper_v8fp16_va_2.so` is expected to have them: whisper.rn loads it only on CPUs with fp16 (ARMv8.2).
- **How to run it on an ARMv8.0 CPU without such a phone** (`scripts/armv8-free-test`, first run 2026-12-05). The Android emulator can't run arm64 system images on an x86 PC, so this runs only ExecuTorch, not the app, with QEMU's user mode in WSL:
  1. QEMU: in WSL, `apt download qemu-user-static` (if it 404s, take the current file name from Ubuntu's `Packages.gz`) and `dpkg -x` it into a folder; no sudo needed.
  2. Android's runtime: the Android 9 arm64 image (`system-images;android-28;default;arm64-v8a`, `arm64-v8a-28_r02.zip`, 427 MB). Its `system.img` has a GPT; copy out the partition from sector 2048, then `debugfs -R "rdump /system/lib64 ."` and `dump /system/bin/linker64` into `<root>/system/`.
  3. Build with the NDK: `clang++ --target=aarch64-linux-android28 -std=c++17 -I node_modules/react-native-executorch/third-party/include freemodel.cpp -L<dir> -lexecutorch -o <dir>/freemodel`, where `<dir>` has the APK's `libexecutorch.so`, `libfbjni.so` and `libc++_shared.so`. Build `stubs.cpp` into `<dir>` twice, as `libjnigraphics.so` and `libandroid.so` (`-shared -fPIC -Wl,-soname,<name>`).
  4. Copy a model `.pte` off an emulator, then `QEMU=… ANDROID_ROOT=<root> run.sh <dir> <model.pte>`. It must print "round 2 freed OK". With the 0.11.1 library it stops at "round 1 freeing" with `SIGILL` at an address ending in `b58` (`~Module+612`). With `max` as the CPU (which has LSE), 0.11.1 passes too, which shows the CPU is the cause.
  - It loads the program and one method, not the XNNPACK delegate: MiniLM's `forward` gave error 32 because that backend is registered by another of the app's libraries. So freeing a delegate isn't covered; the instruction check above covers the rest of the library.
- **Check next:** when updating react-native-executorch, see whether its `nativeLibsVersion` is 0.11.5 or newer. If so, remove the patch, `scripts/executorch-native-libs.cjs`, the postinstall step and the `allowScripts` entry (set it back to `true`), then repeat the check above. The model files weren't changed: our XNNPACK `.pte` files load with the 0.11.5 libraries (tested 2026-12-03).

## Backups and Android's Save screen

Checked 2026-12-02 on Android 16 (Pixel emulator) and a Samsung S23 Ultra.

- **Apps can't open the Save screen straight on a cloud service.** `DocumentsContract.EXTRA_INITIAL_URI` accepts a provider's root, but root ids differ per phone and per account: Google Drive was `1` on an emulator with one account and `3`, `4` and `6` on a phone with three. Only the system's file screen can read them, because document providers are protected by `MANAGE_DOCUMENTS`. A wrong root silently opens Downloads. So "Where to keep it?" has one **Cloud** choice that says to tap ☰ and pick the account, and the screen remembers the last place used ([Open files using the Storage Access Framework](https://developer.android.com/training/data-storage/shared/documents-files)).
- **How services appear there:** each Google account's Drive is listed with its email; Dropbox is listed by the account's name (such as "Personal"); **OneDrive only appears after it's opened and signed in**.
- **Writing again later:** the app keeps permission with `takePersistableUriPermission`. Some apps don't accept the `"wt"` (write and empty) mode, so the module falls back to `"w"` and cuts the file to the new length where it can (`modules/backup-files`).
- **Java memory limits backups with photos.** The backup is built and encrypted in memory, and encrypting holds several copies of it. Checked 2026-12-03 on the Pixel emulator (Android 16): the normal limit is 192 MB per app (`dalvik.vm.heapgrowthlimit`), and an encrypted backup of a chat with six 3 MB photos failed with `OutOfMemoryError` (a 72 MB allocation). The app now asks for `android:largeHeap` (576 MB there, `plugins/with-large-heap.js`). Android doesn't promise how much more a phone gives, and the AI models use native memory, which this doesn't change ([`android:largeHeap`](https://developer.android.com/guide/topics/manifest/application-element#largeHeap), [Manage your app's memory](https://developer.android.com/topic/performance/memory)). If it still runs out, Back up now says the backup is too big for the memory free and suggests turning off Photos in chats. Streaming the backup to the file would remove the limit.
- **Next check:** before each release, on a real phone, back up to Google Drive and Dropbox and restore from them, and check OneDrive once it's signed in. Back up a chat with several large photos, with a password, on a phone with 6 GB of RAM or less. Re-check whether a future Android version lets apps open a chosen cloud service directly.

## Taking photos and reading codes

Checked 2026-12-03 on Android 16 (Pixel emulator), the iOS 26 Simulator and macOS.

- **expo-image-picker's camera always asks for the CAMERA permission on Android**, and app.json blocks that permission (the app only needs one photo at a time). So Android uses `modules/photo-capture`: it sends `MediaStore.ACTION_IMAGE_CAPTURE` to the phone's camera app with a `FileProvider` address for one file, and needs no permission. iOS uses expo-image-picker, which asks for camera access the first time (`NSCameraUsageDescription` in app.json) ([expo-image-picker](https://docs.expo.dev/versions/latest/sdk/imagepicker/), [ACTION_IMAGE_CAPTURE](https://developer.android.com/reference/android/provider/MediaStore#ACTION_IMAGE_CAPTURE)). If CAMERA is ever added to the manifest, check this again: Android then refuses the intent until the permission is granted.
- **Android can close OfflineMate while the camera app is open**, most likely with a large model loaded on a phone with little memory. The camera app still saves the photo, but the request for it is gone. When Chat opens, `recoverPhoto` attaches a photo left in the camera folder ([Activity lifecycle: process death](https://developer.android.com/guide/components/activities/activity-lifecycle)).
- **Apple's default barcode reader doesn't work in the iOS 27.2 Simulator** (checked 2026-12-03). The first request fails with "Could not create inference context" (Vision error 9). After that, requests find nothing and give no error. Revisions 3 and 4 (the newer readers, which use machine learning) also find nothing on the CPU. Revision 2 fails on its default device, but a **new** revision 2 request set to the CPU read every test code. So `modules/code-reader/ios` tries that whenever the default finds no codes. After the fix, the Simulator read the test codes in 95–147 ms in the app. A photo with no code took about 215 ms and still went to the model. On macOS the default reader works (61–79 ms). **Not tested on a real iPhone**, so it isn't known which reader an iPhone ends up using ([VNDetectBarcodesRequest](https://developer.apple.com/documentation/vision/vndetectbarcodesrequest), [setComputeDevice](https://developer.apple.com/documentation/vision/vnrequest/setcomputedevice(_:for:))).
- **Next check:** before each release, on a real Android phone, take a photo, cancel the camera, and read a QR code; once on a phone with "Don't keep activities" on or after `adb shell am kill com.offlinemate.app` while the camera is open. On a real iPhone, take a photo and read a QR code.

## expo-calendar on Android and iOS

Checked 2026-12-03 in `node_modules/expo-calendar` (`EventRepository.kt`, `buildSelectionForEventsQuery`) and on Android 16 (Pixel emulator).

- **`getEventsAsync` on Android only returns events that start and end inside the range** (`BEGIN >= start AND END <= end`). iOS returns events that overlap it. A one-minute search for the event just asked for found nothing, so the duplicate check added it again; `findSameEvent` now searches 2 days on ([expo-calendar](https://docs.expo.dev/versions/latest/sdk/calendar/)).
- **`updateEventAsync` on iOS sets the title, location, notes, all-day and availability from what's passed**, so passing only new times left the event with no title (seen on the iOS 27.2 Simulator, 2026-12-03; `CalendarModule.swift`). Android keeps fields that aren't passed. `moveLastEvent` reads the event first and passes its details back.
- **Alerts are wiped on both platforms unless they're passed** (checked in `node_modules/expo-calendar`, 2026-12-03). Android's `updateEvent` always deletes the event's reminders and adds back only the `alarms` passed; iOS sets alarms from what's passed, like the other fields. `moveLastEvent` passes the event's own `alarms` back, so "make it 4 pm" keeps its 30-minute alert. Not yet checked on a real phone.
- **Android's `getEventsAsync` returns instances of repeating events with the series' id and its `recurrenceRule`.** Updating that id moves every week's copy, so a repeating event found as a duplicate isn't remembered for "make it 4 pm".
- **Still affected:** reading a day's events misses one that runs past the end of the range (say, past midnight). Not fixed yet.
- **Next check:** when expo-calendar is updated, see whether the Android search includes overlapping events.

### Opening the calendar app (Android)

Checked 2026-12-05 on a Samsung Galaxy S23 Ultra (Android 16) and the Pixel emulator.

- **A `content://com.android.calendar/time/<ms>` link isn't only answered by calendar apps.** On the S23 Android offered Google Messages, Samsung Messages and Google Search with it; on the emulator it opened Messages. The Open Calendar button (0.15.0, `modules/calendar-app`) uses `Intent.makeMainSelectorActivity(ACTION_MAIN, CATEGORY_APP_CALENDAR)` instead, so only calendar apps can answer ([Intent.CATEGORY_APP_CALENDAR](https://developer.android.com/reference/android/content/Intent#CATEGORY_APP_CALENDAR)).
- **With two calendar apps (Samsung Calendar and Google Calendar), Android asks which one to use** the first time, unless one is set as the default. The button can't open a day or an event, only the app.
- **No calendar app:** the button says so instead of doing nothing.
- **Next check:** on a new Android version, tap Open Calendar after an event reply and see that only calendar apps are offered.

## The app icon on the Pixel launcher (Android 16)

Checked 2026-12-04 on the `ops_pixel` emulator (Android 16, API 36, Pixel Launcher 16). The 0.15.0 icon (`marketing/tools/make_icons.py`) is a proper adaptive icon: `aapt2 dump badging` shows `res/BW.xml` (an `<adaptive-icon>`) at every density. Even so, this launcher draws it smaller on a pale circle whose colour it takes from the icon (light yellow when the yellow was wider, light blue once the orb got bigger). It does the same to other apps, such as Ops and Clock, so it's the launcher's style, not our icon. On a Samsung S23 Ultra (One UI), the owner checked the icon and it looked right. Don't redesign the icon to "fix" this. Next: check on a real Pixel phone, and look at Android's adaptive icon docs (https://developer.android.com/develop/ui/views/launch/icon_design_adaptive) again if Pixel launchers change.

## Play memory and DEX requirements (from 15 February 2027)

**Status: the default model (LFM 2.5 VL 1.6B, for Balanced and Smartest) is over the foreground limit on 6 GB and 8 GB phones (measured on the emulator). Freeing the model after leaving the app is fixed in 0.15.1. DEX is under the 10 MB line. Play Console's figures not checked yet.** From a Google Play developer email on 2026-12-10. From 15 February 2027, apps that miss these "Product Requirements" can be shown less in Play, limited in updates or have new installs paused. Checked 2026-12-10 ([announcement blog](https://developer.android.com/blog/posts/elevating-app-quality-reducing-memory-usage-and-improving-device-migration), [Android vitals](https://developer.android.com/google/play/vitals), [Memory usage](https://developer.android.com/google/play/vitals/memory-usage), [DEX code optimization](https://developer.android.com/google/play/vitals/code-optimization)).

**Memory: Anonymous RSS + swap.** Play judges the last 28 days. The email says the P90 must stay under the limit for the phone's RAM. The vitals page only says it shows P50 and P90, so check which one the vitals overview flags. Limits for apps (not games), from the vitals page:

| Phone RAM | Foreground | Background / user-perceived service |
|---|---|---|
| Under 4 GB, or over 16 GB | none | none |
| 4 GB | 2.00 GB | 1.00 GB |
| 6 GB | 2.25 GB | 1.25 GB |
| 8 GB | 2.25 GB | 1.50 GB |
| 12 GB | 3.25 GB | 1.75 GB |
| 16 GB | 4.25 GB | 2.00 GB |

- **Only memory not backed by a file counts.** Pages read straight from a model file through mmap don't count. Memory the app allocates, or makes a private copy of, does.
- **Measured 2026-12-10** on `ops_pixel` (8 GB, Android 16, so the 8 GB row: 2.25 GB foreground), 0.15.0 release build, Balanced with LFM 2.5 VL 1.6B, which is the default for both Balanced and Smartest (`src/ai/model-registry.ts`). `RssAnon` from `/proc/<pid>/status`, swap 0 throughout:

  | Moment | Anonymous memory |
  |---|---|
  | Fresh start, Chat open, no model loaded | 0.29–0.31 GB |
  | First question sent: the model loads | climbs about 0.2 GB every 3 s |
  | Model loaded, answering and afterwards | **3.09 GB** (native heap 3.0 GB) |
  | 1–30 s after pressing Home | **3.08 GB**: not freed |

- **So this model counts in full.** The native heap holds about as much as the model file, so ExecuTorch copies the weights into memory it allocates instead of reading them from the file. Any session that asks a question with the default model is over the 2.25 GB foreground limit on 6 GB and 8 GB phones, by about 0.85 GB (3.11 GB after asking about a photo). On 12 GB phones (3.25 GB) it's just under.
- **Qwen 3.5 2B is much lower** despite a bigger file (3.0 GB): **1.48 GB** loaded and answering (native heap 1.4 GB), measured the same way on 0.15.1. Its weights aren't all copied, so it's under the limit on 4–8 GB phones. It answered at 1.5–2 tok/s on the emulator, against 8–9 for LFM 2.5 VL 1.6B, and it can't look at photos. The other Balanced and Smartest models (LFM3 VL 2B, LFM3 1.7B, LFM 2.5 2.6B, Qwen 3 1.7B, MiniCPM5 2B, SmolLM2 1.7B) weren't measured. Light's models (files under about 1.3 GB) should be fine.
- **Fixed in 0.15.1: the background unload never ran on Android.** `registerBackgroundUnload` (`src/utils/performance.ts`) waits 2 seconds with `setTimeout`, but React Native stops JavaScript timers while the app is paused (`onHostPause` in `JavaTimerManager.kt`). The timer only fires when the app comes back, and then the "active" event cancels it. Measured: still 3.08 GB 30 seconds after Home. The app went to oom_adj 900 (cached), and Play's table has no limit for cached apps, so this matters less for Play than for Android closing the app (lmkd, or the Android 17 memory limiter) and for other apps. The settle wait in `llmEngine.unload()` also used a timer, so an unload right after a reply would stall the same way.
  - **What 0.15.1 does (the owner chose this, 2026-12-10):** with no download running, the model **stays loaded** after leaving the app, so coming back needs no reload. Android puts the app in the cached state, which Play's limits don't cover, and closes it if it needs the memory. While a model download runs, the download service keeps the app in the "perceptible" state (oom_adj 200, `fg-service`), where the 1.5 GB limit applies, so the model is **freed straight away** from the `background` event, without a timer. Never while the app waits on a prompt, the camera or the photo picker it opened (`waitingForUser`). iOS still frees it 2 s after leaving. The settle wait now uses a native delay (`DownloadKeepAlive.delay`, a Kotlin coroutine), which runs in the background.
  - **Tested on `ops_pixel`, 0.15.1 release build** ([RELEASE_TESTS.md](./RELEASE_TESTS.md#leaving-the-app-android) L1–L6): no download, 60 s away: 3.09 GB kept, next reply started 2 ms after sending. During a download: 3.10 GB → 0.32 GB within 1 s of Home, download (3.0 GB) finished in the background, model reloaded in about 9 s on return. Freeing within the 1.5 s wait and pressing Home at once: 1.48 GB → 0.33 GB within 2 s while away. Photo picker: model kept, photo attached and answered. No crashes. Android's freezer setting there is `freeze_debounce_timeout=10000`, so nothing in the app runs from about 10 s after it's cached.
  - The in-app download overlay covers the whole screen, so a reply, the camera or the picker during an in-app download can't normally happen. The guards are there in case.
  - **Open:** in one test run, a download stopped about 2.5 s after the app came back from 90 s in the background, with no error seen (the log had been cleared). Three repeats (10 s and 90 s away, then the full download in the background) didn't stop. Watch for downloads that stop after switching apps.
- **Phones under 4 GB have no limit.** The `android:largeHeap` Java heap (backups) is anonymous too, but only while a backup runs.
- **Bitmaps:** 200 MB in the background or a user-perceived service, 400 MB cached, no foreground limit. Photos in chats are shown in the foreground. Not measured.
- **Android 17 memory limiter:** separately from Play, Android 17 (Pixels first, other makers later) slows apps over a per-app limit for the phone's RAM and then closes them. Google doesn't publish the numbers. It shows in `ApplicationExitInfo` as `REASON_MEMORY_LIMITER` on API 37.2, or `REASON_OTHER` with "MemoryLimiter:AnonSwap" on 37.0 and 37.1, and leaves no crash trace ([Android 17 behaviour changes](https://developer.android.com/about/versions/17/behavior-changes-all), [Preparing for broader memory limits](https://android-developers.googleblog.com/2026/08/app-broader-memory-limits.html)). If users report the app closing during a reply on Android 17, add it to [CRASHES.md](./CRASHES.md) and suspect this.

**DEX code.** Apps with more than 10 MB of DEX must score at least 25% for optimization, shrinking and obfuscation. R8 is on in release builds (`android.enableMinifyInReleaseBuilds=true` in Expo's generated `android/gradle.properties`, with `proguard-android-optimize.txt`). The local 0.15.1 release APK (2026-12-10) has one `classes.dex` of 8.07 MB uncompressed (0.12.0: 7.8 MB), under the 10 MB line, so the rule doesn't apply yet. Play measures the bundle, so check its figure too.

**Next:**

1. In Play Console's Android vitals overview, read the memory, bitmap and DEX figures for 0.15.0, by RAM size.
2. Measure the other Balanced and Smartest models the same way. The release build isn't debuggable, so on the emulator use `adb shell "su 0 grep -E 'RssAnon|VmSwap' /proc/<pid>/status"` and `adb shell dumpsys meminfo <pid>`. In Git Bash set `MSYS_NO_PATHCONV=1` first. Also measure on a real 6 GB or 8 GB phone: the emulator's x86_64 build may not use the same memory as arm64.
3. For the foreground limit: a different default on 6 and 8 GB phones (Qwen 3.5 2B fits, but it's slower and can't look at photos), a shorter context (smaller KV cache), or checking why LFM 2.5 VL 1.6B's weights are copied while Qwen 3.5 2B's mostly aren't. Any change to which models each phone gets needs the owner's decision.
4. Check the DEX size of the 0.15.0 bundle in Play's app bundle explorer, or with `android analyze <app>.aab`. Check again whenever native libraries or Expo are updated.
5. Before 15 February 2027, open the links again: the thresholds may change.

## Google Play warnings

These come from the 0.8.1 changelog and **weren't checked again** on 2026-11-29. Check them after the next upload.

| Warning | Status |
|---|---|
| Edge-to-edge uses old Android calls | Open in 0.8.1. The calls come from React Native, Expo and other libraries, not from OfflineMate's code |
| Resizing and rotation limits | Solved in 0.8.1: the manifest no longer locks the app to portrait |
| 16 KB memory pages | Solved in 0.8.1 by removing `vec.so`, the only library that wasn't ready. Check native libraries again after updates |
