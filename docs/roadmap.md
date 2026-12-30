# GlassNews 分阶段演进路线图（Roadmap · 桌面 `v0.2.0` 待发布 / Stage R44）

> 更新日期：2026-12-30。最近公开版为桌面 `v0.1.2`（R32）。R33–R44 的桌面改动随 `v0.2.0` 发布，移动端保持冻结。
> 看新闻不依赖 AI：先把实时热点与正文阅读做好用，再按需增强可选研判。完整历史见 [R0–R11 归档](../plans/archive/HISTORY_R0_R11.md) 与 [R12–R27 / Mobile A1–A5 归档](../plans/archive/HISTORY_R12_R27.md)，进度见 [CURRENT.md](../plans/CURRENT.md)。

```mermaid
flowchart LR
    R011["R0–R11\n实时热点、三层阅读、\nSwarm、SQLite v13 / Backup v4"] --> R1215["R12–R15\nv0.1.0 发布、跨平台/四语、\nMCP/CLI/规则/Webhook"]
    R1215 --> R1621["R16–R21\n每日头版/溯源/选题单、\n精读舱/听读/同步/大报出版"]
    R1621 --> R2227["R22–R27\n99 目录/12 路评论/深链、\n稳态自愈/跨语/无障碍/SSRF"]
    R2227 --> R28["R28 + Mobile A1–A5\nv0.1.1 桌面与 Android 发布"]
    R28 --> R2931["R29–R31\nSQLite v24、个人规则/拖放、\n桌面大报视觉基础与样式隔离"]
    R2931 --> R32["R32（已发布）\nv0.1.2 三端桌面与 Skill ZIP\nAndroid 沿用 v0.1.1"]
    R32 --> R33["R33（本地收口 · 未发布）\n正文抽取提质、旧机瘦身/轻负载、\n冷静阅读、清单脚本与日语收口"]
    R33 --> R34["R34（本地收口 · 未发布）\n多视角对照、PDF/.eml 精读、\n知识回流与高亮回顾"]
    R34 --> R35["R35（本地收口 · 未发布）\n为什么看到/没看到、规则试跑、\n想多看/少看"]
    R35 --> R36["R36（本地收口 · 未发布）\n中英名字检索、Ctrl+K 我的知识库、\n命中段落与旧资料直达"]
    R36 --> R37["R37（本地收口 · 未发布）\n浏览器伴侣扩展、本机回环桥、\n确认面板与本地文档库管理"]
    R37 --> R38["R38（本地收口 · 未发布）\n阅读工具两行以内、收藏单轨、\n组件统一与预算门禁"]
    R38 --> R3943["R39–R43（本地收口 · 未发布）\n新闻优先、五套新纸面、入口合并、\n整屋精装与 36 项缺陷修复"]
    R3943 --> R44["R44（进行中）\n清理、复查、升版 0.2.0、\n打包与升级演练"]
```

## 阶段总览（R0–R44）

| 阶段 | 核心交付 | 状态 | 详细记录 |
| --- | --- | --- | --- |
| **R0–R11** | 国内/全球热点引擎、方案 B 复位、三层阅读与直译、报摊/GitHub、桌面化与更新、晨报/高亮/离线/FTS5、架构瘦身、Swarm 推演、SQLite v13 / Backup v4 | 已完成 | [HISTORY_R0_R11.md](../plans/archive/HISTORY_R0_R11.md) |
| **R12–R13** | Windows 任务栏与便携壳层加固、开源门面与双语 README、`v0.1.0`（Windows x64）公开发布 | 已发布 | [HISTORY_R12_R27.md](../plans/archive/HISTORY_R12_R27.md) |
| **R14–R15** | Linux/macOS 适配、单源路由体检、原貌双语、四语壳层、MCP/CLI/Skill、SQLite v14 生命周期与 24h 爆发榜、规则引擎与 9 通道 Webhook、`charcoal-ink` 夜间纸面 | 已完成 | [HISTORY_R12_R27.md](../plans/archive/HISTORY_R12_R27.md) |
| **R16–R19** | 长期趋势与回访、每日头版与报道版本差分、信息溯源与风声观察室、多素材选题单与三平台创作导出、SQLite v15–v18 | 已完成 | [R16](design/r16/acceptance.md) · [R17](design/r17/acceptance.md) · [R18](design/r18/acceptance.md) · [R19](design/r19/acceptance.md) |
| **R20–R23** | 多标签精读舱/听读/副驾驶/网页监测与搜索源、FreshRSS/Miniflux/OPML/跨设备同步/大报出版、99 报刊目录/12 路公开评论/统一回顶、体验收口与 `glassnews://` 深链、MCP 51/9/7、SQLite v19–v22 | 已完成 | [R20](design/r20/acceptance.md) · [R21](design/r21/acceptance.md) · [R22](design/r22/acceptance.md) · [R23](design/r23/acceptance.md) |
| **R24–R27** | 稳态自愈与健康快照（SQLite v23）、离线双语实体词典跨语同题、无障碍门禁、Windows 窗口壳精修、核心瘦身与聚类基准、解析后 SSRF 与更新链完整性加固 | 已完成 | [R24](design/r24/acceptance.md) · [R25](design/r25/acceptance.md) · [R26](design/r26/acceptance.md) · [R27](design/r27/acceptance.md) |
| **Mobile A1–A5** | 共享核心零 Node/Electron、Capacitor 9、8 桥插件、三驱动 SQLite v4、精确 7 权限、LAN 直传与加密迁移、双端冻结护栏 | 已完成（当前冻结） | [A5 验收](design/mobile-a5/acceptance.md) |
| **R28** | 首次三端桌面（Win/Linux/macOS）+ 维护者签名 Android APK 正式发布 **`v0.1.1`** | 已发布 | [R28 验收](design/r28/acceptance.md) |
| **R29** | 文档体系瘦身、SQLite **v24**（`ai_circle_tier` 与 `fts_rowid`）、AI 圈三层精准度、状态诚实与头版边界 | 已完成 | [R29 验收](design/r29/acceptance.md) |
| **R30** | Windows 原生入口与拖放安全导入、个人规则与策展加固、底座维护 | 已完成 | [R30 验收](design/r30/acceptance.md) |
| **R31** | 桌面大报视觉基础、统一弹层栈与焦点管理、`src/styles/desktop/` 隔离、四语核心精校与移动端零改动守恒 | 已完成 | [R31 验收](design/r31/acceptance.md) |
| **R32** | 生产审计清零、交互回归修复、跨平台 CI 6/6 + 3/3、`v0.1.2` 桌面与 Skill ZIP 正式发布（Android 沿用 `v0.1.1`） | 已发布 | [R32 验收](design/r32/acceptance.md) |
| **R33** | 正文抽取提质、旧机性能瘦身与轻负载、冷静阅读、包清单脚本与日语收口 | 本地收口，未发布 | [R33 验收](design/r33/acceptance.md) |
| **R34** | SQLite **v25**、多视角报道对照、PDF/`.eml` 精读、历史记忆回流、每日高亮回顾、副驾驶四档范围 | 本地收口，未发布 | [R34 验收](design/r34/acceptance.md) |
| **R35** | 来源降权真实生效、中文 PDF 与独立解析进程、屏蔽与排序可解释、规则试跑、想多看/少看与偏好管理 | 本地收口，未发布 | [R35 验收](design/r35/acceptance.md) |
| **R36** | 离线中英名字匹配、Ctrl+K 我的知识库、副驾驶与历史回流、命中段落与超 200 篇本地文档直达 | 本地收口，未发布 | [R36 验收](design/r36/acceptance.md) |
| **R37** | `glassnews://clip` 升级、默认关闭的 127.0.0.1 回环桥、Chromium/Firefox MV3 伴侣扩展、确认面板富剪藏与本地文档批量/左侧栏管理；真实 Chromium 扩展实测与全量终检 | 本地收口，未发布 | [R37 验收](design/r37/acceptance.md) |
| **R38** | 阅读工具压到两行以内、玻璃宿主上限 5、收藏与本地文档单一列表、设置分类入侧栏、徽章/筛选/列表行/按钮统一、预算门禁 | 本地收口，未发布 | [R38 验收](design/r38/acceptance.md) |
| **R39** | 按新闻主次重排头版、专题、报摊和侧栏，可变行高与宽屏布局 | 本地收口，未发布 | [R39 验收](design/r39/acceptance.md) |
| **R40** | 五套新纸面、来源字标、专题传播路线、热力大图、搜索与空页面 | 本地收口，未发布 | [R40 验收](design/r40/acceptance.md) |
| **R41** | 设置 8→5 栏、关注与收藏 6→4 组、信源本地评级、入口脚本瘦身 | 本地收口，未发布 | [R41 验收](design/r41/acceptance.md) |
| **R42** | 精读页、GitHub、关注与收藏、研判台和设置统一样式 | 本地收口，未发布 | [R42 验收](design/r42/acceptance.md) |
| **R43** | 专题合并、备份恢复、同步、索引与离线图片等 36 项缺陷修复 | 本地收口，未发布 | [R43 验收](design/r43/acceptance.md) |
| **R44** | 仓库清理、信源与 CI 复查、文案与门面更新、`v0.2.0` 打包和升级演练 | 进行中，未发布 | [R44 验收](design/r44/acceptance.md) |

## 现行阶段

R44 准备桌面 `v0.2.0`，进度见 [CURRENT.md](../plans/CURRENT.md)，证据见 [R44 验收](design/r44/acceptance.md)。推送、远端 CI 与正式发布（W8）由用户另行指示。

## 后续待规划项（需用户另行指令）

- `v0.2.0` 发布后的包管理器上游提交，以及剪藏扩展上架浏览器商店；
- Windows SignPath Foundation 开源签名申请与正式启用（见 [CODE_SIGNING.md](CODE_SIGNING.md)）；
- macOS Developer ID 签名与公证、实体 Mac / Linux 实机桌面与 GPU 验证；
- Android 伴侣端解冻后的下一阶段规划（仅在用户显式解冻后启动）；
- 日语母语校对与独立真实聚类样本/真人对照（现阶段均如实保持 `NOT_RUN`）。
