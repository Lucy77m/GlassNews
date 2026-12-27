# ADR：多视角报道对照、PDF/.eml 多格式精读与知识回流闭环架构

**状态：** R34 W0 已确认方向（2026-12-27）；基线 `main@f8a755e`（R33 收口后）。本 ADR 确认架构与硬边界，实测验收见[验收账本](../design/r34/acceptance.md)。

## 决策

- **SQLite 升级至 v25 并强化迁移前快照兼容。** 通过独立 `electron/backend/migrations/r34-schema.ts` 实现 `v13–v24 → v25` 幂等迁移：安全重建 `local_imported_docs` 扩展 `'pdf' | 'eml'` 与作者/发布时间/页数/元信息字段，同时完整保留历史行；为 `article_highlights` 幂等追加 4 个间隔回顾字段与复合索引。升级前在 `electron/db-snapshot.ts` 自动留存 `pre-v25-<ts>-<uuid>.db`，快照列表同时兼容 `pre-v23-` / `pre-v24-` / `pre-v25-`。Backup 维持 **v4** 向后兼容无损往返，继续严禁导出任何凭据或缓存表。
- **桌面专属纯 JS 宽松协议解析器，严格隔离移动端与共享核心。** 仅在桌面主进程 `electron/backend/local-doc-parsers.ts` 引入 `unpdf`（MIT，零原生二进制）与 `postal-mime`（MIT-0，零运行时依赖）；绝不在 `src/core/` 或 `src/mobile/` 引入。扫描无文字层 PDF 诚实返回本地错误提示，绝不静默上传云端 OCR；`.eml` HTML 经脚本/样式/1×1 跟踪像素/退订页脚剥离后转为受控 `ArticleBlock[]`，0 `dangerouslySetInnerHTML`。`local-doc://<id>` 由 `article-reader.ts` 零网络直读入完整 `ArticleReaderPane`，免去外网请求并复用全部高亮/直译/听读/检索能力。
- **多视角报道对照坚持中性五维与确定性优先。** 复用 R20 中性五维分类（`primary` / `cn_mainstream` / `cn_social` / `tech_dev` / `global_media`），绝不引入政治光谱标签；结合 `source_provenance` 折叠转载、复用 `entity-extract-pure.ts` 提取阵营独有数字/指标/日期与实体侧重词，且在 `time_basis === 'unknown'` 时诚实不伪造首发时间。可选「AI 分歧简报」必须显式触发、校验 `reportModel`（Ollama 免密不探端口）并逐句核验真实 `[S#]` 引用。
- **最小化增量 IPC 与零增删 MCP 契约。** 完整保留既有 266 个 IPC 通道零改动，仅通过 `electron/ipc/r34-knowledge-ipc.ts` 注册 5 个严格校验的 `r34:*` 桌面通道，不增大 `electron/main.ts`（守 `≤ 315`）。MCP 保持 51/9/7 不增删，仅将 `SUPPORTED_SCHEMA_VERSION` 升至 `25` 并复用既有 `ask_local_library`/`list_local_docs` 兼容新格式与 `library`/`dossier` 范围。
- **克制的知识回流与确定性间隔回顾。** 历史记忆回流（`ContextRecallStrip`）纯本地查询高亮/选题单/本地文档并严格排除当前项，0 命中返回 `null` 完全不占位；每日回顾采用固定 `[1, 3, 7, 14, 30]` 天阶梯（非黑盒算法、零云同步），晨报入口通过 `SettingsV1.reading.showDailyReviewInBriefing`（默认 `true`）可关闭；副驾驶新增 `library`（个人知识库）与 `dossier`（指定选题单）两档高信噪比范围，引用点击直跳应用内视图。

## 不采用

- 引入原生二进制 PDF 引擎或云端 OCR 服务：违反跨平台零原生编译风险与 Local-First 隐私红线。
- 在 `src/core/` 引入 `unpdf`/`postal-mime` 或顺手改移动端：违反移动端绝对冻结与首屏 JS 预算红线。
- 使用左/中/右政治倾向标签标注媒体阵营：引入主观偏见且违背编辑大报中立原则。
- 修改旧实窗测试脚本或放宽 `1180×760` 阈值适配本机 150% DPI：违背「禁改旧脚本与禁放宽历史阈值」红线，旧脚本受 DPI 影响如实记 `WARN_NOT_MET`，仅 R34 新 E2E 适配 150% DPI。

相关：[简报](../design/r34/brief.md)、[交接](../design/r34/spec-handoff.md)、[计划](../design/r34/implementation-plan.md)、[验收](../design/r34/acceptance.md)、[R33 验收](../design/r33/acceptance.md)。
