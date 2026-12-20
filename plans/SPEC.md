# GlassNews 冻结规范与验收底线（`rust` 分支 · Rust v2）

> 更新：2026-12-21 · 基线：`v0.1.1`（`533579b`）· 进度见 [CURRENT.md](CURRENT.md) · 旧全量规范归档于 [SPEC_V011_LEGACY.md](archive/SPEC_V011_LEGACY.md)。

## 1. 定位与六项锁定决策

以 **Windows x64 优先** 重写 GlassNews：**100% 纯 Rust 心脏 + Tauri v2 精致大报皮肤**，对齐 `v0.1.1` 全家桶 1:1 功能，吸收 Rattle 式强契约与三层验证金字塔。

| # | 维度 | 锁定方案 |
| --- | --- | --- |
| 1 | 架构与颜值 | **10 `crates/` + `apps/gn-cli` + `apps/desktop-tauri`**（Tauri v2 / Windows WebView2），继承并打磨现有 `src/` React 19 + Tailwind v4 + `liquid-glass` 编辑大报 UI（目标包 ~8–15 MB、空闲内存 ~40–80 MB、冷启 <500ms） |
| 2 | 前端与契约 | 保留 `src/` 为现役前端，新增 `src/platform/tauri-adapter.ts`；用 **`tauri-specta`** 把旧 266 个字符串 IPC 收敛为 ~40 个强类型 Rust 领域命令与事件（编译期锁死 Rust ↔ TS 契约）；`electron/`、`android/`、`tests/fixtures/` 只读保留至 M5 |
| 3 | 原貌网页与 PDF | 仅点「原貌网页」时在 65% 栏按需挂载 **隔离 Child WebView2**（Tauri Multi-WebView + `profileIdentifier`，纯 `textContent` 滚屏双语/静音/`Ctrl+F`，开弹窗自动隐藏避让）；PDF 导出升级为纯 Rust **Typst** 印刷排版 |
| 4 | 持久层与凭据 | 全新 **SQLite `STRICT` Schema v1**（`rusqlite` bundled + WAL + FTS5，61 旧表归并九域，SQL 强约束 `time_trust`）+ 只读无损导入 `v0.1.1` v23/Backup v4（导出兼容 Backup v4）；独立目录 `%APPDATA%\GlassNews-Rust`；**Windows DPAPI** 保险箱（不读 Chromium `credentials.enc`） |
| 5 | 三层验证 | Tier 1 编译期契约 + `#![forbid(unsafe_code)]` + `tauri-specta` + `cargo-deny` + WebGL2 光学预算；Tier 2 `proptest` + 冻结黄金语料；Tier 3 **Kani** 形式化证明 K1–K4（WSL2/CI） |
| 6 | 平台与范围 | **Windows x64 优先**（M0–M5 垂直切片）；**Linux、macOS、Android 本轮冻结**（`crates/` 保持跨平台抽象） |

## 2. 产品、光学与安全硬禁忌

- **Zero-AI First**：基础拉取、聚合、8 档分类、阅读、免费直译、`Ctrl+K` 检索、头版/差异/溯源/传闻/副驾驶与外部评论一律免登录免 Key；`gn-intel` 物理禁止依赖 `gn-ai`；AI 推演合成内容必标「模拟推演 · 非真实发言」。
- **真数据与双网络**：默认「纯国内直连」27 源 100% 可用，可显式切换「全球全源」56 源（含国内 27）；11 套专业源包默认全关、99 条目录静态只读；禁空壳开关、生产 Mock 或伪刷新。
- **MIT 与合规**：`cargo-deny` 硬拒 GPL/AGPL/LGPL/未知许可；严禁绕过登录墙爬虫；外部评论仅 12 路公开只读；所有出站抓取与逐跳重定向强制解析后 SSRF 校验（禁私网豁免外的回环/链路本地/元数据/未指定/IPv4-mapped/带 userinfo/非 80·443 端口、≤3 跳）。
- **视觉与光学**：默认 `studio-white` + 3 套矿石亮色 + 可选 `charcoal-ink` 暖炭黑墨（禁纯 `#000000` 与赛博霓虹）；`src/components/liquid-glass/` 冻结零改动；同视口 `[data-glass-host] ≤ 8`，1440×900 与 1180×760 稳定后静止/非玻璃区移鼠 WebGL2 绘制 = 0；所有外图经本地自定义协议代理防 CORS 污染。
- **原貌网页隔离**：Child WebView2 绑定独立 `profileIdentifier`，后台采集器严禁读取其 Cookie；弹窗/`Ctrl+K` 打开时自动隐藏避免 Win32 Z-Order 遮挡；双语译文仅 `textContent` 注入。
- **隐私与 Backup v4**：导出走白名单 DTO，**绝不含**任何密钥/口令/令牌/Cookie/Webhook URL、`reading_history`、`external_comment_cache`、`text_embeddings_cache`、`stability_events`、`health_snapshots`、离线正文与图片；选题单/收藏/批注/实体纠偏/本地导入文档/离线快照受留存永久保护。
- **时间诚实与零作弊**：`observed_only`/`unknown` 在 SQL 层强制 `published_at_ms IS NULL`；冻结 600 对、R24 holdout、R25 封存集严格只读不偷看调参；未实测记 `NOT_RUN`，未达标记 `WARN_NOT_MET`。

## 3. `v0.1.1` 1:1 功能对齐总表（按域对照）

> 逐波细则与历史验收原句见 [SPEC_V011_LEGACY.md](archive/SPEC_V011_LEGACY.md)；具体 Crate 落地见 [architecture.md](../docs/design/rust-v2/architecture.md)。

| 领域 | 对齐内容（Zero-AI 优先） | 对应 Crate / 阶段 |
| --- | --- | --- |
| **1. 信源与网络** | 纯国内 27 / 全球 56 / 11 可选源包 / 99 报刊目录 / GitHub 零登录专栏；单源 `auto/direct/proxy` 仅传输故障单次换路（4xx/5xx/429 不换路）；解析后 SSRF；图片代理 | `gn-net` · `gn-ingest`（M1–M2） |
| **2. 阅读与翻译** | `4+1` 视图 + `65/35` 可拖拽分栏；多标签精读舱（≤6）；受控 `ArticleBlock[]` 正文（`dom_smoothie`）；4 类批注、Spotlight、阅读历史（≤2000）、`Ctrl+F`；免 Key 多路直译；12 路公开评论 + TTL 缓存；SAPI/local/Edge/OpenAI TTS 与播客睡眠定时；65% 隔离 Child WebView2 原貌网页+滚屏双语 | `gn-ingest` · `desktop-tauri`（M1, M3） |
| **3. 确定性情报** | 同题聚合 + 离线双语词典跨语同题；4-gram SimHash 转载折叠；R17 头版 5 条（≤3 要闻+≤2 变化）与保守 `report-diff`；R18 溯源与风声传闻观察室（头版隔离）；R15 生命周期/24h 爆发雷达/If-Then 规则；R16/R23 实体 30 天档案与人工合并/拆分可撤销纠偏；R20 本地证据副驾驶与五维覆盖盲点条 | `gn-intel`（M2–M3） |
| **4. 创作与导出** | R19 多素材选题单（留存保护）；公众号安全内联 HTML（0 `<a>`、0 `glassnews://`）、B 站分镜、小红书文案与 3:4 PNG 图卡；CSL-JSON/BibTeX/RIS/GB7714/APA7 引用；**Typst PDF**、零 JS HTML、Markdown、Vault 与思源回环直推 | `gn-export`（M3–M4） |
| **5. 生态与自动化** | R20 声明式无脚本网页监测与零 Key 主题搜索源；R21 FreshRSS/Miniflux 双向同步、OPML 2.0 嵌套树、WebDAV/本地文件夹 LWW+墓碑+`scrypt`/AES-256-GCM 同步；24h 调度与 7 天周报；TLS/STARTTLS SMTP；9 通道纯 HTTP Webhook；证书 Pinning 临时 LAN 直传 | `gn-ingest` · `gn-sync`（M4） |
| **6. 可选 AI 研判台** | 多方研判、趋势推演/模拟群体访谈（强制模拟标记）、选题单与副驾驶 BYOK/Ollama 追问（硬 Token 预算 + 引用 ID 白名单 + `AbortSignal`）、默认关闭的灰区 Embedding 重排与评论观点提炼 | `gn-ai`（M4） |
| **7. MCP 与 CLI** | 单二进制 `glassnews` CLI + Stdio / 默认关闭的 `127.0.0.1` HTTP MCP：**精确 51 Tools / 9 Resources / 7 Prompts**，常量时间 Bearer、`Host`/`Origin` 校验、限速 429 与硬脱敏 | `gn-mcp` · `gn-cli`（M1, M4） |
| **8. 稳态、四语与迁移** | 崩溃断路器（5 分钟 ≥3 次入安全模式）、异常退出哨兵、`quick_check` 恢复确认、迁移快照、健康面板与留存预览；`zh-CN/en-US/ja-JP/ko-KR` 四语等价、`uiScale` 90–130%、动效三态、焦点环与键盘速览流；`glassnews://` 只读深链；`v0.1.1` v23 & Backup v4 无损导入器 | `gn-db` · `desktop-tauri`（M4–M5） |

## 4. 三层验证底线与 P95 性能门槛

- **Tier 1**：业务 crate `#![forbid(unsafe_code)]`、6 个 Newtype 契约、`tauri-specta` 绑定一致、`cargo-deny` 0 GPL/AGPL、严格 Clippy、WebView2 光学门禁（宿主 ≤8 / 静止 0 绘制）。
- **Tier 2**：`proptest` 属性集（SSRF、时间、LWW 合并、Backup 零泄漏、`report-diff`、公众号 HTML）+ 冻结语料零作弊（600 对 P≥0.8883/R≥0.7952、R18 变化 P≥95%/R≥75%、R26 随机序稳定性 ≥0.92、244 源实网探针）。
- **Tier 3**：Kani 形式化证明 K1–K4（SSRF/IP、保护键校验、LWW+墓碑幂等交换、时间可信度不升格），于 WSL2/CI 执行。
- **P95 性能底线（ms）**：头版 ≤150 · 差异 ≤100 · 传闻 ≤150 · 溯源 ≤100 · 30 天趋势 ≤300 · `askLocalLibrary` ≤120 · 覆盖盲点 ≤15 · 选题单 ≤100 · 周报 ≤180 · 阅读统计 ≤80 · 同步合并 ≤60 · 大报 HTML ≤40。
