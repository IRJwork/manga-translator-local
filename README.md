<p align="center">
  <img src="https://img.shields.io/badge/Version-1.0.0-2563eb?style=for-the-badge" alt="Version 1.0.0" />
  <img src="https://img.shields.io/badge/License-MIT-2ea44f?style=for-the-badge" alt="MIT License" />
  <img src="https://img.shields.io/badge/Status-Not%20published%20yet-orange?style=for-the-badge" alt="Status: not published yet" />
  <img src="https://img.shields.io/badge/Local-100%25%20local-059669?style=for-the-badge" alt="Local: 100% local" />
  <img src="https://img.shields.io/badge/Telemetry-None-0d9488?style=for-the-badge" alt="Telemetry: none" />
</p>

<h1 align="center">Manga Translator Local</h1>

<p align="center">
  Browser extension that translates manga, manhwa and webtoons <strong>directly on the page</strong>,<br/>
  using an AI model that runs <strong>on your own computer or on your local network</strong>
  (<a href="https://lmstudio.ai/">LM Studio</a> or <a href="https://ollama.com/">Ollama</a>).<br/>
  No account, no telemetry, no cloud service.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Manifest-V3-4285f4?style=for-the-badge" alt="Manifest V3" />
  <img src="https://img.shields.io/badge/Chrome%2FChromium-116%2B-2563eb?style=for-the-badge" alt="Chrome / Chromium 116+" />
  <img src="https://img.shields.io/badge/Firefox-140%2B-ff7139?style=for-the-badge" alt="Firefox 140+" />
  <img src="https://img.shields.io/badge/Firefox%20Android-142%2B%20%28AMO%29-ff7139?style=for-the-badge" alt="Firefox for Android 142+ (via AMO)" />
  <img src="https://img.shields.io/badge/Language-JavaScript-ca8a04?style=for-the-badge" alt="JavaScript language" />
  <img src="https://img.shields.io/badge/Node.js-18%2B%20%28build%29-339933?style=for-the-badge" alt="Node.js 18+ for the build" />
  <img src="https://img.shields.io/badge/UI-FR%20%2F%20EN-475569?style=for-the-badge" alt="English and French interface" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Detection-ONNX%20Runtime%20Web-005ced?style=for-the-badge" alt="Detection with ONNX Runtime Web" />
  <img src="https://img.shields.io/badge/OCR-Tesseract.js%20%C2%B7%20PaddleOCR%20%C2%B7%20manga--ocr-0ea5e9?style=for-the-badge" alt="OCR: Tesseract.js, PaddleOCR and manga-ocr" />
  <img src="https://img.shields.io/badge/Translation-LM%20Studio%20%2F%20Ollama-7c3aed?style=for-the-badge" alt="Translation with LM Studio or Ollama" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Formats-Manga%20%C2%B7%20Manhwa%20%C2%B7%20Webtoon-8b5cf6?style=for-the-badge" alt="Manga, manhwa and webtoon" />
  <img src="https://img.shields.io/badge/Fonts-6%20free%20%28OFL%201.1%29-9333ea?style=for-the-badge" alt="Six free fonts under SIL OFL 1.1" />
</p>

[Version française](README.fr.md)

> Version 1.0.0 — source available under the [MIT License](LICENSE). Not yet published on the browser stores.

## Preview

| Before | After |
|:------:|:-----:|
| ![manga before translation](docs/imgs/demo-webtoon-avant_eng2.png) | ![The same manga with speech bubbles translated into French](docs/imgs/demo-webtoon-apres_fr2.png) |

*More before / after examples (webtoon, comics), capture recipes and the font guide are in [DEMO.md](DEMO.md).*

## How it works

```
page image -> bubble detector -> one crop per bubble -> text reader -> translation -> overlay on the page
              (ONNX, in the          (text + position)     Vision model    local model    (background colour
               browser)                                    or local OCR    (LM Studio /    sampled, font fitted)
                                                                           Ollama)
```

- **Bubble detection** runs inside the browser (ONNX Runtime Web). The detector model is downloaded on demand from the popup.
- **Reading the text** offers six modes:

| Mode / reader  | Languages                                                                                             | Notes                                                                                                                            |
| -------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **Vision**     | any language the model reads                                                                          | the translation model reads the images itself (it must support vision)                                                           |
| **Auto**       | the 12 PaddleOCR languages                                                                             | picks the best available local reader for the language and falls back to the next one if models are missing or a reader fails    |
| **Hybrid**     | the 12 PaddleOCR languages + Vision                                                                   | reads first with local OCR (like Auto), then has the model re-read empty, failed or low-confidence bubbles (below 70 %); needs a vision model |
| **manga-ocr**  | Japanese                                                                                              | horizontal and vertical text; most accurate for manga; about 140 MB                                                              |
| **PaddleOCR**  | English, French, Spanish, Portuguese, Italian, Indonesian, Turkish, Vietnamese*, Russian, Chinese, Japanese, Korean | fast; text lines are detected inside each bubble                                                                                 |
| **Tesseract**  | English, Vietnamese, Japanese, Korean                                                                 | lightest; engine bundled, language data is a few MB                                                                              |

\* PaddleOCR's Latin model cannot write most Vietnamese tone letters, so Vietnamese is read by Tesseract.

- **Auto** chains: Japanese `manga-ocr -> PaddleOCR -> Tesseract`; Korean `PaddleOCR -> Tesseract`; Chinese and Russian `PaddleOCR`; Vietnamese `Tesseract`; Latin languages `PaddleOCR -> Tesseract`.
- **Hybrid** uses the Auto chain for local OCR. If local OCR is unavailable, all bubbles go through Vision. If Vision returns nothing for a low-confidence bubble that had local text, the local text is kept.
- **Translation** is done by the model running in LM Studio or Ollama. The prompt includes the glossary and reader instructions, the last translated lines (6 by default, configurable from 0 to 20) and, when **Prompt reinforcement** is enabled (default), stricter consistency/OCR-correction rules and a bounded context in the same request — no extra model call. OCR modes send text only; Vision and the Hybrid re-read send bubble crops.
- **Models** (detector and OCR language packs) are **downloaded on demand** from the popup, verified by SHA-256, and can be deleted from the popup or the options page. They are data; the extension's code is bundled.
- **Translated text fonts**: besides the historical Manga (Comic Neue), Clean sans-serif and Serif choices, the “Text font” selector offers five free lettering fonts (SIL OFL 1.1) bundled for offline use: Balsamiq Sans, Comic Relief, Patrick Hand, Shantell Sans and Bangers. No CDN is contacted; the WOFF2 files are embedded in the extension. The commercial Anime Ace BB and CC Wild Words fonts are not redistributed.
- **Updates**: when the popup or options page opens (at most once every 24 hours, result cached), the extension compares its version with the latest GitHub Release of the repository. If a newer version is published, an "Update available" banner offers the archive for your browser and the release page; "Later" hides the reminder for that version. Nothing is installed automatically. The popup and options page also have a "Check for updates" button.
- **Model server on the local network**: LM Studio or Ollama can run on the same computer (`http://localhost:1234`, `http://localhost:11434`) or on another machine on the local network (for example `http://192.168.1.50:1234` or `http://my-pc.local:11434`). Localhost is allowed by the manifest; for any other address the extension asks for your permission (button **Allow this server** in the popup, and again when you click **Start** if needed) and only contacts the server once you have accepted. The permission can be revoked at any time in the browser's extension settings.
- **Firefox for Android**: the Firefox package declares Android support (`gecko_android` 142+) and its popup adapts to touch screens. It is distributed through addons.mozilla.org (Mozilla-signed package) once published; the unsigned `.zip` archive from the releases is meant for Firefox on a computer. See [Firefox for Android](#firefox-for-android).

## Requirements

- Firefox 140+ on a computer, Firefox for Android 142+ (published on AMO, see below), or a Chromium browser 116+ on a computer (Chrome, Edge, Brave, Opera). Chrome for Android does not support extensions.
- LM Studio or Ollama running on the same computer or on another machine of your local network, with a model you like for translation (Vision and Hybrid also need a vision-capable model). If the server is not on localhost, the extension asks for permission before contacting it.
- Node.js 18+ only if you want to build the extension from source.

### Firefox for Android

The same Firefox package works on Firefox for Android from version 142: the manifest declares `gecko_android`, the popup uses the full available width and hides the `Alt+O` keyboard shortcut (not available on mobile; the **Original** button does the same thing), and the local network server permission is requested when needed.

- **Installation**: the release `.zip` is not signed, so Firefox for Android cannot install it permanently. Wait for the extension to be published on [addons.mozilla.org](https://addons.mozilla.org/) (Mozilla signs the package and distributes it to Android); installing from AMO is then the normal route. For development, Mozilla's `web-ext run -t firefox-android` can load the package on a connected device.
- **What it is good for**: reading on a phone or tablet while LM Studio or Ollama runs on a computer of the same Wi-Fi network; allow the server address in the popup the first time.
- **Limits**: bubble detection and local OCR run in the browser (WebAssembly) and can be slow or memory-hungry on a phone; this Android support has not been benchmarked or tested on a device for this release, so consider a computer or tablet for heavy pages. The interface and the page overlay are touch-oriented (the **Original** button must be held).

**Hardware**: no GPU is required for OCR modes (Auto, Tesseract, PaddleOCR, manga-ocr); a GPU is recommended for Vision and Hybrid. The machine actually used for testing (Windows 11, i5-14450HX, 16 GB RAM, RTX 3050 6 GB), the minimum setup, download sizes and low-memory tips are detailed in [MATERIEL.md](MATERIEL.md).

## Install

Not published on the browser stores yet. Ready-to-use builds are attached to the repository's **GitHub Releases**: download the archive for your browser; Node.js and the source tree are not needed just to use the extension.

| Browser | Archive to download (example for version 1.0.0) |
| --- | --- |
| Firefox 140+ (computer) | `manga-translator-local-firefox-v1.0.0.zip` |
| Firefox for Android 142+ | via [addons.mozilla.org](https://addons.mozilla.org/) once published (signed package); not the `.zip` |
| Chrome, Edge, Brave, Opera (Chromium 116+, computer) | `manga-translator-local-chrome-v1.0.0.zip` |

### Install a release archive

**Firefox** — unsigned archive, temporary install in standard Firefox:

1. Download `manga-translator-local-firefox-v1.0.0.zip`.
2. Open `about:debugging#/runtime/this-firefox` in the address bar.
3. Click **Load Temporary Add-on…** and pick the downloaded `.zip` directly (or `manifest.json` after extracting it).
4. The extension stays active until Firefox closes. To load it again next time, repeat step 2: standard Firefox does not keep an unsigned extension installed this way.

For a **permanent install** of the unsigned archive, use Firefox Developer Edition, Nightly or ESR: in `about:config`, set `xpinstall.signatures.required` to `false`, rename the `.zip` to `.xpi` if the file picker requires it, then go to `about:addons` → gear icon → **Install Add-on From File…**. On standard Firefox, permanent installation will go through the store once the extension is published; the temporary install above is enough to try it out.

**Firefox for Android** — the unsigned `.zip` cannot be installed permanently on Android. Once the extension is published on addons.mozilla.org, install it from there (Mozilla-signed package, updates handled by Firefox). See [Firefox for Android](#firefox-for-android).

**Chrome / Edge / Brave / Opera** — extract the archive first:

1. Download `manga-translator-local-chrome-v1.0.0.zip` and extract it to a folder you keep.
2. Open `chrome://extensions` (or `edge://extensions`, `brave://extensions`, `opera://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select the extracted folder (the one containing `manifest.json`).
5. The extension stays installed as long as the folder remains in place. To update to a newer version: download the archive again, replace the folder contents, then click **Reload** on the extensions page.

> The archives are not signed by the stores: Chrome may warn about extensions from outside the store, and updates are not automatic. The popup and options page tell you when a newer release is published ("Update available" banner or "Check for updates" button); to install it, download the archive again and reinstall it as above. The models (bubble detector and OCR packs) are not in the archive: download them from the extension popup, once.

### First run

1. Pin the extension icon to the toolbar and open its popup.
2. Download the detection model (**Download the model**, required, about 168 MB) and the models for the OCR readers you use.
3. Start LM Studio or Ollama with your translation model (on this computer, or on another machine of your local network). For a network server, type its address under **Translation server** (for example `http://192.168.1.50:1234`) and click **Allow this server** when the popup asks for it; the permission is also requested when you click **Start** if needed.
4. Open a reading page, then click **Start** in the popup and allow access to the site.

### From source

```bash
git clone <this repository>
cd manga-translator-local
npm install          # only needed for the tests
npm run build        # builds dist/chrome and dist/firefox
```

- **Firefox**: `about:debugging` -> *This Firefox* -> *Load Temporary Add-on...* -> pick `dist/firefox/manifest.json`.
- **Chrome / Edge / Brave / Opera**: `chrome://extensions` -> *Developer mode* -> *Load unpacked* -> pick `dist/chrome`.
- **Update check**: the package knows its GitHub repository through `GITHUB_REPOSITORY` (provided automatically by GitHub Actions) or, for a local build, through the `repository` field of `package.json` or `MTL_GITHUB_REPO=owner/repo npm run pack`. Without a configured repository, the automatic check is simply disabled and the options page says so.

## Privacy

Everything runs on your machine or on your local network. The extension talks to: the site you are reading (to get its images), the model server you configure (by default on your computer, or on your local network once you have allowed it), the GitHub API (`api.github.com`, at most once every 24 hours) to check whether an update is available, and - only when you click *Download* - Hugging Face and `raw.githubusercontent.com` to fetch models. Details in [PRIVACY.md](PRIVACY.md).

## Development

| Command                   | What it does                                                                                        |
| ------------------------- | --------------------------------------------------------------------------------------------------- |
| `npm run build`           | builds `dist/chrome` and `dist/firefox` and checks them                                             |
| `npm run pack`            | same, plus `build/*.zip` ready for the stores                                                       |
| `npm run check`           | consistency check of the built packages (references, syntax, translations, no embedded models)      |
| `npm test`                | unit tests (`tools/*.test.*`)                                                                       |
| `npm run models:fetch`    | downloads the OCR models into `dev-models/` for offline work, then `npm run build -- --with-models` |
| `npm run models:manifest` | regenerates `data/ocr-models.manifest.json` (pinned URLs, sizes, SHA-256)                           |
| `npm run fonts:data`      | re-downloads the free fonts into `vendor/fonts/` (WOFF2 + `OFL.txt`) and regenerates `src/content/fonts.js` |
| `npm run lint:firefox`    | optional `web-ext lint` on `dist/firefox`                                                           |

**Continuous integration (GitHub Actions)**: every push and pull request runs the tests, builds and checks the packages (`.github/workflows/ci.yml`). A version pushed to `main`/`master` (or a `vX.Y.Z` tag) is published automatically to GitHub Releases with both archives if it has no release yet (`.github/workflows/release.yml`); details in [RELEASING.md](RELEASING.md). Packages built by the workflows automatically embed the GitHub repository (`GITHUB_REPOSITORY`) for the update check.

Project layout:

```
src/
  background/   chrome/ (service worker) and firefox/ (event page)
  content/      scripts injected into reading pages (`content.js`, `fonts.js`)
  engine/       bubble detection, text readers, calls to the translation server (localhost or LAN)
  shared/       settings, i18n, OCR language table, model managers, SHA-256, update check (`update.js`)
  ui/           popup/ and options/
  _locales/     en, fr
  icons/
manifests/      chrome.json, firefox.json
data/           ocr-models.manifest.json
vendor/         third-party files actually loaded (README.md, VERSIONS.md)
tools/          build, check, layout, model helpers and tests (*.test.*)
.github/        GitHub Actions workflows (CI, release) and release notes
dev-models/     local offline models (never shipped)
docs/imgs/      before / after screenshots for the gallery (repository documentation only)
```

Documentation at the repository root: [DEMO.md](DEMO.md) (before / after gallery), [MATERIEL.md](MATERIEL.md) (hardware and configuration; French with an English summary), [ARCHITECTURE.md](ARCHITECTURE.md), [CONTRIBUTING.md](CONTRIBUTING.md), [PRIVACY.md](PRIVACY.md), [RELEASING.md](RELEASING.md), [SECURITY.md](SECURITY.md), [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md), [CHANGELOG.md](CHANGELOG.md).

The built packages use the same organised layout as the source (see `tools/layout.mjs` for the exact mapping):

```
manifest.json
_locales/        en, fr
icons/
lib/
  onnxruntime-web/
  tesseract/
  fonts/          OFL licenses of the bundled fonts (the WOFF2 files are inside src/content/fonts.js)
assets/
  ocr-models.manifest.json
src/
  background/    service worker (Chrome) or event page (Firefox)
  content/       script injected into reading pages
  offscreen/     engine page (Chrome offscreen document + shared engine script)
  popup/
  options/
  readers/       OCR readers
  models/        model download managers
  shared/        config, i18n, language table, SHA-256, update check (GitHub repository embedded by the build)
README.md, README.fr.md, LICENSE, CHANGELOG.md, CONTRIBUTING.md, ARCHITECTURE.md, PRIVACY.md, RELEASING.md, SECURITY.md, THIRD_PARTY_NOTICES.md, DEMO.md, MATERIEL.md, docs/imgs/README.md
```

The `docs/imgs/*.png` screenshots are repository documentation only: `DEMO.md` and the READMEs reference them, but they are not copied into `dist/` or the `.zip` archives. More in [ARCHITECTURE.md](ARCHITECTURE.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

## License

The project is released under the **MIT License** — see [LICENSE](LICENSE). You may use, modify and redistribute the code, including commercially, provided the copyright and permission notice are kept.

Bundled third-party components keep their own licenses (MIT for ONNX Runtime Web, Apache-2.0 for Tesseract.js and tesseract.js-core, SIL OFL 1.1 for the six lettering fonts); their license files are copied into the package (`lib/`). Downloaded models are not part of this repository and remain subject to their respective licenses. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
