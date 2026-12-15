# GlassNews 分阶段演进路线图（Roadmap）

> 更新日期：2026-12-15（Stage R9 已收口）
> 坚持 **「Zero-AI First：先让免费实时热点与正文阅读真正好用，再按需增强可选 AI 研判」**，严禁未经实窗验收就抢跑 AI 扩张或堆砌后端未实现的空壳界面。

## 总览路线

```mermaid
flowchart LR
    HIST["历史基线 (已完成)\nPhase 0 + M1 大报视觉 +\nM1.5 持久化 + M2.1 SQLite/窗控"] --> R0["R0–R5: 实时热点引擎、\n方案 B 复位、双区源与免费翻译\n(已完成)"]
    R0 --> R6["R6: 二级标签滑轨、\n频道报摊与 GitHub 开源\n(已完成)"]
    R6 --> R7["R7: Windows 正式桌面化、\n检查更新与耐用性\n(已完成)"]
    R7 --> R8["R8: 个人情报沉淀、今日晨报\n与全库精读工作台\n(已完成)"]
    R8 --> R9["R9: 架构瘦身、信源体检\n与聚类精度调优\n(已收口)"]
```

---

## 已完成的历史工程基线（Phase 0 / M1 / M1.5 Batch 1 / M2.1）

* **Phase 0 & M1（亮色现代编辑大报视觉底座）**：建立 MIT 协议防火墙、`220/56px` 可折叠边栏、`44px` 融合无边框顶栏（含 Electron 45 沙盒 Preload 窗控修复）、`65% / 35%` 统一中轴、4 套矿石纸面、`liquid-glass` 护栏（`[data-glass-host] ≤ 8`）、Tailwind v4 `@layer` 隔离与 2×/3× DPI PNG/Markdown 导出。
* **M1.5 Batch 1 & M2.1（本地存储与安全基座）**：落地 `SQLite (WAL)` schema v3、Electron `safeStorage` 加密凭据、本地图片 CORS 代理、议题关注生命周期与快照/变化日志、预测复盘队列及独立导入窗 `#capture`。
* **为什么在 M2.1 后执行 R0 复位**：复盘发现 M2 未能落地多平台免费实时热榜（UI 平台开关为空壳，默认仅靠手填 RSS 且回退 4 条 Mock 假新闻），反而先接了 M3 AI 研判，导致“第一卖点缺位、AI 本末倒置”。遂自 **2026-12-14** 起正式切入 **R0–R5 复位路线**。

---

## Stage R0：方向复位与全仓文档重构（本阶段收口）

* **核心产出**：
  1. 归档旧 M2.1 `CURRENT.md` 至 `plans/archive/CURRENT_20261214-pre-reset.md`；
  2. 在 [AGENTS.md](../AGENTS.md) 写入「Zero-AI First 硬红线」与「2026-12-14 防偏航教训」；
  3. 刷新 [plans/SPEC.md](../plans/SPEC.md)、[plans/CURRENT.md](../plans/CURRENT.md)、全套 `docs/*` 与双语 `README`；
  4. 新增逐文件施工蓝图 [realtime-news-reset-plan.md](realtime-news-reset-plan.md)，当阶段冻结 `Swarm` 后端（R10 已解冻）、`src/mobile/` 与旧前端 Phase 2–4。
* **退出门禁**：`sweep-workbench.ps1` 零告警、全仓相对链接 0 死链、业务代码零改动且 `pnpm typecheck` / `pnpm test` 全绿。

---

## Stage R1：国内直连免费实时热点引擎与本地正文阅读器

* **进入前提**：R0 文档对齐通过；**正式锁定 Electron 主进程 TS 单栈（TypeScript + `node:sqlite` + Electron `net.fetch`）**。
* **核心交付物**：
  1. **R1.0 国内直连实网只读探针**：实测财联社、B站、知乎、微博（仅公开热榜与导语）、百度、头条、澎湃、抖音、华尔街见闻、36氪、IT之家、少数派、掘金等候选源，凭实测报告锁定一期默认稳定源包；
  2. **R1.1 统一网络与 MIT `newsnow` 风格适配器底座**：基于 Electron `net.fetch` 实现单源超时隔离、失败降级与健康状态持久表；SQLite schema v4 迁移（新增 `source_adapters_state`、`article_cache`、真实排名/分类/网络层级）；
  3. **R1.2 零 AI 聚类、6 档分类与降噪引擎**：中文 bigram + 实体加权同题聚合（多源共振成专题，单源爆款直出保留）、6 档全网通用分类、本地 `Ctrl+K` 全文搜索与关键词屏蔽/关心置顶；
  4. **R1.3 内置本地正文阅读器**：引入 `@mozilla/readability`（Apache-2.0）+ `linkedom`（ISC）将公开文章清洗为安全结构化段落块（图片经本地代理，正文入 SQLite 缓存，登录墙站点优雅回退公开导语）。
* **退出门禁**：不配任何 API Key 即可跑通完整抓取、聚类、分类与正文缓存，单元测试覆盖核心逻辑并全部通过。

---

## Stage R2：方案 B（`3+1`）头版精读复位与零 Mock 生产闭环

* **核心交付物**：
  1. **侧栏 `3+1` 与 6 档分类重构**：信息主区 `实时热点 / 平台与频道 / 关注与收藏` + 细线分隔后 `AI 研判台`；底栏切换为实时网络模式与信源健康状态指示；
  2. **「实时热点」头版改造**：自适应多源视角对照（国内单语不显示空英文栏）、顶栏/栏头一键真刷新与定时自动刷新、首次启动柔和骨架屏、离线无缓存诚实空态，彻底撤掉生产路径的默认 Mock 假新闻与「模拟拉取更新」；
  3. **「平台与频道」与站内正文阅读**：右栏 35% 完整平台热榜/快讯 + 左栏 65% 内置干净正文阅读视图 + 「在浏览器打开原文」+ 可选「AI 深入研判」；头版内点击信源同样支持站内阅读正文；
  4. **「关注与收藏」与「AI 研判台」收拢**：承接追踪/变化日志与稍后读；将 Debate / Ledger / Swarm 收拢至 AI 研判台（Swarm 于 R10 解冻落地）；同步更新 `tests/copy-hygiene.test.ts`。
* **退出门禁（R1+R2 核心样板实窗验收）**：零配置启动 Electron 窗口 5 秒内拉通国内直连实时热点，全主流程流畅、`[data-glass-host] ≤ 8`、零控制台报错、经用户实窗点按点头验收。

---

## Stage R3：全球全源模式切换与双语中外温差自动点亮

* **核心交付物**：
  1. 设置页与底栏提供 **`纯国内直连 ↔ 全球全源`** 显式切换与可选代理配置；
  2. 接入海外免费公开源适配器（Hacker News、Reddit、GitHub Trending、Product Hunt、Reuters/BBC/AP/TechCrunch/The Verge/Ars Technica 官方 RSS；X 保持外部 RSSHub + 快捷导入边界）；
  3. 零 AI 跨语种实体/URL 匹配点亮头版「中外温差光谱条」与「双语对照」视角，并支持按需调用可选翻译。
* **退出门禁**：双网络模式切换零崩溃、海外源单源隔离有效、至少 1 组真实跨语种事件自动激活双语对照。

---

## Stage R4：继承桌面 P0 止血与可选 AI 研判台实网验收

* **核心交付物**：
  1. 清理从 [frontend-improvement-plan.md](frontend-improvement-plan.md) 继承的桌面 P0 缺陷（`ByokSection` 编辑 `baseUrl` 防误删、`App.tsx` 恢复页无边框窗控与局部 `ErrorBoundary`、`LedgerView` URL/日期/YAML 修复、`var(--danger)` 与海报字号修复）；
  2. 对可选「AI 研判台」完成 OpenAI-compatible / Anthropic / DeepSeek / Ollama 的真实云端 Provider 实网联调验收。

---

## Stage R5：三层应用内阅读、国内与 AI 扩源、AI 圈板块与免费双轨翻译（已完成）

* **核心交付物**：
  1. **R5.0 双探针实网只读验证**：实测国内 AI 垂直源、国内全品类候选源、海外 AI 官方博客 RSS 与免 Key 免费在线翻译通道；
  2. **R5.1 国内全品类与 AI 垂直扩源 + 自助扩源三件套**：分层入池（核心约 16 源默认开启 + 扩展一键勾选），新增 `cnRssPresets`、标准 OPML 导入/导出与外部 RSSHub 常用路由快捷拼装；
  3. **R5.2 「AI 圈」独立板块与 7 档分类**：拆分「AI 圈」与「科技与数码」，采用全网宽口径跨板块命中（`isAiRelated` + `aiTags[]`）+ AI 垂直专属源，切入「AI 圈」顶部展开公司/主题快捷筛选条；
  4. **R5.3 应用内免 Key 免费直译 + AI 精译双轨切换**：新增多路自动降级 `free-direct` 引擎并设为零 Key 默认，界面内标注来源并支持一键「改用 AI 精译重译」；
  5. **R5.4 三层应用内阅读闭环**：纯净增强（API/RSS 全文直出 + JSON-LD 兜底）+ 富媒体卡片与热搜关联报道 + 受控单实例 `WebContentsView` 原貌网页模式（`persist:reader-web` 隔离 + 浮层避让 + 离开静音卸载）；
  6. **R5.5 全量单测、生产构建与 `--user-data-dir` 隔离实窗验收**（当阶段 `Swarm` 与 `src/mobile/` 冻结；`Swarm` 于 R10 解冻）。

---

## Stage R6：二级标签滑轨、频道报摊与 GitHub 开源专栏（已完成）

* 已交付二级标签滑轨、频道报摊双态卡片墙与 GitHub 开源零登录精读/追踪专栏，归档见 `plans/archive/CURRENT_20261214-r6-accepted.md`。

---

## Stage R7：Windows 正式桌面化、NSIS/Portable 打包、应用内检查更新与长期耐用性（已完成）

* **核心交付物**：
  1. **Windows 桌面体验底盘与安全加固**：单实例锁、原子窗口几何记忆（`window-state.json`）、系统托盘与关闭策略、打包态开机自启、主进程后台定时同步、2 MiB 脱敏轮转日志与渲染窗 CSP；
  2. **应用内检查更新**：接入 MIT 协议 `electron-updater`（支持系统/自定义代理穿透、15s 静默检查、便携版只查不覆写与 6px 边栏轻提示点）；
  3. **长期耐用性三件套**：SQLite v9 `read_items` 迁移与保留期清理/压缩维护、跨视图已读状态（URL 规范化 + 冷启动首条防误标 + 「仅看未读」防瞬移）与 `J/K/O/S` 键盘刷流、不含密钥的全量工作台备份与 `.bak` 事务回滚恢复；
  4. **Windows 正式分发**：`electron-builder.yml` 输出非提权每用户 NSIS 安装包与 Portable 便携版，`win-unpacked` 隔离冒烟通过。当阶段 `Swarm` 后端与 `src/mobile/` 冻结（`Swarm` 于 R10 解冻）。

---

## Stage R8：个人情报沉淀、今日晨报与全库精读工作台（已完成）

* **核心交付物**：
  1. **今日晨报与规则轻提醒**：零 AI 四板块晨报专刊（`Ctrl+Shift+B`）与历史归档，4 类独立桌面提醒开关、跨午夜勿扰时段、单次汇总合并与点击直达；
  2. **划词高亮与长文精读舒适包**：基于结构化正文块的三色高亮与批注、跨文章「高亮摘录」墙、TOC 目录、断点续读进度条、图片灯箱与文内 `Ctrl+F`；
  3. **真·离线快照与本地笔记库直写**：收藏与晨报正文/配图本地落盘（`userData/offline-media`，配额与一键清理）、原生目录绑定与同源 `glassnews_id` 防误覆安全直写；
  4. **`Ctrl+K` SQLite FTS5 `trigram` 混合全库检索与备份 v2**：覆盖 6 类本地资产与已缓存译文、1–2 字短词无感回退、备份 v2 向后兼容导入 v1、清零 R7 实窗验收与弹窗焦点小尾巴。当阶段 `Swarm` 后端与 `src/mobile/` 冻结（`Swarm` 于 R10 解冻）。

## Stage R9：架构瘦身、信源体检与聚类精度调优（已收口）

- 保留 97 个既有 IPC 通道，将 Electron 主进程、后端服务、应用壳、阅读器和信源设置拆分为职责模块。裁剪 17 个闲置玻璃模块，活跃代码通过 React Doctor 的零错误门禁。
- SQLite v11 保存信源遥测、退避与 RSS 条件请求验证值，目录 v4 锁定 89 个实测源。设置页支持纯 CSS 体检、单源测速、重试与停用。
- 零 AI 聚类使用双语本体、动态词频、缓存译文、多源质心与 72 小时倒排候选窗。重算保留用户关联议题，并事务化更新检索索引。
- 桌面回归、Windows 构建与基准数据见 [当前阶段](../plans/CURRENT.md)。

## R11 现行目标

Stage R11 · 桌面可靠性收口

基线 639bb8d。保留 Zero-AI First、默认源、原 IPC 和 0.1.0，冻结移动端。本地 Windows 验收，不发布。

SQLite v13、关联证据备份 v4，读 v1–3。详见 docs/design/r11-quality/，实际进度见 plans/CURRENT.md。

本轮依次验证数据保护、备份、真实同步、检索、研判、交互和 Windows 本地包。后续容量实验、报告对比、正式签名与升级矩阵保留为 P3。具体未闭环项见当前阶段，避免把本地验收误作发布许可。
