# GlassNews Rust v2 — 架构与 Workspace（Tauri v2 + Rust Core）

> 上级规范：[SPEC.md](../../../plans/SPEC.md) · 相关：[数据库与迁移](schema-and-migration.md) · [三层验证护栏](verification-and-rattle-guardrails.md) · [路线图](roadmap.md)

## 1. 同仓拓扑与分层布局

根目录新增 Cargo Workspace（`Cargo.toml`、`Cargo.lock`、`deny.toml`、`.cargo/config.toml`、`crates/`、`apps/`）；`src/` 保留为**现役 React 19 + Tailwind v4 + `liquid-glass` 前端**（仅新增 `src/platform/tauri-adapter.ts` 与 `tauri-specta` 生成的 `src/platform/tauri-bindings.ts`）；`electron/`、`android/`、`tests/fixtures/` 只读保留至 M5 退役 `electron/`。

```text
GlassNews-Rust/
├── Cargo.toml                  # Workspace 统一版本、依赖与 Clippy lint
├── deny.toml                   # cargo-deny MIT 协议防火墙与安全通告
├── .cargo/config.toml          # Windows MSVC lld 链接器加速
├── src/                        # 现役编辑大报前端（liquid-glass/ 冻结零改动）
│   └── platform/
│       ├── tauri-adapter.ts    # 对接 Tauri v2 强类型命令与事件
│       └── tauri-bindings.ts   # tauri-specta 自动生成（禁手改）
├── crates/
│   ├── gn-domain/              # 零 IO：领域模型、Newtype 契约、Backup v4 类型、统一错误
│   ├── gn-vault/               # Windows 原生 DPAPI / Credential Manager 保险箱
│   ├── gn-db/                  # SQLite STRICT v1 (rusqlite + WAL + FTS5) + v0.1.1 导入器
│   ├── gn-net/                 # reqwest + tokio + 解析后 SSRF 护栏 + 单源路由 + 图片代理
│   ├── gn-ingest/              # 29 CN + 8 Global 适配器、feed-rs、dom_smoothie、12 评论、监测/搜索源、免费直译
│   ├── gn-intel/               # 聚类、双语词典、SimHash、R17 头版/差异、R18 溯源/传闻、R15 雷达/规则、R20 副驾驶
│   ├── gn-export/              # Typst PDF、零 JS HTML、公众号安全 HTML、3:4 PNG 图卡、学术引用、Vault/思源
│   ├── gn-sync/                # WebDAV/本地文件夹 LWW+墓碑+E2E、FreshRSS/Miniflux、Webhook、SMTP、LAN 直传
│   ├── gn-ai/                  # 严格可选 BYOK/Ollama：研判、推演、选题单/副驾驶 AI、灰区 Embedding
│   └── gn-mcp/                 # 单二进制 Stdio + 127.0.0.1 HTTP MCP（51 Tools / 9 Resources / 7 Prompts）
└── apps/
    ├── gn-cli/                 # 单二进制 `glassnews` CLI
    └── desktop-tauri/          # Tauri v2 (Windows WebView2) 薄壳、tauri-specta、自定义图片协议、Child WebView2
```

### 1.1 Crate 依赖 DAG

```mermaid
flowchart TD
    ui["src/ (React 19 + Tailwind v4 + Liquid Glass)"]
    tauri["apps/desktop-tauri (Tauri v2 + tauri-specta + Child WebView2)"]
    cli["apps/gn-cli (单二进制 CLI)"]
    mcp["gn-mcp (51 Tools / 9 Resources / 7 Prompts)"]
    ai["gn-ai (可选 BYOK / Ollama / Embedding)"]
    sync["gn-sync (WebDAV / LWW / FreshRSS / Webhook / SMTP)"]
    export["gn-export (Typst PDF / HTML / 3:4 图卡 / 引用)"]
    intel["gn-intel (聚类 / 差异 / 溯源 / 传闻 / 规则)"]
    ingest["gn-ingest (热榜 / RSS / 正文 / 评论 / 直译)"]
    net["gn-net (SSRF / 单源路由 / 图片代理)"]
    db["gn-db (SQLite STRICT v1 / FTS5 / 导入器)"]
    vault["gn-vault (Windows DPAPI)"]
    domain["gn-domain (零 IO / 类型契约)"]

    ui -- "tauri-specta 类型绑定" --> tauri
    ui -. "gnimg:// 本地协议" .-> tauri
    tauri --> mcp
    tauri --> db
    tauri --> ingest
    tauri --> intel
    tauri --> export
    tauri --> sync
    tauri --> ai
    tauri --> vault
    cli --> mcp
    cli --> db
    cli --> ingest
    cli --> intel
    mcp --> domain
    mcp --> db
    mcp --> intel
    mcp --> ingest
    mcp --> export
    mcp --> sync
    mcp --> ai
    mcp --> vault
    ai --> domain
    ai --> net
    ai --> vault
    ai --> db
    sync --> domain
    sync --> db
    sync --> net
    sync --> vault
    export --> domain
    export --> db
    export --> vault
    intel --> domain
    intel --> db
    ingest --> domain
    ingest --> net
    net --> domain
    db --> domain
    vault --> domain
```

> 硬约束：`gn-domain` 零 IO；**`gn-intel` 物理禁止依赖 `gn-ai`**，从编译期依赖图焊死 Zero-AI First。

## 2. Crate 选型与 `unsafe` 边界

| Crate | 核心依赖（全员过 `cargo-deny` 宽松协议） | `unsafe` |
| --- | --- | --- |
| `gn-domain` | `serde`、`specta`、`uuid`、`time`、`url`、`thiserror` | `#![forbid(unsafe_code)]` |
| `gn-vault` | Windows DPAPI / `CredWriteW`（`windows` crate，最小封装） | 仅 OS 边界模块允许 |
| `gn-db` | `rusqlite`（bundled + FTS5 + `STRICT`）、`sha2`、`flate2` | `#![forbid(unsafe_code)]` |
| `gn-net` | `reqwest`（`rustls-tls`、自定义 `Resolve` 做解析后 SSRF 复核）、`tokio`、`governor` | `#![forbid(unsafe_code)]` |
| `gn-ingest` | `feed-rs`、`dom_smoothie`（MIT，底层 `html5ever`+`dom_query`）、`scraper`、`encoding_rs`、`quick-xml` | `#![forbid(unsafe_code)]` |
| `gn-intel` | 纯 Rust 数据结构 + `include_bytes!` 静态离线双语实体/动词词典 | `#![forbid(unsafe_code)]` |
| `gn-export` | `typst` / `typst-pdf`、`tiny-skia`/`ab_glyph`/`image`（3:4 图卡）、`ammonia` / 受控转义 | `#![forbid(unsafe_code)]` |
| `gn-sync` | `scrypt`、`aes-gcm`、`rustls`、`lettre`、`rcgen`（临时 LAN 证书 Pinning）、`axum` | `#![forbid(unsafe_code)]` |
| `gn-ai` | `reqwest`（SSE + `CancellationToken`）、硬 Token 预算、引用 ID 白名单 | `#![forbid(unsafe_code)]` |
| `gn-mcp` | `axum`（仅 `127.0.0.1`、默认关、常量时间 Bearer、`Host`/`Origin` 校验、429）+ Stdio JSON-RPC 2.0 | `#![forbid(unsafe_code)]` |
| `apps/gn-cli` | `clap`、只读 DB 打开与标准错误码 `DB_BUSY`/`DB_UNAVAILABLE`/`SCHEMA_NEWER_THAN_SUPPORTED` | `#![forbid(unsafe_code)]` |
| `apps/desktop-tauri` | `tauri` v2（`unstable` Multi-WebView）、`tauri-specta`、`tauri-plugin-*`（单实例/深链/对话框/通知） | 仅 Win32 必要薄桥允许 |

## 3. 从 266 个字符串 IPC 到 ~40 个 `tauri-specta` 领域命令

- **内部收敛**：通过 `tauri-specta` 在 `apps/desktop-tauri` 定义 8 组强类型命令模块（`source`、`intel`、`reader`、`dossier`、`sync`、`ai`、`settings_vault`、`stability`），共计 **~40 个强类型命令 + 类型化进度事件**，编译/测试期自动生成并核对 `src/platform/tauri-bindings.ts`，由 `src/platform/tauri-adapter.ts` 适配给现有 `src/platform/` 调用方。彻底消除字符串通道拼错与前后端类型漂移。
- **外部协议 100% 兼容**：MCP 保持 **51 Tools / 9 Resources / 7 Prompts**（对齐 `electron/mcp/handlers/` 8 域）；CLI 保持 `glassnews`；Backup v4 可逆兼容；深链保持 `glassnews://` 只读路由（`topic|dossier|entity|rumors|radar|search|article|clip`，`clip` 禁静默写库）。

## 4. Windows WebView2 关键工程设计

| 关键点 | 设计与防护 |
| --- | --- |
| **WebGL2 `liquid-glass` 与 CORS 图片代理** | 保留 `src/components/liquid-glass/` 原样冻结；在 `apps/desktop-tauri` 注册自定义协议（如 `gnimg://`）经 `gn-net` 代理转发外图并带严格 SSRF 与缓存，避免跨域图片污染 WebGL2 折射画布；M0 首时间实测 1440×900 / 1180×760 静止与非玻璃区移鼠 WebGL2 绘制 = 0 |
| **65% 隔离 Child WebView2（原貌网页）** | 使用 Tauri v2 `unstable` Multi-WebView + WebView2 `profileIdentifier`（独立 Cookie/Storage 分区，严禁后台采集器读取）。仅在用户切到「原貌网页」时创建/显示；前端模态框、`Ctrl+K`、抽屉打开时通过统一协调钩子立即隐藏 Child WebView2（关闭即恢复），彻底规避 Win32 子 HWND 遮挡浮层。滚屏双语对照以纯 `textContent` 注入、`generation` 取消，支持一键静音与 `Ctrl+F` |
| **Typst 纯 Rust PDF 导出** | 替代 Electron 隐藏窗口 `printToPDF`，由 `gn-export` 直接把结构化大报/单篇数据排版为印刷级 PDF，零浏览器进程开销、零脚本执行面 |
| **构建性能与体量** | `.cargo/config.toml` 配置 `lld` 链接器；`[profile.dev.package."*"] opt-level = 1`；目标安装包 ~8–15 MB、空闲内存 ~40–80 MB、冷启 <500ms |
| **多端冻结与未来预留** | Linux/macOS/Android 本轮冻结；`crates/` 除 `gn-vault` DPAPI 外全员零 OS API 耦合，Windows 专属代码（DPAPI、SAPI、托盘、Mica、Child WebView2 避让）收敛在 `#[cfg(target_os = "windows")]` 下 |
