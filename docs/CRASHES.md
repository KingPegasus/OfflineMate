# Crash and ANR log

Every crash and ANR ("App isn't responding") we know about, with its cause, fix and current status. Platform and store limits are in [PLATFORM_ISSUES.md](./PLATFORM_ISSUES.md). `CHANGELOG.md` has the full details of each fix.

## Keeping this up to date

- Read this before changing model loading or unloading, voice input, downloads, native modules or `patches/`, and before a release.
- Add an entry for every new report, even when the cause isn't known. If it's a repeat, add it to the existing entry.
- Include the device, Android or iOS version, app version, when it happened, the main lines of the trace, the cause, the fix, the tests and the status. Write "not known" for anything that's missing.
- A fix is **confirmed** only when the release with the fix is in use and the crash hasn't come back there. Until then it's **fixed, not confirmed**.
- Reports on versions older than the fix don't mean it failed. Always check the app version.
- Don't include links to Play Console (they contain the developer account ID), names or other personal details.
- Keep crashes users had separate from crashes found in testing.

"Reported" is when the report was passed on. The crash times are approximate, worked out from Play's "hours ago" or "days ago".

## Summary

| # | What happened | Device | App | Status |
|---|---|---|---|---|
| 1 | Model freed while a reply was being written | Kyocera URBANO V04, Samsung Galaxy A50, **Oppo F9** | 0.12.0, **0.14.0** | **Came back in 0.14.0** (Oppo F9); open |
| 2 | Voice recorder released twice | Xiaomi Mi A3, LGE K51 | 0.12.0, 0.13.0 | Fixed in 0.14.0, not confirmed |
| 3 | OpenMP stopped the app on a Chromebook (2 crashes) | Google Intel Jasper Lake Chromebook | 0.12.0 | Fixed in **0.13.0**, not confirmed |
| 4 | App closed while switching tabs | Redmi Note 14 Pro+ | 0.11.0 | Cause not known |
| 5 | JavaScript error closed the app; the error message is missing | Samsung Galaxy J7 Prime2 | 0.13.0 | Open, cause not known |
| 6 | Crash while loading the voice typing model (32-bit app) | Samsung Galaxy J7 Prime2 | 0.13.0 | Cause not known. Avoided on 32-bit in 0.14.0, not confirmed |
| 7 | Crash while reading from the microphone (32-bit app) | Stylo AURORA | 0.13.0 | Likely fixed in 0.14.0, not confirmed |

**Crashes 6 and 7 came from 32-bit installs.** The AI models can't run there. 0.14.0 explains this and doesn't load them. 0.15.0 is set to build 64-bit only, but isn't released. Crashes 6 and 7 can still be reported from versions people already have. The change doesn't fix crashes on 64-bit devices. See [32-bit Android](./PLATFORM_ISSUES.md#32-bit-android-cant-run-the-ai-models).

**0.14.0 release:** the maintainer reported on 2026-12-01 that it's on Google Play as version code 20. The release date and whether everyone can get it yet aren't known. **The 0.14.0 fixes still aren't confirmed:** check that people are using it and that these crashes haven't come back there.

**ANRs:** none reported as of 2026-11-29. Only reports passed on by the maintainer are listed. Play Console wasn't checked directly, so check it before each release.

## Reported by users

### 1. Model freed while a reply was being written

| Device | Android | App | Reported | Happened |
|---|---|---|---|---|
| Kyocera URBANO V04 | 10 (SDK 29) | 0.12.0 (version code 17) | 2026-11-21 | About 25 hours earlier |
| Samsung Galaxy A50 | 11 (SDK 30) | 0.12.0 | 2026-11-27 | About 3 hours earlier |
| Oppo F9 | 10 (SDK 29) | **0.14.0 (version code 20)** | 2026-12-03 | About 8 hours earlier |

- **Trace:** native crash in `executorch::extension::module::Module::~Module()` (`libexecutorch_jni.so`), called from `MultimodalRunner::~MultimodalRunner` and `LLM::unload`.
- **Cause:** switching models, downloading one again or leaving the app freed the model while its reply was still running. Stopping a reply only takes effect once the native code notices. The native code can also still be finishing for a moment after a reply returns.
- **Fix (0.14.0):** freeing the model waits for the reply to return, then until 1.5 seconds have passed since it returned (`waitUntilSettled`, `DISPOSE_SETTLE_MS` in `src/ai/llm-engine.ts`).
- **Tests:** `tests/unit/llm-engine-unload.test.ts`. Switching models while a reply was being written was also checked on an emulator. The crash itself wasn't reproduced.
- **Came back in 0.14.0 (Oppo F9, reported 2026-12-03):** the same trace, `Module::~Module()+612` ← `Module::~Module()+16` ← `MultimodalRunner::~MultimodalRunner` ← `LLM::unload` ← `ModelHostObject<LLM>::unload`, called from JavaScript on the React Native JS thread (`RuntimeScheduler_Modern::performMicrotaskCheckpoint`, so from a promise callback). It was marked user-perceived. The trace has no JavaScript frames, so it doesn't say which path freed the model. So the 0.14.0 fix doesn't cover every case. Possible causes, none checked yet:
  - The native runner was still working more than 1.5 seconds after its generate returned. The Oppo F9 (Helio P60) is slow, and a photo's prefill can take longer than on the emulator.
  - Something other than `generate` was still running natively and isn't tracked by `generationInFlight`: a load still in progress, or another native call on the model.
  - The model was freed twice, or freed after a load that failed partway (low memory), so its destructor ran on a broken object.
  - The delayed free (`pendingDispose`) ran while a new load or reply had started with the same native module.
- **Next:** find every path that calls `unload()` or `deleteModule()` (switching models, downloading again, leaving the app, Delete data, low memory) and check what native work can still be running. Try to reproduce on a slow emulator (CPU slowed, as in the backup tests) with a photo question, then switch models or leave the app while it's answering.
- **Status:** **open.** Fixed in 0.14.0 for the cases tested, but it came back there. Look for `Module::~Module` or `LLM::unload` in each new version.

### 2. Voice recorder released twice

| Device | Android | App | Reported | Happened |
|---|---|---|---|---|
| Xiaomi Mi A3 | 11 (SDK 30) | 0.12.0 | 2026-11-27 | About 3 days earlier |
| LGE K51 | 12 (SDK 31) | 0.13.0 (version code 18) | 2026-11-29 | About 7 hours earlier |

- **Trace:** `NullPointerException` on `AudioRecord.release()` at `RNLiveAudioStreamModule.java:115`. Both reports have the same error on the same line. The LGE K51 report doesn't show whether the app was 32-bit or 64-bit.
- **Cause:** recordings shared one recorder. Holding the mic again right after letting go started a second recording on it. When the first one ended, it released and cleared the recorder, and the second one crashed.
- **Fix (0.14.0):** each recording has its own recorder (`patches/@fugood+react-native-audio-pcm-stream+1.1.4.patch`).
- **Tests:** two quick holds on the mic on the phone, tablet and foldable emulators, with no crash. Emulators have no microphone input, so this wasn't tested with real speech.
- **See also:** [crash 7](#7-crash-while-reading-from-the-microphone), which is likely caused by the same shared recorder.
- **Status:** fixed, not confirmed. **0.13.0 doesn't have the patch** (checked in commit `4f74cc7`), so the LGE K51 crash doesn't mean the fix failed. More reports from 0.13.0 and earlier are possible. If it happens in 0.14.0 or later, the fix didn't work. When updating that library, check that the new version has the fix or update the patch.

### 3. OpenMP stopped the app on a Chromebook

| Device | Android | App | Crash (thread) | Reported | Happened |
|---|---|---|---|---|---|
| Google Intel Jasper Lake Chromebook | 13 (SDK 33) | 0.12.0 | First (21641) | 2026-11-20, again on 2026-11-21 | About 7 and 31 hours earlier |
| Same model | 13 (SDK 33) | 0.12.0 | Second (19384) | 2026-11-27 | About 3 days earlier |

- **Trace:** the app stopped itself in `__kmp_abort_process`, from `kmp_topology_t::_set_globals` (`libRnExecutorch.so`).
- **Cause:** Android apps run in a virtual machine on Chromebooks. The OpenMP library inside ExecuTorch failed its own check while reading the CPU layout.
- **Fix (0.13.0):** `modules/openmp-env` sets `KMP_TOPOLOGY_METHOD=flat` before the library loads. **The fix is in 0.13.0, not 0.14.0.** Both crashes were on 0.12.0, which doesn't have it.
- **Tests:** `tests/unit/openmp-env-module.test.ts`. On an emulator, the setting was in place at start-up, and chat and photo questions worked. Emulators don't have this crash, so the fix needs a real Chromebook.
- **Status:** fixed, not confirmed. Look for `__kmp_abort_process` in 0.13.0 and later. 0.13.0 (version code 18) is in use: crash 5 came from it. No repeat on 0.13.0 has been passed on as of 2026-11-29, but that doesn't confirm the fix. We don't know whether any Chromebooks have 0.13.0 yet.

### 4. App closed while switching tabs

| Device | Android | App | Reported | Happened |
|---|---|---|---|---|
| Redmi Note 14 Pro+ (12 GB RAM) | 16 | 0.11.0 | 2026-11-20, by a tester | Video from 2026-11-18 |

- **Trace:** none. The tester's video shows the app closing after about a minute of switching tabs. Play has no crash report for that phone.
- **Cause:** not known. It could be related to the microphone permission loop fixed in 0.13.0, but that isn't confirmed. It's also not known whether it was a crash, an ANR or Android closing the app.
- **Tests:** it didn't happen in about 1,100 tab switches on a similar emulator, on 0.11.0 and 0.13.0, and memory use stayed flat. Those tests had the microphone permission undecided, not denied.
- **Status:** open. If it happens on 0.13.0 or later, ask for a bug report (`adb bugreport`, or Developer options → Take bug report) soon afterwards.

### 5. JavaScript error closed the app (message missing)

| Device | Android | App | Reported | Happened |
|---|---|---|---|---|
| Samsung Galaxy J7 Prime2 | 9 (SDK 28) | 0.13.0 (version code 18) | 2026-11-29 | About 21 hours earlier |

- **Trace:** `com.facebook.react.common.JavascriptException`, from `ExceptionsManagerModule.reportException` (`ExceptionsManagerModule.kt:52`), through `NativeRunnable.run` and `MessageQueueThreadHandler.dispatchMessage`. **The trace we have doesn't include the JavaScript error message or the JavaScript stack.** What the user was doing isn't known.
- **What it means:** React Native throws this for a fatal JavaScript error, to close the app. The lines above only show how the error was reported, not where it happened. React Native puts the real error in the exception's message, which is the part that's missing.
- **Don't group by this trace alone:** different JavaScript errors can have this same trace, so Play may show unrelated bugs as one crash. Compare the messages before calling one a repeat or fixed.
- **Cause:** not known. Nothing shows that it only affects this phone, Android 9 or phones with little memory.
- **Possibly related:** [crash 6](#6-crash-while-loading-the-voice-typing-model) came from the same phone model, Android version and app version, and was a 32-bit install. It happened about 5 hours earlier. The reports don't show whether it was the same phone, or whether crash 5 was also a 32-bit install. ExecuTorch is missing in 32-bit installs ([details](./PLATFORM_ISSUES.md#32-bit-android-cant-run-the-ai-models)), so **check this first**. No code has been found that turns the missing library into this fatal error, so the link isn't confirmed.
- **32-bit test (2026-11-29):** on a 32-bit Android 7 emulator (x86), 0.14.0 gave `TypeError: undefined is not a function` each time an AI model tried to load, in Chat and when saving a note. **The app caught it each time, so it didn't crash.** This shows a JavaScript error caused by the missing library, but not the crash. 0.13.0 uses the same versions of ExecuTorch, Whisper and React Native, and also catches this error when loading the notes search model. **The 0.13.0 app itself wasn't run**, and neither photos nor Android 9 was tested ([results](./PLATFORM_ISSUES.md#32-bit-android-cant-run-the-ai-models)).
- **Checked:** the 0.13.0 code (commit `4f74cc7`) was searched for native modules it requires at start-up, date formatting, newer JavaScript features and direct database calls. This didn't identify a cause, but it was a search, not a full review. The app has no error boundary (a screen shown instead of closing when part of the app fails) or JavaScript error handler of its own. It wasn't reproduced, and 0.13.0 wasn't run on Android 9.
- **Fix:** none known. 0.14.0 doesn't load AI models when ExecuTorch isn't available, which removes one source of JavaScript errors. **Nothing shows that this caused the crash, so don't assume 0.14.0 fixes it.**
- **Status:** open. To find the cause, we need one of these:
  1. The text after `JavascriptException:` in Play Console, if it's there. Check the full trace and the crash's other reports, and note whether each one has the same message. Remove any personal text before adding it here, because error messages can include it.
  2. What the user was doing, such as opening the app, chatting, using voice typing or downloading a model.
  3. A bug report taken soon after the crash (`adb bugreport`, or Developer options → Take bug report). It can contain personal data, so don't add the file to the repo.
  4. A crash on Android 9 that we can reproduce with the 0.13.0 release build. If we get a JavaScript stack, use that exact build's source map, if it was kept, to find the line of code.

### 6. Crash while loading the voice typing model

| Device | Android | App | Reported | Happened |
|---|---|---|---|---|
| Samsung Galaxy J7 Prime2 | 9 (SDK 28) | 0.13.0 (version code 18), **32-bit** (`armeabi-v7a`) | 2026-11-29 | About 26 hours earlier |

- **Trace:** native crash in `wsp_ggml_gallocr_alloc_graph`, called from `wsp_ggml_backend_sched_alloc_graph`, `whisper_sched_graph_init`, `whisper_init_state`, `whisper_init_from_file_with_params` and `rnwhisper_jsi::hostInitWhisperContext` (`librnwhisper_vfpv4.so`, build ID `6a5d6ca28f7c40af2c008eb9950f47dfe183ec23`), on thread 11267. The report doesn't include the signal (such as SIGSEGV), fault address or abort message. The trace shows `split_config.armeabi_v7a.apk`, so this was a 32-bit install.
- **What it means:** Whisper, the voice typing library, crashed while setting up memory for its model. It wasn't recording. This also means a voice typing model was already on the phone.
- **When it can happen:** 0.13.0 loads this model when the voice button appears, when the button is pressed, and again after each recording. So it can happen **without pressing the microphone button**. The trace doesn't show which of these it was. From 0.14.0, this doesn't happen when ExecuTorch isn't available, as on 32-bit. Other phones still load it early.
- **Cause:** not known. Possible causes include too little memory, a problem in Whisper's 32-bit code and a damaged model file. None is confirmed. The trace doesn't show how much memory was free.
- **Tests:** not reproduced. On a 32-bit Android 7 emulator (x86), Whisper loaded without crashing when Chat opened, after each recording and after five restarts, using the tiny English model on 0.14.0. **That doesn't rule this crash out:** x86 uses `librnwhisper.so`, but the crash was in the 32-bit ARM library, `librnwhisper_vfpv4.so`. Loading that library hasn't been tested. With the 32-bit fix, a Galaxy S23 Ultra (Android 17) running the 32-bit ARM version of 0.14.0 **didn't load Whisper in any of 4 starts**, including opening Chat, and had no crashes. This shows that the fix avoids the code that crashed, not that Whisper is fixed.
- **Avoided on 32-bit (0.14.0), not fixed:** when ExecuTorch isn't available, the app doesn't show the message box that loads Whisper. On a 32-bit x86 emulator, Whisper no longer loaded at all. The bug in Whisper is still there, and a 64-bit phone could still have it. JavaScript can't catch a native crash like this ([options](./PLATFORM_ISSUES.md#32-bit-android-cant-run-the-ai-models)).
- **Status:** avoided on 32-bit, not confirmed. The fix worked on 32-bit ARM on an S23 Ultra, but not yet on a J7 Prime2 or another phone with only 32-bit Android. Look for `wsp_ggml_gallocr_alloc_graph` in 0.14.0 and later, and note whether each report is 32-bit or 64-bit. **A 64-bit report would mean the 32-bit fix isn't enough.** Also note the signal, abort message and memory details if Play shows them.

### 7. Crash while reading from the microphone

| Device | Android | App | Reported | Happened |
|---|---|---|---|---|
| Stylo AURORA | 14 (SDK 34) | 0.13.0 (version code 18), **32-bit** | 2026-11-29 | About 25 hours earlier |

- **Trace:** Android stopped the app with `abort`, from `__android_log_assert` in `ClientProxy::releaseBuffer` (`libaudioclient.so`). It was called from `AudioRecord::releaseBuffer`, `AudioRecord::read`, `android.media.AudioRecord.read` and `me3.run` (renamed app code), on thread 9257. The report doesn't include the abort message. `/system/lib/` (not `lib64`) and `dalvik-cache/arm` show that it was a 32-bit process.
- **Likely cause:** the shared recorder from [crash 2](#2-voice-recorder-released-twice). In 0.13.0, stopping and quickly starting a recording could leave two threads reading from the same `AudioRecord`. This can break its buffer tracking, which is what `releaseBuffer` checks. In a search of the installed packages' Android code and our own modules, the audio library was the only code using `AudioRecord`.
- **Not confirmed:** the trace shows one thread, not the second reader, and has no abort message. To confirm that `me3` is the recording thread, we need the 0.13.0 release's mapping file. In a local 0.14.0 build that thread is called `oe3`, but these names change between builds, so that doesn't prove it.
- **Fix (likely, 0.14.0):** the crash 2 patch gives each recording thread its own recorder, so two threads can't read from the same one. 0.13.0 doesn't have this patch.
- **Tests:** the two quick holds tested for crash 2 didn't reproduce this crash. They ran on 64-bit emulators without microphone input. On 2026-11-29, ten pairs of quick presses on 0.14.0 also caused no crash on either a 32-bit (x86) or a 64-bit Android 7 emulator, again without microphone input. 0.13.0 wasn't run for comparison, so this doesn't show that the fix works. This wasn't tested on a 32-bit phone or with real speech.
- **32-bit:** this bug doesn't depend on 32-bit. The AI models still can't run on this install. 0.14.0 hides voice typing there, so this phone can't show whether the recorder fix works ([details](./PLATFORM_ISSUES.md#32-bit-android-cant-run-the-ai-models)).
- **Status:** likely fixed, not confirmed. If `ClientProxy::releaseBuffer` appears in 0.14.0 or later, the shared recorder wasn't the only cause.

## Found in testing

| What happened | Where | Cause and fix | Status |
|---|---|---|---|
| iOS closed as soon as a model download started | iPhone simulator, while preparing 0.14.0; never released | `expo-file-system` 58.0.15 uses something iOS allows only on the main thread from its download queue (`FileSystemLegacyModule.backgroundSession`). Pinned to 58.0.14 in 0.14.0. | Fixed in `expo-file-system` 58.0.16 ([expo/expo#54441](https://github.com/expo/expo/pull/54441)); 0.15.0 removes the pin. A background download finished on the iOS simulator without a crash (2026-12-03). Not checked on a real iPhone. See [the pin](./PLATFORM_ISSUES.md#expo-file-system-was-pinned-to-58014-removed-in-0150). |
| iOS closed when Chat opened: `Cannot find native module 'ExpoAlarm'` | iOS testing | `expo-alarm` is only for Android, but the app loaded it on iOS too. It now loads only when an alarm is set on Android (`src/tools/alarm-tool.ts`). | Fixed in 0.9.0. No iOS version has been released. |
