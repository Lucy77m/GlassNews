<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/hero-banner-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="docs/assets/hero-banner-light.svg" />
  <img src="docs/assets/hero-banner-light.svg" alt="GlassNews — Local-First Broadsheet Reader" width="960" />
</picture>

<h1>Information Is All You Need.</h1>

**A bright editorial broadsheet desktop reader that is Zero-AI First, 100% Local-First, and zero-signup — no login, no API key, no nonsense.**  
**Open it and read free real-time trending news in a 65 / 35 front-page layout; summon the optional AI desk only when you actually want to dig deeper.**

<p>
  <a href="https://github.com/Lucy77m/GlassNews/releases/latest"><img src="https://img.shields.io/github/v/release/Lucy77m/GlassNews?style=flat-square&label=release&color=2B61CC&logo=github" alt="GitHub release" /></a>
  <a href="https://github.com/Lucy77m/GlassNews/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/Lucy77m/GlassNews/ci.yml?branch=main&style=flat-square&label=CI&logo=githubactions&logoColor=white" alt="CI status" /></a>
  <a href="https://github.com/Lucy77m/GlassNews/stargazers"><img src="https://img.shields.io/github/stars/Lucy77m/GlassNews?style=flat-square&label=stars&color=E3B341&logo=github" alt="GitHub stars" /></a>
  <a href="https://github.com/Lucy77m/GlassNews/releases"><img src="https://img.shields.io/github/downloads/Lucy77m/GlassNews/total?style=flat-square&label=downloads&color=57B36B&logo=github" alt="GitHub downloads" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2B61CC?style=flat-square&logo=opensourceinitiative&logoColor=white" alt="MIT License" /></a>
</p>
<p>
  <img src="https://img.shields.io/badge/Zero--AI_First-free%20real--time%20news-1C49A3?style=flat-square" alt="Zero-AI First" />
  <img src="https://img.shields.io/badge/100%25_Local--First-zero%20telemetry-2B61CC?style=flat-square" alt="100% Local-First" />
  <img src="https://img.shields.io/badge/Windows-x64-0078D6?style=flat-square&logo=windows&logoColor=white" alt="Windows x64" />
  <img src="https://img.shields.io/badge/Electron_45_%C2%B7_React_19-47848F?style=flat-square&logo=electron&logoColor=white" alt="Electron 45 · React 19" />
  <img src="https://img.shields.io/badge/SQLite-WAL-003B57?style=flat-square&logo=sqlite&logoColor=white" alt="SQLite WAL" />
</p>

[简体中文](README.md) | **English**

[💡 Why](#why) · [📥 Download](#download) · [📸 Gallery](#shots) · [🧭 4+1 Tour](#features) · [🏗️ Architecture](#architecture) · [🚀 Build from Source](#dev) · [❓ FAQ](#faq) · [🗺️ Roadmap & Community](#roadmap)

</div>

---

<a id="why"></a>
## 💡 Why Does GlassNews Exist?

Because catching up on the news should not feel like a boss fight.

Open a typical news app: sign up, log in, close three pop-ups, swipe past an opening ad, scroll for five minutes, and finally land on a clickbait headline — which asks you to install the mobile app. Try the "let AI summarize it" route instead, and you hit a payment wall before you have even pasted an API key.

GlassNews keeps the thinking simple: **reading the news should already be great with zero AI involved.** Double-click, open, done — the rest happens locally.

| What you actually want | The usual drill | GlassNews |
| :--- | :--- | :--- |
| See what's happening today | Sign-up / login / pop-ups / algorithmic feed | Double-click and go: zero account, zero key, auto-fetch public China-direct sources |
| Understand one story end to end | Hop across ten apps with ten different headlines | Zero-AI same-topic clustering + 8 categories + 65 / 35 front-page reading |
| Read an article in peace | Ads, nested pages, external redirects, no copy | Built-in clean local reader + controlled original-web mode |
| Read something in another language | Copy → switch browser → hunt for a translator | In-app free keyless translation; switch to AI polish if you like |
| Occasionally ask AI to dig deeper | Pay first, then paste the article into a chat box | **Optional** AI desk: multi-perspective debate / trend simulation / review. No key? No problem — news still works |
| Where is my reading history? | Cloud sync (and probably ad-tech sync) | 100% local SQLite WAL, zero telemetry, zero cloud account |

---

<a id="download"></a>
## 📥 Download & Run in 10 Seconds

Grab the Windows x64 build from **[Releases · Latest](https://github.com/Lucy77m/GlassNews/releases/latest)** (current version `0.1.0`):

| | `GlassNews-Setup-0.1.0-x64.exe` (Setup) | `GlassNews-Portable-0.1.0-x64.exe` (Portable) |
| :--- | :--- | :--- |
| Installation | Double-click to install; per-user, no admin, choose your folder | No installation; double-click and run |
| In-app updates | Yes — downloads and installs from GitHub Releases | Check only; prompts you to download and replace the exe manually |
| Launch on startup | Supported (toggle in Settings) | Not supported (doesn't touch system startup) |
| Uninstall | Uninstall from Windows "Installed apps"; user data is kept | Just delete the exe |
| Best for | Everyday use | Trying it out, USB drives, zero-install setups |

> [!TIP]
> **About Windows SmartScreen**: the `0.1.0` Windows builds are **not commercially code-signed**, so the first launch may show "Windows protected your PC". Click "More info → Run anyway" — it is not malware, just a wallet that has not yet funded a code-signing certificate.
>
> To verify integrity, compare your download against `SHA256SUMS.txt` from the Release assets:
> ```powershell
> Get-FileHash .\GlassNews-Setup-0.1.0-x64.exe -Algorithm SHA256
> ```
> Compare the output with the matching line in `SHA256SUMS.txt`; in-app updates also go through GitHub Releases with the SHA-512 check in `latest.yml`.

### 🧭 Quick Start in Three Steps (Install → First Launch → Main Features)

1. **Install or launch**: for daily use, download the `0.1.0` build above (the only published version so far); to try the `0.1.1` development line (R14–R24), follow [Build from Source](#dev) and run `pnpm install --frozen-lockfile && pnpm dev`. `0.1.1` is developed and verified on local `main` only and is **not released yet**.
2. **First launch**: open the app — no sign-up, login or API key required. The default "China-direct" mode fetches public hotlists into local SQLite; switch explicitly to "Global all-sources" when you want overseas public feeds, and note that all 11 specialist packs start off. There is no blocking modal on first cold start.
3. **Main features**: the `4+1` sidebar (Real-time Headlines / Platforms & Channels / GitHub Open Source / Watchlist & Library / optional AI Desk); click a story for 65/35 reading, press `Ctrl+K` for global search, `?` for shortcuts and `Ctrl+,` for Settings. AI debate, trend simulation and AI translation only run on demand with your configured model; skipping them costs nothing in the news flow.
4. **Data & recovery**: Settings → Advanced & Diagnostics → local data usage & maintenance shows DB/WAL size, health trends, stability events and a dry-run retention preview (suggestions only by default, never auto-delete); workspace backup stays single-file **v4**, and upgrades keep rollback snapshots.

---

<a id="shots"></a>
## 📸 Real Screenshots (1440×900 Windows)

![Real-time headlines · 65 / 35 front-page reading](docs/assets/screenshot-realtime.png)

<table>
  <tr>
    <td width="50%">
      <img src="docs/assets/screenshot-channels.png" alt="Platforms & Channels · newsstand overview" />
      <br /><sub><b>Platforms & Channels · newsstand</b>: dozens of channels arranged like a wall of papers</sub>
    </td>
    <td width="50%">
      <img src="docs/assets/screenshot-reader.png" alt="Single-source reader · clean local article and free translation" />
      <br /><sub><b>Clean local reader</b>: distraction-free typography, keyless translation, original-web mode</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/assets/screenshot-github.png" alt="GitHub Open Source · Trending and README reader" />
      <br /><sub><b>GitHub Open Source</b>: login-free Trending + clean README reading + Releases</sub>
    </td>
    <td width="50%">
      <img src="docs/assets/screenshot-swarm.png" alt="AI Desk · trend simulation and counterfactual fork" />
      <br /><sub><b>Trend simulation (optional, local loopback demo)</b>: dual-fork curves, cohort shift and the honest "simulated · not real speech" label</sub>
    </td>
  </tr>
</table>

---

<a id="features"></a>
## 🧭 The 4+1 Tour (The First Four Work With Zero AI)

| Module | One-liner | What you get |
| :--- | :--- | :--- |
| **① Real-time Headlines** *(home)* | Your first screen every day | Zero-AI same-topic clustering, adaptive multi-source comparison, 8 categories (including a cross-board "AI Circle" and dedicated Sports), true refresh, soft skeletons and honest offline empty states, keyword mute / boosted terms |
| **② Platforms & Channels** | A newsstand for your feeds | Newsstand wall ↔ single-source list + 65% built-in clean reader; three reading layers: controlled blocks → rich media cards & related coverage → controlled single-instance original-web mode (`persist:reader-web` isolated sandbox) |
| **③ GitHub Open Source** | Developer's sanctioned break room | Login-free, keyless Trending, repo search, clean README reading, Releases and local Star snapshot tracking |
| **④ Watchlist & Library** | Your personal clipping book | Watch lifecycle + change log, daily briefing, four-category highlights, offline snapshots, direct local notes, `Ctrl+K` FTS5 global search, `J/K/O/S` keyboard flow, standalone quick-capture `Ctrl/Cmd+Shift+G`, 2×/3× posters and Markdown export, single-file workspace backup **v4**, 30-day entity archive and dossiers |
| **⑤ AI Desk** *(optional, on demand)* | Wake it only when you want depth | Multi-perspective debate (5 viewpoints with clickable `[S#]` citations), Swarm trend simulation (3 depths, real token budget & abort, counterfactual forks, simulated cohort interviews), 45° calibration review; every synthetic output is permanently labeled "simulated · not real speech" |

**Rules we refuse to bend:**

- **Zero-AI First**: with no API key and no manual RSS URL, you can still fetch, cluster, classify, read, translate and search out of the box.
- **Dual network modes**: "China-direct" works reliably by default (27 default sources); switch explicitly to "Global all-sources" (56 default sources) to add overseas public sources and surface CN/EN temperature gaps. There are also 11 default-off specialist packs and 99 curated newsstand entries; the R25 read-only probe reached all 56 defaults for Global all-sources and 239 of 244 entries overall. The five unreachable optional entries had timeouts or network errors; the catalog was not changed.
- **Bright modern editorial broadsheet**: 4 light mineral paper themes plus the optional 5th editorial night paper "Charcoal Ink" (`charcoal-ink`, off by default, optional follow-system dark mode), a `220 / 56px` collapsible sidebar, a `44px` borderless top bar, and one unified vertical rule at `65% / 35%`; `liquid-glass` is reserved for focal controls, with at most 8 active `[data-glass-host]` per viewport and exactly 0 WebGL2 draws when settled at rest or moving over non-glass regions at 1440×900 and 1180×760.
- **100% local-first with steady-state self-healing**: one Electron main-process stack (TypeScript + `node:sqlite` WAL + Electron `net.fetch`), zero Python / uv runtime dependency, zero telemetry, zero official cloud account; API keys are encrypted locally with OS `safeStorage`. SQLite v23 adds pre-migration snapshots, crash auto-recovery and safe mode, an unclean-exit sentinel, integrity checks, rate-limit backoff and retention previews; the UI supports focus rings, reduced motion, high contrast and 90–130% zoom.

---

### Stage R25 (0.1.1 development build, local verification only)

- **Windows shell identity**: the main and quick-capture windows use the GlassNews icon and native taskbar metadata. Development shortcuts are scoped to this checkout; automated checks do not write to the Start menu.
- **Notices and recovery**: tray, change, rule and due-review notices close after three seconds, respect quiet hours and muting, and deduplicate or summarize bursts. Relaunch clears the session sentinel, recovered storage can dismiss the fault banner, and a second launch can refocus without a tray.
- **Local verification**: the isolated fault drill and soak command leave the real profile alone. Physical sleep, network loss and a two-hour soak have separate evidence.
- **Bilingual clustering**: the stability build retains the R24 offline Chinese–English matcher. The R25 experiment is [archived separately](docs/adr/r25-windows-stability-scope.md) and is not enabled in the stability build.
- **Patch and scope**: Electron is pinned to 45.8.2. SQLite v23, Backup v4, MCP 51/9/7 and the published 0.1.0 assets are unchanged. See the [R25 acceptance record](docs/design/r25/acceptance.md) for measured packaging and desktop results.

### Stage R24 (`0.1.1` development build, historical, not released)

> Current development baseline: SQLite advanced incrementally to **schema v23** (idempotent migration from v13–v22), workspace backup stays **v4** (never exports `reading_history` / `external_comment_cache` / `text_embeddings_cache` / `stability_events` / `health_snapshots` / offline bodies / cookies / credentials), **51 MCP Tools / 9 Resources / 7 Prompts** (no new tools this stage), React Doctor **86/100** (0 errors / 0 security / 0 a11y; structurally capped below the ≥88 target by 2 P2 findings inside the frozen `liquid-glass/` directory, honestly recorded as `WARN_NOT_MET`).

- **Steady-state self-healing & data health (SQLite v23)**: new `stability_events` and `health_snapshots` (rolling caps 500 / 400; excluded from backups and MCP output); crash auto-reload with view restoration (≤3 s), 3 crashes within 5 minutes entering "Safe Mode" (disables heavy capabilities without deleting data, dismissible persistent banner with normal restart); unclean-exit sentinel and one-click redacted diagnostic bundle; startup `PRAGMA quick_check` failure offers user-confirmed restore from the latest auto-backup after saving a copy of the current database; rolling pre-migration snapshots (2 kept, confirmed rollback); per-view ErrorBoundary; sleep/resume staggered catch-up and network switch handling; honest degradation on disk-full/read-only/DB-lock I/O faults; collectors honor `Retry-After` + exponential backoff + jitter + per-domain throttling, and 429/4xx/5xx never switches direct/proxy routes; Settings → local data maintenance shows the health panel, inline-SVG snapshot trends and a retention preview (suggestions only by default; auto-retention off by default).
- **Backup recovery drill**: row-hash round trips for Backup v1–v4 and `data.r16`…`data.r23`; v13–v22 → v23 upgrade row preservation; injected migration failure can roll back; R21 local sync and R23 auto-backup regress under v23.
- **Cross-lingual same-topic clustering (Zero-AI, offline)**: 3328-entry static bilingual entity lexicon (Wikidata CC0 + project entity extraction; zero runtime network, zero title egress, no model); only mixed Chinese/English title pairs enter the new feature branch while `zh-zh` / `en-en` paths stay unchanged; conflicts in numbers/model/year veto merging; independent R24 tuning set has zero overlap with the frozen 600 pairs, which stay read-only with 97%/90% thresholds unchanged; shortfalls are recorded as `WARN_NOT_MET`.
- **Accessibility & keyboard**: zero-dependency in-house a11y checker (no MPL-2.0 axe-core); 5 papers × 2 sizes plus key overlays measure critical/serious = 0; real focus-ring tokens, dialog focus trap/restore, `appearance.motion` (system / reduce / full), `forced-colors` system colors, `appearance.uiScale` 90–130% (dynamically clamped by window width) and `Ctrl+=` / `Ctrl+-` / `Ctrl+0`.
- **Dependencies, licenses & engineering gates**: production dependency audit 0 vulnerabilities (remaining dev packaging-toolchain findings require major bumps and are recorded as `WARN_NOT_MET`); license scan unknown=0, GPL/AGPL=0; CI adds R23/R24, i18n, line limits, frozen hashes, zero-overlap and a separate a11y job (config only, never pushed); R14–R23 redline sentences archived verbatim under `docs/redlines/` with automated conservation checks; first-load chunk stays ≤1.8 MB and core line limits do not regress.
- **Honest accounting boundaries**: React Doctor 86 < 88 is `WARN_NOT_MET`; cross-lingual quality follows the measured `pnpm verify:r24:quality` result; unmeasured items (real-device sleep/physical offline/disk-full, R17 human tasks, Linux/macOS hardware and signing) remain `NOT_RUN`. See [R24 acceptance](docs/design/r24/acceptance.md) (Chinese).

### Stage R16–R23 (`0.1.1` development build, not released yet; historical)

> 2026-12-18 baseline: SQLite advanced incrementally to **schema v22** (idempotent migration from v13–v21), workspace backup stays **v4** (optional `data.r23`), **51 MCP Tools / 9 Resources / 7 Prompts**, **244 live-probed sources** (27 China-direct / 56 global defaults, 11 default-off specialist packs + 99 curated newsstand entries), 12 public read-only comment providers; React Doctor 82/100 (0 errors / 0 security / 0 a11y, below the R23 ≥92 target and honestly flagged as follow-up).

- **R16 · desktop catch-up & personal topics**: confirm key progress, evidence check, revocable exclusions, local 7/30-day trends and personal topics (SQLite v15).
- **R17 · daily front page & important changes**: default front-page overview (≤3 headlines + ≤2 changes, complementary slots), Zero-AI deterministic ranking (coverage 35% / rank 30% / freshness 20% / rank-rise 15%), time honesty (observation/publish/update/first-seen stored separately; ranking sources marked `unknown`), report revisions and verifiable differences (SQLite v16).
- **R18 · provenance & rumor desk**: 4-gram Shingle + SimHash reprint folding, neutral provenance labels, rumor watchroom (6 domains, 5 states, two-sided quote evidence, local overrides), on-demand feed discovery (SQLite v17).
- **R19 · creator & researcher workbench**: multi-asset dossiers (65/35 `DossierWorkspace`), WeChat outline / safe inline HTML (zero `<a>` external links), Bilibili storyboards, Xiaohongshu 3:4 cards, academic citations (CSL-JSON/BibTeX/RIS/GB-T 7714/APA 7), SiYuan loopback push, MCP Prompts (SQLite v18).
- **R20 · reading deck · TTS · copilot · third data source**: multi-tab reading deck (≤6), draggable/resettable/collapsible 65/35 split, system-voice TTS with queue, Zero-AI local-evidence copilot with `[S1]..[Sn]` citations, coverage blindspot strip, Spotlight keyword highlight, native `Ctrl+F`, declarative script-free web-watch sources and zero-key topic search feeds (SQLite v19).
- **R21 · ecosystem · Local-First sync · publishing automation**: FreshRSS / Miniflux / OPML 2.0 bi-directional sync, local-folder and WebDAV cross-device sync (field-level LWW + tombstones + optional AES-256-GCM), 24h scheduled weekly reviews and broadsheet HTML/PDF/SMTP export, podcast attachments and reading stats, honest clustering quality gate (SQLite v20).
- **R22 · scroll-to-top · dual-track packs · compliant public discussions**: site-wide `ScrollToTopButton` (undo capsule + progress ring) and keyboard quick-browse, `cn-direct`/`global` dual-track packs expanded to 11 + 99 curated newsstand entries, 12 public read-only external comment providers (honest login-wall fallback, hop-by-hop SSRF guard, XSS sanitization, TTL cache) (SQLite v21).
- **R23 · experience polish & closed loops**: cross-section settings search + source accordion, `Ctrl+K` deterministic operators (`platform:`/`domain:`/`tag:`/`unread:`/`since:`/`has:comment`/`entity:`) and saved searches, non-blocking quick-setup strip, `?` help/glossary; `glassnews://` deep links (strict public SSRF, `clip` never silently writes/fetches, portable build never writes registry) and zero-install bookmarklet; Zero-AI `QuickCaptureModal` primary actions (clean read / read-later / dossier) + safe in-main-process `.md/.html/.txt` import; reading history, podcast/TTS queue with sleep timer, single-article clean Markdown/HTML/PDF export, 4-class highlight export; 30-day entity archive, revocable manual merge/split curation (recluster-preserving); comment sorting/filtering/high-signal toggle; rolling auto-backup and redacted diagnostic bundle; first-load chunk reduced to ≈1.26 MB (SQLite v22).

### Stage R15 (`0.1.1` development full build, not released yet)

- **Desktop catch-up and personal topics (v0.1.1 development)**: Review important changes, compare headlines and sources, and explore 7 or 30 days of locally observed trends.
- **Topic lifecycle & 24h burst radar**: SQLite advances incrementally to schema v14, tracking streak runs, rank deltas and deterministic badges (new / surging / evergreen); the Live Top Stories top bar toggles between the 65/35 front page and a 24h burst radar, with cross-platform spread timelines, CN/EN lag and per-source rank sparklines — all zero-key.
- **If-Then rule engine + 9-channel webhooks**: all/any conditions, 7 actions, 4 built-in templates and dynamic smart channels; zero-dependency native payloads for Feishu / DingTalk / WeCom / Telegram / Bark / ntfy / Discord / Slack / generic webhook with HMAC signing, SSRF guard, digest batching/dedupe, quiet hours and audit logs; URLs, tokens and secrets stay in OS secure storage only.
- **4 opt-in specialist source packs**: AI & papers, macro & prediction markets, engineering & security, East Asia tech — all off by default, keeping the 27 China-direct defaults and the 56 global defaults; every source is locked only after live probes pass 100%.
- **Charcoal Ink night paper**: the 5th editorial paper `charcoal-ink` plus an optional follow-system dark mode, smoked-glass optics, no pure black or neon, zero regressions on the 4 light papers.
- **Complete four-locale desktop UI**: Simplified Chinese / English / Japanese / Korean dictionaries split by domain; every active desktop view, reader, modal, settings section and tray/menu/notification goes through i18n, guarded by `pnpm verify:i18n` with zero warnings.
- **MCP / CLI / Agent Skill expansion**: 25 tools / 4 resources (17 read / 5 write / 1 webhook push / 2 AI), adding timeline, burst radar, rules, source packs, sanitized webhook channel listing and `send_webhook_digest` gated by the separate default-off `allowWebhookPush` switch.

### Stage R14 (`0.1.1` development line, not released yet)

- **Three desktop platforms**: Linux x64 (AppImage / deb / sandboxed AppRun / offline Simplified Chinese fallback font) merged to `main`; macOS native app menu and dmg packaging config prepared; CI runs a non-publishing Windows + Linux + macOS matrix.
- **Per-source smart routing & guards**: each source can prefer Auto / Direct / Proxy; only transport-level failures switch route once; read-only connectivity diagnostics dialog and expected-domain hotlist hijack guard.
- **In-reader bilingual comparison & mute**: isolated-world script inside the `persist:reader-web` sandbox, viewport-first incremental translation (free multi-provider default, optional AI/DeepL switch), pure `textContent` output, one-click restore and media mute.
- **Four UI locales**: Simplified Chinese / English / Japanese / Korean hot switch with Korean free-translation target and a dismissible Global Sources hint bar for non-Chinese UI on China Direct.
- **Local zero-key MCP / CLI / Agent Skill**: `glassnews mcp` (Stdio) and a default-off `127.0.0.1` loopback HTTP endpoint exposing 12 zero-key read tools plus gated write / optional AI tools; bundled `skills/glassnews-assistant/`; see Settings → Agent & MCP.
- **Signing & distribution prep**: see [docs/CODE_SIGNING.md](docs/CODE_SIGNING.md) and the `packaging/manifests/` templates (SHA-256 values to be filled after a formal release).

<a id="architecture"></a>
## 🏗️ Architecture at a Glance

```mermaid
flowchart LR
    subgraph UI["Desktop UI · Electron + React 19 + Tailwind v4"]
        V1["Real-time Headlines"]
        V2["Platforms & Channels"]
        V3["GitHub Open Source"]
        V4["Watchlist & Library"]
        V5["AI Desk (optional)"]
    end

    subgraph MAIN["Electron main-process stack · TypeScript"]
        NET["Dual network modes<br/>China-direct ↔ Global all-sources"] --> ADP["Public source adapters<br/>per-source isolation · cooldown · health"]
        ADP --> CLU["Zero-AI clustering<br/>8 categories · keyword filters"]
        ADP --> RDR["Three reading layers<br/>Readability + linkedom + sandboxed WebContentsView"]
        CLU --> DB[("SQLite WAL · schema v23<br/>FTS5 global search")]
        RDR --> DB
        AI["Optional BYOK / Ollama<br/>safeStorage encrypted"] --> DB
    end

    UI --> MAIN
    V5 -.-> AI
```

- **Zero-AI core path**: public sources → normalization → same-topic clustering / classification → SQLite / FTS5 → rendered reading. No model is involved.
- **Optional enhancement layer**: only triggered when you open the AI desk and configure a model; factual claims must trace back to real `SourceItem` anchors, and synthetic content must be labeled "simulated · not real speech".
- **Security boundaries**: original-web mode runs in the isolated `persist:reader-web` partition (`sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`); partition cookies are never used by background collectors, and external images are proxied locally.

---

<a id="dev"></a>
## 🚀 Build from Source

| Requirement | Version |
| :--- | :--- |
| OS | Windows 10 / 11 x64 (published `v0.1.0` assets are Windows-only); Linux x64 and macOS packaging targets are `0.1.1` development work and not released yet |
| Node.js | `>= 22.14.0` (CI uses Node 24) |
| pnpm | `11.x` (CI pins `11.2.2`, lockfile v9) |

```bash
pnpm install --frozen-lockfile
pnpm typecheck && pnpm test
pnpm dev
```

<details>
<summary><b>Common build / verification scripts (click to expand)</b></summary>

<br />

| Command | Purpose |
| :--- | :--- |
| `pnpm typecheck` | TypeScript typecheck for both projects (web + node) |
| `pnpm test` | Vitest unit tests (`tests/**/*.test.ts`) |
| `pnpm build` | Build main / preload / renderer with `electron-vite` |
| `pnpm test:e2e` | Playwright isolated desktop E2E |
| `pnpm verify:r11` | R11 data / performance / migration tests + standalone desktop E2E (build first) |
| `pnpm verify:desktop` | Real Electron window five-view acceptance |
| `pnpm verify:r7` | Desktop shell / updater / read-state / single-instance regression |
| `pnpm verify:r9` | Sources, clustering, reading and dual-size optics regression |
| `pnpm verify:r10` | Swarm simulation local loopback regression |
| `pnpm verify:r11:portable` | Portable isolated run acceptance (package first) |
| `pnpm probe:sources --json` | Live read-only source probe |
| `pnpm package:win` | Build Windows NSIS installer and Portable exe into `release/` |
| `pnpm package:win:dir` | Build an unpacked directory only (debug) |
| `pnpm verify:skill-sync` | Verify Agent Skill docs stay in sync with the MCP tool registry |
| `pnpm package:skill` | Package `release/glassnews-skill-<version>.zip` |
| `pnpm package:linux` | Build Linux x64 AppImage + deb (requires Linux, never publishes) |
| `pnpm package:mac` | Build macOS dmg (requires macOS, never publishes; arm64/x64 targets) |
| `pnpm verify:r24` / `verify:r24:quality` / `verify:r24:manual` | R24 stability/backup/xlingual/a11y tests, quality audit and sequential desktop checklist |
| `pnpm verify:r25` | R25 stability unit tests; use `verify:r24:quality` for the production clustering baseline. Do not rerun the original archived R25 audit |
| `pnpm verify:r25:shell` / `verify:r25:drill` / `soak:r25 --hours 2` | Sequential window-identity checks, isolated recovery drill and optional two-hour soak |
| `pnpm benchmark:r24` | R24 performance/soak benchmark (including regressions for the existing 24 budgets) |
| `node scripts/check-redline-coverage.mjs` | Verbatim conservation check for archived R14–R23 redlines |
| `node scripts/check-markdown-links.mjs` | Repository-wide Markdown relative-link dead-link check |

> [!IMPORTANT]
> Real Electron window checks must run **sequentially** — never open windows in parallel and steal focus. If your terminal inherits `ELECTRON_RUN_AS_NODE=1`, clear it before running `pnpm verify:r7`. Run `scripts/verify-r11-portable.ps1` through `pwsh.exe -NoProfile -File`. Local verification output lives in the gitignored `artifacts/` folder; release artifacts go to `release/`.

</details>

Before contributing, spend 30 seconds on the red lines in [CONTRIBUTING.md](CONTRIBUTING.md): Zero-AI First, MIT protocol firewall, frozen `src/mobile/`, and optical guardrails.

---

<a id="faq"></a>
## ❓ FAQ (The Honest Version)

<details>
<summary><b>Is it really free with no API key at all?</b></summary>

Yes. Real-time headlines, clustering, 8 categories, reading, free translation and `Ctrl+K` search work with zero keys and zero login. AI debate / trend simulation / cohort interviews / AI translation are an **optional on-demand** layer — skipping them costs you nothing in the core reading flow.
</details>

<details>
<summary><b>Why is there no neon-on-black dark mode?</b></summary>

Not forgotten — it is an editorial choice. `0.1.0` nailed the bright modern broadsheet with its 4 light mineral paper themes, 65 / 35 axis and restrained liquid-glass controls. Since R15 there is exactly one optional night paper, "Charcoal Ink" (`charcoal-ink`), plus an optional follow-system dark switch (off by default); neon glow, glowing borders and pure-black dark mode remain rejected.
</details>

<details>
<summary><b>What about macOS, Linux, or a mobile app?</b></summary>

The published `v0.1.0` release assets still cover Windows x64 only. Linux x64 adaptation (AppImage / deb packaging, sandboxed AppRun and an offline Simplified Chinese fallback font) has been merged to `main` as `0.1.1` development work and is not released yet; see the [Linux notes](docs/linux-release.md) for local builds and verified coverage. macOS packaging targets and the three-OS CI are being prepared on the same development line and are not released. `src/mobile/` remains a frozen placeholder folder and is not built or shipped.
</details>

<details>
<summary><b>Where do my reading history and API keys go?</b></summary>

Nowhere. All headlines, article caches, watchlists and notes live in your local SQLite WAL database; zero telemetry, zero cloud account, zero third-party analytics SDK. Optional API keys are encrypted with OS `safeStorage` into a local `credentials.enc`; workspace backup **v4** explicitly excludes keys, cookies, offline articles and images. See [SECURITY.md](SECURITY.md).
</details>

---

<a id="roadmap"></a>
## 🗺️ Roadmap · 🤝 Community & Feedback · 🙏 Thanks & License

- **Roadmap**: `0.1.x` focuses on polish — clearing the remaining non-error React Doctor style warnings, further splitting large modules, and improving signing plus upgrade/uninstall coverage; see [docs/roadmap.md](docs/roadmap.md) for the longer view.
- **Community & feedback**: report bugs or request features in [GitHub Issues](https://github.com/Lucy77m/GlassNews/issues), or chat about workflows and share your setup in [GitHub Discussions](https://github.com/Lucy77m/GlassNews/discussions). Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a PR.
- **Security**: please report privately via [Security Advisories](https://github.com/Lucy77m/GlassNews/security/advisories/new) — never post exploit details or keys publicly. See [SECURITY.md](SECURITY.md).
- **Thanks to upstream open source**: Electron, React, Tailwind CSS, electron-vite, electron-builder, `@mozilla/readability`, `linkedom`, `electron-updater`, `lucide-react`, `@fontsource`, and [bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass) among other permissively licensed projects. Full list and licenses: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) and [docs/upstream-ecosystem.md](docs/upstream-ecosystem.md).
- **License**: [MIT License](LICENSE), Copyright (c) 2026 Lucy77m. Only MIT / Apache-2.0 / ISC / BSD-type dependencies are allowed; GPL / AGPL source code is strictly kept out of this repository.

<details>
<summary><b>Internal design docs index (for the curious)</b></summary>

<br />

- [AGENTS.md](AGENTS.md) — cold-start rules, hard guardrails and anti-drift notes
- [plans/SPEC.md](plans/SPEC.md) — frozen spec, acceptance baseline and taboos
- [plans/CURRENT.md](plans/CURRENT.md) — current stage status, verification evidence and next tasks
- [plans/archive/HISTORY_R0_R11.md](plans/archive/HISTORY_R0_R11.md) — R0–R11 milestone archive and source lock table
- [docs/DESIGN.md](docs/DESIGN.md) — overall design and compliance ledger
- [docs/product-spec.md](docs/product-spec.md) — `4+1` view interactions and product boundaries
- [docs/ui-design-system.md](docs/ui-design-system.md) — bright broadsheet visual system and `liquid-glass` guardrails
- [docs/system-architecture.md](docs/system-architecture.md) — Electron stack, SQLite v23 contract and optional BYOK routing
- [docs/upstream-ecosystem.md](docs/upstream-ecosystem.md) — upstream projects and MIT protocol firewall
- [docs/roadmap.md](docs/roadmap.md) — roadmap and gates
- [docs/realtime-news-reset-plan.md](docs/realtime-news-reset-plan.md) — original R1–R5 blueprint (historical reference)
- [docs/adr/r11-backup.md](docs/adr/r11-backup.md) — workspace backup v4 design decision
- [docs/adr/r11-identity.md](docs/adr/r11-identity.md) — topic identity and association decision
- [docs/design/r24/acceptance.md](docs/design/r24/acceptance.md) — R24 acceptance and honest accounting (Chinese)
- [docs/adr/r24-stability-and-recovery.md](docs/adr/r24-stability-and-recovery.md) · [docs/adr/r24-xlingual-clustering.md](docs/adr/r24-xlingual-clustering.md) · [docs/adr/r24-a11y-and-motion.md](docs/adr/r24-a11y-and-motion.md) — R24 decision records
- [docs/redlines/COVERAGE.md](docs/redlines/COVERAGE.md) — verbatim R14–R23 redline archive and coverage table (Chinese)
- [CHANGELOG.md](CHANGELOG.md) · [SECURITY.md](SECURITY.md) · [CONTRIBUTING.md](CONTRIBUTING.md) · [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)

</details>

<div align="center">

**Information Is All You Need.** — Read the news first; summon AI only if you feel like it.

</div>
