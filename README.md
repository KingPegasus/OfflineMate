<p align="center">
  <img src="website/offlinemate.png" alt="OfflineMate logo" width="120" />
</p>

<h1 align="center">OfflineMate</h1>

<p align="center">
  <strong>A private AI assistant that runs entirely on your phone.</strong><br />
  Chat, ask about photos, talk to it, and manage notes, reminders and your calendar, all in airplane mode.
</p>

<p align="center">
  <a href="https://play.google.com/store/apps/details?id=com.offlinemate.app"><img alt="Get it on Google Play" src="https://img.shields.io/badge/Google%20Play-Download-34A853?logo=googleplay&logoColor=white" /></a>
  <a href="https://github.com/KingPegasus/OfflineMate/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/KingPegasus/OfflineMate/actions/workflows/ci.yml/badge.svg" /></a>
  <img alt="Android 7.0+" src="https://img.shields.io/badge/Android-7.0%2B-3DDC84?logo=android&logoColor=white" />
  <img alt="iOS coming soon" src="https://img.shields.io/badge/iOS-coming%20soon-lightgrey?logo=apple&logoColor=white" />
  <a href="LICENSE.md"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-blue.svg" /></a>
</p>

<p align="center">
  <a href="https://offlinemate.com">Website</a> ·
  <a href="https://offlinemate.com/#media">Videos</a> ·
  <a href="https://offlinemate.com/models.html">Choosing a model</a> ·
  <a href="docs/README.md">Docs</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <img src="docs/media/demo.gif" alt="OfflineMate demo: airplane mode is turned on, and the on-device model answers a question, then a question about a photo of a café menu. Waiting times are shortened." width="320" />
</p>

---

## Quick start

**Just want to use it?** Install it free from **[Google Play](https://play.google.com/store/apps/details?id=com.offlinemate.app)**. On first launch it suggests an assistant size for your phone (Light, Balanced or Smartest); download it once (about 795 MB on Light, 2.6 GB on Balanced or 4.4 GB on Smartest), turn on airplane mode, and ask something.

**Want to build it?** You need Node 24+, JDK 17 and the Android SDK ([full setup](BUILDING.md)). With a phone plugged in or an emulator running:

```bash
git clone https://github.com/KingPegasus/OfflineMate.git && cd OfflineMate
npm ci
npx expo run:android --variant release
```

The app installs and opens on the device. Keep the suggested size or pick another, let the model download, and send your first message. After that, only web search, weather and downloading another model need internet.

---

## What it does

<p align="center">
  <img src="docs/media/phones.png" alt="Three OfflineMate screens with the Balanced assistant: an offline chat, a question about a café menu photo answered on the phone, and one chat that finds a note, sets a reminder, checks the calendar and saves a note" width="100%" />
</p>

| | |
|---|---|
| 💬 **Offline chat** | Answers are generated on the phone by a small language model. No account, no server. |
| 🖼️ **Ask about a photo** | Pick a photo and ask about it: read a menu, a sign, a chart. The image never leaves the device. |
| 🎙️ **Voice** | Hold to speak, with on-device speech-to-text, and have answers read aloud. |
| 📝 **Notes with memory** | Save notes, then ask "what did I save about the dentist?" Balanced and Smartest find them by meaning with semantic search (RAG); Light matches keywords. |
| 🛠️ **Phone tools** | "Remind me in 10 minutes", "what's on my calendar tomorrow", "set an alarm for 7", "what's Mom's number". Only with the permissions you grant. |
| ⏰ **On-time reminders** | On Android 12 and newer, reminders can be late until you allow exact alarms. OfflineMate explains this and takes you to the setting. |
| 🎥 **Join meetings** | Calendar answers have a **Join** button for Zoom, Google Meet, Microsoft Teams and Webex links. |
| 🧹 **Manage storage** | See how much space each downloaded model uses, and delete the ones you don't need. |
| 📱 **Most phones** | Three sizes, Light, Balanced and Smartest, fit phones from 3–4 GB to 10 GB+ of RAM. Needs 64-bit Android 7.0 or later. |
| 🗂️ **Tablets and foldables** | Side-by-side layouts on tablets, and on foldables when unfolded or half-open. |

### Tablets and foldables

On a tablet, a side rail replaces the bottom tabs and your chats sit beside the conversation. Foldables switch between the phone and tablet layouts as you fold and unfold, without losing what you typed. Half-open, the screen splits at the fold so nothing sits under the hinge ([foldable screenshots](docs/foldable/)).

<p align="center">
  <img src="docs/media/tablet.png" alt="OfflineMate on a tablet: the side rail and chat list on the left, and on the right a café menu photo with the on-device answer listing the drinks and the price of a latte" width="100%" />
</p>

<p align="center">
  <img src="docs/media/foldable.png" alt="OfflineMate on a foldable: unfolded, with the side rail and chat list beside a café menu photo and its answer, and closed, with the same chat on the cover screen and the tabs at the bottom" width="100%" />
</p>

### What goes online, and what doesn't

| Stays on your phone | Uses the network |
|---|---|
| Chats, notes, photos you ask about, voice, the AI models once downloaded, reminders, calendar and contacts lookups | The one-time model download from Hugging Face. Optional **web search** (DuckDuckGo) and **weather** (Open-Meteo), which send only the query or place name. One switch in Settings turns both off. |

Details: [privacy policy](docs/legal/privacy-policy.md).

### Which size fits your phone

| Size | Phone RAM | Default model | First download | Notes search |
|---|---|---|---|---|
| Light | 3–4 GB | LFM 2.5 VL 450M | ~795 MB | Keywords |
| Balanced | 6–8 GB | LFM 2.5 VL 1.6B | ~2.6 GB | By meaning |
| Smartest | 10 GB+ | Gemma 4 E2B multimodal | ~4.4 GB | By meaning |

The first download includes the default chat model (619 MB on Light, 2.3 GB on Balanced and 4.2 GB on Smartest) and the files for voice typing and notes search.

All three defaults can answer questions about photos. Each size also offers alternatives you can download instead: SmolLM2 and LFM 2.5 on Light; Gemma 4 E2B, Llama 3.2, Qwen 3, Qwen 3.5, SmolLM2 and MiniCPM5 on Balanced; LFM 2.5 VL 1.6B, Qwen 3 4B, LFM 2.5 2.6B and Llama 3.2 3B on Smartest. Before version 0.14 the sizes were called Lite, Standard and Full. See [how to choose a model](https://offlinemate.com/models.html).

> Phone-sized models are less capable than large cloud models and can make mistakes. Check anything important.

---

## How it works

```mermaid
graph LR
    A[Text, voice or photo] --> B[Intent router]
    B --> C[Chat]
    B --> D[Notes search<br/>sqlite-vec RAG]
    B --> E[Phone tools<br/>calendar, reminders, contacts]
    C & D & E --> F[On-device LLM<br/>ExecuTorch]
    F --> G[Answer, text or speech]
```

Built with **Expo / React Native**, **[react-native-executorch](https://github.com/software-mansion/react-native-executorch)** for on-device inference, **sqlite-vec** for vector search, and on-device speech-to-text. The step-by-step pipeline is in [input and tooling flow](docs/architecture/input-and-tooling-flow.md); the full index is in [`docs/`](docs/README.md).

---

## Development

```bash
npm run typecheck      # TypeScript
npm run lint           # ESLint
npm test               # unit, integration and e2e tests (Vitest)
npm run validate       # everything CI runs, plus the audit
```

| Topic | Where |
|---|---|
| Local builds, Android SDK setup, EAS | [`BUILDING.md`](BUILDING.md) |
| iOS simulator build (macOS, in progress) | [`BUILDING.md` § 5a](BUILDING.md#5a-local-ios-simulator-build-macos) |
| Release and Play Store | [`docs/deployment/`](docs/deployment/) |
| Website ([offlinemate.com](https://offlinemate.com)) | [`website/README.md`](website/README.md) |
| Pre-commit hook | [`docs/pre-commit.md`](docs/pre-commit.md) |
| Roadmap | [`docs/ROADMAP_AND_GAPS.md`](docs/ROADMAP_AND_GAPS.md) |

## Contributing

Bugs and ideas are tracked in [GitHub Issues](https://github.com/KingPegasus/OfflineMate/issues); each version's known problems are in the [changelog](CHANGELOG.md). Issues and pull requests are welcome. Read [`CONTRIBUTING.md`](CONTRIBUTING.md) first, and report security problems privately as described in [`SECURITY.md`](SECURITY.md).

## License

[MIT](LICENSE.md). Privacy policy and terms are in [`docs/legal/`](docs/legal/README.md).

OfflineMate is built and maintained by [Rhyme Solutions](https://rhymesolutions.com/) · [YouTube](https://youtube.com/@rhymesolutions) · [LinkedIn](https://www.linkedin.com/company/rhymesolutions) · [Instagram](https://www.instagram.com/rhymesolutions/)
