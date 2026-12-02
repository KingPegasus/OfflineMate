# OfflineMate Privacy Policy

**Effective date:** December 2, 2026 (app version 0.15.0)  

**Applies to:** the OfflineMate mobile application for **Android** (package identifier `com.offlinemate.app`), distributed by the project maintainers (“we”, “us”). The source code also builds for iOS, but **no iOS version is distributed yet**; if one is released, this policy covers it in the same way.

This policy describes how the app handles information. It is intended for end users and for transparency in this repository. **It is not legal advice.** If you distribute the app under your own brand, replace contact details and review this text with qualified counsel.

---

## Summary

- OfflineMate is built for **local-first** use: conversation, retrieval, and on-device language models run **on your device** where that architecture applies.
- The app uses **the network** to **download AI models** and, for two optional features, **web search** and **weather**. Those features send your search query or the place you ask about to **third-party services** (DuckDuckGo and Open-Meteo). They are **on by default** and one switch in Settings turns both off.
- We do **not** run servers that receive or store your data. There is no account. **Your chats, notes, contacts, calendar and voice stay on your device**, except the search queries and place names described below, and **backups you choose to save** somewhere else (see [Backups](#backups)).
- **Backups are off until you set them up.** If you keep one in a cloud app such as Google Drive, Dropbox or OneDrive, that app uploads it to its cloud, and uploads each new copy too, including the automatic weekly ones. OfflineMate has no server and never receives your backup.
- We do **not** sell your data, show ads, or build profiles about you.

---

## Information the app processes on your device

Depending on how you use OfflineMate, the app may process:

- **Messages and assistant context** used to generate responses (including content you type or dictate).
- **Voice audio** when you use speech features (processed for speech-to-text on device per the app’s implementation).
- **Calendar and reminders data** when you grant permission and use scheduling-related features.
- **Contacts** when you grant permission and use contact-related features.
- **Photos you pick** to ask a vision model about. You choose one image at a time in your phone's own photo picker; the app sees only that image, not your gallery.
- **Notes or documents** you choose to index for retrieval (RAG) features, and **derived data** such as embeddings or index entries stored locally.
- **Files and model weights** downloaded for on-device models (stored in app storage).

This processing is performed **on the device** to provide the assistant. Voice is turned into text on the device; recordings are not sent anywhere. Contacts, calendar entries and notes are read and stored only on the device. A photo you attach is copied into the app's private storage as a smaller JPEG without its metadata (such as GPS location), read by the model on the device and never uploaded; deleting the chat, or deleting chats in **Delete data**, deletes the copy. **Chat history** is not kept after you close the app unless you turn on “Keep chats after closing the app” in Settings (off by default); when on, it is stored only on the device. A message that starts with **“remember”** (for example “remember my locker code is 42”) is saved as a **memory** on the device and used in later answers, whether or not chat history is kept.

**Uninstalling the app** removes app-specific data subject to your operating system’s rules (some residual data may remain until the OS reclaims storage). Backup files you saved elsewhere are not removed.

---

## Backups

**Settings → Backup → Set up backup** (Android) backs up your **notes**, **memories** and, if you choose, your **chats** and the **photos in them** to one file. Models, the search index and permissions are not included. Some options are included too: web search and weather, read replies aloud, and show technical details.

- **You choose where it goes.** You pick **Cloud** (such as Google Drive, Dropbox or OneDrive) or **This phone** (Downloads), then a place in Android's own "Save as" screen. OfflineMate writes the file there through Android; it has no server of its own and doesn't connect to these services itself.
- **What a cloud app does with it.** **If the place is in Google Drive, Dropbox or OneDrive, that app uploads the file to its cloud and stores it under its own policy** (for example the [Google privacy policy](https://policies.google.com/privacy)). It does this every time OfflineMate saves a new copy: when you tap **Back up now**, when you change backup settings, and **automatically about once a week if "Back up every week" is on**, without asking you each time. With a password, what's uploaded is encrypted, and the cloud service can't read it. We never receive your backups.
- **The places it's kept.** OfflineMate keeps permission to write to each file you pick, so **Back up now**, and weekly backups if they're on, replace each one with a new copy. You can keep the backup in more than one place (**Backup settings → Add place**), and remove a place there. **Back up every week** (on by default) does this about once a week, when you open the app.
- **Password (recommended, on by default).** With a password, the file's contents are encrypted on your device with AES-256-GCM, using a key made from your password with PBKDF2-HMAC-SHA256 (600,000 rounds). Only the number of notes, memories, chats and photos, the date and the app version stay readable, so the restore screen can show what's in the file. **Without a password, anyone who gets the file can read it.** One password covers every place; changing it saves a new copy over each file, so only the new password opens them (older versions a cloud service keeps still need the old one). If you forget the password, the backup can't be opened; nobody, including us, can reset it. So that new copies can be encrypted without asking each time, the key made from your password (not the password itself) is kept in the phone's secure storage while backup is set up.
- **Turning it off.** **Backup settings → Turn off backup** stops backing up and deletes the saved key. Your backup files stay where they are, and you can still restore from them.
- **Restoring.** **Settings → Restore from a backup** opens a file you pick. You can add what's in it to what's on the phone, or replace the notes, memories and chats on the phone with it. Restoring chats turns on "Keep chats after closing the app".
- **Deleting a backup.** OfflineMate can't delete backup files you saved elsewhere, and neither can we. Delete them in the app or place you saved them, such as Google Drive or Files.

Android's own automatic app backup is separate. The app allows it only for small app preferences, not for chats, notes, memories, models or the settings above.

---

## Network and third parties

When the device is online, the app contacts these services. All connections use HTTPS (encrypted in transit).

- **Model downloads (Hugging Face).** Setup and the model picker download AI models, tokenizers and speech models from Hugging Face (`src/ai/model-manager.ts`, `src/ai/model-registry.ts`). No personal content is sent; like any download, the host receives standard technical data such as your IP address, user agent and request time.
- **Web search (DuckDuckGo).** When a message asks to search or for current information (for example “search for…”, “look up…”, “latest news on…”, “what’s the current…”, “is it true that…”), the app sends a search query to DuckDuckGo (`src/tools/providers/duckduckgo-provider.ts`). **The query can be the whole message you typed.** DuckDuckGo also receives your IP address. Replies can have buttons for the pages that were found (`src/tools/web-results.ts`). The app doesn't open or load these pages itself. **If you tap a button, the page opens outside OfflineMate, usually in your browser.** That website then handles your visit under its own policy, and receives your IP address.
- **Weather (Open-Meteo).** When you ask about the weather, the app sends **only the place name** you asked about to Open-Meteo’s geocoding service to find it, then that place’s coordinates to its forecast service (`src/tools/weather.ts`). The app **never reads your device’s location**, but the place you ask about may be where you are, so it can reveal your **approximate location**. Open-Meteo also receives your IP address.
- **Ratings (Google Play).** After a few good replies the app may show Google Play’s rating prompt. Google runs that prompt; the app does not see whether or how you rated it.
- **Text-to-speech.** Spoken replies (off by default) use your phone’s built-in voices. Depending on your device and voice settings, the voice provider may process the text online under its own policy.

**What happens to search queries and place names:** the app sends them only to answer that request, uses the result to write the reply, and does not store them anywhere off your device. They go only to the provider named above, only to provide the feature you asked for, never for advertising or profiling. The reply (and your message) stay in chat on your device as described above.

**Web search and weather are on by default.** Turn off **Settings → “Web search and weather”** in OfflineMate to keep every request on the device; then nothing is sent to DuckDuckGo or Open-Meteo.

These providers handle requests under their own policies: [DuckDuckGo privacy policy](https://duckduckgo.com/privacy), [Open-Meteo terms and privacy](https://open-meteo.com/en/terms), [Hugging Face privacy policy](https://huggingface.co/privacy). We do not control them.

---

## Permissions

The app requests OS permissions only for stated features (see `app.json` and in-app prompts), including where applicable:

- **Microphone** — voice input.
- **Calendar / reminders** — scheduling assistance.
- **Contacts** — contact lookup when you use related commands.
- **Notifications** — local reminders, and on Android a notification while a model downloads.
- **Alarms & reminders** (Android 12 and newer, `SCHEDULE_EXACT_ALARM`) — optional, so the reminders you set arrive on time. Without it, reminders still work but Android may show them late. The app uses it only for reminders, and no reminder is sent anywhere. Turn it on from **Settings → On-time reminders**, and off in your phone's settings. Turning it off makes Android close the app and cancel its reminders; opening the app sets them again.

On Android, a model download can continue while you use other apps. The app runs a **foreground service** and keeps the phone's processor awake while it downloads, with a notification. Android doesn't ask you to allow the service itself. It is used only for these downloads and sends nothing beyond the model download described above.

Attaching a photo uses the system photo picker (Android Photo Picker, iOS photo picker), which needs no photo, media or storage permission; on Android the app declares none. Choosing **Take a photo** opens your phone's camera app, which hands back only that one photo. On Android this needs no camera permission, and the app declares none; on iOS, iOS asks for camera access the first time. The photo is kept in the app's private storage and isn't added to your gallery. Like attached photos, it's read on the device and never uploaded, and its location and other details (EXIF) are removed. If a photo has a QR code or barcode, the app reads it on the device. It opens a web address from a code only when you tap **Open**, and only for secure (https) sites.

You can refuse permissions; features that depend on them may not work.

---

## Analytics and crash reporting

The application source in this repository is **not** wired to a first-party analytics product (such as custom event tracking to our servers). Dependencies (Expo, React Native, Google Play, Apple, device vendors) may still collect **diagnostics or usage data** according to **their** policies and your device settings.

If you add analytics or crash reporting in a fork or product build, update this policy and your store disclosures accordingly.

---

## Children’s privacy

OfflineMate is **not directed at children under 13** (or the minimum age required in your jurisdiction). Do not use the app if you are under that age without parental consent where required.

---

## Your choices

- **Permissions:** Grant or revoke in system settings.
- **Web search and weather:** Turn off **“Web search and weather”** in OfflineMate’s Settings tab (it is on by default). Nothing is then sent to DuckDuckGo or Open-Meteo.
- **Chat history and spoken replies:** Both are off by default; turn them on or off in Settings.
- **Chats, memories and notes:** delete any of them, each on its own, with **Settings → Delete data**. Each option in Settings has an ⓘ button that explains what it does.
- **Backups:** saving a backup, adding a password and weekly backups are all up to you; see [Backups](#backups).
- **Data on device:** Clear app data or uninstall to remove locally stored app content (subject to OS behavior).

---

## Data retention and deletion

We do not keep any of your data: there is no account and no OfflineMate server. Everything the app stores is on your device, and you can delete it yourself:

- **One chat:** in the Chat tab, open **Open chats** and swipe left on the chat or tap **Delete**, then confirm. Deleted chats are removed permanently.
- **A note:** in the **Notes** tab, tap **Delete** on the note. Its search index on the device is removed with it.
- **A memory:** in the **Notes** tab, switch to **Memories** to see what OfflineMate remembers, and tap **Delete** on one.
- **A downloaded model:** in **Settings**, choose a size to open its models and tap **Delete** next to one Chat isn't using, then confirm.
- **All chats, memories or notes:** **Settings → Delete data** lets you tick chats, memories and notes separately, then deletes every one of those you ticked (notes with their search index), after you confirm. Models, settings and backup files stay. Memories are the ones saved from “remember…” messages. (Deleting a single chat does not delete memories saved from it.) Turning off “Keep chats after closing the app” also deletes all saved chats.
- **Everything** (chats, memories, notes, settings, downloaded models): clear OfflineMate’s storage in your phone’s settings (Apps → OfflineMate → Storage → Clear storage), or uninstall the app.

- **Backups you saved:** delete the file where you saved it (for example in Google Drive or Files). Turning off backup stops OfflineMate updating the file but doesn't delete it.

Because nothing is stored by us, there is nothing for us to delete on request. Data sent to DuckDuckGo, Open-Meteo or Hugging Face is handled under their policies, linked above.

---

## Store disclosures

Google Play’s Data safety section for OfflineMate lists **in-app search history** (web search queries and weather place names) and **approximate location** (weather place names) as collected and shared with those providers **for app functionality only**, **optional** (the Settings switch), and **processed ephemerally** (not stored by us). Backups are not listed there: OfflineMate doesn't send them anywhere; you save the file to a place you pick, and any upload is done by the app you picked. If the app’s behavior changes, this policy and those disclosures are updated together.

Regional laws (for example GDPR, UK GDPR, CCPA/CPRA) may give you additional rights. Contact us using the details below for privacy requests related to **our** distribution of the app. We cannot control data held purely on your device or by independent third parties.

---

## Changes to this policy

We may update this policy from time to time. The **effective date** at the top will change when we do. Material changes should also be reflected in app store listings where required.

---

## Contact

For privacy questions about **OfflineMate** as distributed by the maintainers:

- Website: [offlinemate.com](https://offlinemate.com)  
- E-mail: `rks143@gmail.com` 

For **errors or suggestions about this markdown document** in the public repository, you may open a GitHub issue; that channel is **not** a substitute for legal or data-protection requests.

---

## Open source and third-party software

This app includes **third-party libraries** (see `package.json` and lockfiles). Those components have their own licenses and may process data as described in their documentation. See also [LICENSE.md](../../LICENSE.md) for terms governing **this repository’s** source code.
