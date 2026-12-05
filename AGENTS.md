# Agent Execution Notes

This file defines repository-specific behavior for AI coding agents.

## Build Intent Policy (Critical)

When the user asks to "build locally", "build the app", or similar without specifying debug/dev:

- Default to a **release-style local build**, not a dev-client/debug build.
- Use Android release commands by default:
  - `cd android`
  - `./gradlew app:assembleRelease` (Windows: `.\gradlew.bat app:assembleRelease`)
- If installation is requested, install the release artifact:
  - `adb install -r app/build/outputs/apk/release/app-release.apk`

Do **not** default to:

- `expo run:android`
- `app:assembleDebug`
- Any flow that opens Expo Dev Launcher / development client

unless the user explicitly asks for debug/dev-client behavior.

## Clarification Rule

If intent is ambiguous, ask one direct question before building:

- "Do you want a release APK that opens directly, or a dev-client build that requires Metro?"

## Changelog Rule

- Never add an `## [Unreleased]` section to `CHANGELOG.md`.
- Every entry goes under a concrete version heading with a date: `## [X.Y.Z] - YYYY-MM-DD`, newest first.
- Use the next version after the latest released one (patch for dependency/tooling-only changes, minor for features), and keep it in sync with `version` in `app.json`.
- Record unresolved limitations (blocked upgrades, allowlisted advisories, toolchain requirements) under a `### Known issues` subsection of that version.

## Known Problems Rule

Two documents record problems that have come up before:

- `docs/CRASHES.md`: every known crash and ANR, with its trace, cause, fix and status.
- `docs/PLATFORM_ISSUES.md`: Android, iOS, Google Play, Expo and library limits (such as `SCHEDULE_EXACT_ALARM`), with links, and checks to do before each release.

**Read both** before working on crashes or ANRs, permissions, reminders or alarms, downloads, contacts, model loading, voice input, native modules or patches. Also read them before updating packages, Expo, the target SDK or the Android/iOS version, and before a release.

**Keep them up to date in the same change:**

- When the user reports a crash or ANR, add it to `docs/CRASHES.md`, even if the cause isn't known or it has been reported before.
- When a platform, store or library limit affects the app, add it to `docs/PLATFORM_ISSUES.md` with its links, the date checked and what to check next.
- Policies change. Open the official links again before relying on an entry.
- Don't call a crash fix confirmed until a released version with the fix is in use and the crash hasn't come back there. Check which version a fix is in before saying so.
- Never add Play Console links, developer account IDs or personal details.

**Before a production build:** test the exact build on a real phone, using the keyboard and reply checks in `docs/PLATFORM_ISSUES.md` ("Keyboard and Chat replies"). Emulator tests, unit tests or a phone that only opens the app aren't enough. If no real phone is available, tell the user before starting the build. Also run the tests in `docs/RELEASE_TESTS.md`, and add a test there whenever a new edge case is found or fixed. When checking the keyboard, tap the text box and make sure the keyboard really opens.

**Privacy:** when permissions or the way the app handles data change, check `docs/legal/privacy-policy.md`, `website/privacy.html`, `website/settings.html`, the text in the app's Settings and Play's Data safety answers together. If the privacy policy changes, update its effective date and app version.

## Play Listing Rule

The Google Play images and text are **part of every release**, just like the website. Updating the website images isn't enough. **Before starting a production build:**

1. Compare every Play and website image with the **final** release build, including the phone, 7-inch tablet, 10-inch tablet and **foldable** screenshots (Play has its own Foldable Screenshots section), the feature graphic, the app icon and the **promo video**. Check the video on YouTube too, not just the copy in the repo. Ask the user for a screenshot of the Play listing if you can't see what's on it. Don't trust file dates or a note saying "retaken for this version": screens can change after that. In 0.14.0, some "new" screenshots were missing the Delete buttons and On-time reminders.
2. Retake any screenshot that's out of date and update its caption. Make the images again (`marketing/README.md`), then update both `assets/play-store-listing/` and `website/`, including the website's image descriptions (`alt` text).
3. Update `assets/play-store-listing/listing.md`: the description, "What's new" and the list of images. Captions must use the app's own words and say only what's true.
4. Open Google's current image rules (linked in `assets/play-store-listing/README.md`) and check every image against them: number, size, shape, extra text and transparency. Don't rely on notes saved earlier. Look at every finished image, check the video for flashes with `marketing/tools/check_flashes.py`, then watch all of it with sound (or check its frames, sound and captions, and tell the user nobody has listened to it) and run the tests. Check the website's **short videos** and the **README's** images, GIF and `docs/foldable/` screenshots the same way. Check what the replies say, not just how the screens look: the alarm video still showed the old reply after 0.14.0 changed it. If the website changed, run Lighthouse on every page, on mobile and desktop, and compare the results with the live site.
5. Give the user the images and text to upload, in order. Only they can upload them to Play Console, unless they ask for help with that.

If anything isn't ready, **tell the user before starting the build**. Listing it under Known issues isn't enough.

## Response Rule After Build

After build completion, always state:

- Build type used (`release` or `debug/dev-client`)
- Output artifact path
- Whether app opens standalone or requires Metro
