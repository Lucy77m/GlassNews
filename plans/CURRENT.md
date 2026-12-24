# GlassNews 当前状态 · `rust` 分支 · Rust v2

- **分支**：`rust`（自 `v0.1.1` / `533579b`）· [SPEC.md](SPEC.md) · [roadmap.md](../docs/design/rust-v2/roadmap.md)
- **阶段**：**M0 + M1 + M2 + M3 + M4 + M5 全部通过；Tier 3 Kani K1–K4 全绿，Windows NSIS/Portable/CLI/Skill 产物与审计就绪，旧 `electron/` 与 `android/` 已安全退役**

## M0 → M5 里程碑

| 阶段 | 目标 | 状态 |
| --- | --- | --- |
| 蓝图 | Tauri v2 + Rust Core 施工图与瘦身 | 完成（`d83d542`） |
| M0/W0 | 工具链/真窗/`tauri-specta`/Child WV2 PoC | 通过 |
| M1/W1 | `gn-domain`/`gn-vault`/`gn-db`/`gn-net` + K1/K4 | 通过 |
| M1/W2 | `gn-ingest` 27 国内源/`dom_smoothie`/直译/`gn-cli` | 通过 |
| M1/W3 | `tauri-adapter.ts` + M1 命令 + 每日自用真窗闭环 | 通过 |
| M2 | 全球 56 源/11 源包/99 目录/GitHub/`gn-intel` 确定性情报 + 冻结基准 | 通过 |
| M3 | 深读/高亮/历史/12 路评论/播客与 TTS/Typst PDF/Vault/思源/选题单/Backup v4/局域网传书 | 通过 |
| M4 | R20 监测/R21 同步订阅与通知/可选 `gn-ai`/`gn-mcp` 51·9·7/`v0.1.1` v23 无损导入 | 通过 |
| M5 | 稳态熔断/只读深链/便携模式/K1–K4/Rust CI/Windows NSIS & Portable 打包审计/退役旧 `electron/` & `android/` | 通过 |

## M5 实测（稳态自愈、只读深链与便携模式、Kani K1–K4、Windows 正式打包与审计）

- **稳态熔断、留存保护与快照自愈（`crates/gn-db/src/repo/stability.rs` + `apps/desktop-tauri/src/commands/stability_m5.rs`）**：实现 5 分钟 ≥3 次崩溃熔断器（持久化 `.crash-window.json` 自动入安全模式）、`.session-running` 异常退出哨兵（正常 `RunEvent::Exit` 清理）、`PRAGMA quick_check` + 回滚写探针、健康摘要与滚动快照（`stability_events` ≤500 / `health_snapshots` ≤400）、基于 `SAVEPOINT` 的无损留存预览与保护清理（永久保护 `topic_dossiers`/`dossier_items`/`article_highlights`/`topic_curation_overrides`/`local_imported_docs`/`offline_pinned=1`/工作台收藏）、`VACUUM INTO` 快照创建/列表/完整性校验与安全回滚，以及零密钥/零用户路径脱敏诊断包导出（JSON + Markdown）。
- **`glassnews://` 只读深链与 Windows 便携模式（`crates/gn-domain/src/deeplink.rs` + `crates/gn-db/src/conn.rs`）**：实现 8 路只读深链（`topic|dossier|entity|rumors|radar|search|article|clip`，严格拒绝 `../`、编码斜杠、userinfo、SSRF 与非 80/443 端口，`clip` 严禁静默写库）与冷启动 argv 排队；实现便携模式检测（`GLASSNEWS_PORTABLE` / `PORTABLE_EXECUTABLE_DIR` / `portable.flag`），便携版默认落盘 `<便携目录>\GlassNews-Data` 且**严格禁止写 Windows 注册表**。新增 17 条 M5 `tauri-specta` 命令与 2 条事件（共 **222 命令 + 4 事件**，自动生成 `src/platform/tauri-bindings.ts`）并在 `src/platform/tauri-adapter.ts` 全量接入 `bridge.stability`、`bridge.r23.deepLink`、`bridge.r23.diagnostics.exportBundle` 与 `getRuntimeCapabilities`。
- **Tier 3 Kani 形式化证明（WSL2 Ubuntu，Kani `0.68.0` / CBMC `6.11.0`，5/5 Harness 全绿，0/725 失败）**：
  - `K1`（`gn-net::ssrf` `prove_ssrf_ip_never_public`）：**0/106 失败**（`0.95s`）
  - `K2a`（`gn-domain::vault` `prove_protected_vault_key_validation`）：**0/236 失败**（`17.60s`）
  - `K2b`（`gn-domain::vault` `prove_protected_vault_key_oversized_rejected`）：**0/193 失败**（`1.53s`）
  - `K3`（`gn-sync::merge` `prove_lww_tombstone_merge_laws`）：**0/124 失败**（`2.13s`）
  - `K4`（`gn-domain::time` `prove_time_provenance_no_escalation`）：**0/66 失败**（`0.17s`）
- **Windows x64 正式打包、清单审计与 CI 收口（`dist-release-rust/`，未触碰冻结 `release/`，未打 tag/未签名/未推送）**：
  - 启用 `[profile.release]`（`opt-level = "s"` / `lto = "thin"` / `codegen-units = 1` / `strip = "symbols"`），配置 `apps/desktop-tauri/tauri.conf.json` NSIS 打包与四语安装器、打包 `LICENSE` / `THIRD_PARTY_NOTICES.md` / `licenses/NotoSansSC-OFL.txt`，更新 `THIRD_PARTY_NOTICES.md` 与 `.github/workflows/rust-v2-ci.yml`（含 Windows Rust 门禁与 Linux Kani K1–K4）。
  - 产物实测与 `SHA256SUMS.txt`（已用临时篡改样本验证 SHA-256 拒绝通过；便携包清单核验无 `.pdb`/`.map`/测试/夹具/凭据文件）：
    - `GlassNews_0.1.1_x64-setup.exe`（NSIS 安装包）：**19.86 MB**（`20,822,069` B，`WARN_NOT_MET` vs `8–15 MB` 理想值，主因为内置 Typst `0.15` 与 Noto Sans SC 字体；`sha256=0d6dd40d...`）
    - `GlassNews-0.1.1-win-x64-portable.zip`（便携包，含 `GlassNews.exe` `56.16 MB`、`glassnews-cli.exe` `12.13 MB`、`portable.flag` 与三份许可）：**30.19 MB**（`31,660,884` B，`sha256=017076a6...`）
    - `glassnews-0.1.1-win-x64-cli.exe`（单二进制 CLI/MCP）：**12.13 MB**（`12,716,544` B，`sha256=678eda27...`）
    - `glassnews-skill-0.1.1.zip`（Agent Skill 包，51/9/7）：**15,716 B**（`sha256=49081b93...`）
- **隔离真窗与 Release CLI 实测**：
  - 隔离 `GLASSNEWS_RUST_DATA_DIR` 启动 Release `glassnews-desktop.exe`：冷启至主窗口 HWND 可见 **`112 ms`**（达标 `<500ms`）；主进程内存 WorkingSet **`64.4 MB`** / Private **`27.75 MB`**（达标 `40–80 MB`），WebView2 子进程（6 个）WorkingSet **`410 MB`**（`WARN_NOT_MET`）；运行期创建 `.session-running` 哨兵且正常关闭（`WM_CLOSE`，退出码 `0`）后自动清理。
  - 便携目录（含 `portable.flag`）实测：自动落盘 `<便携目录>\GlassNews-Data\data\glassnews.db`，注册表 `HKCU\Software\Classes\glassnews` 零变更。
  - Release 单二进制 CLI 隔离空目录烟测：`source-directory` 返回 **99 条**目录（`ok=true`），`topics` 返回 `DB_UNAVAILABLE` 且零空库生成。
- **旧壳退役与仓内收口**：经用户确认，已安全退役删除 `electron/`、`android/`、`src/mobile/`、`src/core/`、`cli/` 及 `electron.vite.config.ts` / `electron-builder.yml` / `capacitor.config.ts` / `vite.mobile.config.ts` / `playwright.mobile.config.ts` / `.github/workflows/android-debug.yml`；保留现役桌面 `src/`（含冻结的 `src/components/liquid-glass/`）、只读 `tests/fixtures/`、`docs/`、`plans/`、`skills/` 与历史 `release/`；将 `scripts/generate-skill-docs.mjs` 单一事实源切换为 `crates/gn-mcp/src/registry.rs`，收口 `package.json`（移除 Electron/Capacitor 依赖并同步 `pnpm-lock.yaml`，包数 570 → 149）、`tsconfig.web.json` / `tsconfig.node.json` 与 `.github/workflows/ci.yml`（合并为统一 Rust v2 Windows + Linux Kani K1–K4 CI）。
- **全仓门禁（退役后复测）与未测项**：
  - 已通过：`cargo clippy --workspace --all-targets -- -D warnings`（0 警告）、`cargo deny check`（0 GPL/AGPL/LGPL/未知许可，advisories/bans/licenses/sources 全绿）、`cargo test --workspace`（**151/151 通过，0 失败，0 忽略**）、`cargo tree -p gn-intel -e normal --depth 1`（零依赖 `gn-ai`）、`tsc -p tsconfig.web.json --noEmit` & `tsc -p tsconfig.node.json --noEmit`（0 错误）、`vite build --config vite.tauri.config.ts`（`778ms`）、`check-i18n-coverage.mjs`（0 硬编码中文，365 个现役桌面文件）、`check-redline-coverage.mjs`（10 阶段/58 条目/60 句）、`generate-skill-docs.mjs --check`（51/9/7，源 `crates/gn-mcp/src/registry.rs`）、`check-frozen-clustering-hash.mjs`（冻结语料 SHA-256 完整）。
  - `NOT_RUN`：M5 全量 40 格 WebView2 UIA/Playwright 无障碍自动化矩阵（四语静态检查与 W3 5 纸面 WebGL2 0 绘制基线已建）；未执行 `git tag`、代码签名、建 Release 或推送远端。

## M4 实测（监测源、同步订阅、可选 AI、MCP 51·9·7 与 v0.1.1 无损导入验收）

- **数据层与 `v0.1.1` 无损导入器（`crates/gn-db`）**：补齐 M4 SQLite `STRICT` v1 仓储——网页监测源/主题搜索源（零明文密钥列）、订阅源/分组/同步账号/条目映射/Outbox/LWW 墓碑与同步记录、每日简报/每周复盘/规则命中/Webhook 投递审计、阅读统计/批量已读/失效源停用/库诊断/FTS5 重建，以及辩论/推演/群像访谈（SQL 强制 `is_synthetic = 1`）/失败用量/嵌入缓存与中断任务自愈；实现只读 `v0.1.1`（v13–v23）→ `STRICT` v1 单事务无损导入器（`import_v011_sqlite`），强制 R17 时间诚实与深度密钥剥离，逐表校验行数与 SHA-256，绝不触碰源库与 Electron `credentials.enc`（26/26 单测通过）。
- **R20 零脚本监测与搜索源（`crates/gn-ingest`）**：实现声明式网页监测（`dom_smoothie::dom_query` DOM 预览剥离 `<script>`/`<iframe>`/`<form>`/`on*=`/不安全链接/meta refresh、CSS 选择器测试与推断、SSRF 校验与 R17 时间）及主题搜索源（零 Key `bing-news-rss`/`google-news-rss`/`custom-rss-template` + 按需 BYOK `brave`/`custom-search-api`，拒绝 SSRF 与明文密钥模板；28/28 单测通过）。
- **R21 生态同步、简报、SMTP 与 9 渠道 Webhook（`crates/gn-sync`）**：实现 OPML 2.0 嵌套目录树导入导出、FreshRSS（Google Reader API）/Miniflux v1 双向同步与 Outbox 回写、`scrypt` + AES-256-GCM 端到端加密本地文件夹/WebDAV（ETag/If-Match + SSRF/私网守卫）同步、Zero-AI 确定性每日简报/ISO 7 天周报/24h 调度槽位、纯 Rust `tokio-rustls` TLS 465 / STARTTLS 587 SMTP（CRLF 注入拦截 + 2 MiB 上限），以及 9 渠道纯 HTTP Webhook（飞书/钉钉/企业微信/Telegram/Bark/ntfy/Discord/Slack/通用，HMAC-SHA256、SSRF、15s 冷却与零密钥审计；11/11 单测通过）。
- **严格可选 AI 层（新 crate `crates/gn-ai`，`#![forbid(unsafe_code)]`）**：实现 BYOK（`openai-compatible`/`anthropic`）与 `ollama` 探测/对话客户端、多视角辩论、舆情推演与群像访谈（强制注入「模拟推演 · 非真实发言」与 `is_synthetic = 1`）、证据约束 Copilot/选题/评论综合（硬 Token 预算、`[S1]`..`[Sn]` 引用白名单与 `AiAbortRegistry` 中断），以及默认关闭的灰区（`0.35..=0.75`）嵌入缓存重排；`cargo tree -p gn-intel -e normal --depth 1` 确认 `gn-intel` 零依赖 `gn-ai`（2/2 单测通过）。
- **单二进制 MCP 与 CLI（新 crate `crates/gn-mcp`，`#![forbid(unsafe_code)]` + `apps/gn-cli`）**：精确锁死 **51 Tools（37 读 / 11 写 / 1 Webhook 推送 / 2 AI）/ 9 Resources / 7 Prompts**，单测直接对比 `skills/glassnews-assistant/references/tools-and-cli.md` 逐名零漂移；支持 Stdio JSON-RPC 2.0 与默认关闭的 `127.0.0.1` 回环 HTTP（常量时间 Bearer、Host/Origin 校验、429 限流、`••••` 密钥脱敏、只读打开绝不生成空库或改 WAL）；扩展 `gn-cli` 接入 `mcp`/`mcp-call`/`import-v011` 与全量只读子命令，隔离临时目录烟测确认 `source-directory` 正常且 `topics` 返回 `DB_UNAVAILABLE` 且零空库生成（4/4 单测通过）。
- **桌面壳与前端适配（`apps/desktop-tauri` + `src/platform/tauri-adapter.ts`）**：新增 74 条 M4 强类型 `tauri-specta` 命令（共 **205 命令 + 2 事件**，自动生成 `src/platform/tauri-bindings.ts`），并在 `src/platform/tauri-adapter.ts` 完成 R20/R21/R22 评论综合/辩论与推演/Ollama 与模型探测/MCP 回环控制/自动化规则与 Webhook 接线。
- **全仓门禁与未测项**：
  - 已通过：`cargo test --workspace`（**143/143 通过，0 失败，0 忽略**）、`cargo clippy --workspace --all-targets -- -D warnings`（0 警告）、`cargo deny check`（advisories/bans/licenses/sources 全绿）、`tsc -p tsconfig.web.json --noEmit` & `tsc -p tsconfig.node.json --noEmit`（0 错误）、`vite build --config vite.tauri.config.ts`（1.59s）、`check-i18n-coverage.mjs`（0 硬编码中文）、`check-redline-coverage.mjs`（10 阶段/58 条目/60 句）、`generate-skill-docs.mjs --check`（51/9/7 同步）、`gn-cli` 隔离目录只读烟测。
  - 未运行（`NOT_RUN`）：M4 真窗 UIA 实测、外部真实账号联调（真实 SMTP/FreshRSS/Miniflux/WebDAV/9 渠道 Webhook 外推/付费 BYOK AI 调用）、真实历史用户库 `%APPDATA%\GlassNews` 导入（本轮仅用隔离合成 v23 库验证，绝不触碰用户真实目录）、WSL2 Kani K2/K3 证明（归属 M5 发行前闭环）。

## M3 实测（深读、12 路公开评论、导出与局域网传书验收）

- **数据层与 Backup v4（`crates/gn-db`）**：补齐 M3 SQLite `STRICT` v1 仓储——高亮（4 类 + FTS5）、阅读进度、阅读历史（访问计数/检索/单删/≤2000 裁剪）、离线固定缓存、本地文档导入（`.md`/`.html`/`.txt` ≤5 MiB）、保存搜索、播客进度、10 分钟外部评论缓存、选题单/条目/草稿与确定性 Zero-AI 选题包、Copilot 会话；`topic_dossiers.status` 与既有库自动升级补齐 `'researching'`；Backup v4 白名单导出与 v1–v4 导入深度剥离密钥/Webhook/历史/评论缓存，经 `proptest` 验证零密钥外泄。
- **12 路公开评论与 TTS（`crates/gn-ingest`）**：实现国内 6 路（V2EX/少数派/掘金/澎湃/懂球帝/B 站零 Cookie 零 WBI 诚实风控）+ 全球 6 路（HN 含按需讨论检索/Lobsters/DEV/Lemmy/GitHub/CommentRSS）公开只读评论与纯文本清洗（XSS/脚本/实体剥离、≤2000 字/≤120 条/≤3 层、R17 时间诚实），登录墙平台诚实降级 `login_wall`；实现 `system`/`local-tts`（默认回环、可选局域网开关、硬拒云元数据与 link-local）/`openai-tts`/`edge-online`（HTTPS 公网 SSRF 校验、4000 字/15 MiB 上限、报错凭据脱敏）。
- **Zero-AI 证据助手与五维透镜（`crates/gn-intel`）**：新增 `ask_local_library`（`[S1]`..`[Sn]` 引用、转载折叠、时间线、传闻与未知时间提示）与 `get_topic_coverage` 五维覆盖率/盲区计算，单测满足 ≤120ms / ≤15ms 预算，`cargo tree -p gn-intel -e normal --depth 1` 确认零依赖 `gn-ai`。
- **导出引擎（新 crate `crates/gn-export`，`#![forbid(unsafe_code)]`）**：纯 Rust Typst `0.15`（`typst`/`typst-layout`/`typst-pdf`）加载 Windows 中英字体编译真实单篇/大报 `%PDF-`；5 纸面零 JS HTML（≤40ms）；微信安全 HTML（`proptest` 验证 0 `<a>`/0 `glassnews://`/0 `<script>`/0 `on*=`）；CSL-JSON/BibTeX/RIS/GB/T 7714/APA 7/B 站分镜/小红书文案；纯 Rust `tiny-skia`+`ab_glyph` 1080×1440 3:4 卡片 PNG；本地 Markdown Vault（Windows 保留名/路径穿越/`glassnews_id` 归属守卫/原子写）；思源笔记严格回环 `127.0.0.1`/`localhost`/`[::1]` 推送（禁重定向、Token 走 `gn-vault`）。
- **局域网传书与 `.gnxfer`（新 crate `crates/gn-sync`，`#![forbid(unsafe_code)]`）**：RFC1918/Tailscale 私网 IPv4 校验、一次性 ECDSA P-256 自签证书 + SHA-256 指纹、`gnpair://v1` 配对码与 QR SVG、临时 TLS HTTPS 服务（首次同步完成或 5 分钟 TTL 自动销毁）、与既有协议兼容的 PBKDF2-HMAC-SHA256 + AES-256-GCM AAD 加密 `.gnxfer`（`GNXFER/1`）迁移包，以及 LWW + 墓碑确定性合并 `proptest`（幂等/交换/结合律）。
- **桌面壳与前端适配（`apps/desktop-tauri` + `src/platform/tauri-adapter.ts`）**：新增 77 条 M3 强类型 `tauri-specta` 命令（共 **131 命令 + 2 事件**，自动生成 `src/platform/tauri-bindings.ts`）；Child WebView2 补齐前进/后退/回顶/页内查找与纯 `textContent` 双语注入（含 `generation` 防竞态、零 `innerHTML`）；`tauri-adapter.ts` 全量接入深读/高亮/历史/离线/本地文档/保存搜索/音频/12 路评论/TTS/Copilot/五维透镜/选题单/PDF/HTML/Vault/思源/PNG/Backup v4/局域网传书。
- **全仓门禁与未测项**：
  - 已通过：`cargo test --workspace`（**124/124 通过，0 忽略**）、`cargo clippy --workspace --all-targets -- -D warnings`（0 警告）、`cargo deny check`（advisories/bans/licenses/sources 全绿；`deny.toml` 仅放行 `ar_archive_writer` `Apache-2.0 WITH LLVM-exception` 并对 `typst-library -> hayagriva -> citationberg -> quick-xml 0.38.4` 两项上游未达路径 `RUSTSEC-2026-0194`/`0195` 做定向豁免）、`tsc -p tsconfig.web.json --noEmit`、`vite build --config vite.tauri.config.ts`（5.20s）、`check-i18n-coverage.mjs`（0 硬编码中文）、`check-redline-coverage.mjs`（10 阶段/58 条目/60 句）。
  - 未运行（`NOT_RUN`）：M3 真窗 UIA / 40 格光学实测（M1 W3 已建立真窗基线）、12 路外部评论实网在线探针（本轮已覆盖全部 12 路离线路由/解析/清洗/SSRF/登录墙单测）。

## M2 实测摘要（全量信源池 + `gn-intel` 确定性情报）

- **全量信源池（`crates/gn-ingest`）**：56 默认全球源（27 国内 + 5 全球原生 + 24 全球 RSS）、6 可选国内原生、11 套默认全关可选源包（3 源包适配器 + 53 RSS）、99 条静态报刊目录、零登录 `GitHub 开源`（榜单/搜索/README `gnimg` 代理/Releases）、单源路由偏好（`auto/direct/proxy`）；244 源只读实网探针（`gn-cli probe-all --tier all --concurrency 12 --timeout-secs 12`）：**233/244 通过（5,149 条真数据，16.6s）**，**56/56 默认源（27 国内 + 29 全球）100% 通过**，`obs_null_ok=true`、`time_policy_ok=true`；11 项可选/目录源失败（4 项长播客/长订阅 RSS 超 2 MB 上限、2 项 `leiphone` 上游 502、2 项 `cyzone` 空 XML、2 项 `schneier` 非规范 XML、1 项可选 `smzdm` 解析失败，均保留现场不删源）。
- **Zero-AI 情报核（`crates/gn-intel`，`#![forbid(unsafe_code)]`，`cargo tree -p gn-intel` 零依赖 `gn-ai`）**：双语本体与语言学/IR 特征、离线内嵌 3,328 双语实体 + 动词家族词典、`CandidateIndex` 倒排索引、4-gram SimHash 转载折叠与中立溯源、R17 5 条头版与保守 `report-diff`（4 组 `proptest`）、R18 传闻观察室与未证实隔离、R15 生命周期徽章/传播时间线/24h 突发雷达/本地 If-Then 规则、R16/R23 7/30 天实体档案与可撤销人工归并/拆分/重聚回放。
- **桌面与 CLI 接线**：`desktop-tauri` 新增 18 条 M2 强类型 `tauri-specta` 命令（共 54 命令 + 2 事件，自动生成 `src/platform/tauri-bindings.ts`），`src/platform/tauri-adapter.ts` 全量接入 `frontPage`/`provenance`/`progress.setEvidenceExclusion`/`r23.entityProfile`/`r23.curation`/`github`/`getTopicTimeline`/`getBurstRadar`/`reclusterRecent`/`setSourceProxyMode`；`gn-cli` 补齐 `probe-all`/`front-page`/`rumors`/`radar`/`entity-profile`/`recluster`。
- **冻结基准回归（`crates/gn-intel/tests/frozen_benchmarks.rs`，`tests/fixtures/` 零修改）**：
  - `clustering-golden.json`：**66/66（100%）**；300 衍生回归 **P=1.0000 / R=1.0000 / F1=1.0000**；分类 **32/32（100%）**。
  - `r17-corpus` 冻结 600 对：**TP=167 FP=21 FN=43 TN=369（P=0.8883 / R=0.7952 / F1=0.8392）**，全部 13 语对逐项对齐 `v0.1.1` 基线（`zh-zh` 1.0000/1.0000、`en-en` 0.8844/0.7887、`en-zh` 1.0000/1.0000）；原 97%/90% 目标如实记 `WARN_NOT_MET`。
  - `r18-change-corpus` 315 变化对：**TP=115 FP=0 FN=0 TN=200（P=1.0000 / R=1.0000）**（门禁 ≥95%/75%）。
  - `r24-xlingual`（只读评估）：dev `210 对 P=0.8548 / R=0.5000`；holdout `70 对 P=0.9000 / R=0.3000`。
  - `r25-xlingual` 封存集（只读未调参）：dev `178 对 P=0.6774 / R=0.2360`；holdout `within48h` `176 对 P=0.8125 / R=0.2889`（`WARN_NOT_MET` vs 0.95/0.40）、`contentOnly` `P=0.7714 / R=0.3000`。
  - `r26-cluster-benchmark`：**B-Cubed P=0.9368 / R=0.9415 / F1=0.9392**；10 种子随机入库顺序稳定性 **min F1=0.9882**（门禁 ≥0.92）；早报黑洞与链式桥接 **0 误并**。
- **M2 P95 性能（Release，180 议题 / 540 信源 / 25 轮）**：头版概览 **2.52ms**（≤150ms）、单事件 diff **<0.01ms**（≤100ms）、传闻列表 **0.47ms**（≤150ms）、溯源证据包 **0.17ms**（≤100ms）、30 天实体档案 **2.84ms**（≤300ms）。
- **全仓门禁**：`cargo check/test --workspace`（**103/103 通过**）、`cargo clippy --workspace --all-targets -- -D warnings`、`cargo deny check`（advisories/bans/licenses/sources 全绿）、`tsc`、`vite build:tauri`（1.12s）、`verify:i18n`（0 硬编码中文）、`check-redline-coverage.mjs` 全绿；M2 未启动真窗 UIA 实测（`NOT_RUN`，M1 W3 已测真窗基线）。

## W3 实测摘要（M0 + M1 基线）

- **真窗（Release `glassnews-desktop.exe` `26.72 MB`，隔离 `GLASSNEWS_RUST_DATA_DIR`）**：冷启 `732–824ms`（`WARN_NOT_MET` vs `<500ms`）；内存主进程 `62.4–64.7 MB`、WebView2 `397.0–438.2 MB`（`WARN_NOT_MET`）；0 控制台/页面报错；27/27 零 Key 同步、`Ctrl+K` FTS5 `0.54ms`、`gnimg` `canvasUntainted=true`、5 纸面与 `[data-glass-host]=5`（静止/移鼠 WebGL2 绘制 `0`）、Child WV2 隔离与清会话均通过；WSL2 Kani K4（0/66）& K1（0/106）通过。

## 边界与下一步

- **冻结**：`src/components/liquid-glass/`、`tests/fixtures/`、`release/`、`main`、`v0.1.1`、`origin/shalong`；`plans/` 顶层严格 2 份（`SPEC.md`、`CURRENT.md`）。
- **下一步**：Rust v2 `M0–M5` 全里程碑已完成。如需在 `rust` 分支提交改动、打发行标签或推送远端，请明确指示。
