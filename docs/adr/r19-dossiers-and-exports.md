# ADR: Stage R19 选题单持久层、三平台导出与本地笔记生态

- **状态**：已锁定（Accepted）
- **日期**：2026-12-17

## 背景

创作者与研究者需要跨事件、收藏文章、划词高亮与自有笔记组织同一选题素材，并在无 API Key 的前提下直接产出公众号、B 站、小红书创作底稿与信息图卡，以及符合学术规范的引用文献与本地知识库文档。

## 决策

1. **SQLite v18 三表设计**：新增 `topic_dossiers`、`dossier_items`、`dossier_drafts`，幂等兼容 v13–v17 升级；启动自愈将异常中断残留的 `running` 草稿置为 `aborted`。
2. **防清理与防重聚类保护**：在 `storage-maintenance.ts`（`collectProtectedEntities`）保护选题单内引用的 `topic`、`saved` 及关联 URL；在 `recluster.ts`（`protectedTopics`）联合保护 `dossier_items` 中 `item_kind = 'topic'` 的议题。
3. **Backup v4 向后兼容**：保持 `BACKUP_SCHEMA_VERSION = 4`，以可选块 `data.dossiers` 扩展导出与恢复（含 `topicId` 冲突 `remap`），旧 v1–v4 无 `dossiers` 备份无缝兼容；导出时强制清除思源 Token 并将 `settings.vault.siyuan.hasTokenConfigured` 置为 `false`。
4. **纯 TS 零 DOM 导出内核**：`src/lib/creator-briefs.ts` 与 `src/lib/citation-export.ts` 不依赖 DOM，供桌面渲染层、主进程、Stdio MCP 与 CLI 共享；公众号安全 HTML 严格转义、禁 `<a>` 外链并将正文引用转为上标 `[n]` 与文末出处清单，经主进程 `clipboard:write-rich` 写入剪贴板，React DOM 严禁 `dangerouslySetInnerHTML`。
5. **时间诚实与传闻警示**：学术引用严守 R17 `timeBasis`，`unknown` 绝不伪造出版日期；含 `unverified`/`debunked` 议题的导出、图卡与引用强制保留中性风险/辟谣警示。
6. **思源本机回环限定与凭据隔离**：`siyuan-exporter.ts` 默认关闭，仅放行本机回环 `http://127.0.0.1` / `localhost` / `[::1]`（`redirect: 'error'`，8s 超时），API Token 经 `safeStorage` 存 `credentials.enc`（键 `siyuan-api-token`）并受 `isProtectedVaultKey()` 保护与 `redaction.ts` 脱敏。
