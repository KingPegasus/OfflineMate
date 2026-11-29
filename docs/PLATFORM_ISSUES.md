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
| **Foreground service:** declare `FOREGROUND_SERVICE_DATA_SYNC` in Play Console before uploading | [Model downloads](#model-downloads-in-the-background) |
| **Exact alarms:** after uploading, see whether App content asks for a declaration | [Exact alarms](#exact-alarms-schedule_exact_alarm) |
| **`USE_EXACT_ALARM`:** check that it isn't in the app's final manifest | [Exact alarms](#exact-alarms-schedule_exact_alarm) |
| **iOS:** start a real model download, not just the app, after any Expo update | [`expo-file-system`](#expo-file-system-stays-at-58014) |
| **Target SDK:** read the Contacts policy before moving to API 37 | [Contacts](#contacts-policy-from-api-37) |
| **Privacy:** compare the privacy policy, the website summary, the in-app text and Play's Data safety answers with what the app does | [legal/README.md](./legal/README.md) |
| **Crashes and ANRs:** check Play Console and update the log | [CRASHES.md](./CRASHES.md) |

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
- **After a restart or an app update, it deletes reminders whose time has passed without showing them.** A one-time reminder missed while the phone is off is lost. This isn't fixed.

**What OfflineMate does:**
- `modules/reminder-alarms` sets the alarms again at their original times:
  - when the permission is turned on, even if the app is closed
  - when the app starts or comes to the front, which also covers a force stop and turning the permission off
- It reuses each alarm, so there are no duplicates. It must stay native: setting an old "in 20 minutes" reminder again from JavaScript would restart its 20 minutes.
- It doesn't run Expo's own setup, because that deletes overdue reminders. A reminder that's at least a minute overdue is shown once as "Late reminder", and only then removed (`src/utils/reminder-alarms.ts`).
- After the first reminder is saved, the app explains the permission and offers **Open settings** or **Not now**. It asks only once. When reminders may be late, each reply says so. **Settings → On-time reminders** opens the switch later.
- It uses Expo's classes, so check that it still builds, and repeat the device checks below, after every `expo-notifications` update.

**Device checks:** results are in the 0.14.0 section of `CHANGELOG.md`. Repeat these after any reminder change:
1. Set a reminder with the permission off, then turn it on with the app open and with it closed. The alarm should become exact, at the same time, with no duplicate.
2. Turn the permission off. Android closes the app and removes its exact alarms. Opening the app should restore them.
3. Force stop the app, then open it. Its reminders should come back.
4. Let a reminder pass while its alarm is cancelled, then open the app twice. It should appear only once.
5. Restart the phone. Reminders should still be set before the app is opened.

`adb shell dumpsys alarm` shows each alarm's time and window (0 means exact). `adb shell cmd appops set --uid com.offlinemate.app SCHEDULE_EXACT_ALARM allow` (or `deny`) switches the permission.

**Still limited:**
- Reminders can't go off while the permission has been turned off or the app has been force stopped, until the app is opened again.
- Some phones limit background apps, so even exact alarms could be minutes late. This hasn't been tested on real phones.

## Contacts policy from API 37

**Status:** doesn't apply yet. OfflineMate targets API 36. **Checked:** 2026-11-29.

- From 2027-01-27, apps that **target API 37 or later** can use `READ_CONTACTS` only if the Android Contact Picker isn't enough for a core feature. They also need a declaration ([policy preview](https://support.google.com/googleplay/android-developer/answer/16909972?hl=en), [contacts policy](https://support.google.com/googleplay/android-developer/answer/16935362?hl=en)).
- Play has required API 36 since 2026-08-31 ([target SDK rules](https://developer.android.com/google/play/requirements/target-sdk)).
- **Before moving to API 37:** decide whether "What's Sarah's number?" can use the picker, or whether looking up a name needs `READ_CONTACTS`. If it does, prepare the declaration. Check the target SDK deadlines before every release.

## Model downloads in the background

**Status:** working. **The Play declaration still has to be done.**

- Android can stop a download soon after the user leaves the app. `modules/download-keepalive` keeps it going with a foreground service (`FOREGROUND_SERVICE_DATA_SYNC`), a notification and a wake lock (`WAKE_LOCK`). It runs only during downloads the user starts.
- In Play Console, go to **App content → Foreground service permissions** and declare it before uploading. Play asks for a short video of starting a download and switching apps.
- Android can still stop a download, so the app says it "may" stop.

## `expo-file-system` stays at 58.0.14

**Status:** waiting for a fixed version.

- 58.0.15 closes the iOS app as soon as a model download starts (see [the crash log](./CRASHES.md#found-in-testing)). Opening the app or chatting doesn't show the problem.
- The pin is in three places in `package.json`: the dependency, `overrides` (so `expo` doesn't install its own copy) and `expo.install.exclude`.
- 58.0.14 doesn't have 58.0.15's other fixes, including the one that tells iOS when background downloads finish.
- **Before removing the pin:** start a real model download on iOS, send the app to the background and let the download finish. Then remove the pin from all three places.

## Expo version checks in CI

**Status:** set up on purpose.

- Expo releases updates often, which made CI fail without any code change. CI and the Android release workflow set `EXPO_DOCTOR_SKIP_DEPENDENCY_VERSION_CHECK=1`. Other Expo Doctor problems still fail the run.
- A separate `expo install --check` step only warns. Read its warnings before a release.

## Android's Clock has no date

**Status:** handled in 0.14.0.

- Apps can give Android's Clock only a time, so a one-time alarm rings the next time it comes round. At 4 AM, "wake me at 6:30 tomorrow" was set for that same morning.
- If the alarm would ring on the wrong day, the app doesn't set it and explains what to do instead. Replies always say the day (`src/tools/alarm-tool.ts`, `src/tools/alarm-parser.ts`).

## Two Gemma 4 E2B models share a file name

**Status:** handled in 0.14.0.

- The text and photo versions are published with the same file name, so one could replace the other. The photo version is now stored separately (`separateGemmaPhotoModel` in `src/ai/model-manager.ts`).
- When adding a model, check that its file names aren't already used.

## Patched and adjusted libraries

| Library | What we change | When updating |
|---|---|---|
| `@fugood/react-native-audio-pcm-stream` 1.1.4 | A patch gives each recording its own recorder ([crash 2](./CRASHES.md#2-voice-recorder-released-twice)) | Check that the new version has the fix, or update the patch |
| `react-native-keyboard-controller` 1.22.7 | A patch removes the old `package` name from its Android manifest and renames two method parameters to match Android's | Check whether the patch is still needed |
| OpenMP in `react-native-executorch` | `modules/openmp-env` sets `KMP_TOPOLOGY_METHOD=flat` ([crash 3](./CRASHES.md#3-openmp-stopped-the-app-on-a-chromebook)) | Keep it until a Chromebook works without it. Emulators don't have this crash |

## Google Play warnings

These come from the 0.8.1 changelog and **weren't checked again** on 2026-11-29. Check them after the next upload.

| Warning | Status |
|---|---|
| Edge-to-edge uses old Android calls | Open in 0.8.1. The calls come from React Native, Expo and other libraries, not from OfflineMate's code |
| Resizing and rotation limits | Solved in 0.8.1: the manifest no longer locks the app to portrait |
| 16 KB memory pages | Solved in 0.8.1 by removing `vec.so`, the only library that wasn't ready. Check native libraries again after updates |
