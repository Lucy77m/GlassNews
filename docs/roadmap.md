# GlassNews 分阶段演进路线图（Roadmap · `v0.1.2` 桌面 / Stage R33）

> 更新日期：2026-12-26（R32 已发布 `v0.1.2` 桌面版；现行 Stage R33 为纯桌面端本地开发，移动端暂停冻结直至用户指令解冻，严格零发布）
> 坚持 **Zero-AI First**：先让免费实时热点与正文阅读真正好用，再按需增强可选 AI 研判/推演。完整历史证据见 [R0–R11 归档](../plans/archive/HISTORY_R0_R11.md) 与 [R12–R27 / Mobile A1–A5 归档](../plans/archive/HISTORY_R12_R27.md)，现行进度见 [CURRENT.md](../plans/CURRENT.md)。

```mermaid
flowchart LR
    R011["R0–R11\n实时热点、三层阅读、\nSwarm、SQLite v13 / Backup v4"] --> R1215["R12–R15\nv0.1.0 发布、跨平台/四语、\nMCP/CLI/规则/Webhook"]
    R1215 --> R1621["R16–R21\n每日头版/溯源/选题单、\n精读舱/听读/同步/大报出版"]
    R1621 --> R2227["R22–R27\n99 目录/12 路评论/深链、\n稳态自愈/跨语/无障碍/SSRF"]
    R2227 --> R28["R28 + Mobile A1–A5\nv0.1.1 桌面与 Android 发布"]
    R28 --> R2931["R29–R31\nSQLite v24、个人规则/拖放、\n桌面大报视觉基础与样式隔离"]
    R2931 --> R32["R32（已发布）\nv0.1.2 三端桌面与 Skill ZIP\nAndroid 沿用 v0.1.1"]
    R32 --> R33["R33（现行 · 严格零发布）\n正文抽取提质、旧机瘦身/轻负载、\n冷静阅读、清单脚本与日语收口"]
```

## 已收口阶段总览（R0–R32）

| 阶段 | 核心交付 | 状态 | 详细记录 |
| --- | --- | --- | --- |
| **R0–R11** | 国内/全球热点引擎、方案 B 复位、三层阅读与直译、报摊/GitHub、桌面化与更新、晨报/高亮/离线/FTS5、架构瘦身、Swarm 推演、SQLite v13 / Backup v4 | 已完成 | [HISTORY_R0_R11.md](../plans/archive/HISTORY_R0_R11.md) |
| **R12–R13** | Windows 任务栏与便携壳层加固、开源门面与双语 README、`v0.1.0`（Windows x64）公开发布 | 已发布 | [HISTORY_R12_R27.md](../plans/archive/HISTORY_R12_R27.md) |
| **R14–R15** | Linux/macOS 适配、单源路由体检、原貌双语、四语壳层、MCP/CLI/Skill、SQLite v14 生命周期与 24h 爆发榜、规则引擎与 9 通道 Webhook、`charcoal-ink` 夜间纸面 | 已完成 | [HISTORY_R12_R27.md](../plans/archive/HISTORY_R12_R27.md) |
| **R16–R19** | 长期趋势与回访、每日头版与报道版本差分、信息溯源与风声观察室、多素材选题单与三平台创作导出、SQLite v15–v18 | 已完成 | [R16](design/r16/acceptance.md) · [R17](design/r17/acceptance.md) · [R18](design/r18/acceptance.md) · [R19](design/r19/acceptance.md) |
| **R20–R23** | 多标签精读舱/听读/副驾驶/网页监测与搜索源、FreshRSS/Miniflux/OPML/Local-First 同步/大报出版、99 报刊目录/12 路公开评论/统一回顶、体验收口与 `glassnews://` 深链、MCP 51/9/7、SQLite v19–v22 | 已完成 | [R20](design/r20/acceptance.md) · [R21](design/r21/acceptance.md) · [R22](design/r22/acceptance.md) · [R23](design/r23/acceptance.md) |
| **R24–R27** | 稳态自愈与健康快照（SQLite v23）、离线双语实体词典跨语同题、无障碍门禁、Windows 窗口壳精修、核心瘦身与聚类基准、解析后 SSRF 与更新链完整性加固 | 已完成 | [R24](design/r24/acceptance.md) · [R25](design/r25/acceptance.md) · [R26](design/r26/acceptance.md) · [R27](design/r27/acceptance.md) |
| **Mobile A1–A5** | 共享核心零 Node/Electron、Capacitor 9、8 桥插件、三驱动 SQLite v4、精确 7 权限、LAN 直传与加密迁移、双端冻结护栏 | 已完成（当前冻结） | [A5 验收](design/mobile-a5/acceptance.md) |
| **R28** | 首次三端桌面（Win/Linux/macOS）+ 维护者签名 Android APK 正式发布 **`v0.1.1`** | 已发布 | [R28 验收](design/r28/acceptance.md) |
| **R29** | 文档体系瘦身、SQLite **v24**（`ai_circle_tier` 与 `fts_rowid`）、AI 圈三层精准度、状态诚实与头版边界 | 已完成 | [R29 验收](design/r29/acceptance.md) |
| **R30** | Windows 原生入口与拖放安全导入、个人规则与策展加固、底座维护 | 已完成 | [R30 验收](design/r30/acceptance.md) |
| **R31** | 桌面大报视觉基础、统一弹层栈与焦点管理、`src/styles/desktop/` 隔离、四语核心精校与移动端零改动守恒 | 已完成 | [R31 验收](design/r31/acceptance.md) |
| **R32** | 生产审计清零、交互回归修复、跨平台 CI 6/6 + 3/3、`v0.1.2` 桌面与 Skill ZIP 正式发布（Android 沿用 `v0.1.1`） | 已发布 | [R32 验收](design/r32/acceptance.md) |

## 现行阶段 · Stage R33（纯桌面 · 严格零发布）

从 `main@8273106` 接续，分 W0–W4 本地提交，移动端暂停冻结直至用户指令解冻，不改版本号、不创建 Release 或向上游提 PR：

- **支柱一 · 正文抽取提质（W1）**：在 `electron/backend/` 实现 Pre-Readability 懒加载图归一与 `<noscript>` 展开、20 个高频公开站点声明式配方、纯 `JSON.parse` 静态状态解析、多候选确定性打分、单域名自定义选择器（`reading.customSiteSelectors`）与失败卡片直达动作。
- **支柱二 · 旧机性能瘦身与轻负载模式（W2）**：并行启动查询消除重复 `listFeeds()`、延后启动告警检查、`WatchlistView` 懒加载分包、原貌网页 `WebContentsView` 空闲 90s 进程回收、同步任务协同让出；新增可选 `desktop.lowLoadMode`（并发 6→3、回收 90s→15s、强制 `motion='off'`、暂停非手动自动直译与晨报自动抓图）。
- **支柱三 · 冷静阅读模式（W2）**：新增可选 `reading.calmMode`（设置与 `Ctrl+K` 切换），精确静默 4 处数字角标、分类计数、专题总数与排名/热度噪音，保留未读筛选、已读降权与滚动续读。
- **支柱四 · 分发脚本、签名/总览文档与日语收口（W3）**：新建 `scripts/sync-packaging-manifests.mjs` 同步并校验 `v0.1.2` Scoop/Winget/Homebrew 清单；对齐 `CODE_SIGNING.md` / `DESIGN.md` / `roadmap.md`；精校剩余 5 块日语词典（母语校对仍记 `NOT_RUN`）。
- **全量串行验收与账本回填（W4）**：新增 `e2e/r33-extraction-performance-calm.spec.ts`，执行静态/单测/双构建/React Doctor/同机前后交替冷启动对照与严格串行桌面实窗终检，如实回填 [R33 验收](design/r33/acceptance.md) 与 [CURRENT.md](../plans/CURRENT.md)。

## 后续待规划项（需用户另行指令）

- `v0.1.3` 正式发版（跨平台 CI、产物封存、包管理器清单更新与上游提交）；
- Windows SignPath Foundation 开源签名申请与正式启用（见 [CODE_SIGNING.md](CODE_SIGNING.md)）；
- macOS Developer ID 签名与公证、实体 Mac / Linux 实机桌面与 GPU 验证；
- Android 伴侣端解冻后的下一阶段规划（仅在用户显式解冻后启动）；
- 日语母语校对与独立真实聚类样本/真人对照（现阶段均如实保持 `NOT_RUN`）。
