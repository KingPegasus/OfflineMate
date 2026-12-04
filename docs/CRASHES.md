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
| 1 | Crash when a model is freed, on older (ARMv8.0) phones | Kyocera URBANO V04, Samsung Galaxy A50, **Oppo F9** | 0.12.0, **0.14.0** | Cause found; fixed in **0.15.0** (newer ExecuTorch libraries), not released or confirmed |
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

### 1. Crash when a model is freed, on older (ARMv8.0) phones

Called "Model freed while a reply was being written" until 0.15.0, when the real cause was found.

| Device | Chip (CPU cores) | Android | App | Reported | Happened |
|---|---|---|---|---|---|
| Kyocera URBANO V04 | Snapdragon 630 (8× Cortex-A53) | 10 (SDK 29) | 0.12.0 (version code 17) | 2026-11-21 | About 25 hours earlier |
| Samsung Galaxy A50 | Exynos 9610 (Cortex-A73/A53) | 11 (SDK 30) | 0.12.0 | 2026-11-27 | About 3 hours earlier |
| Oppo F9 | Helio P60 (Cortex-A73/A53) | 10 (SDK 29) | **0.14.0 (version code 20)** | 2026-12-03 | About 8 hours earlier |
| Tecno (model not shown) | Not known | 12 (SDK 31) | 0.14.0 (version code 20) | 2026-12-04 | About 41 hours earlier |

- **Trace:** native crash in `executorch::extension::module::Module::~Module()+612` (`libexecutorch.so`) ← `Module::~Module()+16` ← `MultimodalRunner::~MultimodalRunner` ← `LLM::unload` ← `ModelHostObject<LLM>::unload`, on the React Native JS thread.
- **Cause (found 2026-12-03):** react-native-executorch 0.11.1 downloads prebuilt ExecuTorch libraries from its `v0.11.1-libs` release. Their Android arm64 `libexecutorch.so` was built for ARMv8.2 and uses ARMv8.1 atomic instructions (LSE) that ARMv8.0 cores (Cortex-A53, A73) don't have. The instruction at `~Module()+612` is `ldaddal` (a reference count going down when the model is freed), so the app stops with SIGILL every time a model is freed on these phones. All three phones have ARMv8.0 chips (the URBANO V04's Snapdragon 630 checked 2026-12-03 on [KDDI's spec sheet](https://www.au.com/content/dam/au-com/mobile/product/smartphone/v04/pdf/v04_catalog.pdf) and [devicespecifications.com](https://www.devicespecifications.com/fr/model/8c8851b5)). Newer phones (ARMv8.2 and up, such as the S23 Ultra) are fine, which is why it never happened in testing. Checked with `llvm-objdump` on our `libexecutorch.so`: `~Module` starts at 0x2ed8f4 and the `ldaddal` is at 0x2edb58, which is exactly +612. Upstream: [software-mansion/react-native-executorch#1665](https://github.com/software-mansion/react-native-executorch/issues/1665), fixed in ExecuTorch by [pytorch/executorch#25302](https://github.com/pytorch/executorch/pull/25302) (the `-march=armv8.2-a` flag leaked into other libraries).
- **The 0.14.0 fix didn't address this.** It made freeing a model wait for a reply to finish (`waitUntilSettled`, `DISPOSE_SETTLE_MS` in `src/ai/llm-engine.ts`), on the theory that the model was freed mid-reply. That wait is harmless and stays, but the crash happens on any free, reply or not.
- **Fix (0.15.0):** `patches/react-native-executorch+0.11.1.patch` makes the library download the `v0.11.5-libs` release, rebuilt with the fix. `scripts/executorch-native-libs.cjs` runs the download after `patch-package` (npm runs the library's own postinstall first, so `allowScripts` turns that off) and refuses anything older than 0.11.5. In the new arm64 `libexecutorch.so`, `~Module` (at 0x306e74) has no `ldaddal`.
- **Tests:** `tests/unit/install-scripts.test.ts` checks the patch, the postinstall and `allowScripts`. The crash was reproduced on 2026-12-05 on an emulated Cortex-A53 (see below); the app itself can't run there, since the emulators are x86_64 and the test phone is ARMv9. The 0.15.0 release build was checked on an emulator (models load, answer, read photos and switch) and the APK's arm64 library was checked with `llvm-objdump`. See [RELEASE_TESTS.md](./RELEASE_TESTS.md).
- **Before releasing:** check the release APK's `lib/arm64-v8a/libexecutorch.so` has no `ldaddal` in `Module::~Module` (the command is in `docs/PLATFORM_ISSUES.md`). If possible, test on a phone with a Cortex-A53/A73 chip (for example Helio P60/G-series, Exynos 9610, Snapdragon 4xx/6xx): load a model, then switch to another.
- **Retested (0.15.0 release build, 2026-12-03):** the installed APK's arm64 `libexecutorch.so` (sha256 `a2a5bb8f…`) has no LSE atomics in `Module::~Module` (0x306e74, 0x2e8 bytes). On the Pixel emulator, switching from Balanced to Light **while a 300-word reply was being written** stopped the reply and freed Balanced without a crash (same process); Light answered, switching back to Balanced and a force stop and reopen worked, and Balanced answered. Still not run on an ARMv8.0 phone. On a Galaxy S23 Ultra (ARMv9, the 0.15.0 arm64 libraries), switching Balanced to Light while a reply was being written stopped it at 919 characters and freed Balanced without a crash; Light answered, and switching back, a force stop and reopening worked (2026-12-04). That phone never had the crash, so this only shows the new libraries work on real arm64.
- **Reproduced and retested on an emulated ARMv8.0 CPU (2026-12-05):** QEMU user mode (`-cpu cortex-a53`) with Android 9's arm64 runtime ran a small program that loads a model with ExecuTorch and frees it, twice (`scripts/armv8-free-test`, steps in `docs/PLATFORM_ISSUES.md`). With the 0.14.0 build's `libexecutorch.so` (sha256 `0a9fd93b…`, from its AAB), freeing MiniLM and Light (LFM 2.5 VL 450M) **stopped with `SIGILL` (ILL_ILLOPN) at an address ending in `b58`, the `ldaddal` at `~Module+612`**: the reported crash. With QEMU's `max` CPU, which has LSE, the same library freed both times. With the 0.15.0 library (`a2a5bb8f…`), both models were freed twice on Cortex-A53, and MiniLM on Cortex-A57, without a crash. Not covered: the XNNPACK delegate (registered by another library), and the whole app on an ARMv8.0 phone.
- **Status:** **fixed in 0.15.0, not released.** Not confirmed until 0.15.0 is in use and `Module::~Module` stops appearing. Reports from 0.14.0 and older will keep coming.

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
- **Retested (0.15.0 release build, 2026-12-03):** ten pairs of quick holds on the mic on the Pixel, small phone, tablet and foldable emulators: same process afterwards, no `AudioRecord.release` error, no fatal errors. No real speech (the emulators' mics are silent; the app said "No speech detected").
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
- **Retested (0.15.0 release build, 2026-12-03):** `OfflineMateOpenMP: KMP_TOPOLOGY_METHOD=flat` was logged at startup on the Pixel, small phone, tablet and foldable emulators. Not run on a Chromebook.
- **Status:** fixed, not confirmed. Look for `__kmp_abort_process` in 0.13.0 and later. 0.13.0 (version code 18) is in use: crash 5 came from it. No repeat on 0.13.0 has been passed on as of 2026-11-29, but that doesn't confirm the fix. We don't know whether any Chromebooks have 0.13.0 yet.

### 4. App closed while switching tabs

| Device | Android | App | Reported | Happened |
|---|---|---|---|---|
| Redmi Note 14 Pro+ (12 GB RAM) | 16 | 0.11.0 | 2026-11-20, by a tester | Video from 2026-11-18 |

- **Trace:** none. The tester's video shows the app closing after about a minute of switching tabs. Play has no crash report for that phone.
- **Cause:** not known. It could be related to the microphone permission loop fixed in 0.13.0, but that isn't confirmed. It's also not known whether it was a crash, an ANR or Android closing the app.
- **Tests:** it didn't happen in about 1,100 tab switches on a similar emulator, on 0.11.0 and 0.13.0, and memory use stayed flat. Those tests had the microphone permission undecided, not denied.
- **Retested (0.15.0 release build, 2026-12-03), with the microphone permission denied this time:** 600 tab switches each on the small phone and tablet emulators, with no crash, ANR or permission prompt, and the same process throughout. Memory went from about 220 MB to 267 MB in the first 300 (screens opened for the first time), then stayed level (+5 MB and −1 MB in the next 300).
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
- **Retested (0.15.0 release build, 2026-12-03):** the APK has only `arm64-v8a` and `x86_64` libraries, and installing it on the 32-bit Android 7 emulator failed with `INSTALL_FAILED_NO_MATCHING_ABIS`, so 32-bit phones can't install 0.15.0. Android 9 still wasn't tested.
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
- **Retested (0.15.0 release build, 2026-12-03):** 0.15.0 can't be installed on 32-bit Android (see crash 5), so this 32-bit crash can't happen in it. Whisper loaded without crashes on the four 64-bit emulators during the mic test.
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
- **Retested (0.15.0 release build, 2026-12-03):** the crash 2 test on four 64-bit emulators gave no `releaseBuffer` abort. 0.15.0 can't be installed on 32-bit Android.
- **Status:** likely fixed, not confirmed. If `ClientProxy::releaseBuffer` appears in 0.14.0 or later, the shared recorder wasn't the only cause.

## Found in testing

| What happened | Where | Cause and fix | Status |
|---|---|---|---|
| **Android closed as soon as Gemma 4 E2B multimodal started loading** (SIGABRT on thread `RN_ET_Worker0`). Abort message: `In function build_graph(), assert failed (VK_HAS_OP(op_name)): Missing operator: et_vk.gemma_custom_sdpa.default`. Trace: `VisionEncoder::load` → `Program::load_method` → `BackendDelegate::Init` in `libvulkan_executorch_backend.so` → `runtime_abort` | 10 GB x86_64 emulator (Android 16), 0.15.0 release build, 2026-12-04. Happened twice, on the first message after setup | **Caused by 0.15.0's native library change** (crash 1's fix). On Android, react-native-executorch 0.11.1 picks this model's **Vulkan** build. The `v0.11.5-libs` libraries we now use are a new ExecuTorch build (1.6.0, "not yet device-tested" in their release notes) whose Vulkan backend has no `gemma_custom_sdpa`; the `v0.11.1-libs` one that 0.14.0 shipped does (checked with `grep` on both x86_64 `libvulkan_executorch_backend.so` files, 2026-12-04). So 0.14.0 probably didn't have this crash. Switching to the XNNPACK build didn't help: see the next row | **Model removed in 0.15.0** (not reported by users) |
| **Android closed on the first message to Gemma 4 E2B (text only, Balanced)** (SIGABRT on `RN_ET_Worker0`). Abort message: `Missing operator: aten.rms_norm.default` | 10 GB x86_64 emulator (Android 16), 0.15.0 release build, 2026-12-04, 7 seconds after the first question | Same cause as the row above: its Vulkan build needs an operator the `v0.11.5-libs` Vulkan backend doesn't have | **Model removed in 0.15.0** (found before release) |
| **Android closed while loading Gemma 4 E2B's XNNPACK build** (SIGSEGV on `RN_ET_Worker0`/`RN_ET_Worker1`). Trace: `xnn_weights_cache_alias_data+12` ← `xnn_subgraph_alias_fp32_fallback_data` ← `xnn_create_runtime_v4` ← `XNNCompiler::compileModel` ← `XnnpackBackend::init` in `libxnnpack_executorch_backend.so` | 10 GB x86_64 emulator (Android 16), 0.15.0 release build with the text model switched to XNNPACK, 2026-12-04, twice, a few seconds after the first question | Tried as a way round the Vulkan rows. The `v0.11.5-libs` XNNPACK library is a different build from `v0.11.1-libs` (the alias function isn't in the old one). The crash is in XNNPACK's "fp32 fallback" path, used when the CPU lacks newer instructions, and this emulator's CPU has no AVX (only SSE4.2 and F16C, from `/proc/cpuinfo`). The libraries' release notes say Gemma 4's XNNPACK build loads after their fix for `xnn_status_unsupported_hardware`, so arm64 phones may well be fine; **not checked on an arm64 phone** | **Model removed in 0.15.0.** **Emulator only, so far.** On a Samsung S23 (8 GB, arm64) with the same build, 2026-12-04, Gemma 4 E2B (text, XNNPACK) loaded and answered 3 of 3 questions correctly without crashing. It slowed from 6.1 to 2.6 to 0.5 tok/s as Android moved about 3.5 GB of it to swap, so it is too big to use on 8 GB phones. The photo model (4.5 GB) couldn't be tested on a phone |
| **Llama 3.2 1B closed the app on the first message** (SIGILL, `ILL_ILLOPN`, on `RN_ET_Worker0`). Trace: `helper_float_13_recursive+95` ← `fht_float` ← `torch::executor::native::fast_hadamard_transform_out` ← `Method::execute` ← `TextPrefiller::prefill` in `libexecutorch_jni.so` | 10 GB x86_64 emulator (Android 16), 0.15.0 release build, 2026-12-04, 8 seconds after the first question | Llama 3.2's SpinQuant builds use a fast Hadamard transform that the x86_64 library compiles with AVX (`ymm` registers), and this emulator's CPU has no AVX. **Not new:** the `v0.11.1-libs` x86_64 library uses AVX in the same function. Only x86_64 Android without AVX is affected (emulators started without it, and some low-end Intel Chromebooks such as Celeron N4000/N4020); arm64 phones are not. Llama 3.2 3B (Smartest) is SpinQuant too | **Model removed in 0.15.0.** **Emulator only.** On a Samsung S23 (arm64), 2026-12-04, Llama 3.2 1B answered 3 of 3 correctly at 14–26 tok/s using 1.6 GB, and Llama 3.2 3B ran without this crash (see the next row) |
| **Android closed OfflineMate to free memory** while Llama 3.2 3B (Smartest) answered its third question. `lmkd: Reclaim 'com.offlinemate.app' … reason: min2x watermark is breached`; no crash trace | Samsung S23 (8 GB, Android 17), a 0.15.0 test build with Smartest's 10 GB limit lowered to 8 GB, 2026-12-04 | Out of memory: about 3 GB of the model was in swap and the second answer ran at 0.2 tok/s. The first answer was right at 13.8 tok/s | **Model removed in 0.15.0.** **Expected; can't happen in a release.** 8 GB phones can't download Smartest (`src/utils/ram-rules.ts`). Qwen 3 4B and Gemma's photo model are bigger, so they weren't tried |
| **LFM3 VL 2B: "Failed to generate multimodal response"** when asked about a photo (no crash). Native log: `resize a bounded tensor with a maximum capacity of 256 elements to 302` (error code 16) | 12 GB x86_64 emulator (Android 16), 0.15.0 test build, 2026-12-05, café menu photo | The model's files take at most 256 tokens per step; react-native-executorch's photo prefill sent the photo and prompt in one step. Patched to read each step's limit and send pieces that fit (`multimodal_prefiller.cpp` in `patches/react-native-executorch+0.11.1.patch`); the same photo then got a correct answer | **Fixed in 0.15.0** (not released). Emulator only |
| **ANR: "OfflineMate isn't responding"** after Qwen 3.5 2B's replies, in Settings. `Input dispatching timed out … Waited 5000ms for FocusEvent(hasFocus=false)`. The main thread waited in `HardwareRenderer.setStopped`; `RenderThread` was inside the emulator's graphics pipe (`eglCreateWindowSurface` → `libEGL_emulation.so` `qemu_pipe_read`) | 10 GB x86_64 emulator (Android 16), 0.15.0 release build, 2026-12-04, after about 6 hours of model tests, with four other emulators running on the same PC | The emulator's display services (`composer3-service.ranchu`, `surfaceflinger`) were at 80% CPU, and the stuck call was in the emulator's own OpenGL pipe. Probably the overloaded emulator, not the app; it didn't happen again after restarting the emulator | **Not an app bug, as far as known.** Watch for ANRs with `RenderProxy::setStopped` in Play Console |
| iOS closed as soon as a model download started | iPhone simulator, while preparing 0.14.0; never released | `expo-file-system` 58.0.15 uses something iOS allows only on the main thread from its download queue (`FileSystemLegacyModule.backgroundSession`). Pinned to 58.0.14 in 0.14.0. | Fixed in `expo-file-system` 58.0.16 ([expo/expo#54441](https://github.com/expo/expo/pull/54441)); 0.15.0 removes the pin. A background download finished on the iOS simulator without a crash (2026-12-03). Not checked on a real iPhone. See [the pin](./PLATFORM_ISSUES.md#expo-file-system-was-pinned-to-58014-removed-in-0150). |
| iOS closed when Chat opened: `Cannot find native module 'ExpoAlarm'` | iOS testing | `expo-alarm` is only for Android, but the app loaded it on iOS too. It now loads only when an alarm is set on Android (`src/tools/alarm-tool.ts`). | Fixed in 0.9.0. No iOS version has been released. |
