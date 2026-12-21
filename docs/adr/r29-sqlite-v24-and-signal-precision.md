# ADR · R29 SQLite v24、AI 圈分级与信噪比判定精度

- 状态：已接受并于 W1 实施（2026-12-21；现行桌面 SQLite 为 v24，W2–W5 后续波次逐步落地）
- 范围：Windows 桌面体验阶段；多端冻结、严格零发布（不 push / 不打 tag / 不建 Release / 不打包 `release/r29/`）

## 背景

R27 遗留 B-06：`search_index_fts` 仅保留 `doc_id`，按文档删除/更新时需对 FTS 全表扫描匹配 `doc_id`。业务侧同时存在「AI 圈」精度粗糙、热度 100 饱和、传闻观察室口径漂移、实体档案把整句标题当实体、状态不诚实等问题。R29 需要在不破坏免费实时热点与既有契约的前提下，升级持久层并统一判定口径。

## 决策 1：SQLite 升级至 v24

- 新增幂等迁移 `electron/backend/migrations/r29-schema.ts` 并接入 `electron/backend/database.ts`；沿用 v13–v23 幂等升级与**迁移前快照**。
- `sources` 与 `topics` 新增 `ai_circle_tier TEXT NOT NULL DEFAULT 'none'`，值域 `'none' | 'core' | 'broad'`；迁移时按新分类器回填存量记录。该列用于独立分级筛选与统计，不改变默认开箱源集。
- 根治 B-06：`search_index_docs` 新增 `fts_rowid INTEGER` 及部分唯一索引 `idx_search_index_docs_fts_rowid`；迁移时一次性 `SELECT rowid, doc_id FROM search_index_fts` 回填 O(N)。
- `search-documents.ts`、`search-rebuild.ts`、`storage-maintenance.ts`、`db-diagnostics.ts` 统一改为：先经 `fts_rowid` 定位，再 `DELETE FROM search_index_fts WHERE rowid = ?`（主键 O(log N) 删除），插入后同步写回 `lastInsertRowid`。以测试断言验证删除路径不再全表扫描（含 `EXPLAIN QUERY PLAN` 证据）。
- `electron/mcp/core-service.ts` 的 `SUPPORTED_SCHEMA_VERSION` 同步提升为 `24`，更新迁移与 MCP 测试断言；工具/资源/提示数保持 **51 Tools / 9 Resources / 7 Prompts**。
- Backup 保持 **v4**（兼容 v1–v4），不新增导出表，既有凭据/隐私/缓存表仍绝不导出；保留 266 个既有 IPC 通道名。

## 决策 2：AI 圈高精度三层判定

- 标题主判、摘要仅辅助；禁止仅凭长 `excerpt` 擦边词拉入 AI 圈。移除高误杀孤立短 token（`o1` / `o3` / `o4` / `yi` 改为带品牌/版本上下文），收紧泛「算力」。
- 强冲突域抑制：体育源（`dongqiudi` / `hupu`）及足球转会/比赛、游戏嘉年华、普通消费电子/迷你主机等，标题不含硬核 AI 产业语境一律判 `none`。
- `core`：模型/实验室、算力芯片、开源、论文、AI 产品与行业人物；`broad`：借知名 AI 工具名聊历史/娱乐/生活梗（如「豆包评价中国历史前十五的昏君」）。
- 打破 `topic-store.ts` 中 `sources.some(s => s.isAiRelated)` 的单源传染：改由专题主标题或核心来源多数决定。
- `SettingsV1.reading.aiCircleIncludeBroadMentions?: boolean` 为带默认值的可选字段（默认 `false`）；AI 圈筛选栏提供显式开关「含泛 AI 讨论（N）」，不静默混入。

## 决策 3：信号与内容判定精度

- **热度非线性压缩**：`src/core/clustering/category-and-heat.ts` 用平滑饱和曲线替换 `Math.min(100, ...)` 线性截断，避免头部多条全部 100 分、保留梯度。
- **传闻观察室**：`DEBUNKED_CUE_PATTERN` 补齐单独「？不实 / ：不实 / 不实 / 假的 / 并非事实」，确保「？不实」类辟谣归 `debunked`；`RUMOR_CUE_PATTERN` 移除过宽「或将」并排除单纯行业预测/分析/人物观点文；`LiveWireRail.tsx` 复用 `src/core/rumor-pure.ts`，消除列表层口径漂移。
- **实体提取**：新建零 Node 依赖 `src/core/entity-extract-pure.ts`，从本体词典、AI 标签、专名/版本号提取 ≤24 字符真实实体，不再把整句 `cluster.headline` 作为 `archiveEntity`；沿用 `usePulseRail.tsx` / `EntityArchiveWorkspace.tsx` 提供候选实体芯片与近 7 天热词建议。
- **相对时间**：`src/i18n/relative-time-pure.ts` `<60s` 返回「刚刚 / Just now / たった今 / 방금 전」，四语键 `time.justNow` 等价。

## 决策 4：状态诚实度原则（W2–W3 落地）

- 无真实排名跃升/双语同题数据时置灰对应筛选并解释解锁条件，不展示虚构 `温差 0/100`；「今天要闻」按当前筛选条件重算并透传底层失败原因。
- 同步暴露阶段计数进度；海外 0 条时给出失败数与原因及重试/检查/切回出口。
- 原貌网页错误码翻译为四语人话，原始错误码只作次要详情；无声线时不得渲染「正在朗读」；AI 槽位未配密钥时预检禁用并引导设置；模型配置页统一按 5 个环节槽位显示就绪数（Ollama 保持写死免密可用，不做本机端口探测）。
- 首屏仅一层互斥迎新条并在用户阅读 ≥2 篇或切换分类/网络后自动隐身；空数据展示蓄水态引导卡；去黑话、去重、统一热度/互动量口径。

## 后果与护栏

- 所有新动作均为可选或默认关闭/保守，不绑定付费 Key，不改变 Zero-AI First 免费实时热点主链路。
- 冻结聚类语料（R17 600 对 / R24 70 对 / R25 留出集）哈希零变动、不偷看不调参；`src/components/liquid-glass/` 零 diff、同视口 `[data-glass-host] ≤ 8`、静止/移鼠 WebGL2 绘制 0、新样式落入 `@layer gn-components`。
- 未实施项在验收账本如实记 `NOT_RUN`；未达门槛记 `WARN_NOT_MET`，不放宽断言。
