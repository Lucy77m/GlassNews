# GlassNews

> **A Zero-AI First, local-first bright broadsheet desktop reader for free real-time trending news — featuring 65/35 editorial clustering, a clean built-in local article reader, and optional BYOK AI debate only when you want deeper analysis.**

中文说明：[README.md](README.md)

## Why GlassNews (Zero-AI First)

Most trending-news aggregators dump dozens of noisy columns onto a screen, while AI news tools lock basic aggregation behind mandatory API keys. **GlassNews** restores the right hierarchy — an MIT-licensed, **100% Local-First + Zero-AI First** desktop reader:

- **Free Real-Time Hotlists & News Out of the Box**: Zero sign-up, zero API keys, and zero manual RSS setup required. Launches straight into live trending feeds cached in local SQLite, with zero-AI topic clustering, 8 categories (including dedicated AI & Sports), cross-view read state with `J/K/O/S` keyboard navigation, instant `Ctrl+K` local search, and keyword mute/boost rules.
- **Broadsheet Editorial UI + Restrained Liquid Glass**: Built on a collapsible `220/56px` sidebar, `44px` frameless titlebar, a unified `65% / 35%` vertical hairline grid, and 4 bright mineral paper themes. WebGL2 refraction ([bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass)) is strictly capped (`≤ 8` active hosts per viewport) on focal chrome so reading surfaces remain crisp and matte.
- **Built-in Clean Local Reader + One-Click Original Link**: Read distraction-free articles extracted locally via `@mozilla/readability` + `linkedom` (stored offline in SQLite as safe structured blocks with proxied images), or jump straight to the original page in your browser.
- **Dual Network Modes (`CN-Direct` First → `Global` Toggle)**: Locks in 100% reliable China-direct public sources first, then adds an explicit **Global** mode toggle (Hacker News, Reddit, GitHub Trending, Product Hunt, and official RSS) that automatically lights up **CN vs EN Perspective Contrast**.
- **Optional On-Demand AI Desk**: Never nags for API keys while browsing news. When a story deserves deeper scrutiny, send its real anchored sources into the **AI Desk** for multi-perspective debate and calibration-tracked predictions using your own OpenAI-compatible key or local Ollama.

## Core Views (Scheme B `4+1`)

| Module | Core Responsibility | Signature Experience (the first four work without AI) |
| :--- | :--- | :--- |
| **1. Live Pulse** *(Default)* | 65% editorial front page + 35% live wire | Zero-AI multi-source topic clustering, adaptive perspective contrast (CN vs EN unlocked in Global mode), real refresh, keyword mute/boost |
| **2. Platforms & Channels** | Newsstand, 35% single-source list and 65% local reader | Pin channels, open articles from headline previews, and refresh individual sources and RSS feeds |
| **3. GitHub Explorer** | Rankings, repository search and reading | Bilingual READMEs, Releases, local Star snapshots and release alerts |
| **4. Watchlist & Saved** | Ongoing topic tracking and read later | Topic tracking lifecycle, snapshot change logs, and saved offline articles |
| **5. AI Desk** *(Optional)* | AI Debate and Prediction Ledger | Five-perspective `[S#]`-cited debate and a 45° calibration chart |
| **Desktop Extras** | Power-user capture & export | Global `Ctrl/Cmd + Shift + G` glass quick-capture window, 2×/3× DPI broadsheet PNG poster & Markdown export |

## What GlassNews Does / Does Not Do

**Does:**
- Runs as a single **Electron main-process TypeScript stack (`node:sqlite` + Electron `net.fetch`)** with zero Python runtime dependency and automatic system proxy support.
- Enforces an **MIT License Firewall**: integrates only permissive MIT / Apache-2.0 / ISC dependencies and compliant public endpoints — never bundling GPL/AGPL code or login-wall-bypass scrapers.
- Keeps real news strictly separated from optional AI commentary, grounding AI claims in real `SourceItem` IDs and URLs.

**Does Not:**
- Does NOT require API keys or Ollama to fetch, cluster, categorize, search, or read news; does NOT silently fall back to hardcoded fake news in production.
- Does NOT use dark neon war-room aesthetics or spend v1 bandwidth on a dark theme.
- Does NOT ship cloud accounts, telemetry, or invasive anti-bot scrapers for login-walled sites (Weibo uses public hotlists only; X/Twitter is supported only via user-supplied external RSSHub or Quick Capture).

## Architecture Overview

```mermaid
flowchart TD
    subgraph Desktop["GlassNews Desktop Client (Electron + Bright Broadsheet + Scheme B 4+1)"]
        V1["1. Live Pulse - 65% Editorial Lead + 35% Real-Time Wire"]
        V2["2. Platforms & Channels - 35% Ranked Feeds + 65% Local Article Reader"]
        V3["3. GitHub Explorer - Rankings, Repository Reading and Local Tracking"]
        V4["4. Watchlist & Saved - Change Tracking + Read Later"]
        V5["5. AI Desk (Optional) - Multi-Perspective Debate + Calibration Ledger"]
    end

    subgraph Engine["Electron Main-Process Single Stack (TS + node:sqlite + Electron net.fetch)"]
        NET["Dual Network Mode Router (CN-Direct <-> Global)"]
        ADP["MIT newsnow-style Free Source Adapters (Per-Source Isolation)"]
        CLU["Zero-AI Clustering + 8 Categories + Keyword Mute/Boost"]
        RDR["Local Article Reader (@mozilla/readability + linkedom + Image Proxy)"]
        DB["Local SQLite (WAL) Persistence & Search"]
        BYOK["Optional BYOK / Ollama Router (safeStorage Encrypted)"]
    end

    Desktop --> Engine
    NET --> ADP --> CLU --> DB
    ADP --> RDR --> DB
    V5 -.-> BYOK -.-> DB
```

## Quick Start

```bash
pnpm install
pnpm dev            # Launch Electron desktop window
pnpm typecheck      # TypeScript check
pnpm build          # Build main / preload / renderer bundles
pnpm test           # Run Vitest unit tests
pnpm verify:desktop # R6 desktop acceptance regression
pnpm verify:r7      # R7 desktop/updater/read-state/single-instance verification
pnpm verify:r9      # Sources, reading and optical checks
pnpm verify:r10     # Loopback simulation tests
pnpm verify:r11     # Data, performance and isolated Playwright checks after build
pnpm package:win    # Build Windows NSIS installer and Portable executable
```

## Current Status & Documentation Index

Stage R11 targets local Windows validation of 0.1.0. Free news and reading require no model credentials. SQLite v13 protects manual snapshots and offline reading. Backup v4 accepts v1–v3, replaces the workspace, merges linked evidence with the local news cache and records a rollback snapshot. Credentials, offline bodies and images are excluded. Keep exported notes private.

These local builds are unsigned. No production update channel or publication is configured. See [current status](plans/CURRENT.md) and [acceptance](docs/design/r11-quality/acceptance.md).

- [AGENTS.md](AGENTS.md) — Cold-start order, Zero-AI First guardrails & 2026-12-14 anti-drift lessons
- [plans/SPEC.md](plans/SPEC.md) — Frozen specification, R1+R2 core acceptance bar & negative examples
- [plans/CURRENT.md](plans/CURRENT.md) — Current stage status, locked decisions & next handoff
- **[docs/realtime-news-reset-plan.md](docs/realtime-news-reset-plan.md) — Active Implementation Blueprint (Stages R1–R4, in Chinese)**
- **[docs/DESIGN.md](docs/DESIGN.md) — Master Design Document (in Chinese)**
- [docs/product-spec.md](docs/product-spec.md) — Scheme B `4+1` UX spec, built-in local reader & dual network modes
- [docs/ui-design-system.md](docs/ui-design-system.md) — Bright editorial design tokens & `bilalgursen/liquid-glass` guardrails
- [docs/system-architecture.md](docs/system-architecture.md) — Electron TS single-stack architecture, SQLite contracts & optional BYOK
- [docs/upstream-ecosystem.md](docs/upstream-ecosystem.md) — Upstream open-source inventory & MIT license firewall
- [docs/roadmap.md](docs/roadmap.md) — Historical baseline & R0–R5 reset roadmap

## License

[MIT](LICENSE)
