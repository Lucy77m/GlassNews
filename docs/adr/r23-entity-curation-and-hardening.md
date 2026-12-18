# ADR R23-02 · 实体 30 天全景档案、可撤销人工纠偏与首包拆包策略

- 状态：已采纳（Stage R23）
- 日期：2026-12-18

## 背景

本地 SQLite 已能回答「某个议题发生了什么」，但用户仍需跨议题追踪同一实体（公司、机构、人物、赛事）的 30 天脉络；Zero-AI 聚类在跨语实体别名（CN↔EN↔JA↔KO）与低重叠泛化词对上存在误合/漏合，需要**可撤销的人工合并/拆分纠偏**且不被后续重聚类/同步覆盖；同时 Renderer 首包已达 3.46 MB，必须在不删减 Noto Sans SC 离线字体子集的前提下通过 `React.lazy` 拆包瘦身，并推进 React Doctor 债务清理。

## 决策

1. **Zero-AI 确定性实体 30 天全景档案（`entity-profile.ts`）**
   - 输入 `entityName` + `days`（默认 30，可选 7/7 天/30 天）；实体名归一化复用 `clustering-ontology.ts` 的跨语别名映射（如 `OpenAI`、`英伟达 / NVIDIA`、`小米 / Xiaomi`）双向归并。
   - 纯本地 SQLite 聚合：关联议题时间轴与每日热度折线（内联 SVG，零图表库）、传闻核验账本（`topic_rumor_state`）、报道差异摘要（`report_revisions` / 既有差异规则）、五维信源覆盖盲点与中外温差、关联 GitHub 追踪仓库与选题单引用。
   - 入口三处：实时热点实体标签、`Ctrl+K`（`entity:<name>` 语法）、个人主线；支持一键转个人主线、建选题单、导出 Markdown 简报；不调用任何 AI/付费模型、不新增网络外发。
2. **可撤销人工合并/拆分（`topic-curation.ts` + `topic_curation_overrides`）**
   - `mergeTopics(sourceTopicId, targetTopicId, reason?)`：事务内迁移 `topic_sources`、写入 `kind='merge'` 记录、重算目标议题指标与搜索索引。
   - `splitTopicSource(topicId, sourceId, newHeadline?)`：将误合来源从议题拆出并生成独立议题，写入 `kind='split'` 记录。
   - `revertTopicCuration(overrideId)`：置 `active=0, reverted_at=now` 并按记录精确还原。
   - **保真约束**：`recluster.ts` 的 `protectedTopics()` 纳入全部 `active=1` 的 `topic_curation_overrides` 涉及议题与来源；`sync-engine.ts` 落库新来源时检查活动 override，避免自动粘回或拆散；`storage-maintenance.ts` 保护活动 override 关联议题/来源与 `local_imported_docs`。
   - 备份 v4 以 `data.r23.topicCurationOverrides` 导出，用户主动纠偏可跨设备迁移。
3. **Zero-AI 聚类零作弊原则**
   - 冻结验证集（`tests/fixtures/r17-corpus/aggregation-pairs.json` SHA-256 `8c67c6b7e0a7ac5374aa06bd361d661f739381b466364d20b38613a88677ba27`、`clustering-golden.json`、`change-pairs.json`）只读不变；严禁针对验证集编写特判规则或放宽 97% P / 90% R 门槛。
   - 仅基于 128 对 `tuning` 集与通用多语语言学/IR 原理改进：系统性扩充跨语实体别名本体（CN↔EN↔JA↔KO）、时间跨度感知衰减（> 24h 提高低词法重叠对阈值）、Stratum 2 低重叠泛化实体惩罚（共享词全为高频泛化实体且缺动作帧/稀有锚点时抑制合并）。
   - 实测达标记 `PASS`，未达标如实记 `WARN_NOT_MET` 并完整留证 `artifacts/r23/quality-report.json`。
4. **Renderer 首包 `React.lazy` 拆包与离线字体保护**
   - 对非首屏默认渲染的重型视图/弹窗（`ChannelsView`、`WatchlistView`、`GitHubView`、`RumorDeskWorkspace`、`BurstRadarView`、`DossierWorkspace`、`EntityArchiveWorkspace`、重型弹窗与 1,223 行 `source-directory.ts` 数据表）使用 `React.lazy` / 动态 `import()` + `Suspense` 轻量占位，并在 `electron.vite.config.ts` 配置稳定 `manualChunks`。
   - 目标：`out/renderer/assets/index-*.js` ≤ 1.8 MB（≤ 1,843,200 bytes）；**严禁删减 `@fontsource-variable/noto-sans-sc` 离线字体子集**，经 `scripts/report-r11-resources.mjs release/r23` 校验 0 未知许可证与完整 CJK 字体。
5. **React Doctor ≥ 92 清债边界**
   - 仅拆分/重构非 `liquid-glass` 的高复杂度与巨型组件（`BilingualText`、`DailyBriefingModal`、`SubfilterBar`、`PulseView`、`ChannelsView`、`useDesktopWorkspace`、`ExternalCommentsPanel`、`ActiveViewRouter`、`WorkspaceModals`、`Sidebar` 等）；**`src/components/liquid-glass/` 0 行改动**。
   - 保持 100% 行为与视觉等价；最终 `react-doctor@0.9.23` 达 0 errors / 0 security / 0 accessibility / Score ≥ 92/100。
6. **自动滚动本地备份与脱敏诊断包**
   - `auto-backup-service.ts` 默认关闭（`backup.autoBackup.enabled = false`）；开启后按 `daily` / `weekly` 复用 `backup-export.ts` 写零密钥 Backup v4 至 `userData/auto-backups/glassnews-auto-<timestamp>.json`，`.tmp` → 原子重命名，滚动保留 `keepCount`（默认 5、范围 3–20）份；便携版与测试环境自动跳过；绝不包含 `reading_history` / `external_comment_cache` / 离线正文 / 凭据。
   - `diagnostic-bundle.ts` 汇总版本、OS/Electron/Node、SQLite 版本与 `integrity_check`、表统计、网络模式、信源与评论健康摘要、最近 200 行主进程日志；强制经 `redaction.ts` 递归脱敏（密钥/Token/Webhook/思源/SMTP/WebDAV/同步口令，用户名与绝对路径替换为 `<HOME>` / `<USERDATA>`），单测锁定 0 凭据/路径泄露。

## 后果

- 用户既能获得零 AI 的跨议题实体纵深视角，也能对聚类结果做可撤销的人工纠偏且不会被重算覆盖。
- 首包体积显著下降，同时离线简体中文字体与现有视觉/光学门禁零退化。
- 自动备份与诊断包均默认安全（关闭 / 脱敏），不引入云端依赖与凭据泄露风险。
