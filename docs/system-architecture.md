# 系统架构、Electron 单栈与数据契约（System Architecture）

> 更新日期：2026-12-14（R5 方向扩展同步版本）  
> 本文档定义 GlassNews 的 **Zero-AI First + 100% Local-First** 技术架构、正式锁定的 Electron 主进程单栈、双网络模式采集与正文阅读契约，以及按需可选的 BYOK 路由边界。

---

## 1. 整体分层架构（Electron 主进程单栈）

```mermaid
flowchart TD
    subgraph UI["Layer 1: 亮色编辑大报前端 (React 19 + TypeScript + Tailwind v4)"]
        direction LR
        V1["1. 实时热点\n头版专题 + 自适应对照"]
        V2["2. 平台与频道\n分平台榜单 + 本地正文阅读"]
        V3["3. 关注与收藏\n追踪变化 + 稍后读"]
        V4["4. AI 研判台 (可选)\n多方研判 / 复盘 / 推演(冻结)"]
        M["快捷导入窗 + Ctrl+K检索 + PNG/MD导出"]
    end

    subgraph Bridge["Layer 2: 沙盒 Preload & IPC 契约层"]
        IPC["contextBridge 安全 IPC 通道"]
        IMG["本地图片代理 (image-proxy.ts) - 消除 WebGL2 CORS 污染"]
        KEY["OS safeStorage 凭据加密 (可选 AI Key)"]
    end

    subgraph Core["Layer 3: Electron 主进程单栈引擎 (TypeScript + node:sqlite + Electron net.fetch)"]
        NET["双网络模式路由 (cn-direct 国内直连 ↔ global 全球全源)"]
        ADP["MIT newsnow 风格免费热榜/RSS 适配器 (单源隔离 + 健康状态)"]
        CLU["零 AI 同题聚类 + 7 档分类(含 AI 圈跨板块) + 关键词屏蔽/置顶"]
        RDR["三层阅读引擎 (Readability/JSON-LD + 富媒体关联 + WebContentsView 原貌网页)"]
        OPT["免费多路直译 (默认零 Key) + 按需可选 AI 增强层 (BYOK / Ollama: 研判 + 精译)"]
    end

    subgraph Store["Layer 4: 本地持久化层 (SQLite WAL)"]
        SQL["userData/glassnews.db (schema v4):\nsources / topics / topic_snapshots / topic_changes /\narticle_cache / source_adapters_state / debate_runs"]
        SET["userData/settings.json + credentials.enc + workspace.json"]
    end

    UI --> Bridge
    Bridge --> Core
    Core --> Store
```

---

## 2. 技术栈拍板结论（正式锁定单栈）

前端 UI 层由 `bilalgursen/liquid-glass` 锚定 **React 19 + TypeScript + Tailwind CSS v4 + Vite**；桌面应用壳已锁定 **Electron**（启用 `titleBarStyle: 'hidden'` + 独立高对比 `WindowControls`）。自 **2026-12-14** 起，**本地后端引擎正式锁定为 Electron 主进程单栈（TypeScript + Node 内置 `node:sqlite` + Electron `net.fetch`）**：

| 评估维度 | 已锁定方案：Electron 主进程单栈（TS + `node:sqlite` + `net.fetch`） | 历史备选对照（已放弃） |
| :--- | :--- | :--- |
| **部署与零门槛体验** | **零额外运行时**：用户无需安装 Python / `uv` 或编译 C++ 原生 SQLite 绑定，安装包开箱即用 | Python Sidecar 需捆绑/拉取额外环境，增大包体与故障面 |
| **采集适配器复用度** | **极高**：与 MIT `newsnow`（TypeScript）热榜适配器范式完全同语言，代码直接共享类型契约 | 跨语言需双份维护 JSON Schema |
| **国内与全球双网兼容** | **原生走系统代理**：`Electron net.fetch`（基于 Chromium 网络栈）天然遵循系统代理设置，且支持可选自定义代理配置 | Node 原生 `fetch` 在 Windows 默认忽略系统代理 |
| **本地正文清洗** | **纯 JS 宽松协议库**：`@mozilla/readability`（Apache-2.0）+ `linkedom`（ISC）轻量无原生依赖，直接在主进程完成隔离清洗 | — |

---

## 3. Zero-AI First 引擎与按需可选 BYOK 边界

### 3.1 零 AI 核心数据流水线（R1/R2 必须 100% 不依赖任何大模型）

1. **双网络模式路由（`NetworkMode`）**：
   * `cn-direct`（默认）：仅调度国内直连已验证稳定源，零等待超时海外端点；
   * `global`：在国内源基础上叠加海外免费公开源（HN、Reddit、GitHub Trending、Product Hunt、海外官方 RSS；X 保持外部 RSSHub / 手动导入），利用 `Electron net.fetch` 兼容本机代理。
2. **单源隔离与健康熔断**：
   * 所有启用源通过 `Promise.allSettled` 并发拉取；单个适配器超时（默认 12s）或报错只更新 `source_adapters_state` 表的 `last_error` 与 `consecutive_failures`，保留上一次 SQLite 成功缓存继续展示，绝不拖垮主列表。
3. **零 AI 聚类、7 档分类与降噪**：
   * 使用中文 bigram + 英文/数字词元 + 实体词加权 + 时间窗完成本地同题合并；多平台共振热点自动升格为头版专题，单平台高排名热榜条目保留独立出列；
   * 自动归类至 7 档分类（`all / ai / hot / tech / finance / society / culture`），同时对任意渠道执行宽口径 AI 跨板块识别（`isAiRelated` + `aiTags[]`）以双轮汇入「AI 圈」；
   * 同步执行用户屏蔽词过滤与关心词置顶。
4. **三层应用内阅读引擎（纯净增强 + 富媒体关联 + `WebContentsView`）**：
   * L1 主进程快路径直出或通过 `linkedom` + `@mozilla/readability` + JSON-LD / `__NEXT_DATA__` 兜底提取为白名单结构化块 `ArticleBlock[]`（**严禁注入渲染进程 `dangerouslySetInnerHTML`**），图片经 `image-proxy.ts` 代理转发；
   * L2 富媒体卡片（视频封面/简介/互动指标）+ 热搜词条同事件站内全文关联报道；
   * L3 受控单实例 `WebContentsView` 原貌网页模式（`sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`, 分区 `persist:reader-web`），仅作交互浏览并严禁后台采集读取分区 Cookie，浮层开启自动隐藏避让，离开立即静音卸载。
5. **免费直译 + AI 精译双轨翻译（`electron/translation-service.ts`）**：
   * 无 Key 用户默认使用 `free-direct` 多路自动降级免 Key 在线通道（复用 2000 条本地磁盘缓存，并抽象插件口预留未来离线 WASM/ONNX 模型）；支持在阅读界面与专题栏按需一键「改用 AI 精译重译」。

### 3.2 按需可选 BYOK / Ollama 路由（仅增强层，永不阻塞主流程）

* **零配置可用**：未填写任何密钥、未安装 Ollama 时，「实时热点 / 平台与频道 / 关注与收藏」全部功能 100% 正常工作；
* **可选增强槽位**：用户仅在主动使用「AI 研判台」或手动点击译文时才触发模型调用：

| 模型槽位 | 用途 | 触发时机 | 预算/安全策略 |
| :--- | :--- | :--- | :--- |
| `fastDebateModel` | 多方研判 5 视角交锋与三栏结论 | 仅用户在「AI 研判台」点击运行研判时 | 硬上限轮数（2–3 轮）+ 强制 `citedSourceIds` 校验 |
| `translateModel` | 外文标题/摘要/正文按需翻译 | 仅用户点击翻译或开启自动翻译时（亦可选 DeepL） | 支持 `AbortSignal` 取消与本地 `translations.json` 缓存 |
| `reportModel` | 研判小结与复盘辅助整理 | 按需触发 | JSON 结构校验与来源约束 |
| `clusterModel` / `swarmAgentModel` | *降级为预留/可选槽位* | 基础聚类改由零 AI 引擎完成；Swarm 推演于 R10 解冻，仅按需调用 | 不再作为软件冷启动或新闻聚合的前提条件 |

---

## 4. 核心数据契约（现有基线 + R1/R2 增量扩展）

### 4.1 已实现核心契约（`src/contracts/glassnews.ts` · `workspace.ts` · `backend.ts`）

* 继续复用 `SourceItem`、`PlatformStance`、`TopicCluster`、`TopicTracking`、`TopicSnapshot`、`TopicChange`、`DebateSession`、`PredictionCapsule`、`BackendSyncResult`、`BackendDebateRun` 等稳定类型；
* 删除生产路径对 `src/data/mock/` 的静默回退逻辑，仅保留 `tests/` 与显式调试使用。

### 4.2 R1/R2 规划新增契约字段（向下兼容扩展）

```ts
export type NetworkMode = 'cn-direct' | 'global';

export type TopicCategory = 'all' | 'hot' | 'tech' | 'finance' | 'society' | 'culture';

export type Platform =
  | 'cls' | 'bilibili' | 'zhihu' | 'weibo'
  | 'baidu' | 'toutiao' | 'thepaper' | 'douyin' | 'wallstreetcn' | 'kr36' | 'ithome' | 'sspai' | 'juejin'
  | 'hn' | 'reddit' | 'github' | 'producthunt' | 'x' | 'rss' | 'manual';

export interface SourceAdapterStatus {
  adapterId: Platform;
  label: string;
  networkTier: NetworkMode;
  enabled: boolean;
  hasFullText: boolean;
  lastSyncedAt?: string;
  lastSuccessAt?: string;
  lastError?: string;
  consecutiveFailures: number;
  itemCount: number;
}

export type ArticleBlock =
  | { type: 'heading'; level: 2 | 3; text: string }
  | { type: 'paragraph'; text: string }
  | { type: 'blockquote'; text: string }
  | { type: 'list'; ordered: boolean; items: string[] }
  | { type: 'code'; text: string }
  | { type: 'image'; proxyUrl: string; alt?: string; originalUrl: string };

export interface ArticleDocument {
  urlHash: string;
  url: string;
  status: 'ok' | 'login_wall' | 'failed';
  title: string;
  byline?: string;
  siteName?: string;
  publishedAt?: string;
  blocks: ArticleBlock[];
  plainText: string;
  fallbackExcerpt?: string;
  fetchedAt: string;
}
```

### 4.3 Electron IPC 增量通道（R1/R2 新增）

* `backend:sync-all` / `backend:sync-adapter` — 按当前 `networkMode` 并发同步所有启用免费公开源，或单独刷新指定平台；
* `backend:adapter-statuses` — 读取各免费平台健康状态、最后同步时间与错误信息；
* `backend:channel-items` — 按平台分页/按热榜排名读取「平台与频道」完整列表；
* `backend:read-article` — 获取并缓存清洗后的安全结构化正文 `ArticleDocument`；
* `backend:search-local` — 执行 `Ctrl+K` 本地 SQLite 标题、摘要与正文全文检索。

### 4.4 R6 增量（频道报摊聚合查询 · GitHub 开源采集模块）

**已落地（Wave 2）**

* `backend:channel-previews`（`BackendChannelPreviewsQuery/Response`）— 报摊总览卡片墙专用**批量**查询：前端只发一次 IPC，主进程用单条 SQLite 聚合一次性返回各启用频道的 `top 5` 条目、`itemCount` 与 `lastUpdatedAt`，杜绝「30 个源 × 各自 IPC」的瀑布请求；排序沿用既有 `COALESCE(source_rank, 9999) ASC, published_at DESC` 口径，译文仍取本地免费直译缓存。
* 单源刷新不做新通道：RSS 媒体与内置平台统一复用 `backend:sync-feeds`（`[feedUrl]`）与 `backend:sync-adapter`。

**GitHub 开源 · Wave 3**

* `electron/backend/github-explorer.ts` + `github-readme.ts` 为**独立按需采集模块**：不参与 `sync-all` 批量刷新，不绑死 `networkMode`，点开时先读本地缓存再尝试拉取。
* 零登录链路锁定：GitHub Trending HTML（日/周/月）· `api.github.com/search/repositories`（`403/429` 降级 `github.com/search` JSON 或陈旧缓存）· `raw.githubusercontent.com` README（兜底仓库页 `<article class="markdown-body">`）· `releases.atom`。禁用 `api.ossinsight.io`（`410 Gone`）与未登录 `repos/{owner}/{repo}/...` 核心接口。
* SQLite v8 幂等迁移新增 `github_list_cache` / `github_readme_cache`（含 `ai_brief_json`）/ `github_releases_cache` / `github_tracked_repos` / `github_repo_snapshots`，完全保留 v7 新闻、收藏、关注、快照与正文缓存；README 以受控 `ArticleBlock[]` 落库，图片经 `backend:proxy-image`。
* 可选 PAT 走既有 `credentials` IPC（`providerId = 'github-pat'`，`safeStorage` 加密），仅用于提升 Search 配额，缺失时全部功能仍可免费使用。
* `backend:github` 区分榜单与搜索缓存、仓库资料、README、Releases 和本地追踪请求。仓库公开页面补齐 Fork、License 等元数据，追踪刷新使用真实 Star 值与 Atom 版本记录。结构化 AI 速览由用户手动触发，使用已配置的报告模型，并随对应 README 缓存保存。

## R11 收口基线（SQLite v13 / 备份 v4 / 身份与证据）

R11 在基线 639bb8d 完成桌面可靠性收口并转入 [R12 发版前收尾](../plans/CURRENT.md)：

- **SQLite v13**：`feed_sources` 保存订阅归属，`current_board` 保存最近成功榜单，`briefing_article_refs` 保存自动缓存引用，`topic_identity_map` 保存快捕映射，`index_pending` 随数据库事务记录变动并在查询前补齐搜索文档，`interview_failed_usage` 记录失败/越界访谈用量。工作台优先读取 SQLite。
- **关联证据备份 v4**（兼容读取 v1–v3）：仅存 ID 无法回溯关联证据；v4 替换工作台同时保留新闻、合并证据并按映射处理冲突，查询失败即停止而不是静默返回空数组。还原前需刷写保存队列、预检、确认并创建回滚副本；历史版本缺失的新闻证据无法凭空补全。
- **主题身份与决策（吸收 docs/adr/r11-identity.md）**：双端各自分配 ID 造成悬空引用；桌面包统一由主进程分配专题身份，旧记录只合并唯一匹配，歧义保留人工处理，复制或迁移时验证引用与重复关系。
- **核心术语基线**：专题身份由主进程分配；关联证据包括来源、引用和历史；手动快照兼容 `manual_save` 与 `manual` 两种旧标识；离线固定由用户主动发起，晨报缓存随最后一份关联晨报到期；成功同步至少有一源成功或确认未变化；合成推演内容必须显式标记为「模拟推演 · 非真实发言」。
- **闭环验证与延后项**：详见 [R0–R11 历史总归档](../plans/archive/HISTORY_R0_R11.md)。大模块拆分、React Doctor 非错误风格告警、容量压测实验、四纸面全键盘焦点矩阵、正式签名与升级卸载矩阵延后至 v0.1.x；`src/mobile/` 持续冻结。
