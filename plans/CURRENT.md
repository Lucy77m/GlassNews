# GlassNews 当前开发状态（Stage R22 已完结 · 严格零发布）

- **当前阶段**：Stage R22（`v0.1.1` 开发态 · 全站回顶与键盘速览流 / 双轨源包扩容与报刊目录 / 合规外部真实热议 / SQLite v21，**已全部验收通过，严格零发布**）
- **基线提交**：`34007a9`（Stage R21 收官，SQLite v20，43 MCP Tools / 7 Resources / 6 Prompts）；R22 波次提交：`54b9d80`（W0）→ `7c41130`（W1）→ `d9ef3e9`（W2）→ `18dc07b`（W3）→ `0c52230`（W4）→ `706ef35`（W5）→ `aa0892d`（W6）→ `b3be43f`（W7）→ W8 验收留证提交（见 `git log --oneline -1`）
- **当前数据库版本**：SQLite **v21**（`sources` 追加 `external_item_id` / `comment_rss_url`；新表 `external_comment_cache`；幂等兼容 v13–v20 迁移，备份保持 v4 且绝不导出评论缓存）
- **当前 MCP / CLI 工具面**：**46 Tools / 8 Resources / 6 Prompts**（新增只读 `get_article_comments` / `get_topic_discussions` / `browse_source_directory` 与 Resource `glassnews://source-directory`）
- **波次进度**：
  - [x] Phase 0 / Wave W0（基线 SHA-256 锁、R22 规格/brief/实施计划、2 篇 ADR、术语表扩展）
  - [x] Wave W1（SQLite v21 迁移、`external_item_id` / `comment_rss_url`、`<wfw:commentRss>`、`dongqiudi` `externalId`、存储体检与全部 `20→21` 断言同步）
  - [x] Wave W2（全站统一回顶 `ScrollToTopButton` + 撤销胶囊/进度环、`RailColumn` 回顶、原貌网页隔离世界 `scrollToTop`、键盘速览流、移除重复盲点条）
  - [x] Wave W3（`cn-direct`/`global` 双轨源包、6 套默认关闭新专业源包、`zhihu_daily` 零登录适配器、99 条精选报刊目录、报摊文件夹树与能力微标、实网探针 244/244 后锁表）
  - [x] Wave W4（12 路公开只读评论引擎、L2 聚合与 HN URL 反查、L3 登录墙诚实降级、SSRF/XSS 净化、SQLite TTL 缓存、限流与 singleflight、可选 AI 观点提炼、R22 IPC）
  - [x] Wave W5（`ExternalCommentsPanel` 等评论组件接入精读器与话题视图、免 Key 直译、摘录至 R19 选题单、四语 `r22.ts`）
  - [x] Wave W6（MCP 46 Tools / 8 Resources / 6 Prompts、CLI 与 Agent Skill 同步）
  - [x] Wave W7（R22 性能基准 4 项新增 + 15 项零回归、`verify:r22` / `benchmark:r22`、R22 E2E）
  - [x] Wave W8（独立自审修复、全量静态/单测/质量门禁/实网探针、串行实窗与 40/40 视觉矩阵、`release/r22/` 隔离打包、打包态与双轮便携实窗 SQLite 21、验收留证）
- **验收报告**：[docs/design/r22/acceptance.md](../docs/design/r22/acceptance.md)（门禁实测、基准 19 项、R18 如实账本、React Doctor、自审修复摘要、`release/r22/` SHA-256）
- **发布状态**：仅本地 `main` 分支按波次提交，严格零 `git push` / 零 `git tag` / 零 GitHub Release；未跟踪文件 `docs/assets/social-preview.miora` 保持原样。
