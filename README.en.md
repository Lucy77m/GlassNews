# GlassNews

> **A calm, bright, editorial-grade desktop workspace that turns fragmented CN + EN internet chatter into a coherent daily pulse — with fast Red-Blue AI debate, interactive swarm simulation, and a self-verifying prediction ledger.**

中文说明：[README.md](README.md)

## Why GlassNews

Most open-source "intelligence dashboards" look like dark, neon-drenched cyberpunk war rooms or overwhelming walls of raw hotlists. **GlassNews** takes the opposite path — an MIT-licensed, **100% Local-First + BYOK** desktop application designed to feel as serene as a modern digital magazine:

- **Bright Editorial UI + Physical Liquid Glass**: Inspired by clean desktop readers (`RSSNext/Folo` pacing) and Apple-style editorial clarity. Physical WebGL2 refraction ([bilalgursen/liquid-glass](https://github.com/bilalgursen/liquid-glass)) is reserved strictly for floating navigation tabs, primary action buttons, and confirmation sliders — keeping reading surfaces crisp and glare-free.
- **Cross-Platform & CN/EN Stance Contrast**: Instead of dumping 10 disconnected feeds, GlassNews clusters the same breaking story across Chinese platforms (Weibo, Zhihu, Bilibili, finance wires) and English platforms (X, Reddit, Hacker News) so you can see the **stance and temperature gap** side by side.
- **Dual-Mode Simulation Engine**:
  - **Fast Mode — Red-Blue Debate (~15s)**: 4–6 specialized AI observers argue from anchored source facts before producing consensus, divergence points, and 72-hour watch signals.
  - **Deep Mode — Swarm Sandbox**: Unlocked deliberately via a `GlassSlideToConfirm` gesture; inject custom *What-If* shocks, watch cohort sentiment shift across time steps, and interview any simulated persona directly.
- **Accountability via Prediction Ledger**: Every simulation records falsifiable *Time Capsule* claims. When due, GlassNews fetches fresh real-world outcomes to score accuracy and surface blind spots.

## Core Views & v1 Highlights

| Module | Purpose | Signature Experience |
| :--- | :--- | :--- |
| **1. Pulse** | Bilingual topic clustering home | Magazine-style topic cards, **CN vs EN stance spectrum bar**, subtle 24h momentum sparkline, `GlassActionButton` trigger |
| **2. Debate** | Fast adversarial analysis (~15s) | Source-anchored fact timeline + multi-observer cards + 3-column Verdict (Consensus / Divergence / 72h Watch Signals) |
| **3. Swarm** | Deep multi-agent sandbox | `GlassSlideToConfirm` launch + What-If variable chips + light cohort cluster canvas + direct persona interview drawer |
| **4. Ledger** | Post-hoc fact verification | Auto-captured falsifiable predictions, scheduled/manual outcome checks, hit-rate & blind-spot retrospective |
| **v1 Desktop Extras** | Daily power-user workflow | **Global Hotkey Mini Glass Capture** (paste any URL/text to analyze); **One-click Magazine PNG Poster & Obsidian Markdown Export** |

## What GlassNews Does / Does Not Do

**Does:**
- Runs 100% locally with SQLite persistence and BYOK (any OpenAI-compatible API key + local Ollama), supporting separate model routing for Fast Debate vs Deep Swarm.
- Enforces a strict **MIT License Firewall**: integrates/remixes only permissive (MIT / Apache-2.0) projects while strictly isolating GPL/AGPL codebases and banned/discontinued scrapers.
- Grounds analytical claims in cited `SourceItem` anchors and clearly labels synthetic simulation outputs.

**Does Not:**
- Does NOT adopt dark neon war-room aesthetics or spend v1 bandwidth on a dark theme.
- Does NOT require cloud accounts, sign-in, telemetry, or third-party key hosting.
- Does NOT plaster heavy WebGL refraction across scrollable reading lists (preventing GPU frame drops and CORS canvas tainting).

## Architecture Overview

```mermaid
flowchart TD
    subgraph Desktop["GlassNews Desktop Client (Bright Editorial UI + Liquid Glass Chrome)"]
        V1["Pulse - CN/EN Clustering and Stance Contrast"]
        V2["Debate - Fast 15s Source-Anchored Round Table"]
        V3["Swarm - Deep Sandbox with What-If and Persona Interview"]
        V4["Ledger - Time-Capsule Claims and Auto Verification"]
        QC["Global Hotkey Mini Glass Capture Window"]
        EX["Magazine Poster PNG and Obsidian Markdown Export"]
    end

    subgraph Contract["Language-Agnostic API and IPC Contract Layer (Mocked in Milestone 1)"]
        API["Unified JSON Schema Contracts + Local CORS Image Proxy"]
    end

    subgraph Engine["Local Backend Engine (Language TBD: Python / Node / Go)"]
        COL["Compliant Collectors (newsnow MIT patterns + optional external RSSHub)"]
        CLU["Cross-Lingual Clustering and Temperature Contrast"]
        DUAL["Dual-Mode Orchestrator (BYOK + Ollama)"]
        MEM["Local SQLite + Lightweight Temporal Entity History"]
    end

    Desktop --> Contract
    Contract --> Engine
```

## Documentation Index

GlassNews is currently in **Phase 0 (Docs-First Blueprint & Contract Design)**:

- [AGENTS.md](AGENTS.md) — Agent collaboration rules, cold-start order & compliance guardrails
- [plans/SPEC.md](plans/SPEC.md) — Frozen specification, Milestone 1 golden vertical slice, negative examples & acceptance bar
- [plans/CURRENT.md](plans/CURRENT.md) — Current stage status, verified toolchain findings & next handoff
- **[docs/DESIGN.md](docs/DESIGN.md)** — **All-in-one Master Design Document (in Chinese: overview, reference repos, UX, architecture & roadmap)**
- [docs/product-spec.md](docs/product-spec.md) — Detailed UX spec for all 4 views, v1 desktop highlights & v1.5+ backlog
- [docs/ui-design-system.md](docs/ui-design-system.md) — Bright editorial design tokens & `bilalgursen/liquid-glass` usage/perf/CORS rules
- [docs/system-architecture.md](docs/system-architecture.md) — Local-First + BYOK architecture, JSON data contracts & stack decision matrix
- [docs/upstream-ecosystem.md](docs/upstream-ecosystem.md) — Upstream open-source inventory & MIT/Apache vs GPL/AGPL license firewall
- [docs/roadmap.md](docs/roadmap.md) — Phased execution roadmap from Phase 0 to Milestone 5

## Status & Next Step

- **Phase 0 (Complete)**: Project skeleton, governance, bilingual READMEs, frozen `SPEC`, and full design/contract docs established.
- **Milestone 1 (Next — Golden Vertical Slice)**: Choose the desktop shell and build the **full 4-view light-mode interactive UI prototype** driven by contracted Mock fixtures and real `bilalgursen/liquid-glass` WebGL2 controls before wiring live collectors and LLM backends.

## License

[MIT](LICENSE)
