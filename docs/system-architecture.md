# 系统架构、BYOK 路由与数据契约（System Architecture）

> 本文档定义 GlassNews 的 100% Local-First + BYOK 架构、前后端解耦 JSON 数据契约，以及桌面壳与后端语言的客观选型对比矩阵（供 Milestone 1/2 开工前拍板）。

## 1. 整体分层架构

```mermaid
flowchart TD
    subgraph UI["Layer 1: 亮色桌面界面层 (React 19 + TypeScript + Tailwind v4)"]
        P["热点脉搏 Pulse"]
        D["红蓝圆桌 Debate"]
        S["群体沙盒 Swarm"]
        L["复盘账本 Ledger"]
        M["快捷玻璃浮窗 + 海报/MD导出"]
    end

    subgraph Bridge["Layer 2: 本地 IPC / HTTP 契约层 (Milestone 1 由 Mock 驱动)"]
        REST["本地 REST / SSE 流式接口"]
        IMG["本地图片代理 (/api/proxy/image) - 消除 WebGL2 CORS 污染"]
        KEY["OS 安全凭据/本地加密配置 (BYOK Keys)"]
    end

    subgraph Core["Layer 3: 本地智能体与雷达引擎 (语言待定)"]
        FEED["合规信源采集 (newsnow MIT 范式 + 可选外部 RSSHub)"]
        CLUSTER["跨语种同题聚类与 CN/EN 温差评分"]
        ROUTER["BYOK 模型路由器 (OpenAI 兼容 + Ollama) & Token 熔断器"]
        FAST["极速红蓝圆桌编排器 (TradingAgents 辩论范式)"]
        DEEP["深度群体沙盒引擎 (camel-ai/oasis 演化范式)"]
        VER["复盘账本定时/手动验真器"]
    end

    subgraph Store["Layer 4: 本地持久化层"]
        SQLITE["SQLite (WAL 模式): 事件簇 / 原帖 / 推演会话 / 胶囊账本"]
        TIMELINE["轻量时序实体演进表 (借鉴 Graphiti 概念)"]
    end

    UI --> Bridge
    Bridge --> Core
    Core --> Store
```

---

## 2. 100% Local-First + BYOK 多模型路由设计

* **零云端依赖**：无注册、无中心服务器、无遥测上报。所有采集缓存、圆桌记录、沙盒对话与复盘账本均存储在用户本地应用数据目录的 SQLite 数据库中。
* **多 Provider 兼容**：
  * 支持任意 OpenAI-compatible 端点（OpenAI、DeepSeek、Anthropic 兼容网关、OpenRouter、硅基流动等）的 `baseUrl` + `apiKey`；
  * 原生支持本地 **Ollama**（`http://127.0.0.1:11434`）或本地 OpenAI 兼容推理服务（vLLM / LM Studio），满足全离线免费跑群体沙盒的需求。
* **四槽位独立模型路由（核心省钱机制）**：

| 模型槽位 | 用途 | 推荐模型档次 | 预算/熔断策略 |
| :--- | :--- | :--- | :--- |
| `clusterModel` | 跨语种同题聚类、情绪温度打分、摘要提炼 | 极速廉价模型或本地 Ollama 小模型 | 批量并发处理，低温度系数 (`0.1–0.2`) |
| `fastDebateModel` | 红蓝圆桌 4~6 位观察员交锋与三栏结论 | 中高智商推理模型 | 单次硬上限轮数（默认 2 轮交锋 + 1 次裁判） |
| `swarmAgentModel` | 群体沙盒中几十个虚拟公民/KOL 发言 | **高性价比快模型或本地 Ollama 模型** | 必须经过预估器 + `GlassSlideToConfirm` 确认 + 硬 Token 熔断 |
| `reportModel` | 沙盒宏观走势总结、验真比对与复盘笔记 | 中高智商模型 | 结构化 JSON 输出校验，带原文出处锚点检查 |

---

## 3. 语言无关核心数据契约（Milestone 1 & 2 统一接口）

> **设计目的**：Milestone 1 的全 4 视图 UI 原型直接面向下列契约编写 TypeScript 类型与 Mock Fixture；待 Milestone 2 选定后端语言并上线真实服务后，只需保持接口 JSON 结构一致即可零重构切换。

```ts
export type RegionTag = 'cn' | 'en' | 'global';
export type SentimentPolarity = 'positive' | 'neutral' | 'mixed' | 'negative';

export interface SourceItem {
  id: string;                 // 例如 "S1"
  platform: 'weibo' | 'zhihu' | 'bilibili' | 'cls' | 'x' | 'reddit' | 'hn' | 'rss' | 'manual';
  region: RegionTag;
  title: string;
  excerpt: string;            // 客观摘录，控制长度
  url: string;
  authorHandle?: string;
  avatarProxyUrl?: string;    // 必须经 /api/proxy/image 转换后的本地地址
  publishedAt: string;        // ISO-8601
  engagementScore: number;    // 0-100 归一化平台热度
  sentiment: SentimentPolarity;
}

export interface PlatformStance {
  platform: SourceItem['platform'];
  region: RegionTag;
  sentimentScore: number;     // -1.0 (极负面) 到 +1.0 (极正面)
  heatShare: number;          // 0-100 占比
  stanceSummary: string;      // 一句话概括该平台主流态度
  representativeQuotes: Array<{
    text: string;
    sourceId: string;
    url: string;
  }>;
}

export interface TopicCluster {
  id: string;
  headline: string;
  neutralSummary: string;     // 不带情绪偏向的客观事实摘要
  tags: string[];
  heatIndex: number;          // 0-100
  temperatureGapScore: number;// 0-100 中外/跨平台温差裂痕指数
  temperatureGapLabel: string;// 例如 "CN 激烈争议 vs EN 冷静观望"
  sparkline24h: number[];     // 24 个时间点归一化热度值
  cnStances: PlatformStance[];
  enStances: PlatformStance[];
  sources: SourceItem[];
  hasDebate: boolean;
  hasSwarm: boolean;
  updatedAt: string;
}

export interface DebateMessage {
  id: string;
  observerRole: 'insider' | 'public' | 'skeptic' | 'historian' | 'viral_analyst';
  observerName: string;
  stanceTag: string;
  content: string;
  citedSourceIds: string[];   // 强制引用 SourceItem.id
  round: 1 | 2;
}

export interface DebateVerdict {
  consensus: string[];
  coreDivergences: string[];
  branches72h: Array<{
    title: string;
    probabilityRange: string; // 例如 "45%–55%"
    triggerSignal: string;    // 具体可观测现实信号
    outcomeSummary: string;
  }>;
}

export interface DebateSession {
  id: string;
  clusterId: string;
  modelUsed: string;
  durationMs: number;
  createdAt: string;
  messages: DebateMessage[];
  verdict: DebateVerdict;
  suggestedCapsules: Array<{
    claim: string;
    dueAt: string;
    checkCriteria: string;
  }>;
}

export interface WhatIfVariable {
  id: string;
  label: string;
  isPreset: boolean;
  active: boolean;
}

export interface SwarmCohortSnapshot {
  stepHour: number;           // 0, 6, 12, 24, 48, 72
  cohorts: Array<{
    id: string;
    name: string;             // 例如 "技术考据党" / "吃瓜路人" / "行业从业者"
    sharePercent: number;
    avgSentiment: number;     // -1.0 ~ +1.0
    dominantNarrative: string;
    x: number;                // 归一化亮色画布坐标 0..100
    y: number;
  }>;
  syntheticPosts: Array<{
    id: string;
    personaId: string;
    personaName: string;
    cohortName: string;
    content: string;
    isSynthetic: true;        // 协议字段：前端强制显示「合成推演」角标
  }>;
}

export interface SwarmSimulation {
  id: string;
  clusterId: string;
  agentCount: number;
  maxHour: number;
  estimatedTokens: number;
  actualTokens: number;
  status: 'ready' | 'running' | 'completed' | 'aborted';
  variables: WhatIfVariable[];
  timeline: SwarmCohortSnapshot[];
  executiveBrief: string;
}

export interface PredictionCapsule {
  id: string;
  clusterId: string;
  clusterHeadline: string;
  originMode: 'debate' | 'swarm';
  claim: string;
  checkCriteria: string;
  confidenceLabel: string;
  createdAt: string;
  dueAt: string;
  status: 'pending' | 'verified_true' | 'verified_partial' | 'verified_reversed';
  verificationNote?: string;
  evidenceUrls?: string[];
  missedVariables?: string[];
}
```

### 核心本地 API / IPC 端点清单

* `GET /api/clusters?lang=all|cn|en&sort=heat|gap` — 获取热点脉搏聚类卡片
* `GET /api/clusters/:id` — 获取事件详情与跨平台/中外温差矩阵
* `POST /api/capture` — 快捷玻璃浮窗提交 URL 或纯文本，创建临时 `TopicCluster`
* `POST /api/debates` — 发起极速红蓝圆桌推演（支持 SSE 流式返回观察员发言）
* `POST /api/swarms` — 解锁并发起深度群体沙盒（带 `WhatIfVariable[]` 与 `tokenBudget`）
* `POST /api/swarms/:id/abort` — 中途熔断中止沙盒并保留已完成时间步
* `POST /api/swarms/:id/interview` — 采访沙盒内任意 `personaId`
* `GET /api/ledger` & `POST /api/ledger/:id/verify` — 查询时间胶囊与触发到期验真
* `POST /api/export/markdown` — 生成 Obsidian 兼容 Markdown 笔记
* `GET /api/proxy/image?url=...` — 本地图片缓存与 CORS 安全转发代理

---

## 4. 技术栈选型矩阵（待 M1 / M2 开工前拍板）

前端 UI 组件层已随 `bilalgursen/liquid-glass` 自然锚定 **React 19 + TypeScript + Tailwind CSS v4 + Vite**；而**桌面容器**与**本地后端引擎**在 Phase 0 保持开放，下表给出结合本机实测环境（已装 `node`、`pnpm`、`python`、`uv`，未装 `rustc`/`cargo`）的客观权衡：

### 4.1 桌面应用壳对比（Milestone 1 入口决策）

| 评估维度 | 方案 A：Electron（M1 零阻力首选） | 方案 B：Tauri 2（Rust + 系统 WebView） |
| :--- | :--- | :--- |
| **WebGL2 (`liquid-glass`) 一致性** | **极稳**：内置同一版 Chromium，Win/macOS/Linux 折射效果完全一致 | 依赖各系统原生 WebView（Windows WebView2 / macOS WKWebView），需逐端验证折射边界与帧率 |
| **本机环境就绪度** | **开箱即用**：本机已有 `node` + `pnpm`，零编译链等待 | 本机当前缺少 `rustc` 与 `cargo`，需先装 Rust 与 MSVC Build Tools |
| **桌面亮点能力** | 全局快捷键、`BrowserWindow` 透明迷你浮窗、离屏高 DPI 导出长图生态极成熟 | 原生轻量、安装包小（几 MB vs ~100MB），但透明多浮窗与离屏长图需额外桥接 |
| **后续可切换性** | 若 UI 与本地后端经 REST/SSE 通信，未来仍可迁至 Tauri 壳 | 同右 |

### 4.2 本地后端引擎对比（Milestone 2 入口决策）

| 评估维度 | 方案 A：Python（FastAPI + `uv` Sidecar） | 方案 B：TypeScript / Node 本地服务 |
| :--- | :--- | :--- |
| **上游复用契合度** | **极高**：无缝接入/魔改 `camel-ai/oasis`、`TradingAgents` 与聚类 NLP 工具 | **极高复用采集层**：可直接借鉴 `ourongxing/newsnow` (MIT) 的多平台适配器写法 |
| **本机环境就绪度** | 本机已装 `python` 与 `uv` | 本机已装 `node` 与 `pnpm`，单语言极简打包 |
| **最佳折中建议** | 若采用 **Electron 主进程（承载快捷键、浮窗、Node 采集器或转发）+ Python `uv` Sidecar（跑聚类与 OASIS 群体沙盒）**，可兼得两边优势；也可全部收敛到单语言，待 M1 验收后按开发体感拍板 | — |
