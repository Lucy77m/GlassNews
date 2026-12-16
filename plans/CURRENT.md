# Stage R15 · `v0.1.1` 本地开发态完整体（已完成 · 暂不发布）

2026-12-16。基线：`main` 于 `877bcd3`（Stage R14 收口，本地开发态，`v0.1.0` 已公开发布且资产仅含 Windows x64）。`package.json` 保持 `0.1.1` 开发态；SQLite 纯增量升级至 **schema v14**（兼容旧 v13 幂等迁移），工作台备份保持 **v4**（兼容 v1–v4），`src/mobile/` 冻结；MIT 协议防火墙与 Zero-AI First 不动摇。**零发布保护**：本阶段所有提交仅在本地 `main`，未 `git push` / 未 `git tag` / 未 `gh release create`，远端仓库与已发布 `v0.1.0` 资产未改动。

> **当前状态**：Wave 0–7 全部完成，各 Wave 门禁与 Wave 7 全量顺序门禁已在本机 Windows 宿主实测通过；等待后续阶段决定是否发布。

## Wave 进度表（本地提交）

| Wave | 内容 | 状态 | 本地提交 |
|---|---|---|---|
| 0 | 账本修订：SQLite v14 + 备份 v4、暖炭黑墨例外、源包/规则/Webhook/四语/MCP 红线 | 完成 | `2b6c4c9` `docs(r15): open Stage R15 ledger and amend v0.1.1 specs` |
| 1 | SQLite v14 + 热点生命周期 + 跨平台扩散时间线 + 24h 爆发热力榜 | 完成 | `22c7172` `feat(r15): SQLite v14 lifecycle tracking, cross-platform spread timeline and 24h burst radar` |
| 2 | If-Then 规则引擎 + 动态智能频道 + 9 通道纯 HTTP Webhook 推送 | 完成 | `ec62ba2` `feat(r15): If-Then rule engine, dynamic smart channels and 9-channel zero-dep webhook push` |
| 3 | 4 套默认关闭的可选专业情报源包（先实网探针后锁表） | 完成 | `eef34ca` `feat(r15): opt-in specialist source packs with probe verification and domain guard` |
| 4 | 暖炭黑墨（`charcoal-ink`）第 5 套纸面 + 跟随系统深浅色 | 完成 | `87899c0` `feat(r15): editorial Charcoal Ink 5th paper theme, smoked glass optics and system dark sync` |
| 5 | 全视图四语 i18n 彻底收口 + 静态漏译门禁 | 完成 | `b88c287` `feat(r15): complete four-locale i18n coverage across all desktop views with static coverage gate` |
| 6 | R15 能力接入 MCP / `glassnews` CLI / 官方 Agent Skill（25 Tools / 4 Resources） | 完成 | `e937c7c` `feat(r15): expose lifecycle, rules, source packs and gated webhook push to MCP, CLI and skill` |
| 7 | 全量顺序门禁、打包态验收、文档收口与零发布终审 | 完成 | `docs(r15): finalize Stage R15 v0.1.1-dev ledger, docs and verification results`（本提交） |

## 账本冻结范围（Stage R15，均已落地）

1. **持久层**：SQLite `v13 → v14` 幂等增量迁移（`sources` 新增 `first_seen_at / last_seen_at / consecutive_runs / best_rank / prev_rank / rank_delta`，新表 `source_rank_history`、`rule_matches`、`webhook_deliveries`；`schema_meta.version = '14'`）；备份 v4 保持并剥离 Webhook 密钥。
2. **热点双态**：`PulseView` 顶栏「头版精读 65/35」↔「24h 爆发热力榜」，左侧严格守住 `4+1` 导航，不新增一级菜单；动态智能频道复用自定义主题侧栏槽位。
3. **规则与推送**：If-Then 规则（`all/any`、7 动作、4 套模板、`rule_matches` 幂等）；9 通道（`feishu / dingtalk / wecom / telegram / bark / ntfy / discord / slack / generic`）纯 TypeScript + `node:crypto` 零依赖；Webhook URL/Token/Secret/Auth Header 仅存 `safeStorage` 的 `webhook-secret:<channelId>`；SSRF 护栏、合批摘要、持久化去重、静默时段、速率限制、审计日志。
4. **可选源包**：`ai-research` / `macro-markets` / `dev-security` / `east-asia-jp-kr` 默认全关，不改变默认 56 源集；先实网探针 100% 绿后 `--write-lock`。
5. **纸面**：第 5 套出版级夜间纸面 `charcoal-ink`（默认仍 `studio-white`，`followSystemDark` 默认关闭；无纯黑无霓虹；烟熏矿石玻璃光学；亮色 4 套与暖炭均满足宿主 `≤ 8`、静止/移鼠 0 绘制）。
6. **四语收口**：四语词典模块化（`common / pulse / channels / watchlist / github / aiDesk / settings / modals`），全视图硬编码中文清零，`pnpm verify:i18n` 静态漏译门禁。
7. **MCP/CLI/Skill**：25 Tools / 4 Resources；新增 5 只读 + 1 门控 `send_webhook_digest`（`agentApi.allowWebhookPush` 默认 `false`，禁用任意 URL，强制确认与审计）。
8. **零发布与仓库卫生**：作者/提交者唯一 `Lucy77m <271613388+Lucy77m@users.noreply.github.com>`；`docs/assets/social-preview.miora` 保持未跟踪原样；`plans/` 顶层严格仅 2 份；`src/mobile/` 零改动；核心 6 文件行数上限未突破。

## 核心文件行数基线（Wave 7 收口实测）

| 文件 | 当前 / 上限 |
|---|---:|
| `electron/main.ts` | 347 / 350 |
| `electron/backend-service.ts` | 60 / 250 |
| `src/app/App.tsx` | 290 / 450 |
| `src/components/reader/ArticleReaderPane.tsx` | 483 / 500 |
| `src/components/settings/sections/SourcesSection.tsx` | 256 / 420 |
| `src/views/swarm/SwarmView.tsx` | 371 / 380 |

## Wave 7 全量门禁实测（Windows 23H2 本机 · 严格串行）

| # | 门禁 | 实测结果 |
|---|---|---|
| 1 | `pnpm typecheck` | 通过（web + node 双工程 0 错误） |
| 2 | `pnpm test` | 79 test files · 654 passed / 13 skipped（667） |
| 3 | `pnpm verify:i18n` | 0 hardcoded Chinese UI strings across 197 active desktop files |
| 4 | `pnpm verify:skill-sync` | skill docs in sync（25 tools / 4 resources） |
| 5 | `pnpm build` | 通过（main / preload / renderer + `out/cli/glassnews.mjs`） |
| 6 | `pnpm verify:r11` | `tests/r11` 35 passed；Playwright e2e 1 passed（3.8s） |
| 7 | `pnpm verify:desktop` | 26 项 · 0 失败；含 R15 暖炭黑墨纸面护栏 1440×900 与 1180×760（hostCount 5 · idleDraws 0 · mouseDraws 0 · ready 2）及恢复 `studio-white` |
| 8 | `pnpm verify:r7` | 8/8 passed |
| 9 | `pnpm verify:r9` | 8 项 PASS（隔离桌面、五视图光学、信源体检、重算、Ctrl+K、目录高亮、晨报、0 错误） |
| 10 | `pnpm verify:r10` | 14 项 PASS（推演流式、回测叠画、反事实、中止、预算、访谈、导出、提示、0 错误） |
| 11 | `npx --yes react-doctor@0.9.23 . --yes` | **0 errors**（266 warnings，Score 62/100 Needs work，全部为 warning） |
| 12 | `pnpm probe:sources --json` | **103 / 103 通过**（`cn-direct` 36 + `global` 67，0 失败） |
| 13 | `pnpm package:win` + `pnpm package:skill` + `node scripts/report-r11-resources.mjs release` | 打包通过；Skill 包 8,744 bytes / 2 files；许可证 `direct 24 / packed 47 / fonts 306 / cjkFonts 101 / unknown []`（未知许可证 0） |
| 14 | 打包态验收 | `verify-r9-desktop --packaged` 3 项 PASS（SQLite v14）；`GLASSNEWS_TEST_EXE=release/win-unpacked/GlassNews.exe pnpm test:e2e` 1 passed（6.2s）；`verify-r11-portable.ps1` 两轮 PASS（SQLite 14，exit 0） |

Markdown 死链校验：Git 跟踪 Markdown 29 份 / 相对链接 155 条 / 缺失 0。

## Wave 7 产物路径与 SHA-256（`release/`，git 忽略）

| 产物 | SHA-256 |
|---|---|
| `release/GlassNews-Setup-0.1.1-x64.exe` | `b3d03c574a552f713251c0383711601ca99506f63d1ac9335c6bc140fa554937` |
| `release/GlassNews-Portable-0.1.1-x64.exe` | `cf09cd8ef8fda2c0970af351c7412d8279070fde0c70820d4f1494f6759b1411` |
| `release/GlassNews-Setup-0.1.1-x64.exe.blockmap` | `0207838095ae86f7ccb9547c78410cb2a608073875e551e8e6cf1e95cf89f530` |
| `release/latest.yml` | `af8f83fe7d2491c9e63b4690c524d3212bfe699b56922044128f4e4d54cd9f7a` |
| `release/glassnews-skill-0.1.1.zip` | `d0b236e13da7659d93903d03e9a0486212c22f1b91cc4db294c20225eb3e1f93` |

## 未验证项（Windows 宿主未复跑）

- 真实 macOS 实体机运行与 dmg 打包（配置与菜单代码已入库，仅静态/单测覆盖）。
- Linux 实机桌面 / GPU 与 AppImage / deb 实窗回归（`verify:linux*` 需 Linux 宿主；本轮仅同步更新了 schema v13 → v14 断言并保持脚本可运行）。
- Windows 代码签名流程（SignPath 草稿与模板已入库，本机无签名证书，产物未签名）。

## 零发布与仓库卫生终审

- 零发布：未执行 `git push`、`git tag`、`gh release create`，远端仓库未改动。
- `git diff -- src/mobile/` 为空；`plans/` 顶层仅 `SPEC.md` 与 `CURRENT.md`；`plans/archive/` 仅 `.gitkeep` 与 `HISTORY_R0_R11.md`。
- 未跟踪文件 `docs/assets/social-preview.miora` 保持原样（未提交、未删除）。
- 全部提交（含 Wave 7 收口提交）作者与提交者统一为 `Lucy77m <271613388+Lucy77m@users.noreply.github.com>`；工作区无本机私密路径、个人隐私信息、真实 API Key 或真实 Webhook URL。
