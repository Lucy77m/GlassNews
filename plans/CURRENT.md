# Stage R15 · `v0.1.1` 本地开发态完整体（进行中 · 暂不发布）

2026-12-16。基线：`main` 于 `877bcd3`（Stage R14 收口，本地开发态，`v0.1.0` 已公开发布且资产仅含 Windows x64）。`package.json` 保持 `0.1.1` 开发态；SQLite 纯增量升级至 **schema v14**（兼容旧 v13 幂等迁移），工作台备份保持 **v4**（兼容 v1–v4），`src/mobile/` 冻结；MIT 协议防火墙与 Zero-AI First 不动摇。**零发布保护**：本阶段所有提交仅在本地 `main`，严禁 `git push` / `git tag` / `gh release create`，远端仓库与已发布 `v0.1.0` 资产不得改动。

> **当前状态**：Wave 0–7 按序施工中，每完成一个 Wave 通过该 Wave 门禁并做 1 个干净的本地提交后再进入下一 Wave。

## Wave 进度表（本地提交）

| Wave | 内容 | 状态 | 本地提交 |
|---|---|---|---|
| 0 | 账本修订：SQLite v14 + 备份 v4、暖炭黑墨例外、源包/规则/Webhook/四语/MCP 红线 | 进行中 | 待提交 |
| 1 | SQLite v14 + 热点生命周期 + 跨平台扩散时间线 + 24h 爆发热力榜 | 待开始 | — |
| 2 | If-Then 规则引擎 + 动态智能频道 + 9 通道纯 HTTP Webhook 推送 | 待开始 | — |
| 3 | 4 套默认关闭的可选专业情报源包（先实网探针后锁表） | 待开始 | — |
| 4 | 暖炭黑墨（`charcoal-ink`）第 5 套纸面 + 跟随系统深浅色 | 待开始 | — |
| 5 | 全视图四语 i18n 彻底收口 + 静态漏译门禁 | 待开始 | — |
| 6 | R15 能力接入 MCP / `glassnews` CLI / 官方 Agent Skill（25 Tools / 4 Resources） | 待开始 | — |
| 7 | 全量顺序门禁、打包态验收、文档收口与零发布终审 | 待开始 | — |

## 账本冻结范围（Stage R15）

1. **持久层**：SQLite `v13 → v14` 幂等增量迁移（`sources` 新增 `first_seen_at / last_seen_at / consecutive_runs / best_rank / prev_rank / rank_delta`，新表 `source_rank_history`、`rule_matches`、`webhook_deliveries`；`schema_meta.version = '14'`）；备份 v4 保持并剥离 Webhook 密钥。
2. **热点双态**：`PulseView` 顶栏「头版精读 65/35」↔「24h 爆发热力榜」，左侧严格守住 `4+1` 导航，不新增一级菜单；动态智能频道复用自定义主题侧栏槽位。
3. **规则与推送**：If-Then 规则（`all/any`、7 动作、4 套模板、`rule_matches` 幂等）；9 通道（`feishu / dingtalk / wecom / telegram / bark / ntfy / discord / slack / generic`）纯 TypeScript + `node:crypto` 零依赖；Webhook URL/Token/Secret/Auth Header 仅存 `safeStorage` 的 `webhook-secret:<channelId>`；SSRF 护栏、合批摘要、持久化去重、静默时段、速率限制、审计日志。
4. **可选源包**：`ai-research` / `macro-markets` / `dev-security` / `east-asia-jp-kr` 默认全关，不改变默认 56 源集；先实网探针 100% 绿后 `--write-lock`。
5. **纸面**：第 5 套出版级夜间纸面 `charcoal-ink`（默认仍 `studio-white`，`followSystemDark` 默认关闭；无纯黑无霓虹；烟熏矿石玻璃光学；亮色 4 套与暖炭均满足宿主 `≤ 8`、静止/移鼠 0 绘制）。
6. **四语收口**：四语词典模块化（`common / pulse / channels / watchlist / github / aiDesk / settings / modals`），全视图硬编码中文清零，`pnpm verify:i18n` 静态漏译门禁。
7. **MCP/CLI/Skill**：25 Tools / 4 Resources；新增 5 只读 + 1 门控 `send_webhook_digest`（`agentApi.allowWebhookPush` 默认 `false`，禁用任意 URL，强制确认与审计）。
8. **零发布与仓库卫生**：作者/提交者唯一 `Lucy77m <271613388+Lucy77m@users.noreply.github.com>`；`docs/assets/social-preview.miora` 保持未跟踪原样；`plans/` 顶层严格仅 2 份；`src/mobile/` 零改动；核心 6 文件行数上限不可突破。

## 核心文件行数基线（R15 开工时）

| 文件 | 当前 / 上限 |
|---|---:|
| `electron/main.ts` | 346 / 350 |
| `electron/backend-service.ts` | 60 / 250 |
| `src/app/App.tsx` | 286 / 450 |
| `src/components/reader/ArticleReaderPane.tsx` | 498 / 500 |
| `src/components/settings/sections/SourcesSection.tsx` | 252 / 420 |
| `src/views/swarm/SwarmView.tsx` | 374 / 380 |

## R14 基线锚点（只读参考）

- R14 收口提交：`877bcd3 docs(r14): finalize v0.1.1-dev documentation, gate results and hygiene ledger`。
- R14 已交付：Linux x64 适配、单源路由与连通性体检、原貌网页滚屏双语免费对照与静音、四语壳层 i18n、双通道本地零 Key MCP/CLI/Skill、macOS 菜单与 dmg 配置/三端非发布 CI/签名与分发模板。
- R14 未验证项：真实 macOS 实体机、Linux 实机桌面/GPU、SignPath 签名流程、旧视图全量四语（R15 Wave 5 收口）。
