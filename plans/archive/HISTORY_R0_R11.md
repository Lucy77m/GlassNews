# GlassNews 阶段总归档 · R0–R11

> 本文件整合并替代 2026-12-13 至 2026-12-15 的 16 份历史 `CURRENT_*.md` 碎片归档与 R11 最终闭环摘要。
> `plans/` 顶层仅保留 [SPEC.md](../SPEC.md) 与 [CURRENT.md](../CURRENT.md)；历史阶段只读参考本文件。

## 里程碑总览

| 阶段 | 主题 | 收口状态 |
|---|---|---|
| R0 | 方向复位与全仓文档重构（Zero-AI First、MIT 防火墙） | 已完成 |
| R1 | 国内直连免费实时热点引擎、SQLite v4、零 AI 聚类与本地正文清洗 | 已完成 |
| R2 | 方案 B 头版精读复位、零 Mock 生产闭环 | 已完成 |
| R3 | 全球全源模式、中外温差与双语对照 | 已完成 |
| R4 | 继承桌面 P0 缺陷清零、可选 BYOK 研判实网验收 | 已完成 |
| R5.0–R5.5 | 全品类与 AI 垂直扩源、AI 圈独立板块、免费直译、三层应用内阅读 | 已完成 |
| R5.6 | 8 档分类（含独立体育与文娱细分）、双语二级标签、源池实网锁定表 | 已完成 |
| R5.7–R5.9 | 三栏桌面阅读流、60/40 → 65/35 中轴统一、二级标签滑轨与自定义专题 | 已完成 |
| R6 | 二级标签滑轨、频道报摊双态、GitHub 开源零登录专题 | 已完成 |
| R7 | Windows 正式桌面化、托盘/自启/更新、SQLite v9 与备份 v1、NSIS/Portable | 已完成 |
| R8 | 今日晨报、高亮批注、离线快照、笔记库直写、FTS5 检索与备份 v2 | 已完成 |
| R9 | 架构拆分瘦身、信源体检与熔断、聚类精度、SQLite v11、备份 v2 | 已完成 |
| R10 | 趋势推演（Swarm）解冻：群体动力学、中止/预算、反事实分叉、模拟访谈、SQLite v12、备份 v3 | 已完成 |
| R11 | 桌面可靠性收口：SQLite v13、关联证据备份 v4、快捕身份统一、索引队列、渲染分包、Windows 隔离打包 | 核心闭环，P3 延后至 v0.1.x |

---

## R5.6 探针锁定表（源池基线）

[R5.0 实网三轮只读实测] 按 8 秒内至少两轮有效且无 401/403 入选。全部为去重汇总，AI 圈保留跨板块命中。下表为新安装默认值，已保存的用户开关优先。

板块 | 国内直连 | 全球模式追加
---|---|---
综合热榜 | 知乎、微博、百度、今日头条、抖音 | Google Trends US、BBC Top、Google News US
科技与数码 | IT之家、少数派、掘金、36氪 | HN、GitHub、Product Hunt、BBC Technology、The Verge
财经快讯 | 财联社、华尔街见闻、金十 | CNBC、MarketWatch、WSJ Markets、Nikkei Asia
社会与民生 | 澎湃、腾讯、网易、凤凰 | BBC World、NPR、Guardian World、Al Jazeera
文娱与社区 | B站、游研社、机核、贴吧 | Pitchfork、Billboard、TMZ、Variety、Eurogamer
体育 | 虎扑、懂球帝、中新网体育 | BBC Sport、CBS Sports、Yahoo Sports
AI 圈 | 量子位、AIbase、爱范儿、InfoQ | Anthropic、OpenAI、DeepMind、Google AI、Hugging Face

Sky Sports 和 France 24 在 Electron 实窗返回 403，剔除。补测 CBS Sports 3/3，每轮 36 条，BBC Football 和 The Independent Sport 进入扩展池。其余合格媒体可选。Reddit 多主题未通过，仅提供自助模板。RSS 目录 v3 双区增量合并，上限各 80，并发 6，RSS 超时 10 秒；SQLite v7 原位重算分类、媒体名、子标签与顺位及时效热度，保留收藏、关注、快照、日志和正文缓存。
R9 复验锁定 89 源（默认国内 27、全球 29），锁表存放于 `tests/fixtures/sources-probe.json`（R12 迁移）。

---

## R5.7–R5.9 · 亮色编辑大报三栏流与光学护栏

- 浏览三视图使用左侧 `220/56px` 情境导航、中列表与右纸面，方案 B 统一为 `65% / 35%`（浏览）与 `65% / 35%`（研判/设置）纵向细线中轴。
- 顶栏两组 tinted 玻璃，单视口活跃 `[data-glass-host] ≤ 8`；1440×900 与 1180×760 双尺寸稳定后静止与非玻璃区移鼠 WebGL2 绘制 = 0。
- 「全部」固定首位；七板块与自定义专题可置顶、拖拽持久化；二级标签滑轨仅溢出时出现，零 WebGL 玻璃、字号 ≥ 12px。
- 打开专题浮层与工具菜单时暂隐原貌网页模式。

## R6 · 二级标签滑轨、频道报摊与 GitHub 开源

- **二级标签滑轨**：点击轨道、Pointer Capture 拖拽、左右键微调、竖向滚轮转横向、横拖 >4px 吞点击、点半截标签自动露出、边缘渐隐与轻量微箭头。
- **频道报摊**：`overview` 卡片墙与 `reader` 精读双态、会话内记忆、首次升级预置顶 6 个高频国内源（幂等）、单次 `backend:channel-previews` 批量 Top 5、左栏手风琴只展开当前分类、去满屏绿点仅异常亮告警、`全部 RSS` 移出综合热榜、面包屑 `平台与频道 / 报摊总览` 或 `平台与频道 / <分类> / <媒体名>`。
- **GitHub 开源**：零登录、零 AI、零 Key 可用；锁定 GitHub Trending HTML、`search/repositories`（限流降级）、`raw.githubusercontent.com` 与 `releases.atom`；禁用 `api.ossinsight.io` 与未登录 repo 核心接口；README 渲染受控 `ArticleBlock[]`，图片经 `backend:proxy-image`；可选 PAT 存 `safeStorage`（`github-pat`）；SQLite v8 幂等增量表。

## R7 · Windows 正式桌面化与长期耐用性

- 单实例锁、`window-state.json` 原子窗口几何记忆（多屏安全回退）、系统托盘与关闭策略（`GLASSNEWS_DISABLE_TRAY=1` 供自动化）、打包态开机自启、主进程后台同步、2 MiB 脱敏轮转日志与渲染窗 CSP。
- MIT 协议 `electron-updater` 应用内检查更新（代理穿透、15s 静默检查、便携版只查不覆写、6px 纯 CSS 提示点）。
- SQLite v9 `read_items` 迁移与保留期维护、跨视图已读与 `J/K/O/S` 键盘刷流、不含密钥的全量工作台备份与 `.bak` 事务回滚恢复。
- `electron-builder.yml` 输出 Windows 非提权每用户 NSIS 与 Portable，`pnpm verify:r7` 隔离冒烟通过。

## R8 · 个人情报沉淀、今日晨报与全库精读

- 今日晨报（`Ctrl+Shift+B`）与四板块零 AI 晨报专刊、历史归档、4 类桌面提醒、跨午夜勿扰、合并汇总与点击直达。
- 三色高亮批注、高亮摘录墙、TOC、断点续读、图片灯箱与文内 `Ctrl+F`。
- 真离线快照（`userData/offline-media` 配额与清理）、原生笔记库目录绑定与同源 `glassnews_id` 防误覆直写。
- `Ctrl+K` SQLite FTS5 `trigram` 混合全库检索覆盖 6 类本地资产与已缓存译文；备份 v2 兼容 v1。

## R9 · 架构瘦身、信源体检与聚类精度

- 5 个核心文件按应用壳、Electron 生命周期、后端门面、正文编排、信源设置拆分；保留全部既有 IPC 通道；React Doctor 活跃桌面 0 错误。
- SQLite v11 保存信源遥测、退避与 RSS 条件请求验证值；设置页纯 CSS 体检、单源测速、重试与停用；89/89 锁表源通过。
- 零 AI 确定性聚类评测（Precision ≥95%、Recall ≥90%、F1 ≥92%、分类准确率 ≥94%）；300 条查询对 1,000 议题 <250ms；重算保护用户关联议题并事务更新检索索引。

## R10 · 趋势推演（Swarm）

- 三阶段群体动力学：Seed 建模 5 群体 + `+0h` 锚点 + 3–4 条假设 → 递进时间步（喂入上一步群体状态/极化度/最大分歧/发言摘要，占比守恒 100%、单步情绪钳位 0.35）→ 总评与可核验预测。深度 `quick [0,24,72]` / `standard [0,12,24,48,72]` / `deep [0,6,12,24,48,72]`。
- 真实进度 `swarm:event`、`AbortController` 真中止、原生 usage 优先（缺失确定性估算并标记）、达预算或中止保留已完成时间步。
- 反事实分叉复用基准底座与 `+0h` 锚点，`shockHour 0|12|24`，早于生效时刻零消耗继承，`parent_run_id` 持久化。
- 模拟群体访谈走主进程真实模型，`citedSourceIds` 校验专题信源白名单，按 `(run_id, cohort_id)` 落盘 `swarm_interviews`，永久保留「模拟推演 · 非真实发言」标识。
- 研判联动带入 `debate_runs` 分歧与触发信号；双语立场自动 `regionFocus` 与 72h 温差；快照菱形点零 Token 回测；导出附带推演摘要、群体演化表、拐点与分叉结论。
- SQLite v12（`swarm_runs` / `swarm_interviews`）、备份 v3（兼容 v1/v2）；`SwarmView.tsx ≤ 380` 行。

## R11 · 桌面可靠性收口（最终闭环与边界）

R11 基线 `639bb8d`，在本地 Windows 完成 418 项单测、类型、构建、E2E、R7/R9/R10/R11 与综合桌面复验（React Doctor 0 错误 / 199 告警，信源 89/89，NSIS/Portable/win-unpacked 隔离运行），仍未签名、未安装到系统、未推送、未发布。R12 在基线 `0290011` 上补齐以下收尾。

### 已闭环的核心修复

1. **P0 数据完整性**：备份 v4 携带来源、引用、父运行与关联证据，缺失或查询失败时拒绝而非静默空数组；`manual_save` 与 `manual` 纳入受保护集合并经 7/30/90 天清理实测；正文强刷失败保留旧固定文档；晨报禁止跨日期改写历史。
2. **P1 业务正确性**：桌面快捕统一由主进程分配专题身份（`topic-identity.ts` 合并唯一匹配、歧义保留人工处理）；刷写队列逐次回执等待且恢复独占；`index_pending` 事务记录索引待更新并在查询前补齐；同域 RSS 用 `feed_sources` 关联订阅；同步结果按真实来源汇总；并发同步与模式切换按来源合并；频道预览与分页排序一致；研判运行按题复用与状态隔离；访谈独立预算与失败用量留痕；离线媒体区分主动固定与自动缓存。
3. **P2 性能与可用性**：首批 200 条分页、频道 SQL 过滤分页与继续加载；低频视图与设置/导出分包；`ArticleBlockList` 紧凑图片失败提示；独立 `e2e/` 目录与 v13 断言；第三方公告与许可文本对齐。
4. **持久层**：SQLite v13（`feed_sources`、`current_board`、`briefing_article_refs`、`topic_identity_map`、`index_pending`、`interview_failed_usage`）；备份 v4 兼容读取 v1–v3；工作台优先读取 SQLite；还原前刷写保存队列、预检、确认并保留回滚副本。历史版本缺失的新闻证据无法凭空补全。
5. **R12 收尾**：Windows 三态 AUMID 隔离、失效 `%TEMP%` 快捷方式自愈、便携版禁用开机自启、快捕窗图标；`saveSource` 诚实 `changed` 统计与同步更新计数；访谈取消 `aborted` 与失败用量回读；独立快捕窗先落盘失败可重试；移除大库首屏后全量预取与关注页全量读取；`DualForkChart` 嵌套交互与 `ArticleToolbar` 悬空 Promise 修复。

### R11 ADR 决策摘要

- **`docs/adr/r11-backup.md`（v4 备份）**：仅存 ID 无法回溯关联证据；v4 替换工作台并保留新闻、合并证据，冲突按映射处理；验证空库及已有库回读。
- **`docs/adr/r11-identity.md`（主题身份迁移）**：双端各自分配 ID 造成悬空引用；主进程分配身份，旧记录只合并唯一匹配，歧义人工处理；验证引用与重复迁移。
- **术语基线**：专题身份由主进程分配；关联证据包括来源、引用和历史；手动快照兼容 `manual_save` 与 `manual`；离线固定由用户发起，晨报缓存随最后一份关联晨报到期；成功同步至少有一源成功或确认未变化。

### 明确延后至 v0.1.x / v0.2.0（R12 止损线）

- `LedgerView` / `OpticsDiagnosticsSection` / `DailyBriefingModal` 等大组件拆分；剩余 180+ 条 React Doctor 非错误风格告警；
- 30/90 天容量压测实验与长周期多来源大专题渲染时延；四纸面全键盘焦点矩阵大改造；跨阶段报告自动对比；
- 正式代码签名、升级/卸载矩阵、真实 GitHub 仓库 URL 与远端更新通道绑定；
- `src/mobile/` 移动端迭代持续冻结。
