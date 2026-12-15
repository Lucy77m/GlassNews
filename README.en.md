# GlassNews

> **A Zero-AI First, 100% Local-First bright broadsheet desktop reader: free real-time trending news out of the box, 65/35 editorial reading with a clean built-in local article reader, and optional on-demand AI debate & trend simulation only when you want deeper analysis.**

[中文说明](README.md) · [MIT License](LICENSE) · [Changelog](CHANGELOG.md) · [Security & Privacy](SECURITY.md)

## Screenshots (1440×900 live desktop)

![Live Pulse 65/35 front page](docs/assets/screenshot-realtime.png)

| Platforms & Channels · Newsstand | Reader · Local article & free translation |
| :---: | :---: |
| ![Newsstand overview](docs/assets/screenshot-channels.png) | ![Local article reader](docs/assets/screenshot-reader.png) |

## Why GlassNews (Zero-AI First)

**GlassNews** makes fetching, clustering, categorizing and reading news fully free and completely independent of any LLM, keeping AI strictly as an optional on-demand enhancement:

- **Free Real-Time Hotlists Out of the Box**: Zero sign-up, zero API keys, zero manual RSS setup. On first launch it syncs verified China-direct public sources into local SQLite, with zero-AI topic clustering, **8 categories** (including a dedicated cross-section AI Circle and Sports), honest skeleton/offline states, instant refresh, and keyword mute/boost rules.
- **Bright Editorial Broadsheet + Restrained Liquid Glass**: Collapsible `220/56px` sidebar, `44px` frameless integrated titlebar, unified `65% / 35%` vertical hairline grid, and 4 mineral paper themes. WebGL2 refraction ([bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass)) is restricted to focal controls — at most 8 active `[data-glass-host]` nodes per viewport, with **0 WebGL2 draws** at rest and when moving the pointer outside glass areas.
- **Three-Layer In-App Reading + Free Out-of-the-Box Translation**: Clean reader (`@mozilla/readability` + `linkedom` producing safe `ArticleBlock[]`) → rich media cards and related full-text coverage → controlled single-instance `WebContentsView` original-page mode in an isolated `persist:reader-web` sandbox partition. Foreign-language content is translated by default via keyless multi-route free translation, with optional AI re-translation.
- **Dual Network Modes**: Reliable `CN-Direct` default first, plus explicit `Global` mode adding overseas public sources and automatically lighting up CN-vs-EN perspective contrast.
- **GitHub Explorer**: Zero-login, zero-key Trending rankings, repository search, sanitized README reading, Releases, and local Star snapshot tracking.
- **Personal Workbench**: Watchlist tracking and change logs, daily briefing, three-color highlights & notes, offline snapshots, local vault Markdown writing, `Ctrl+K` FTS5 hybrid search, `J/K/O/S` keyboard triage, global `Ctrl/Cmd+Shift+G` quick capture, PNG/Markdown export, and single-file **backup v4**.
- **Optional On-Demand AI Desk**: Multi-perspective debate (5 roles citing real `[S#]` sources), Swarm trend simulation (cohort dynamics, real token budget & abort, counterfactual forks, simulated cohort interviews), and a calibration-tracked prediction ledger. Keys are encrypted locally via OS `safeStorage`; zero telemetry and zero cloud accounts.

## Scheme B `4+1` Core Views

| Module | Core Responsibility | Signature Experience (the first four work without AI) |
| :--- | :--- | :--- |
| **1. Live Pulse** *(Default)* | 65% editorial front page + 35% live wire | Zero-AI clustering, adaptive perspective contrast, real refresh, honest loading/offline states, keyword filters |
| **2. Platforms & Channels** | Newsstand card wall ↔ 35% source list + 65% local reader | Pinned channels, per-source/RSS refresh, clean local article reader and original-page mode |
| **3. GitHub Explorer** | Rankings, search, README and Releases | Free zero-login browsing, local Star snapshots and release tracking |
| **4. Watchlist & Saved** | Tracking + personal knowledge | Tracking lifecycle, change logs, daily briefing, highlights, offline snapshots, read-later |
| **5. AI Desk** *(Optional)* | Multi-perspective debate / Swarm / review ledger | 5-role `[S#]`-cited debate, cohort dynamics with forks, 45° calibration ledger |
| **Desktop Tools** | Power-user workflow | `Ctrl/Cmd+Shift+G` standalone quick capture (keeps input & retries on failure), `Ctrl+K` local search, 2×/3× DPI poster & Markdown export |

## Architecture Overview

```mermaid
flowchart TD
    subgraph Desktop["GlassNews Desktop (Electron + React 19 + Tailwind v4)"]
        V1["Live Pulse - 65% Lead + 35% Live Wire"]
        V2["Platforms & Channels - Newsstand / Reader"]
        V3["GitHub Explorer - Rankings, Search & Reading"]
        V4["Watchlist & Saved - Briefing / Highlights / Offline / Backup"]
        V5["AI Desk (Optional) - Debate / Swarm / Ledger"]
    end

    subgraph Engine["Electron Main-Process Single Stack (TypeScript + node:sqlite + Electron net.fetch)"]
        NET["Dual Network Router (CN-Direct <-> Global)"]
        ADP["Free Public Source Adapters (Isolation / Cooldown / Health)"]
        CLU["Zero-AI Clustering + 8 Categories + Keyword Filters"]
        RDR["Three-Layer Reader (@mozilla/readability + linkedom + WebContentsView)"]
        DB["Local SQLite WAL (schema v13) + FTS5 Search"]
        BYOK["Optional BYOK / Ollama Router (safeStorage Encrypted)"]
    end

    Desktop --> Engine
    NET --> ADP --> CLU --> DB
    ADP --> RDR --> DB
    V5 -.-> BYOK -.-> DB
```

## Quick Start & Verification Commands

```bash
pnpm install
pnpm dev                 # Launch Electron desktop window
pnpm typecheck           # TypeScript checks (web + node)
pnpm build               # Build main / preload / renderer
pnpm test                # Vitest unit tests
pnpm test:e2e            # Playwright isolated desktop E2E
pnpm verify:r11          # R11 data/perf/migration tests + isolated desktop E2E (build first)
pnpm verify:desktop      # Live Electron desktop regression
pnpm verify:r7           # Desktop/updater/read-state/single-instance checks
pnpm verify:r9           # Sources, clustering, reading and dual-size optical checks
pnpm verify:r10          # Swarm simulation loopback regression
pnpm probe:sources       # Read-only live source probe (--json)
pnpm package:win         # Build Windows NSIS + Portable into release/
pnpm verify:r11:portable # Isolated portable run check (reads release/ by default)
```

> Live Electron verification scripts must run **sequentially** to avoid window focus contention. Local test reports/screenshots live under ignored `artifacts/`; final release builds go to `release/`.

## Current Status (v0.1.0)

- App version stays **`0.1.0`**; SQLite **schema v13**; workspace backup **v4** (reads v1–v3, excludes credentials, cookies, offline article bodies and images, keeps a rollback copy before restore).
- Stage R12 fixes Windows taskbar blank-icon root cause via three-state AUMID isolation, self-heals stale `%TEMP%` Start Menu shortcuts, disables startup-at-login for portable builds, closes R11 sync-count/interview-cancel/capture-retry/prefetch gaps, and cleans up legacy repo bloat. Final verification results and `release/` SHA-256 checksums are recorded in [plans/CURRENT.md](plans/CURRENT.md) and [CHANGELOG.md](CHANGELOG.md).
- Local Windows builds are unsigned, have no remote release channel bound yet, and are not published. R13 will fill in the GitHub repository URL, updater feed and security contact. See [AGENTS.md](AGENTS.md) for guardrails and the frozen `src/mobile/` boundary.

## Documentation Index

- [AGENTS.md](AGENTS.md) — Cold-start rules, hard red lines and anti-drift lessons
- [plans/SPEC.md](plans/SPEC.md) — Frozen specification, acceptance bar and negative examples
- [plans/CURRENT.md](plans/CURRENT.md) — Current stage status, measured evidence and R13 handoff
- [plans/archive/HISTORY_R0_R11.md](plans/archive/HISTORY_R0_R11.md) — Consolidated R0–R11 milestones and source lock table
- [docs/DESIGN.md](docs/DESIGN.md) — Master design document (Chinese)
- [docs/product-spec.md](docs/product-spec.md) — `4+1` interaction and product boundaries (Chinese)
- [docs/ui-design-system.md](docs/ui-design-system.md) — Bright editorial design system & liquid-glass guardrails (Chinese)
- [docs/system-architecture.md](docs/system-architecture.md) — Electron single stack, SQLite v13 contracts & optional BYOK routing (Chinese)
- [docs/upstream-ecosystem.md](docs/upstream-ecosystem.md) — Upstream open-source inventory & MIT license firewall (Chinese)
- [docs/roadmap.md](docs/roadmap.md) — R0–R13 roadmap (Chinese)
- [docs/realtime-news-reset-plan.md](docs/realtime-news-reset-plan.md) — Historical R1–R5 implementation blueprint (Chinese)
- [CHANGELOG.md](CHANGELOG.md) · [SECURITY.md](SECURITY.md)

## License

[MIT](LICENSE)
