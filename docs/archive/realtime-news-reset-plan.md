# GlassNews 方向复位与 R5 增强施工蓝图（R1–R5）

> **文档状态**：R1–R5 历史施工蓝图（已收口；v0.1.0 现行基线见 AGENTS / SPEC / CURRENT 与 [R0–R11 总归档](../../plans/archive/HISTORY_R0_R11.md)）
> **关联入口**：[AGENTS.md](../../AGENTS.md) · [plans/SPEC.md](../../plans/SPEC.md) · [plans/CURRENT.md](../../plans/CURRENT.md)
> **配套架构与规格**：[product-spec.md](../product-spec.md) · [system-architecture.md](../system-architecture.md) · [ui-design-system.md](../ui-design-system.md) · [upstream-ecosystem.md](../upstream-ecosystem.md)

---

## 1. 复位目标与 10 项锁定决策（R-D1 ~ R-D10）

GlassNews 的第一性价值是**免费、零门槛、开箱即可刷全网实时热点并像现代数字杂志一样舒服地精读**；AI 多方研判与复盘是建立在这一稳固底座之上的按需可选放大器。

| 编号 | 决策主题 | 已锁定施工硬约束 |
| :--- | :--- | :--- |
| **R-D1** | **Zero-AI First** | 不配置任何 API Key、不安装 Ollama、不手动贴一条 RSS，所有基础新闻获取、聚合、6 档分类、内置本地正文阅读、`Ctrl+K` 搜索与屏蔽/置顶过滤必须 100% 完整可用。 |
| **R-D2** | **亮色编辑大报延续** | 保留 65/35 头版专题精读、4 套矿石纸面、`220/56px` 侧栏、`44px` 融合无边框顶栏、Tailwind v4 `@layer` 隔离与克制 `liquid-glass`（`[data-glass-host] ≤ 8`）。 |
| **R-D3** | **方案 B `3+1` 导航** | 信息主区：**① 实时热点**（默认首页）、**② 平台与频道**、**③ 关注与收藏**；细线分隔下方为可选增强：**④ AI 研判台**（收拢多方研判 / 趋势推演 / 预测复盘）。侧栏底栏显示网络模式与信源健康状态。 |
| **R-D4** | **全网通用分类（R1 6 档 → R5 8 档）** | R1–R4 为 6 档；**R5 拆为 8 档**：**全部 / AI 圈 / 综合热榜 / 科技与数码 / 财经快讯 / 社会与民生 / 文娱与社区 / 体育**，其中「AI 圈」采用全网宽口径跨板块命中（`isAiRelated` + `aiTags[]`）+ AI 垂直专属源双轮驱动，不抢走原分类条目，切入时展开公司/主题快捷筛选条。 |
| **R-D5** | **自适应对照 + 三层阅读 + 免费双轨翻译** | 国内单语展示多源脉络；全球跨语种点亮「中外温差 / 双语对照」。R5 升级为**三层应用内阅读**（纯净增强 + 富媒体卡片与热搜关联报道 + 受控单实例 `WebContentsView` 原貌网页，`persist:reader-web` 隔离）+ 外部浏览器打开原文；默认提供**免 Key 多路免费直译**，可一键切换/升级「AI 精译」。 |
| **R-D6** | **双网络模式切换** | 显式开关切换 **`纯国内直连`**（R1 默认 100% 稳定）与 **`全球全源`**（R3 接入海外免费源；X 仅外部 RSSHub 或快捷导入；微博仅公开热榜与公开导语，绝不做登录墙破解爬虫）。 |
| **R-D7** | **Electron 主进程单栈** | 正式锁定 **TypeScript + `node:sqlite` + Electron `net.fetch`**，零 Python/uv 运行时依赖，自动兼容系统代理。 |
| **R-D8** | **诚实首启与真数据边界** | 首启自动拉取国内默认源（柔和骨架屏 + 离线诚实空态重试）；彻底撤掉生产路径的 4 条写死假新闻静默回退与「模拟拉取更新」按钮。 |
| **R-D9** | **冻结与资源聚焦** | 当阶段冻结 `Swarm` 后端与 `src/mobile/`（`Swarm` 已在 R10 解冻）、暂停 [R0–R11 历史总归档](../../plans/archive/HISTORY_R0_R11.md) Phase 2–4 旧 4 视图精修；仅继承少数桌面 P0 止血项（1.2、1.4、1.6、2.2）。 |
| **R-D10** | **阶段推进铁律** | R0 文档复位完成后，按 **R1 → R2 → R3 → R4** 顺序推进，每阶段必须过定量门禁与实窗验证，严禁再跳步抢跑 AI 或画后端无实现的 UI 空开关。 |

---

## 2. 复位后架构与演进总览

```mermaid
flowchart TD
    subgraph Desktop["桌面亮色大报前端 (React 19 + TS + Tailwind v4 · 65/35 中轴)"]
        V1["1. 实时热点 (默认首页)\n65% 头版精读 + 自适应对照\n35% 实时热点流 + 一键真刷新"]
        V2["2. 平台与频道\n65% 本地零 AI 正文阅读器 + 外链\n35% 分平台完整实时热榜/快讯"]
        V3["3. 关注与收藏\n议题追踪 + 变化日志 + 稍后读"]
        V4["4. AI 研判台 (按需可选)\n多方研判 / 趋势推演 / 预测复盘"]
    end

    subgraph Main["Electron 主进程单栈引擎 (TS + node:sqlite + net.fetch)"]
        NET["双网络模式路由 (国内直连 / 全球全源)"]
        ADP["MIT newsnow 风格适配器矩阵 (单源容错 + 健康灯)"]
        CLU["零 AI 聚类 + 6 档分类 + 关键词屏蔽置顶 + Ctrl+K 检索"]
        RDR["本地正文提取 (@mozilla/readability + linkedom)\n安全结构化块 + image-proxy.ts"]
        SQL["SQLite WAL (schema v4): sources / topics / article_cache / source_adapters_state"]
        BYOK["可选 BYOK / Ollama 路由 (仅在 AI 研判台或翻译点按时触发)"]
    end

    V1 --> Main
    V2 --> Main
    V3 --> Main
    V4 --> BYOK
    NET --> ADP --> CLU --> SQL
    ADP --> RDR --> SQL
    BYOK --> SQL
```

```mermaid
flowchart LR
    R0["R0: 文档与红线复位\n(已完成)"] --> R1["R1: 国内直连实网探针 +\n免费实时热点与正文引擎"]
    R1 --> R2["R2: 方案 B (3+1) 头版精读复位 +\n零 Mock 生产闭环"]
    R2 --> R3["R3: 全球全源模式切换 +\n中外温差自动点亮"]
    R3 --> R4["R4: 继承 P0 止血 +\n可选 AI 研判台实网验收"]
```

---

## 3. Stage R1：国内直连免费实时热点引擎与本地正文阅读器

> **目标**：打造零 AI 即可独立运转的真实新闻数据底座。全部逻辑落在 Electron 主进程 TypeScript 层，带完整单测。

### R1.0 国内直连公开源实网只读探针（开工第一战）

在写任何正式适配器与前端默认配置前，先编写一次性可复跑探针脚本（如 `scripts/probe-cn-sources.ts` 或 Vitest 手动探针），在本机**纯国内直连网络（无全局代理/或显式直连测试）**下逐一实测候选公开源：

| 候选平台 | 预期形态 | 初始推荐定位 | 探针必测指标与合规边界 |
| :--- | :--- | :--- | :--- |
| **财联社电报** (`cls`) | 公开快讯 JSON | 第一梯队（默认） | 响应耗时、电报正文完整度、时间戳精度 |
| **B站热门 / 热搜** (`bilibili`) | 公开热门/热搜 JSON | 第一梯队（默认） | 视频标题、UP 主、播放热度、摘要字段 |
| **知乎热榜** (`zhihu`) | 公开热榜接口 / RSS | 第一梯队（默认） | 校验是否需合规 UA/Cookie 边界；若匿名 403 则标降级或走备用公开榜 |
| **微博热搜** (`weibo`) | 公开热搜榜接口 | 第一梯队（带边界说明） | **仅采热搜词、排名、热度与公开导语**；绝不破登录墙抓评论 |
| **百度热搜** (`baidu`) | 公开热搜榜 JSON/HTML | 第一梯队（国民兜底） | 实时社会/综合热搜词与导语 |
| **今日头条热榜** (`toutiao`) | 公开热榜 JSON | 第一梯队（国民兜底） | 标题、热度值、分类、跳转链 |
| **澎湃新闻热榜** (`thepaper`) | 公开热榜 JSON + 公开正文 | 第一梯队（有正文） | 热榜稳定性 + `@mozilla/readability` 正文提取成功率 |
| **抖音热点榜** (`douyin`) | 公开热点接口 | 候选验证 | 匿名稳定性检验，不稳定则移入可选源 |
| **华尔街见闻快讯** (`wallstreetcn`) | 公开快讯 JSON | 财经正文补强 | 快讯时间戳、全文摘录 |
| **36氪** (`36kr`) | 官方 RSS / 公开快讯 | 科技创投主力 | RSS 可达性 + 正文提取完整度 |
| **IT之家** (`ithome`) | 官方 RSS / 公开榜 | 科技数码主力 | RSS 可达性 + 正文图片与段落完整度 |
| **少数派** (`sspai`) | 官方 RSS / 公开列表 | 效率/数码深度 | 正文排版质量高，适合验证本地阅读器 |
| **掘金** (`juejin`) | 公开热榜接口 | 开发者社区 | 编程/AI 工程热度 |

* **R1.0 退出门禁**：输出实测报告表，只有满足「匿名可达 + P95 延迟 < 3s + 无登录墙拦截 + 字段完整」的源才能设为**默认开启**；半稳定或受限源标为「可选开启」或明确降级，绝不把坏源塞进默认包。

#### R1.0 实测锁定结果（2026-12-14 · `scripts/probe-cn-sources.ts`）

> 实测环境：`Node v24.14.1` 原生 `fetch`（直连，未启用环境代理），3 轮采样 / 8s 超时，完整证据见 `artifacts/r1-0-cn-probe-report.md` / `.json`。

| 实测分级 | 平台 | 锁定首选端点 | 成功率 / P95 / 条数 | 正文 HTML 预检 / 备注 |
| :--- | :--- | :--- | :---: | :--- |
| **默认开启 (11)** | **财联社电报** (`cls`) | `www.cls.cn/v1/roll/get_roll_list` (signed) | 3/3 · 43ms · 20 条 | 可行 (74KB / 1432字)；`nodeapi/updateTelegraphList` 已 404 |
| **默认开启 (11)** | **B站热门 / 热搜** (`bilibili`) | `s.search.bilibili.com/main/hotword` / `x/web-interface/popular` | 3/3 · 48ms / 68ms · 30/20 条 | 热搜词与全站热门均 3/3 稳定 |
| **默认开启 (11)** | **知乎热榜** (`zhihu`) | `api.zhihu.com/topstory/hot-list` | 3/3 · 159ms · 30 条 | `www.zhihu.com/api/v3/...` 匿名 401，`www.zhihu.com/rss` 返回空体 |
| **默认开启 (11)** | **微博热搜** (`weibo`) | `weibo.com/ajax/side/hotSearch` | 3/3 · 145ms · 51 条 | 仅采热搜词/热度；`m.weibo.cn` 触发访客登录重定向/432 |
| **默认开启 (11)** | **百度热搜** (`baidu`) | `top.baidu.com/board?tab=realtime` / `top.baidu.com/api/board` | 3/3 · 72ms / 57ms · 51 条 | HTML `s-data` 含完整摘要与热度，wise API 57ms |
| **默认开启 (11)** | **今日头条热榜** (`toutiao`) | `www.toutiao.com/hot-event/hot-board/` | 3/3 · 73ms · 50 条 | 标题/URL/热度完整 |
| **默认开启 (11)** | **澎湃新闻热榜** (`thepaper`) | `cache.thepaper.cn/contentapi/wwwIndex/rightSidebar` | 3/3 · 32ms · 20 条 | 可行 (22KB / 618字) |
| **默认开启 (11)** | **抖音热点榜** (`douyin`) | `www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/` | 3/3 · 94ms · 50 条 | `aweme.snssdk.com` 亦 3/3 可用 (P95 918ms) |
| **默认开启 (11)** | **IT之家** (`ithome`) | `www.ithome.com/rss/` | 3/3 · 36ms · 60 条 | 可行 (31KB / 2369字) |
| **默认开启 (11)** | **少数派** (`sspai`) | `sspai.com/api/v1/article/tag/page/get` / `sspai.com/feed` | 3/3 · 895ms / 148ms · 20/10 条 | 可行 (109KB / 3170字) |
| **默认开启 (11)** | **掘金** (`juejin`) | `api.juejin.cn/content_api/v1/content/article_rank` | 3/3 · 61ms · 50 条 | 可行 (300KB / 17995字) |
| **降级/剔除 (2)** | **华尔街见闻快讯** (`wallstreetcn`) | `api-one.wallstcn.com/apiv1/content/lives` | 0/3 · 8000ms · 0 条 | 直连 TLS `ECONNRESET` (`fetch failed`)，R1 不进默认池 |
| **降级/剔除 (2)** | **36氪** (`36kr`) | `36kr.com/feed` / `feed-newsflash` | 0/3 · 139ms · 0 条 | 返回前端 JS WAF 挑战页，不绕过，R1 不进默认池 |

### R1.1 Electron 主进程统一网络与适配器底座

* **新增模块**：
  * `electron/backend/net-client.ts`：统一封装 **Electron `net.fetch`**（来自 `electron`，在单测中可注入 fetch stub），默认遵循系统代理，支持独立超时（默认 12s）、指数退避重试（仅对 5xx/网络抖动，4xx 立即止损）、规范 `User-Agent` 与响应大小上限（防内存膨胀）。
  * `electron/backend/sources/types.ts` & `registry.ts`：借鉴 MIT `newsnow`（`newsnext/newsnow`）的轻量纯函数适配器契约：
    ```ts
    export interface SourceAdapter {
      id: Platform
      label: string
      networkTier: 'cn-direct' | 'global'
      defaultCategory: TopicCategory
      defaultEnabled: boolean
      hasFullText: boolean
      fetchItems(ctx: AdapterContext): Promise<RawFeedItem[]>
    }
    ```
  * `electron/backend/sources/cn/*.ts`：按 R1.0 实测合格列表落地各独立适配器文件，**单源独立 `Promise.allSettled` 执行与熔断**（任一源失败只记录 `last_error` 与连续失败次数，绝不连累其余源入库）。
* **SQLite Schema v4 迁移（`electron/backend/database.ts`）**：
  * `sources` 表增补 `category`、`source_rank`、`heat_raw`、`network_tier`、`article_cached` 字段；
  * 新增 `source_adapters_state` 表（`adapter_id`, `enabled`, `network_tier`, `last_synced_at`, `last_success_at`, `last_error`, `consecutive_failures`, `item_count`）；
  * 新增 `article_cache` 表（`url_hash`, `url`, `title`, `byline`, `site_name`, `blocks_json`, `plain_text`, `excerpt`, `status` [`ok` | `login_wall` | `failed`], `fetched_at`）。
  * 使用 SQLite `LIKE` / `FTS5`（核实 Node `node:sqlite` 内置 SQLite 编译选项是否含 FTS5；若未开启则用轻量化规范化索引/查询函数兜底）支撑 `Ctrl+K` 本地毫秒级全文检索。

### R1.2 零 AI 本地聚类、6 档分类与降噪规则

* **新建 `electron/backend/clustering.ts`**（取代 `backend-service.ts` 里简陋的 3 行 Jaccard 匹配）：
  * **中文零 AI 分词与实体提权**：中文连续二元组（bigrams）+ 英文/数字 Token（`/[a-z0-9][a-z0-9._-]{1,}/gi`）+ 专有名词/公司名/政策实体词加权，在 24–48 小时时间窗内计算相似度并聚合并入同题 `TopicCluster`；
  * **热榜直出保底**：多平台共振热点自动聚合为一个高热度头版专题（附带真计算的多平台 `heatShare`、`sparkline24h` 趋势）；**未共振的单平台高排名热榜条目保留为独立议题正常展示**，绝不因聚类丢掉单源爆款；
  * **6 档通用分类自动归类**：`all`（全部）/ `hot`（综合热榜）/ `tech`（科技与 AI）/ `finance`（财经快讯）/ `society`（社会与民生）/ `culture`（文娱与社区）——结合适配器默认分类 + 本地关键词词典打分，零 AI 成本；
  * **关键词屏蔽与关心置顶**：在本地排序/过滤阶段应用 `SettingsV1.sources.mutedKeywords`（命中标题/摘要自动折叠或隐藏）与 `boostKeywords`（命中在实时流置顶并标亮微标）。

### R1.3 内置本地正文阅读器（安全零 AI + 离线缓存）

* **新增宽松协议依赖（`package.json`）**：
  * `@mozilla/readability`（**Apache-2.0**）
  * `linkedom`（**ISC** — 比 `jsdom` 轻量一个数量级，无繁重原生依赖，非常适合 Electron 主进程）
* **新建 `electron/backend/article-reader.ts`**：
  * 拉取目标文章 HTML（经 `net-client.ts` 与 `safeImageUrl` 同源/内网 SSRF 防护），检测常见登录墙/反爬特征（如 HTTP 401/403、跳转 `passport/login` 域、微博等强鉴权域直接跳过 HTML 抓取）；
  * 用 `linkedom` 解析 DOM 并交给 `Readability` 提取干净正文；
  * **HTML → 安全结构化块 `ArticleBlock[]`**：严禁把第三方原始 HTML 直接传给渲染进程 `dangerouslySetInnerHTML`。主进程将清洗后的 DOM 转换为白名单结构化块（`heading` / `paragraph` / `blockquote` / `list` / `code` / `image`），所有 `<img src>` 自动转为本地 `image-proxy.ts` 安全代理地址（防 WebGL2 CORS 与追踪像素），所有 `<a>` 仅保留合法 `http/https`；
  * 提取纯文本存入 `article_cache` 供 `Ctrl+K` 本地搜全文；登录墙站点返回 `{ status: 'login_wall', fallbackExcerpt, externalUrl }`，前端诚实提示“该站点需要登录查看完整讨论，已展示公开摘要”并高亮「在浏览器打开原文」。

---

## 4. Stage R2：方案 B（`3+1`）头版精读复位与零 Mock 生产闭环

> **目标**：让用户零配置打开 Electron 桌面窗，5 秒内刷到国内直连免费实时热点并在 65/35 大报版面舒适精读，彻底去除生产假数据与 AI 门神。

### R2.1 方案 B 导航与 6 档分类契约改造

* **更新领域与路由类型（`src/lib/workspace-filters.ts`、`src/settings/schema.ts`、`src/settings/defaults.ts`）**：
  * 主视图 `ViewId` 升级为方案 B：`'realtime' | 'channels' | 'watchlist' | 'ai_desk'`（`实时热点 / 平台与频道 / 关注与收藏 / AI 研判台`，AI 研判台内含子页签 `多方研判 / 趋势推演 / 预测复盘`）；旧版 `sessionMemory.lastView` (`pulse/debate/swarm/ledger`) 自动无损映射兼容；
  * 分类 `TopicCategory` 升级为 `'all' | 'hot' | 'tech' | 'finance' | 'society' | 'culture'`（旧 `'ai'/'governance'/'creator'` 自动平滑映射到新分类）；
  * `SettingsV1.sources` 新增：`networkMode: 'cn-direct' | 'global'`（默认 `'cn-direct'`）、`enabledAdapters: Record<string, boolean>`、`mutedKeywords: string[]`、`boostKeywords: string[]`、`customProxyUrl?: string`。
* **重构 `Sidebar.tsx` 与 `TopUtilityBar.tsx`**：
  * 侧栏顶部 3 个信息主入口（`实时热点`、`平台与频道`、`关注与收藏`），1px 细线分隔后放 `AI 研判台`（不配 Key 也能点进来看空态说明，绝不阻塞主流程）；
  * 侧栏底部将「本地运行 · 自备密钥」替换为实时**网络模式与信源健康状态卡**（如绿点 `国内直连 · 9/10 源正常` 或琥珀点 `部分信源异常`，点击可弹出快速切换或直达「设置 → 信源管理」）；
  * 顶栏集成真实「刷新热点」按钮（带上次更新相对时间）与原有快捷组（导出报告 / 导入素材 / 右侧辅栏折叠），「双语对照」按钮仅在当前专题同时含中英文信源时激活展示。

### R2.2 「实时热点」头版改造与零 Mock 生产闭环

* **消除假数据与假刷新（`src/app/App.tsx`、`src/views/pulse/PulseView.tsx`、`LiveWireRail.tsx`）**：
  * 删除 `backendClusters.length > 0 ? backendClusters : clusters` 的静默 Mock 回退；首次启动且本地数据库为空时，自动触发一轮国内直连并发同步并在主区展示柔和的编辑大报骨架屏；完全离线且无缓存时展示诚实空态（「当前离线且暂无本地缓存 · 检查网络重试 / 手动导入素材」）；
  * 移除 `LiveWireRail.tsx` 底部的「演示模式 · 模拟拉取更新」，替换为**真实「立即刷新」按钮 + 各源最近同步状态摘要 + 关键词屏蔽/置顶快捷筛选条**。
* **头版自适应多源视角对照（`OpticalPerspectiveLens.tsx`）**：
  * 当专题同时拥有 `cn` 与 `en` 信源时，展示完整「双语对照 / 中文观点 / 英文观点 / 信源原文」；
  * 当专题仅为国内多源（`en` 为空）时，**自动切换为「多源脉络 / 平台分布 / 信源原文」**，按平台呈现各家导语、热榜排名与时间线，彻底消灭“暂无英文代表观点”的空洞半边栏；
  * 点击头版内任意一条信源，可直接在站内滑出或展开**干净本地正文阅读器**，同时按钮旁常驻外链图标一键跳外部浏览器。

### R2.3 「平台与频道」视图与内置正文阅读器

* **新建 `src/views/channels/ChannelsView.tsx` & `src/components/reader/ArticleReaderPane.tsx`**：
  * **右栏 35%**：顶部为已启用的免费公开平台切换器（财联社 / B站 / 知乎 / 微博 / 澎湃 / 36氪 / IT之家 / 少数派 / 百度 / 头条 + 自定义 RSS）+ 该源健康状态与单源刷新按钮；下方为该平台按真实热榜排名/时间排序的紧凑新闻流（显示排名、标题、热度/时间、已读/收藏状态）；
  * **左栏 65%**：选定任一条目后，直接呈现遵循暖白纸面与 `66ch` 排版尺度的**零 AI 本地正文阅读视图**——包含平台徽标、标题（社论衬线）、作者/时间、**「在浏览器打开原文」**、**「收藏 / 关注」**与可选**「AI 深入研判」**按钮，下方渲染安全结构化正文块（加载中显示柔和骨架，登录墙站点展示公开导语 + 打开原文提示）；
  * **零新增 `[data-glass-host]`**：所有列表项、阅读工具栏均采用既有纸墨组件与 `EditorialButton`，严格守住单视口玻璃宿主 `≤ 8` 红线。

### R2.4 「关注与收藏」与「AI 研判台」收拢

* **新建 `src/views/watchlist/WatchlistView.tsx`**：
  * 无缝承接 M1.5 已完成的高价值基础设施（`TopicTracking` 关注/重点/暂停生命周期 + `TopicSnapshot` / `TopicChange` 变化日志与已读管理），并新增**单篇文章「稍后读 / 收藏」队列**；未配置 AI Key 时同样 100% 完整可用。
* **新建 `src/views/ai-desk/AiDeskView.tsx`**：
  * 将原有 `DebateView`（多方研判）、`LedgerView`（预测复盘）收拢为内部二级切换页签；当阶段保留 `SwarmView`（趋势推演）只读占位说明（R10 已替换为真实推演工作台：群体建模、时间步演化、分叉与访谈）；
  * 任何在「实时热点」或「平台与频道」中点击「AI 深入研判」的热点，直接带着真实 SQLite 信源跳入此台（若未配置 Key，在研判台内给出友好的配置引导，绝不污染看新闻路径）。
* **同步更新文案与本地搜索**：
  * 扩充 `CommandPaletteModal.tsx`（`Ctrl/Cmd+K`）直连 SQLite 本地标题/正文全文检索；
  * 同步更新 `tests/copy-hygiene.test.ts` 以匹配方案 B 新的冷静编辑部词典并补充 R2 核心单测与 Playwright 桌面实窗测试。

---

## 5. Stage R3：全球全源模式切换与双语中外温差自动点亮

* **R3.1 显式网络模式切换**：在「设置 → 信源管理」与侧栏底栏提供 **`纯国内直连`** ↔ **`全球全源`** 一键开关；支持 Electron 独立后端网络分区（`glassnews-net`）默认自动继承系统代理，并允许填可选本地自定义代理 URL（支持 `http://` / `https://` / `socks5://`，自动旁路 `<local>` 本地服务）。
* **R3.2 海外免费公开源适配器（`electron/backend/sources/global/*.ts`）**：
  * **R3.0 实网探针锁定结果（2026-12-14 · `scripts/probe-global-sources.ts`）**：
    * **默认开启适配器（3）**：`Hacker News` (`hn` · Algolia `front_page` + Firebase `topstories` 兜底, P95 `408ms`, 30 条)、`GitHub Trending` (`github` · 3/3, P95 `126ms`, 12 条)、`Product Hunt` (`producthunt` · Atom, 3/3, P95 `127ms`, 50 条)。
    * **默认开启海外主流官方公开 RSS 预设（7）**：`BBC World News` (3/3, 118ms, 27 条)、`BBC Technology` (3/3, 127ms, 21 条)、`TechCrunch` (3/3, 133ms, 20 条)、`The Verge` (3/3, 105ms, 10 条)、`Ars Technica` (3/3, 125ms, 20 条)、`NPR News` (3/3, 185ms, 10 条)、`CNBC World` (3/3, 367ms, 30 条)；全数通过 Readability 正文预检，支持在设置页增删、开关与恢复默认预设。
    * **降级 / 剔除（4）**：`Reddit` 匿名接口实测返回 HTTP `403 / 429` 及 `old.reddit.com` 登录重定向，严格不绕过反爬，默认关闭（`defaultEnabled: false`）供有条件网络手动启用；`Reuters` (`www.reutersagency.com/feed/` 404)、`AP News` (`apnews.com/index.rss` 403)、`The Guardian` (403) 已剔除出默认预设。
  * **X (Twitter)**：明确保持「不内建登录墙爬虫」，支持填外部 RSSHub URL 或 `Ctrl+Shift+G` 手动导入。
* **R3.3 零 AI 跨语种共振 & 中外温差自动点亮**：
  * 扩展 `clustering.ts` 支持轻量双语实体与事件概念桥接词表（公司/模型/人物/开源项目英文原名↔常见中文译名 + 互引规范 URL 匹配，跨语种带「至少 1 实体 + 至少 1 佐证实体/词面」防误聚门禁）与英文词界 6 档分类规则，零 AI 即可把同题 CN 与 EN 新闻聚在同一专题下，自动激活头版「中外温差光谱条」与「双语对照」视角；
  * 在 `ArticleReaderPane` 接入按需触发的「翻译正文」与 `translation-service.ts` 衔接（默认不自动消耗 API 额度），支持双语/译文/原文切换或配置 BYOK / DeepL / Ollama 翻译模型。

---

## 6. Stage R4：承接桌面 P0 止血与可选 AI 研判台实网验收

1. **清理从旧 [R0–R11 历史总归档](../../plans/archive/HISTORY_R0_R11.md) 继承的桌面 P0 缺陷**（对新方案 B 架构仍生效部分）：
   * **1.2**：`ByokSection.tsx` 编辑 `baseUrl` 改为失焦/确认提交，防止输入半截误删服务商；
   * **1.4**：`App.tsx` 存档恢复异常页保留 `<AppShell>` 无边框窗控与拖拽区，补齐局部 `ErrorBoundary`；
   * **1.6**：`LedgerView.tsx` URL 按换行拆分（防含逗号 URL 截断）、`review-queue.ts` 先判已核验再分桶、`export-markdown.ts` YAML 安全转义；
   * **2.2**：补齐 `var(--danger)`（或统一迁移至 `var(--vermilion)`）及 `export-poster.ts` `< 12px` 字号修复。
2. **可选 AI 研判台真实云端 Provider 实网验收**：在免费实时热点主流程全面稳定后，再按 OpenAI-compatible / Anthropic / DeepSeek / Ollama 分别完成真实调用验收。
3. **冻结模块解冻门禁**：仅当用户持续在桌面端日常稳定使用「实时热点 + 平台与频道 + 关注与收藏」并明确确认后，才单独立项评估解冻对应模块。`Swarm` 已按此门禁在 R10 解冻落地；`src/mobile/` 仍未解冻。

---

## 7. 阶段门禁与防偏航核对表

| 阶段 | 核心退出门禁（Must Pass） | 严禁越界行为 |
| :--- | :--- | :--- |
| **R1** | 实网探针确认默认国内源稳定；零 AI 拉取、聚类、6 档分类、Readability 正文提取与 SQLite v4 单测全绿 | 不顺手改造 AI 研判逻辑；不画前端空壳开关 |
| **R2** | Electron 实窗零配置冷启动 5 秒内刷出真实国内热点；方案 B `3+1` 与本地正文阅读+外链跑通；无默认 Mock；`[data-glass-host] ≤ 8`；用户实窗点头 | 不接海外源拖延国内可用性；不解冻 Swarm/Mobile |
| **R3** | 「纯国内直连 ↔ 全球全源」切换流畅；HN/GitHub/官方 RSS 入库；中英同题自动点亮中外温差 | 不为 X/微博编写绕过登录墙的反爬脚本 |
| **R4** | 继承 P0 项清零；可选云端 AI Provider 实网调用通过；`pnpm typecheck / test / build` 全绿 | 不未经用户确认擅自扩写第 5 个主视图 |

### R4 实施与验收记录（2026-12-14）

#### 已实网 / 实窗通过项

| 项目 | 证据 |
| :--- | :--- |
| 继承 P0 项 `1.2` | `ByokSection` 采用 `baseUrlDraftById` + 失焦/回车提交；`probeBusyById: Record<string, boolean>` 与 `try/finally` 保证 IPC 异常不卡死按钮；`handleSaveKey` / DeepL 保存补空串校验与 `savingKeyProviderId` / `savingDeepLKey` 防重入；删除服务商与清除密钥改为 `await` + 失败提示；所有校验错误均带 `role="alert"` |
| 继承 P0 项 `1.4` | `App.tsx` 的 `overlays` 整块包进局部 `<ErrorBoundary scope="浮层窗口" layout="overlay">`，浮层崩溃只影响浮层，主壳与无边框窗控存活 |
| 继承 P0 项 `1.6` | `LedgerView` 非法日期条「保存日期」改 `EditorialButton`；`buildCapsuleMarkdown` YAML 特殊字符（引号/冒号/换行）转义与含逗号 URL 保留均有单测 |
| 继承 P0 项 `2.2` | `tests/design-tokens.test.ts` 全绿，全仓 `var(--danger)` 与 `< 12px` 字号仍为 0 处 |
| 代理通道 | 新增 `getBackendFetch(targetUrl?)`：公网走 `glassnews-net` 会话 fetch（继承系统代理与 `customProxyUrl`），`127.0.0.1`/`localhost`/`::1` 走 Node 直连，Vitest 回退 `globalThis.fetch`；`settings-service` / `backend-service` / `translation-service` 全部裸 `fetch()` 已清除 |
| 模型探测 | `probeProviderModels` 同时兼容 `{ data: [...] }` / `{ models: [...] }` / 裸数组，不再把 OpenAI-compatible 误判为空；非 2xx 透出脱敏错误摘要 |
| 协议隔离 | `buildDebateProviderPayload` 按 `kind` 分发鉴权头（Anthropic 仅 `x-api-key` + `anthropic-version`，OpenAI 兼容仅 `Authorization: Bearer`，Ollama 完全不带）；Ollama `baseUrl` 末尾 `/v1` 归一化后再拼 `/api/chat` |
| 解析兜底 | `parseDebateOutput` 支持带前缀说明的无围栏 JSON（首个 `{` 到最后一个 `}`），校验前剥离 `citedSourceIds` 两侧 `[` `]`/空白；越界 ID 与空引用数组仍严格拒绝 |
| 超时与降级 | `runBackendDebate` 超时 90s（Ollama 120s）；OpenAI 兼容接口因 `response_format` 返回 400 时自动去掉该字段重试一次；非 2xx 透出脱敏服务端摘要 |
| 交互闭环 | `AnalysisUnavailable` 透传 `actionDisabled` / `error`(role=alert) / `onOpenModelSettings` / 专题历史 `debateRuns`；`DebateView` 按 `1..maxRounds` 动态渲染轮次、真实结果显示「模型研判建议 · 待核验」、无中英双语信源时禁用「双语对照」；`runActiveDebate` 加防重入 ref 锁 + 请求序号，切换专题清空过期错误，运行历史按 `topicId` 增量合并 |
| Loopback E2E | `pnpm verify:ai`：11 项 PASS（OpenAI-compatible / Anthropic / Ollama 三协议探针 + 研判 + 翻译 + SQLite 落盘重载） |
| 真实实窗 | `pnpm verify:desktop`：14 项 PASS，含国内直连冷启动 `11/11 源正常`、非法 `baseUrl` 报 `role="alert"` 且不删服务商、Loopback 端点真实研判→结论→可点击引用→重载后从历史恢复、4 视图 `glass=5/2/2/4`（均 ≤ 8）、水平溢出 `false`、Console/Page errors `0` |

#### 明确 SKIPPED 项（因未提供临时环境变量，绝不伪造通过）

- 云端 `OpenAI` / `DeepSeek` / `Anthropic` 实网调用：未提供 `GLASSNEWS_VERIFY_*_KEY`，脚本如实标记 `SKIPPED (missing env key)` 并打印单行复跑命令。
- 本机 `Ollama` 实网：本机未安装/未运行 Ollama（`127.0.0.1:11434` 连接失败），标记 `SKIPPED`；协议正确性已由 Loopback 仿真端点覆盖。

#### 复跑方式

```powershell
pnpm verify:ai        # Loopback E2E，无需任何密钥
$env:GLASSNEWS_VERIFY_OPENAI_KEY='sk-...'; pnpm verify:ai      # 追加云端实网
$env:GLASSNEWS_VERIFY_ANTHROPIC_KEY='sk-ant-...'; pnpm verify:ai
pnpm verify:desktop   # 真实 Electron 实窗验收（需先 pnpm build）
```

---

## 8. Stage R5：阅读闭环、国内与 AI 扩源、AI 圈独立板块与免费双轨翻译（R5.0–R5.5）

> **目标**：在不破坏 Zero-AI First 原则与冻结边界（当阶段 `Swarm` / `src/mobile/` 冻结，`Swarm` 后续在 R10 解冻）的前提下，集中解决 R4 后日常看新闻的 4 项关键体验缺口：**应用内读全（含 B 站/抖音原貌网页）**、**国内与 AI 垂直信源扩容 + 自助扩源**、**「AI 圈」独立板块**、**免 Key 免费直译与 AI 精译双轨切换**。

### R5 已锁定关键架构约束（R5-D1 ~ R5-D8）

1. **R5-D1 / R5-D2 「AI 圈」独立板块**：保持 `3+1` 主视图，8 档分类为 `all / ai / hot / tech / finance / society / culture / sports`；任一平台条目命中宽口径 AI 规则（AI 公司、大模型、芯片算力、AI+科研数学、人物言论/监管）即打上 `isAiRelated` + `aiTags[]`，同步汇入「AI 圈」且保留原分类归属（「全部」去重）；切入「AI 圈」顶部自动展开公司与主题快捷筛选条；新增国内与海外 AI 垂直专属源。
2. **R5-D3 / R5-D4 三层递进式应用内阅读闭环**：
   - **L1 纯净阅读增强**：API/RSS 自带全文结构化直出快路径 + `article-reader.ts` 补齐 JSON-LD `articleBody` / `__NEXT_DATA__` / OpenGraph 兜底；
   - **L2 富媒体卡片与热搜关联全文**：B 站等视频/社区条目呈现本地代理封面、完整简介与互动指标；抖音/微博/百度/头条等热搜词条下方自动挂出本地 SQLite 同事件全文关联报道；
   - **L3 原貌网页模式（`WebContentsView`）**：`ArticleReaderPane` 顶栏提供 `[纯净阅读 | 原貌网页]` 一键切换（设置页提供“提取失败或视频站可选自动切换”开关）。主进程单实例复用受控 `WebContentsView`（`sandbox: true`, `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`），绑定独立沙箱分区 `persist:reader-web`（支持自愿手动登录且 Cookie 严禁用于后台爬取，设置页提供一键清理），打开任意 React 浮层自动隐藏避让，离开/切回纯净阅读立即静音卸载。
3. **R5-D5 / R5-D6 扩源与自助扩源三件套**：先跑 `WP-R5.0` 实网只读探针筛选国内全品类 + AI 垂直 + 海外 AI 官方博客 RSS，国内核心约 16 源默认开启、其余可选一键勾选；补齐 `cnRssPresets`、标准 OPML 导入/导出、以及基于用户外部 RSSHub 地址的常用路由快捷拼装。
4. **R5-D7 / R5-D8 免费直译 + AI 精译双轨切换**：新增 `free-direct` 多路自动降级免 Key 在线直译引擎（R5.0 探针实测锁定稳通道，复用 2000 条本地缓存并预留纯本地离线 WASM/ONNX 接口）；无 Key 用户默认启用 `free-direct`（旧引擎一次性迁回免费直译，保留服务配置），阅读器与专题栏清晰标注来源并支持一键「改用 AI 精译重译」。

### R5.0 实网只读探针结论摘要（2026-12-14 · `scripts/probe-r5-candidates.ts`）

> 实测环境：`Node v24.14.1` 原生 `fetch`（直连，未启用环境代理），3 轮采样 / 9s 超时，完整证据见 `artifacts/r5-0-probe-report.md` / `.json`。

| 分组 | `DEFAULT_ON`（3/3 稳定） | `OPTIONAL` / 特殊约束 | 降级剔除（不接入默认池） |
| :--- | :--- | :--- | :--- |
| **Group A 国内 AI 垂直** | 量子位(`qbitai`, 261ms)、AIbase(`aibase`, 484ms)、爱范儿(`ifanr`, 293ms)、极客公园(`geekpark`, 441ms)、InfoQ(`infoq`, 178ms) — Readability 全可行 | `aibase` SSR 需精确拆取标题/日期子元素 | 机器之心(`jiqizhixin`: HTTP 404) |
| **Group B 国内全品类** | 华尔街见闻(`wallstreetcn`, 222ms)、金十(`jin10`, 308ms)、格隆汇(`gelonghui`, 109ms)、东方财富(`eastmoney`, 196ms)、腾讯(`qqnews`, 102ms)、网易(`netease`, 111ms)、凤凰(`ifeng`, 92ms)、中新网(`chinanews`, 70ms)、36氪(`kr36`, 275ms)、V2EX(`v2ex`, 63ms)、开源中国(`oschina`, 382ms)、贴吧(`tieba`, 264ms)、虎扑(`hupu`, 204ms)、机核(`gcores`, 211ms)、游研社(`yystv`, 221ms)、值得买(`smzdm`, 569ms)、美团技术(`meituan-tech`, 295ms) | `ruanyifeng` Atom 可达但网页 403（须用 Atom `<content>` 全文直出）；`kr36`/`v2ex`/`wallstreetcn` 单页受限或为 SPA，均须走 API 内容直出快路径 | 雪球(`xueqiu`: HTTP 400)、界面(`jiemian`: HTTP 404)、虎嗅(`huxiu`: 0条)、豆瓣(`douban`: HTTP 404) |
| **Group C 海外 AI 官方/垂直** | OpenAI(`openai-news`, 167ms)、DeepMind(`deepmind-blog`, 218ms)、Google AI(`google-ai-blog`, 799ms)、Hugging Face(`huggingface-blog`, 306ms)、Anthropic(`anthropic-news`, 308ms)、MIT TR AI(`mit-tr-ai`, 182ms)、The Decoder(`the-decoder`, 1141ms)、Simon Willison(`simonwillison`, 201ms) — Readability 全可行 | `anthropic-news` 需过滤顶部导航锚点 | xAI(`xai-news`: HTTP 403)、arXiv cs.AI(`arxiv-cs-ai`: 0条) |
| **Group D 免 Key 免费翻译** | **`edge-translatetext`**（双向 3/3，263ms/334ms）为主通道；**`bing-cn-web`**（双向 3/3，1571ms/1992ms）为备通道 | `google-gtx` 在无代理环境下限流 429，仅作全球模式末位备选 | 腾讯交互(`tencent-transmart`: fetch failed)、`mymemory` (HTTP 429) |

### R5 实施与实窗验收记录（2026-12-14）

- **全量单元测试与构建**：`pnpm typecheck` 0 错误；`pnpm test` **21 文件 / 160 用例全绿**（含 `tests/r5-sources-ai-circle.test.ts` 3 用例与 `tests/r5-translation-and-reader.test.ts` 11 用例）；`pnpm build` 产物正常；`pnpm verify:ai` 11 项 Loopback 全绿。
- **真实 Electron 实窗验收（`pnpm verify:desktop` · `artifacts/r5-desktop-verify.json` · **22/22 PASS，0 失败**）**：
  - Zero-AI 冷启动直连同步 **`17/17 源正常`**（37,009 字符真实内容，零 Mock）；
  - 8 档分类与独立 **`AI 圈`** 板块（含 10 项公司/主题子筛选）正常，`glass=5`；
  - L1 快通道（`36氪快讯` `接口直出全文`）、L2 富媒体卡片（`B站热门` 代理高清封面 + 互动指标 + 同事件关联报道）、L3 受控 `WebContentsView`（`773x704`，`persist:reader-web` 沙箱，打开设置浮层自动暂隐、切回纯净阅读彻底隐藏静音）全部通过；
  - 免 Key 免费直译默认激活并在 Electron 实窗成功翻译（`免费直译 · Edge -> OpenAI 今天发布了一个新的推理模型。`）；
  - 4 个主视图 `glass=5/2/2/4`（均 `≤ 8`）、水平溢出 `false`、Console/Page errors `0`。
- **关键实测排障记录**：Electron 45 `session.fetch` 对跨子域手工传入非根路径 `Referer` 会触发 `net::ERR_BLOCKED_BY_CLIENT`，已在 `electron/backend/net-client.ts`（`sanitizeChromiumRequestHeaders`）统一归一为 `${origin}/`；`electron/backend/feed-parser.ts` 修正 XML 实体编码 HTML 的解码去标签顺序，消除摘要残余标签。


## R5.6 增补验收

8 档含独立体育。文娱细分为音乐与说唱、影视娱乐、游戏与ACG、潮流与社区。旧引擎一次迁回免费直译，默认自动翻译纯外文头版、脉络及正文，付费引擎手动触发。实时流显示缓存译文与媒体名，支持全部/国内/海外和热度/最新/温差。频道可按媒体浏览。

## Stage R5.6 · 探针锁定表

[三轮实测与源池锁表汇总](../../plans/archive/HISTORY_R0_R11.md)按 8 秒内至少两轮有效且无 401/403 入选。全部为去重汇总，AI 圈保留跨板块命中。下表为新安装默认值，已保存的用户开关优先。

板块 | 国内直连 | 全球模式追加
---|---|---
综合热榜 | 知乎、微博、百度、今日头条、抖音 | Google Trends US、BBC Top、Google News US
科技与数码 | IT之家、少数派、掘金、36氪 | HN、GitHub、Product Hunt、BBC Technology、The Verge
财经快讯 | 财联社、华尔街见闻、金十 | CNBC、MarketWatch、WSJ Markets、Nikkei Asia
社会与民生 | 澎湃、腾讯、网易、凤凰 | BBC World、NPR、Guardian World、Al Jazeera
文娱与社区 | B站、游研社、机核、贴吧 | Pitchfork、Billboard、TMZ、Variety、Eurogamer
体育 | 虎扑、懂球帝、中新网体育 | BBC Sport、CBS Sports、Yahoo Sports
AI 圈 | 量子位、AIbase、爱范儿、InfoQ | Anthropic、OpenAI、DeepMind、Google AI、Hugging Face

Sky Sports 和 France 24 在 Electron 实窗返回 403，剔除。补测 CBS Sports 3/3，每轮 36 条，BBC Football 和 The Independent Sport 进入扩展池。其余合格媒体可选。Reddit 多主题未通过，仅提供自助模板。RSS 目录 v3 双区增量合并，上限各 80，并发 6，RSS 超时 10 秒。SQLite v7 原位重算分类、媒体名、子标签与顺位及时效热度，保留收藏、关注、快照、日志和正文缓存。

## R5.9 桌面光学与本地专题

顶栏折叠入口随栏位移动。四套纸面共用 20px 报版图标和 GlassNews 字标。紧凑玻璃分段器用于工具区，新闻行、二级标签及正文保持纸面。打开工具菜单或专题编辑器时暂隐原貌网页，退出后恢复。

导航偏好随设置迁移和导入导出。固定首行「全部」，七个内置板块与提升的专题可在置顶区和常规区间拖动，频道目录沿用内置板块的可见顺序。二级标签按有数据优先排列，内置标签可隐藏并恢复。专题规则对原文、媒体名、导语和已缓存译文做本地关键词匹配，支持中英别名、排除词与作用范围。实测与截图见 [R5.9 当前账本](../../plans/CURRENT.md)。

## 后续阶段（R6–R12）

R5.9 之后的历史演进（R6 频道报摊与 GitHub、R7 Windows 桌面化、R8 晨报/高亮/离线/FTS、R9 架构瘦身与源体检、R10 Swarm 趋势推演、R11 可靠性收口、R12 发版前收尾）已转入 [R0–R11 历史总归档](../../plans/archive/HISTORY_R0_R11.md) 与 [plans/CURRENT.md](../../plans/CURRENT.md)。本文件仅保留 R1–R5 原始施工脉络作为历史参考，不再作为新功能施工指令。

报摊与精读统一过滤后按关心词优先、当前热榜名次或 RSS 发布时间稳定排序。单源按订阅身份过滤，失败保留最近成功榜单，不改变默认源池。
