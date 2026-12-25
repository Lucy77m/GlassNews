<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-banner-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/hero-banner-light.svg">
  <img alt="GlassNews" src="docs/assets/hero-banner-light.svg">
</picture>

<h1>Information Is All You Need.</h1>

A local-first newspaper for your desktop. See what’s happening, then read the sources that explain why.

**Zero-AI First · 100% Local-First · [MIT](LICENSE)**

[简体中文](README.md) · [Why](#why) · [Download](#download) · [Gallery](#shots) · [The 4+1 views](#features) · [Architecture](#architecture) · [Build](#dev) · [FAQ](#faq) · [Roadmap & feedback](#roadmap)

</div>

<a id="why" name="why"></a>
## Why GlassNews?

Instead of opening ten feeds to follow one story, read the coverage together. GlassNews brings public trending lists and RSS feeds into a local workspace. Open a story from the front page, read the clean article, leave a note, and find it again later.

There’s no account, sign-in, or model key required to read. The default is a light newspaper layout, with **Warm Charcoal Ink** for night reading. Your library stays on your device by default. Refreshing sources and free translation use the network; sync and configured models are opt-in.

<a id="download" name="download"></a>
## Download v0.1.2

> [!IMPORTANT]
> **v0.1.2 (Desktop) is available.** Choose the file for your platform below, then verify its SHA-256 against the checksum list from the same [v0.1.2 release](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.2). This is a desktop-only update; **Android has no changes and continues using the signed [v0.1.1 APK](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.1)**. The older [v0.1.0](https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.0) remains Windows x64 only.

| Platform | File | Notes |
| --- | --- | --- |
| Windows x64 | [GlassNews-Setup-0.1.2-x64.exe](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.2/GlassNews-Setup-0.1.2-x64.exe) | Installer for day-to-day use |
| Windows x64 | [GlassNews-Portable-0.1.2-x64.exe](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.2/GlassNews-Portable-0.1.2-x64.exe) | Portable, no installation |
| Linux x64 | [GlassNews-0.1.2-x86_64.AppImage](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.2/GlassNews-0.1.2-x86_64.AppImage) | AppImage |
| Linux x64 | [GlassNews-0.1.2-amd64.deb](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.2/GlassNews-0.1.2-amd64.deb) | Debian / Ubuntu package |
| macOS | [GlassNews-0.1.2-arm64.dmg](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.2/GlassNews-0.1.2-arm64.dmg) | Apple silicon (ARM64) |
| macOS | [GlassNews-0.1.2-x64.dmg](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.2/GlassNews-0.1.2-x64.dmg) | Intel (x86_64) |
| Agent Skill | [glassnews-skill-0.1.2.zip](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.2/glassnews-skill-0.1.2.zip) | Optional agent setup and tool reference |
| Android (v0.1.1) | [GlassNews-0.1.1-android.apk](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.1/GlassNews-0.1.1-android.apk) | APK signed by the maintainer (unchanged) |

- **Windows:** The installer lets you download an update and confirm installation; Portable only checks and notifies, so replace it manually. The builds are not code-signed and may trigger SmartScreen. Only download from the official Release; do not run a file with a mismatched checksum.
- **Linux:** Run as a normal user and keep the Chromium sandbox on. Check for an update on demand, then manually replace the matching package. There is no automatic installation. See the [Linux guide](docs/linux-release.md).
- **macOS:** The DMGs are not Developer ID signed or notarized. Gatekeeper may block first launch. `xattr -dr com.apple.quarantine` removes quarantine metadata. It does not verify, sign or notarize an app and is not a routine installation step. Verify the source and checksum first.
- **Android:** The companion remains on `v0.1.1` (version code `102`, minimum API 26); verify against [v0.1.1 SHA256SUMS.txt](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.1/SHA256SUMS.txt). A debug build or emulator preview is not a signed release or evidence of coverage on physical devices. Use it to browse headlines and feeds, read saved content offline, or listen. Desktop and companion features are not identical.

> [!TIP]
> Get [SHA256SUMS.txt](https://github.com/Lucy77m/GlassNews/releases/download/v0.1.2/SHA256SUMS.txt) from the same Release and compare your file’s SHA-256 with the line for that **exact filename**. This checks integrity, not publisher identity. For example:

```powershell
Get-FileHash .\GlassNews-Setup-0.1.2-x64.exe -Algorithm SHA256
```

```bash
sha256sum ./GlassNews-0.1.2-x86_64.AppImage
shasum -a 256 ./GlassNews-0.1.2-arm64.dmg
```

`latest.yml` and `GlassNews-Setup-0.1.2-x64.exe.blockmap` are Windows update metadata, not files to install. The SHA-512 in `latest.yml` checks the installer’s contents.

**Upgrading from Windows v0.1.0 / v0.1.1:** Export a backup before opening the new version with your existing profile. The SQLite migration upgrades v13/v23 to v24 and retains a pre-migration snapshot. The backup format remains v4. The upgrade test uses an isolated sample profile to check bookmarks, highlights, notes, follows, subscriptions and non-credential settings. See the [R32 acceptance record](docs/design/r32/acceptance.md) for results. Do not open an upgraded database directly with the old version.

<a id="shots" name="shots"></a>
## Gallery

| View | Preview |
| --- | --- |
| Light-paper front page and live feed (editorial demo) | ![Light-paper front page and live feed (editorial demo)](docs/assets/screenshot-realtime.png) |
| Source directory, subscription and adding to a folder | ![Source directory, subscription and adding to a folder](docs/assets/screenshot-channels.png) |
| Reading tabs, end of the article, translation completion and public comments | ![Reading tabs, end of the article, translation completion and public comments](docs/assets/screenshot-reader.png) |
| GitHub Trending and the in-app README reader | ![GitHub Trending and the in-app README reader](docs/assets/screenshot-github.png) |
| Optional trend simulation and fork (local loopback demo) | ![Optional trend simulation and fork (local loopback demo)](docs/assets/screenshot-swarm.png) |
| Warm Charcoal Ink night theme (editorial demo) | ![Warm Charcoal Ink night theme (editorial demo)](docs/assets/screenshot-charcoal.png) |
| Dossier workspace (local demo data) | ![Dossier workspace (local demo data)](docs/assets/screenshot-workbench.png) |
| Android companion offline library (emulator) | ![Android companion offline library (emulator)](docs/assets/screenshot-mobile.png) |

The desktop images show the packaged Windows v0.1.1 build. The front page and night theme use the same local synthetic news. The reader sample shows the end of the [official SQLite article](https://sqlite.org/testing.html), a key-free translation completion notice and one live public comment from [Hacker News](https://news.ycombinator.com/item?id=38963383). The workbench image shows a dossier; Rumor Desk and Burst Radar are separate views. Swarm uses a local loopback demo, not a remote model or actual public sentiment.

The mobile capture shows the real Library screen on an offline Android 17 (API 37) AOSP emulator, using a Debug APK and four imported synthetic bookmarks. It is not a signed release, a physical-device test or an online test.

<a id="features" name="features"></a>
## The 4+1 desktop views

| View | What you can do |
| --- | --- |
| **Real-time Headlines** | Browse the front page and live feed in a 65/35 split. Read coverage of the same event together, then check the original reports, timeline and notable changes. |
| **Platforms & Channels** | Discover feeds at the newsstand and organize subscriptions into folders. Open multiple reading tabs, read extracted text locally and optionally load public comments or translate without a key. |
| **GitHub Open Source** | Browse public Trending, READMEs and Releases without signing in. Tracking stays local; GitHub rate limits still apply. |
| **Watchlist & Library** | Search articles and bookmarks with `Ctrl+K`. Organize evidence in a dossier, or open Rumor Desk and the 24-hour Burst Radar from Headlines to check sources. |
| **Optional AI Desk** | With a model you configure, manually start a debate, AI translation or a Swarm fork. Simulations are labeled. They do not establish facts or predict actual outcomes. |

- **Two network modes:** China-direct starts with 27 default sources; Global brings the total to 56. The 244 probe entries, 11 default-off specialist packs and 99 directory entries are overlapping counts, not an availability promise. The 12 read-only comment integrations do not bypass login walls.
- **Reading and organization:** Add highlights or save an offline snapshot. The interface supports Simplified Chinese, English, Japanese and Korean, keyboard navigation, focus indicators, reduced motion and high contrast.
- **Local data:** Export backups, sync through a local folder or WebDAV, or initiate a LAN transfer between the desktop and Android. Startup checks protect the database after an unclean exit, and recovery and safe mode are available. Your reading library stays on the device unless you choose to export, transfer or sync it.
- **For agents:** Desktop MCP exposes 51 tools, 9 resources and 7 prompts. See the [Agent Skill](skills/glassnews-assistant/SKILL.md) for CLI and setup. HTTP loopback is off by default; write, push and model operations have separate controls.

<a id="architecture" name="architecture"></a>
## Architecture

```mermaid
flowchart LR
  Sources["Public trends · RSS · Public comments"] --> Desktop["Electron main process · Guarded network access"]
  Desktop <--> DB["Local SQLite WAL · schema v24"]
  Desktop --> UI["React · 65/35 newspaper layout"]
  DB --> Tools["CLI · MCP · Optional Agent Skill"]
  DB <-->|"User-chosen backup / transfer / sync"| Phone["Android · Capacitor · Local storage"]
```

<a id="dev" name="dev"></a>
## Build from source

Use Node.js 24 and pnpm 11. CI pins pnpm `11.2.2`.

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Run `pnpm typecheck` and `pnpm test` locally. Run real Electron window tests one at a time. See the [contribution guide](CONTRIBUTING.md) for Android, packaging and license checks.

<a id="faq" name="faq"></a>
## FAQ

**Does key-free translation work offline?** No. By default, the public translation service receives the text of visible headlines and opened articles for translation. You can switch automatic translation off in Settings. Refreshing feeds also needs a connection; cached articles remain readable locally.

**Does Android ask for LAN access in the background?** No. The manifest declares 7 permissions: `INTERNET`, `ACCESS_NETWORK_STATE`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PLAYBACK`, `POST_NOTIFICATIONS`, `RECEIVE_BOOT_COMPLETED` and `ACCESS_LOCAL_NETWORK`. The last is only requested if Android requires it for LAN pairing or private WebDAV that you start in the foreground. Android checks for updates on demand and never downloads or installs the APK automatically.

<a id="roadmap" name="roadmap"></a>
## Roadmap & feedback

See the [changelog](CHANGELOG.md), [acceptance record](docs/design/r28/acceptance.md), and [signing and distribution notes](docs/CODE_SIGNING.md). Share feedback in [Issues](https://github.com/Lucy77m/GlassNews/issues), without attaching your database or keys. Report security issues privately as described in the [Security Policy](SECURITY.md).
