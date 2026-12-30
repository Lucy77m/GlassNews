<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-banner-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/hero-banner-light.svg">
  <img alt="GlassNews" src="docs/assets/hero-banner-light.svg">
</picture>

<h1>The whole internet’s headlines, on one calm page</h1>

Live trends, RSS and GitHub, gathered into a newspaper for your desktop. Compare how different outlets cover the same story,<br>read clean text with side-by-side translation, and keep notes in your own library. Bring your own AI model or MCP agent when you want to dig deeper.

**Information Is All You Need.**

[![Latest release](https://img.shields.io/badge/release-v0.2.0-2B61CC)](https://github.com/Lucy77m/GlassNews/releases/tag/v0.2.0)
[![Platforms](https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-Android%20companion-4A5568)](#download)
[![License](https://img.shields.io/badge/license-MIT-2F6B4F)](LICENSE)
[![Stars](https://img.shields.io/github/stars/Lucy77m/GlassNews?style=flat&color=9A6B1F)](https://github.com/Lucy77m/GlassNews/stargazers)

[简体中文](README.md) · [Highlights](#features) · [Download](#download) · [Gallery](#shots) · [Clipper & MCP](#connect) · [Build from source](#dev)

</div>

![The GlassNews front page, with live headlines on the left and today’s top stories on the right](docs/assets/screenshot-realtime.png)

No sign-up. Open it and read. Your subscriptions, bookmarks, notes and library are stored on your computer by default.

<a id="features" name="features"></a>
## Highlights

### See today’s big stories at a glance

Trending lists and feeds are grouped by event. Open a story to see who reported it first, how it spread, where headlines and numbers differ, and which kinds of sources haven’t covered it yet.

![A story page with seven sources and the route it took between them](docs/assets/screenshot-topic.png)

### Read articles like a newspaper

Get clean text without the clutter, or switch back to the original page in one click. Foreign-language articles can show a free translation next to each paragraph. Web clips, PDFs and `.eml` files open in the same reader.

### Ten papers, light and dark

Start with a bright broadsheet, or pick Warm Charcoal Ink and other color themes. The interface is available in Simplified Chinese, English, Japanese and Korean, with full keyboard control, reduced motion and high contrast.

### Follow projects, take notes, find them again

Browse GitHub Trending, READMEs and Releases without leaving the app. Highlights, notes, dossiers and local documents share one library. `Ctrl+K` searches it all and jumps to the matching sentence.

### Add AI when you want it

You don’t need a model to read the news. For multi-view analysis, refined translation or trend simulation, connect your own model provider or local Ollama and start each run yourself. Simulated content is clearly labeled.

### Keep your own data

Your library stays on your device unless you back it up or sync it through a folder, WebDAV or your local network. There is no telemetry. Refreshing sources and translating text do use the network. See the [privacy notes](SECURITY.md).

<a id="download" name="download"></a>
## Download v0.2.0

| Platform | File | Notes |
| --- | --- | --- |
| **Windows x64** | [GlassNews-Setup-0.2.0-x64.exe](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/GlassNews-Setup-0.2.0-x64.exe) | Installer, recommended |
| Windows x64 | [GlassNews-Portable-0.2.0-x64.exe](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/GlassNews-Portable-0.2.0-x64.exe) | Portable, no installation |
| **macOS** | [GlassNews-0.2.0-arm64.dmg](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/GlassNews-0.2.0-arm64.dmg) | Apple silicon |
| macOS | [GlassNews-0.2.0-x64.dmg](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/GlassNews-0.2.0-x64.dmg) | Intel |
| **Linux x64** | [GlassNews-0.2.0-x86_64.AppImage](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/GlassNews-0.2.0-x86_64.AppImage) | AppImage |
| Linux x64 | [GlassNews-0.2.0-amd64.deb](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/GlassNews-0.2.0-amd64.deb) | Debian / Ubuntu |
| **Browser clipper** | [glassnews-clipper-chromium-0.2.0.zip](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/glassnews-clipper-chromium-0.2.0.zip) | Chrome, Edge, Brave and others |
| Browser clipper | [glassnews-clipper-firefox-0.2.0.zip](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/glassnews-clipper-firefox-0.2.0.zip) | Firefox |
| Agent Skill | [glassnews-skill-0.2.0.zip](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/glassnews-skill-0.2.0.zip) | Instructions for AI agents |
| Android | [GlassNews-0.1.1-android.apk](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.1/GlassNews-0.1.1-android.apk) | Companion app, still v0.1.1 |

> [!NOTE]
> These builds are not signed with a developer certificate, so Windows and macOS may block the first launch. Only download from the [official release](https://github.com/Lucy77m/GlassNews/releases/tag/v0.2.0), and check the SHA-256 first.

<details>
<summary><b>Verify your download, and platform notes</b></summary>

Get [SHA256SUMS.txt](https://github.com/Lucy77m/GlassNews/releases/download/v0.2.0/SHA256SUMS.txt) from the same release and compare the line with the **exact filename**. If it doesn’t match, don’t run the file. A checksum confirms the file is intact. It does not prove who published it.

```powershell
Get-FileHash .\GlassNews-Setup-0.2.0-x64.exe -Algorithm SHA256
```

```bash
sha256sum ./GlassNews-0.2.0-x86_64.AppImage
shasum -a 256 ./GlassNews-0.2.0-arm64.dmg
```

- **Windows:** SmartScreen may warn about an unknown publisher. The installer version can download updates and asks before installing. Portable only notifies you, so replace the file yourself.
- **macOS:** The app is not Developer ID signed or notarized, and Gatekeeper may block it. Removing the quarantine flag does not add a signature. Check the source and checksum first.
- **Linux:** Run as a normal user and keep the Chromium sandbox on. Updates are manual. See the [Linux guide](docs/linux-release.md).
- **Android:** Nothing changed in this release. Keep using the signed `v0.1.1` APK, which needs Android 8.0 or later, and check it against the [v0.1.1 checksums](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.1/SHA256SUMS.txt). Its features differ from the desktop app.
- `latest.yml` and `.blockmap` are used by the Windows updater. You don’t need to download them.

</details>

<details>
<summary><b>Upgrading from v0.1.x</b></summary>

1. Export a backup from the old version.
2. Install or open v0.2.0. Your library is upgraded to SQLite v25 automatically, and a `pre-v25` snapshot is saved first.
3. Bookmarks, highlights, notes, follows, subscriptions, dossiers and regular settings are kept.

Don’t open an upgraded library with an older version. See the [changelog](CHANGELOG.md) for what’s new and the [R44 record](docs/design/r44/acceptance.md) for upgrade test results (both in Chinese).

</details>

<a id="shots" name="shots"></a>
## Gallery

<table>
  <tr>
    <td width="50%"><img src="docs/assets/screenshot-reader.png" alt="Side-by-side translation, highlights and notes"><br><sub>Side-by-side translation, highlights and notes</sub></td>
    <td width="50%"><img src="docs/assets/screenshot-charcoal.png" alt="Warm Charcoal Ink for reading at night"><br><sub>Warm Charcoal Ink for reading at night</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%"><img src="docs/assets/screenshot-channels.png" alt="The newsstand, with one card per source"><br><sub>The newsstand, with one card per source</sub></td>
    <td width="50%"><img src="docs/assets/screenshot-github.png" alt="GitHub Trending and the built-in README reader"><br><sub>GitHub Trending and the built-in README reader</sub></td>
  </tr>
</table>

<table>
  <tr>
    <td width="50%"><img src="docs/assets/screenshot-workbench.png" alt="Dossiers keep reports, excerpts and notes together"><br><sub>Dossiers keep reports, excerpts and notes together</sub></td>
    <td width="50%"><img src="docs/assets/screenshot-swarm.png" alt="Optional trend simulation, labeled as simulated"><br><sub>Optional trend simulation, labeled as simulated</sub></td>
  </tr>
</table>

<details>
<summary><b>Android companion</b></summary>

<img src="docs/assets/screenshot-mobile.png" alt="Offline library in the Android companion" width="320">

</details>

<sub>Desktop images were captured from a real v0.2.0 window using the Chinese interface. The stories, organizations, people, numbers and GitHub repositories in them are fictional demo data. Source names only show the app’s source marks and are not linked to real reports. The Android image comes from a v0.1.1 emulator.</sub>

<a id="connect" name="connect"></a>
## Connect your browser and AI agents

### Install the clipper in about 30 seconds

1. Download and unzip the Chromium package, open `chrome://extensions` and turn on Developer mode.
2. Choose **Load unpacked** and select the unzipped folder. Keep that folder in place.
3. Select some text, press `Ctrl+Shift+Y`, then confirm in GlassNews.

In Firefox, open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on** and select the ZIP. You’ll need to load it again after restarting Firefox.

| Permission | What it’s for |
| --- | --- |
| `activeTab` | Reads the current page only when you click the extension, use its menu or press the shortcut |
| `contextMenus` | Adds clipping to the right-click menu |
| `scripting` | Gets the selected text or article from the current page |
| `storage` | Saves the extension’s settings and pairing token |

The clipper doesn’t read cookies or browse in the background. See the [extension guide](extensions/glassnews-clipper/README.md) (in Chinese).

### MCP and command line

1. Open **Settings → Productivity & Connections → Advanced Automation & Integrations** and enable the local loopback endpoint.
2. Choose Claude Desktop, Cursor, Codex or OpenClaw and copy the config with your token. Claude Desktop also needs Node.js.
3. Paste it into that client, restart it and keep GlassNews running. Then ask: “Which stories are several outlets covering today?”

There are 51 tools, 9 resources and 7 prompts. Read tools work right away. Writing, pushing and model calls are off until you allow each one. See the [Agent Skill](skills/glassnews-assistant/SKILL.md) for the tool list (in Chinese). The installers do not include the `glassnews` command. [Build from source](#dev), then run `node out/cli/glassnews.mjs`.

<a id="architecture" name="architecture"></a>
## Architecture

```mermaid
flowchart LR
  Sources["Public trends · RSS · GitHub · Public comments"] --> Desktop["Electron main process<br/>Fetch, group, extract"]
  Clip["Browser clips · PDF · Email"] --> Desktop
  Desktop <--> DB["Local SQLite · schema v25"]
  Desktop --> UI["React interface"]
  DB --> Tools["CLI · MCP · Agent Skill"]
  DB <-->|"Backups, sync and transfers you start"| Other["Other computers · Android"]
```

GlassNews starts with 30 sources that work from mainland China. Global mode brings the total to 59. There are also 11 specialist packs, off by default, a directory of 95 publications and 12 read-only public comment integrations. These numbers overlap, and source availability changes.

<a id="dev" name="dev"></a>
## Build from source

You’ll need Node.js 24 and pnpm 11 (CI uses `11.2.2`).

```bash
pnpm install --frozen-lockfile
pnpm dev
```

See the [contribution guide](CONTRIBUTING.md) for tests, packaging and code conventions.

<a id="faq" name="faq"></a>
## FAQ

**Does free translation work offline?** No. The text is sent to a translation service. You can turn off automatic translation in Settings. Articles you’ve already read are saved locally and work offline.

**Can I use it without an AI model?** Yes. Headlines, articles, search, notes, free translation and clipping don’t need one.

**Can it read pages that need a login?** GlassNews only fetches public content and does not bypass login walls. You can use the clipper to save a page you’re already viewing.

**Does the Android app access my local network in the background?** No. Android asks for permission only when you start a local pairing or connect to a private WebDAV server.

<a id="roadmap" name="roadmap"></a>
## Roadmap and feedback

See the [roadmap](docs/roadmap.md) and [changelog](CHANGELOG.md) (in Chinese). Questions and ideas are welcome in [Issues](https://github.com/Lucy77m/GlassNews/issues). Please don’t upload your personal database or keys. Report security problems privately by following the [security policy](SECURITY.md).

GlassNews is available under the [MIT License](LICENSE).
