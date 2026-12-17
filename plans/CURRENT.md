# GlassNews 当前开发状态（Stage R19 施工中）

- **当前阶段**：Stage R19（`v0.1.1` 开发态 · 创作者与研究者工作台，严格零发布）
- **基线提交**：`d0bbfb9`（Stage R18 收官，SQLite v17，28 MCP Tools / 4 Resources）
- **目标数据库版本**：SQLite v18（`topic_dossiers`、`dossier_items`、`dossier_drafts`；备份格式保持 v4 可选扩展 `data.dossiers` 向后兼容）
- **目标 MCP / CLI 工具面**：33 Tools（23 read / 7 write / 1 webhook / 2 ai） / 5 Resources / 4 Prompts（`prompts/list` & `prompts/get`）
- **波次进度**：
  - [x] Phase 0（基线 SHA-256 锁、R19 规格/ADR/术语表/账本落盘）
  - [ ] Wave W1（SQLite v18 + `dossier-store` + 防清理/重聚类保护 + Backup v4）
  - [ ] Wave W2（Zero-AI 三平台创作流 + 3:4 Canvas 信息图卡）
  - [ ] Wave W3（学术引用 + Obsidian/Zotero Vault + 思源回环直推与 Token 隔离）
  - [ ] Wave W4（零 AI 确定性自检 + 可选证据绑定 AI）
  - [ ] Wave W5（IPC/Preload + 65/35 选题单 UI + 全站入口 + 思源设置 + 四语 i18n）
  - [ ] Wave W6（MCP 33 Tools / 5 Resources / 4 Prompts + CLI + Skill 同步）
  - [ ] Wave W7（全量测试 + 压测 + 串行实窗/E2E + `release/r19/` 隔离打包 + 验收留证）
- **发布状态**：仅本地 `main` 分支按波次提交，严格零 `git push` / 零 `git tag` / 零 GitHub Release。
