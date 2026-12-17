# GlassNews 当前开发状态（Stage R20 已完结 · 严格零发布）

- **当前阶段**：Stage R20（`v0.1.1` 开发态 · 精读舱 / 听读 / 本地情报副驾驶 / 网页监测与主题搜索源，**已全部验收通过，严格零发布**）
- **上一阶段收官基线**：`858498c`（Stage R19，SQLite v18，33 MCP Tools / 5 Resources / 4 Prompts）；R20 波次提交：`dea57c2`（W0）→ `1014869`（W1）→ `285f3ed`（W2）→ `7041acb`（W3）→ `0802751`（W4）→ `e1f0f2e`（W5）→ `c01916c`（W6）→ `2025a9a`（W7）
- **当前数据库版本**：SQLite v19（`web_watch_sources`、`search_watch_feeds`、`copilot_sessions`、`copilot_messages`；幂等兼容 v13–v18 迁移，备份保持 v4 可选扩展 `data.r20` 向后兼容）
- **当前 MCP / CLI 工具面**：38 Tools（27 read / 8 write / 1 webhook / 2 ai） / 6 Resources / 5 Prompts（含 `glassnews://watches` 与 `blindspot_analysis`）
- **波次进度**：
  - [x] Phase 0（基线 SHA-256 锁、R20 规格/brief/实施计划、2 篇 ADR、术语表与搜索源探针）
  - [x] Wave W1（SQLite v19 + `tts-api-key:`/`search-api-key:` 保险库隔离 + Backup v4 `data.r20` + SettingsV1 扩展）
  - [x] Wave W2（覆盖盲点引擎 + Spotlight 视觉层 + Zero-AI 本地证据引擎 + 可选证据绑定副驾驶后端）
  - [x] Wave W3（Selector 推导 + 声明式无脚本网页监测引擎 + 零 Key/BYOK 搜索追踪源与同步/存储集成）
  - [x] Wave W4（TTS 服务 + 大报语音调度 + 原貌网页内查找 + R20 IPC/Preload 桥 + 可自定义热键）
  - [x] Wave W5（多标签精读舱 + 听读条 + 副驾驶抽屉 + 覆盖盲点条 + 网页监测/搜索追踪设置 UI + 四语 r20 i18n）
  - [x] Wave W6（MCP 38 Tools / 6 Resources / 5 Prompts + CLI + Skill 同步）
  - [x] Wave W7（性能基准 + E2E + 自审修复 + 全门禁 + `release/r20/` 隔离打包 + 打包态与便携版双轮实窗 + 验收留证）
  - [x] R20 全面审查修复（Phase 1–4：P1/P2 闭环修复 + 全门禁/benchmark/E2E/`release/r20/` 重打包与双轮实窗复验全部通过，详见 [docs/design/r20/acceptance.md](../docs/design/r20/acceptance.md)）
- **发布状态**：仅本地 `main` 分支按波次提交，严格零 `git push` / 零 `git tag` / 零 GitHub Release。
