# GlassNews 当前开发状态（Stage R18 已收官）

- **当前阶段**：Stage R18 已完成全部波次与收尾验证（确定性同题聚合升级、一手溯源与相似转载折叠、泛领域 6 档风声与传闻观察室、按需站内 RSS 发现与信源信噪比体检、MCP/CLI 28 Tools 证据包扩展）
- **数据库版本**：SQLite v17（`source_provenance`、`topic_rumor_state`；备份格式保持 v4 兼容）
- **MCP / CLI 工具面**：28 Tools（20 read / 5 write / 1 webhook / 2 ai） / 4 Resources；Agent Skill 文档已同步（`release/r18/glassnews-skill-0.1.1.zip`）
- **已完成波次**：
  - Phase 0（规格锁、ADR 001–004、术语表、架构账本）
  - Wave W0（`polymarket` >4MB 修复，基线 SHA-256 冻结）
  - Wave W1（通用聚题特征升级、`debunk` 差异规则、315 对真实变化验证集与 `verify:r18:quality` 100% Precision / 86.09% Recall）
  - Wave W2 & W3（SQLite v17、SimHash/Shingle 转载折叠与中性溯源标签、6 领域 5 状态传闻引擎、头版隔离与变化位联动、第 5 套默认关闭源包 `rumors-signals` 107/107 实网探针全通过）
  - Wave W4（按需 SSRF 防护站内 RSS 发现、30 天本地信源信噪比体检、4 项 R18 设置字段）
  - Wave W5（5 个 R18 IPC、Preload/Bridge、传闻观察室 65/35 工作区、双向证据卡、转载折叠 UI、发现订阅源与信源质量面板、四语 i18n 0 硬编码）
  - Wave W6（`list_rumors` / `get_topic_provenance` / `get_source_quality` 3 个只读 MCP/CLI 工具与 Skill 同步）
  - Wave W7（全量单测 91/91 文件 706/706 通过、`benchmark:r18` 5 项全达标、`verify:r7` 8/8、`verify:r9` 8/8、`verify:r10` 14/14、`test:e2e` 4/4、隔离打包 Windows NSIS + Portable 到 `release/r18/` 并通过打包版实窗、便携版双轮实窗与许可证/字体审计，基线 SHA-256 100% 完好；详见 `docs/design/r18/acceptance.md`）
- **发布状态**：仅本地 `main` 分支提交，严格零 `git push` / 零 `git tag` / 零 GitHub Release。
