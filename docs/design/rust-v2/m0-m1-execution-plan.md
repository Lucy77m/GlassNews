# GlassNews Rust v2 — M0 + M1 Codex 执行计划（Pre-Wave + W0–W3）

> 上级规范：[SPEC.md](../../../plans/SPEC.md) · 状态账本：[CURRENT.md](../../../plans/CURRENT.md) · 架构：[architecture.md](architecture.md) · Schema：[schema-and-migration.md](schema-and-migration.md) · 三层验证：[verification-and-rattle-guardrails.md](verification-and-rattle-guardrails.md) · 总路线：[roadmap.md](roadmap.md)  
> 适用范围：仅 `rust` 分支（`D:\GlassNews-Rust`），目标为交付 **Windows x64 首个可每日自用的 Rust Core + Tauri v2（WebView2）真实闭环**（纯国内 27 源 + `STRICT` Schema v1 + DPAPI + SSRF + `dom_smoothie` + 免费直译 + `gn-cli` + Kani K1/K4 全绿）。M2–M5 留待下一轮派发。

---

## 1. 已核实本机基线与 D 盘 / WSL2 安装规程

### 1.1 本机已就绪项（2026-12-21 实测）

| 项目 | 实测状态 |
| --- | --- |
| 工作目录 / 分支 | `D:\GlassNews-Rust` · `rust`（分叉自 `v0.1.1` / `533579b`） |
| 磁盘可用空间 | `C:` **42.24 GB** · `D:` **458.37 GB**（`D:\dev` 尚不存在） |
| Node / pnpm / winget | Node `v24.14.1` · pnpm `11.2.2` · winget `v1.30.320` |
| C++ 编译工具链 | **Visual Studio 18 (2026) BuildTools** · MSVC `14.50.35717`（`C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\VC\Tools\MSVC\14.50.35717\bin\Hostx64\x64\cl.exe`）+ Windows Kits 10 SDK |
| WebView2 Runtime | `Microsoft Edge WebView2 Runtime 159.0.4402.72` |
| WSL2 | `Ubuntu`（`x86_64`，`/usr/bin/gcc` 已装，虚拟盘可用 948 GB） |

### 1.2 缺失工具链（已授权 Codex 在 W0 安装，**强制落盘 D 盘**）

> **C 盘禁令**：严禁把 `rustup`、`cargo` 缓存或下载包塞进 `C:\Users\admin\.rustup` 或 `.cargo`。必须先设定持久化用户环境变量再安装！

```powershell
# 1. 创建 D 盘目录并设置持久化用户环境变量（PowerShell 7）
New-Item -ItemType Directory -Force -Path 'D:\dev\rustup', 'D:\dev\cargo' | Out-Null
[Environment]::SetEnvironmentVariable('RUSTUP_HOME', 'D:\dev\rustup', 'User')
[Environment]::SetEnvironmentVariable('CARGO_HOME', 'D:\dev\cargo', 'User')
$userPath = [Environment]::GetEnvironmentVariable('Path', 'User')
if ($userPath -notlike '*D:\dev\cargo\bin*') {
  [Environment]::SetEnvironmentVariable('Path', "D:\dev\cargo\bin;$userPath", 'User')
}
$env:RUSTUP_HOME = 'D:\dev\rustup'
$env:CARGO_HOME  = 'D:\dev\cargo'
$env:Path        = "D:\dev\cargo\bin;$env:Path"

# 2. 官方 rustup-init 安装 stable x86_64-pc-windows-msvc（不自动改系统环境、跳过额外 VS 提示）
Invoke-WebRequest -Uri 'https://static.rust-lang.org/rustup/dist/x86_64-pc-windows-msvc/rustup-init.exe' -OutFile 'D:\dev\rustup-init.exe'
& 'D:\dev\rustup-init.exe' -y --no-modify-path --default-toolchain stable --default-host x86_64-pc-windows-msvc --profile minimal
Remove-Item 'D:\dev\rustup-init.exe' -Force

# 3. 补齐 clippy / rustfmt 与 cargo-deny / tauri-cli (^2)
rustup component add clippy rustfmt
cargo install cargo-deny --locked
cargo install tauri-cli --version '^2' --locked

# 4. 验证路径全部在 D 盘
rustup show home; cargo --version; rustc --version; cargo deny --version; cargo tauri --version
```

- **MSVC 14.50 排雷**：VS 18 (2026) BuildTools 较新，若 `rustc` 或 `cc-rs` 未自动定位 `link.exe`/`cl.exe`，先在构建脚本中通过 `vswhere`/固定路径导入 `C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\VC\Auxiliary\Build\vcvars64.bat` 再测最小 `cargo build`。若导入 `vcvars64.bat` 后仍链接失败，**立即 HARD STOP 汇报**。
- **可选 `lld`**：若本机无 `lld-link`，不要为了 `lld` 安装额外数 GB 组件；改在 `.cargo/config.toml` 中按存在性启用，默认先用 MSVC `link.exe` 保证一次跑通。
- **WSL2 Ubuntu 安装 Rust + Kani（W0 执行）**：

```bash
wsl.exe -d Ubuntu -- bash -lc '
  set -e
  if ! command -v cargo >/dev/null 2>&1; then
    curl --proto "=https" --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --default-toolchain stable --profile minimal
  fi
  source "$HOME/.cargo/env"
  cargo install --locked kani-verifier
  cargo kani setup
  cargo kani --version
'
```

---

## 2. 硬边界、Git 纪律与停点红线

### 2.1 允许与禁止清单

| 类别 | 明确规则 |
| --- | --- |
| **允许提交并推送** | 每波全部门禁通过后，在本地 `rust` 分支按波 `git commit`（常规清晰提交信息）并 `git push origin rust` |
| **严格禁止 Git 操作** | 严禁 `git tag`、建 GitHub Release、`git push --force`、重写历史、切换/改动 `main`、`mobile`、`origin/shalong`、`backup/*` |
| **严格只读目录/文件** | `electron/`、`android/`、`src/components/liquid-glass/`、`tests/fixtures/`、`release/`、`docs/assets/social-preview.miora`（原样未跟踪不读不动） |
| **仓库卫生** | `plans/` 根目录严格仅保留 `SPEC.md` 与 `CURRENT.md`；冷启动 3 文件合计保持 `< 15.5 KB` |
| **诚实与零作弊** | 严禁生产 Mock 假新闻、伪刷新、空壳开关；严禁放宽 `cargo-deny` 许可白名单、`forbid(unsafe_code)`、Clippy lint、`[data-glass-host] ≤ 8` 或静止 WebGL2 绘制 = 0；严禁篡改 `tests/fixtures/` |

### 2.2 必须立即停手汇报的 6 条 HARD STOP 条件

1. 导入 `vcvars64.bat` 后仍出现 **MSVC 14.50 / Windows SDK 链接失败**；
2. `cargo deny check` 发现无法替换为宽松许可替代品的 **GPL / AGPL / LGPL / 未知许可** 或严重未修漏洞；
3. Windows WebView2 真窗实测 **`[data-glass-host] > 8`** 或 **1440×900 / 1180×760 稳定后静止 / 非玻璃区移鼠 WebGL2 绘制 > 0**；
4. 国内 27 源实网只读探针出现大面积网络阻断/代理超时，无法区分真实现缺陷与环境故障；
5. **WSL2 Kani K1/K4** 安装受阻或产生无法立即修正的反例；
6. `git diff -- electron/ android/ src/components/liquid-glass/ tests/fixtures/` 非空。

---

## 3. 已核实代码接缝与 27 默认国内源清单

### 3.1 前端 `src/platform/` 唯一接缝

全仓 `src/` 仅以下 **12 个文件 + `src/env.d.ts`** 引用 `window.glassNewsDesktop`，所有 Views / Components 均与 Electron 零直接耦合：
- 入口与类型：`src/platform/index.ts`、`src/platform/types.ts`、`src/platform/electron-adapter.ts`、`src/env.d.ts`
- 工具与子桥：`src/platform/save-generated-file.ts`、`src/platform/stability.ts`、`src/platform/front-page-bridge.ts`、`src/platform/progress-bridge.ts`、`src/platform/provenance-bridge.ts`、`src/platform/dossier-bridge.ts`、`src/platform/r20-bridge.ts`、`src/platform/r21-bridge.ts`、`src/platform/r22-bridge.ts`、`src/platform/r23-bridge.ts`
- 现有构建入口：`index.html`（已含 `@layer properties, theme, base, gn-components, utilities;`）与 `src/main.tsx`；目前**无** `vite.tauri.config.ts`。

### 3.2 精确 27 个默认国内源（取自 `tests/fixtures/sources-probe.json`，`tier='cn-direct' && enabled=true`）

| 类别 | 数量 | 源 ID（必须 1:1 对齐时间策略与 `expectedDomains`） |
| --- | ---: | --- |
| `observation-only` 原生榜单（**强制 `TrustedTimestamp::ObservedOnly`，`published_at_ms IS NULL`**） | 5 | `weibo`、`baidu`、`toutiao`、`douyin`、`hupu` |
| `source-declared` 原生适配器 | 17 | `dongqiudi`、`cls`、`thepaper`、`zhihu`、`bilibili`、`ithome`、`sspai`、`juejin`、`qbitai`、`aibase`、`wallstreetcn`、`qqnews`、`netease`、`kr36`、`jin10`、`ifeng`、`tieba` |
| `source-declared` RSS/Atom（`feed-rs`） | 5 | `chinanews-sport`、`ifanr`、`infoq-cn`、`yystv`、`gcores` |

> 实现时逐一对照只读参考 `electron/backend/sources/cn/<id>.ts` 与 `tests/fixtures/sources-probe.json` 的真实 URL、`expectedDomains` 与 `timePolicy`，严禁凭印象猜测接口。

---

## 4. 分波施工方案（Pre-Wave + W0 → W3）

### Pre-Wave · 提交蓝图基线并推送 `origin/rust`
- 核对 `git branch --show-current` 为 `rust` 且 `git status --short` 仅含文档改动（`AGENTS.md`、`plans/*`、`docs/design/rust-v2/*`）。
- 运行 `node scripts/check-redline-coverage.mjs` 确认 `PASS`。
- 提交：`docs(rust-v2): lock Tauri v2 blueprint, slim cold-start docs, and add M0-M1 plan`，并 `git push origin rust`。

---

### W0 · 工具链（D 盘 + WSL2 Kani）+ Workspace + Tauri v2 真窗 & Child WebView2 PoC

**新增 / 修改文件**：
- `[NEW]` `Cargo.toml`（Workspace 成员：`crates/gn-domain`、`crates/gn-vault`、`crates/gn-db`、`crates/gn-net`、`crates/gn-ingest`、`apps/gn-cli`、`apps/desktop-tauri`；统一 `[workspace.lints]`：`unsafe_code = "forbid"`、`clippy::unwrap_used = "deny"`、`clippy::panic = "deny"`、`clippy::todo = "deny"`；`[profile.dev.package."*"] opt-level = 1`）
- `[NEW]` `deny.toml`（允许 `MIT` / `Apache-2.0` / `ISC` / `BSD-2-Clause` / `BSD-3-Clause` / `Unicode-3.0` / `Zlib` / `CC0-1.0` / `OFL-1.1`；硬拒 `GPL-*` / `AGPL-*` / `LGPL-*`）
- `[NEW]` `.cargo/config.toml`（Windows MSVC 构建设置；仅在本机确认存在 `lld-link` 时启用）
- `[NEW]` `vite.tauri.config.ts`（复用 `index.html`、`@/` alias、`@vitejs/plugin-react`、`@tailwindcss/vite` 与 `manualChunks`，输出 `dist-tauri/`，**不动** `electron.vite.config.ts`）
- `[MODIFY]` `package.json`（仅增最小 Tauri 脚本：`dev:tauri`、`build:tauri`、`tauri:check`，**不删改**任何现有脚本或依赖）
- `[NEW]` `crates/{gn-domain,gn-vault,gn-db,gn-net,gn-ingest}/Cargo.toml` & `src/lib.rs`、`apps/gn-cli/Cargo.toml` & `src/main.rs`（最小编译骨架）
- `[NEW]` `apps/desktop-tauri/{Cargo.toml,build.rs,tauri.conf.json,capabilities/default.json,src/main.rs,src/lib.rs,src/webview_poc.rs}`
  - **`tauri-specta` 精确钉死**：使用 `=` 锁定同一批 RC 版本（如 `specta = "=2.0.0-rc.27"`、`specta-typescript = "0.0.14"`、`tauri-specta = { version = "=2.0.0-rc.27", features = ["derive", "typescript"] }`；若 crates.io 有更新兼容 RC，必须保持 `specta` 与 `tauri-specta` 同 RC 对齐并在 `Cargo.lock` 锁死）。
  - **Debug 启动自动导出绑定**：`builder.export(Typescript::default(), "../../src/platform/tauri-bindings.ts")`。
  - **首个命令 PoC**：`app_ping() -> AppPingDto`（`#[serde(rename_all = "camelCase")]` 返回 `runtime: "tauri"`、`version`、`dataDir`、`dbReady: false`）。
  - **65% Child WebView2 避让 PoC**（`webview_poc.rs`，启用 `tauri` `unstable` 特性）：挂载/显隐独立 `profileIdentifier` 的 Child WebView2（固定 16 字节隔离标识，严禁与主窗口共享 Cookie）；提供命令 `set_reader_webview_visible(visible: bool)` 验证打开浮层时隐藏、关闭即恢复。
  - **自定义协议骨架**：注册 `http://gnimg.localhost/<token>`（返回带 `Access-Control-Allow-Origin` 响应头的占位 404/透明响应，W3 接真代理）。

**W0 退出门禁**：
1. `RUSTUP_HOME=D:\dev\rustup`、`CARGO_HOME=D:\dev\cargo` 验证生效且 `C:\Users\admin\.cargo` / `.rustup` 未新建；WSL2 Ubuntu `cargo kani --version` 正常。
2. `cargo check --workspace`、`cargo clippy --workspace --all-targets`、`cargo deny check` 全部退出 0。
3. `pnpm build:tauri` 成功且 `src/platform/tauri-bindings.ts` 由 `tauri-specta` 自动生成。
4. 真窗实测 `apps/desktop-tauri`（Tauri v2 WebView2）：记录冷启动时间（目标 `<500ms`）、空闲内存（目标 `~40–80 MB`）、`[data-glass-host] ≤ 8`、1440×900 与 1180×760 静止与非玻璃区移鼠 WebGL2 绘制 = 0，以及 Child WebView2 打开/隐藏/恢复无 Z-Order 遮挡。
5. `plans/CURRENT.md` 记录 W0 实测值 → `git commit` & `git push origin rust`。

---

### W1 · 核心内核（`gn-domain` + `gn-vault` + `gn-db` + `gn-net` + Kani K1/K4）

**文件与设计要点**：
- **`crates/gn-domain`**（`#![forbid(unsafe_code)]`，零 IO）：
  - `src/time.rs`：`TimePolicy`（`SourceDeclared | ObservationOnly`）与 `TrustedTimestamp`（`SourcePublished(i64)` / `SourceUpdated(i64)` / `ObservedOnly { captured_ms }` / `Unknown { captured_ms }`）；拒绝非法及 `> now_ms + 86_400_000` 的未来时间；`ObservationOnly` 绝不产出发布时间。
  - `src/url.rs`：`VerifiedPublicUrl`（私有字段，仅经验证器构造）+ 纯函数 `classify_ip(IpAddr)`（穷举拦回环、链路本地、云元数据 `169.254.169.254`、未指定 `0.0.0.0`/`::`、IPv4-mapped/compatible 私网、非 80/443、userinfo）。
  - `src/vault.rs`：`VaultSecretRef`（ASCII 前缀白名单 + 禁 `Serialize` 到普通配置/备份）与 `SecretString`（`Display`/`Debug` 固定 `[REDACTED]` + `zeroize`）。
  - `src/article.rs`：`SanitizedArticleBlock` 受控枚举（`Heading` / `Paragraph` / `Blockquote` / `List` / `Code` / `Image { proxy_token, alt, caption }`，严禁原始 HTML）。
  - `src/error.rs`：`GnError` 统一错误枚举。
  - `src/kani_proofs.rs`（`#[cfg(kani)]`）：**K4**（任意 `(raw_ms, now_ms, policy)` 证明 `ObservationOnly` 或未来超 24h 永不产出 `SourcePublished`/`SourceUpdated`）。
- **`crates/gn-vault`**（仅 DPAPI 封装子模块 `#[allow(unsafe_code)]`，逐块写 `// SAFETY:`）：
  - `src/lib.rs`：跨平台 trait `SecretVault`；`#[cfg(target_os = "windows")]` 实现 `CryptProtectData` / `CryptUnprotectData` 落盘 `%APPDATA%\GlassNews-Rust\vault\`（支持 `GLASSNEWS_RUST_DATA_DIR` 覆盖），绝不读取 Electron `credentials.enc`。
- **`crates/gn-db`**（`#![forbid(unsafe_code)]`）：
  - `src/schema_v1.sql`：完整 **SQLite `STRICT` Schema v1**（按 [schema-and-migration.md](schema-and-migration.md) 建齐九域全部表 + `search_index_fts` FTS5 虚表 + `sources` 的 `time_trust` CHECK 约束 + `schema_meta` 锁定 `schema_version = 1` / `schema_family = 'rust-strict-v1'`）。
  - `src/conn.rs`：写连接强制 `foreign_keys=ON`、`journal_mode=WAL`、`synchronous=NORMAL`、`wal_autocheckpoint=1000`、`journal_size_limit=67108864`；只读连接绝不改 WAL，返回 `DB_BUSY`/`DB_UNAVAILABLE`/`SCHEMA_NEWER_THAN_SUPPORTED`。
  - `src/repo/`：M1 所需的 `sources`、`topics`、`topic_sources`、`article_cache`、`read_items`、`reading_history`、`workspace_state`、`search_index_docs`/`fts`、`translation_cache`、`image_proxy_map`（仅 token→公网 URL 内存/临时映射）读写仓库。
  - **独立目录**：默认 `%APPDATA%\GlassNews-Rust\data\glassnews.db`，支持 `GLASSNEWS_RUST_DATA_DIR`（供自动化与干净隔离测试）。
- **`crates/gn-net`**（`#![forbid(unsafe_code)]`）：
  - `src/ssrf.rs`：自定义 `reqwest::dns::Resolve` 解析后 SSRF 复核 + 逐跳手动重定向（≤3 跳）+ 体积上限（默认 ≤2 MB，HTML ≤4 MB，图片 ≤10 MB）+ 超时控制。
  - `src/routing.rs`：单源 `auto / direct / proxy` 路由；仅传输层故障单次容错切换；**HTTP 401/403/404/429/5xx 与空解析结果绝不切换通路**。
  - `src/image_proxy.rs`：公网图片抓取（校验 Content-Type 白名单 + LRU 磁盘缓存 + SHA256 token 映射，返回字节与 MIME）。
  - `src/kani_proofs.rs`（`#[cfg(kani)]`）：**K1**（穷举 IPv4/IPv6 与 IPv4-mapped 私网/元数据/回环/未指定分类，证明永不被判为 `Public`）。

**W1 退出门禁**：
1. `cargo test -p gn-domain -p gn-vault -p gn-db -p gn-net`（含 `proptest` SSRF / 时间 / SQL `time_trust` CHECK 违反报错测试 / DPAPI 往返与零泄漏测试）全部 PASS。
2. **WSL2 Kani K1 & K4 实测 PASS**：
   `wsl.exe -d Ubuntu -- bash -lc 'source "$HOME/.cargo/env" && cd /mnt/d/GlassNews-Rust && cargo kani -p gn-domain --harness prove_time_provenance_no_escalation && cargo kani -p gn-net --harness prove_ssrf_ip_never_public'`
3. `cargo clippy --workspace --all-targets`、`cargo deny check` 全绿 → 更新 `plans/CURRENT.md` → `git commit` & `git push origin rust`。

---

### W2 · Zero-AI 纯国内 27 源采集 + `dom_smoothie` + 免费直译 + `gn-cli`

**模块清单**：
- **`crates/gn-ingest`**（`#![forbid(unsafe_code)]`）：
  - `src/sources/cn/`：逐一移植全部 **29 个 CN 适配器注册或 27 个默认启用源**（至少 100% 完成第 3.2 节精确 27 个默认启用源：5 `observation-only` 原生 + 17 `source-declared` 原生 + 5 `source-declared` RSS via `feed-rs`），严格对照 `electron/backend/sources/cn/` 的真实公开端点、请求头、字段提取与 `expectedDomains`。
  - `src/sources/registry.rs`：默认仅激活 `cn-direct` 27 源，单源隔离并发拉取（`tokio::sync::Semaphore`），记录真实 HTTP 状态、耗时、条数与 `error_kind`（失败诚实上报，严禁写死假数据兜底）。
  - `src/article_extractor.rs`：`dom_smoothie`（MIT，底层 `html5ever`+`dom_query`）清洗正文 → `Vec<SanitizedArticleBlock>`；所有外图 URL 注册为 `gnimg` token 并重写为 `http://gnimg.localhost/<token>`；遇登录墙站点标记 `paywall_or_login_wall = true` 并保留公开导语与原文 URL。
  - `src/free_translation.rs`：免 Key 多路免费直译（支持 `zh`/`en`/`ja`/`ko`，带 `(engine, target_lang, text_hash)` 缓存与在途去重）。
  - `src/m1_grouping.rs`：M1 轻量确定性 8 档分类（含独立「AI 圈」与体育）+ 单源直通/简单规范化标题归并（完整 R16–R26 高级聚类引擎留给 M2）。
- **`apps/gn-cli`**（`#![forbid(unsafe_code)]`）：
  - 子命令：`sync`（真拉国内 27 源落盘 `STRICT` v1）、`probe-cn`（只读探针输出 JSON 覆盖/耗时/状态码/时间策略校验）、`list [--category <cat>] [--limit <n>]`、`read <source_id>`、`search <query>`。

**W2 退出门禁**：
1. `cargo run -p gn-cli -- probe-cn` 实网只读验证 27 默认国内源（逐项核对 HTTP、解析条数、`observation-only` 五源 `published_at_ms` 全为 `NULL`；若遇到明显本机网络大面积阻断按 HARD STOP 汇报）。
2. `cargo run -p gn-cli -- sync`、`list`、`read`、`search` 端到端真实数据跑通，并验证 `STRICT` v1 FTS5 检索毫秒级响应。
3. 离线解析单测 + `cargo clippy` + `cargo deny check` 全绿 → 更新 `plans/CURRENT.md` → `git commit` & `git push origin rust`。

---

### W3 · 统一 `getDesktopBridge()` + `tauri-specta` M1 命令 + 每日自用 Tauri v2 闭环

**后端（`apps/desktop-tauri`）**：
- `[NEW]` `src/dto/`：全部 `#[derive(Serialize, Deserialize, specta::Type)] #[serde(rename_all = "camelCase")]` 显式 DTO，直接对齐 `src/contracts/` 视图结构。
- `[NEW]` `src/commands/`（**~18–22 个 M1 强类型命令**，覆盖实时热点、正文精读、搜索、设置与窗口，其余 M2–M4 命令留到后续里程碑）：
  - `sources`：`sync_backend_all`、`get_sync_status`、`get_source_statuses`、`get_channel_previews`、`get_channel_items`
  - `topics`：`get_topics`、`get_topic_detail`、`search_library`、`mark_read`、`get_read_ids`
  - `reader`：`read_article`、`translate_batch`、`set_reader_webview_url`、`set_reader_webview_visible`、`set_reader_webview_bounds`、`set_reader_webview_muted`
  - `settings_vault`：`get_settings`、`save_settings`、`get_workspace`、`save_workspace`、`get_credential_summary`、`set_credential`、`delete_credential`
  - `window`：`minimize_window`、`toggle_maximize_window`、`is_window_maximized`、`close_window`、`open_external_url`、`app_ping`
- `[NEW]` `src/events.rs`：类型化同步进度事件（`specta::Event`）。
- `[NEW]` `src/image_protocol.rs`：完善 `http://gnimg.localhost/<token>` 自定义协议（经 `gn-net::image_proxy` 抓取/读缓存，返回正确 `Content-Type` 与 CORS 头，拦截未知 token 与非公网 URL）。

**前端（`src/platform/`，严禁碰 `src/components/liquid-glass/`）**：
- `[NEW]` `src/platform/desktop-bridge.ts`：导出 `getDesktopBridge(): GlassNewsDesktopBridge | undefined`（优先读取已激活的 Tauri 适配器暴露的桥接接口，其次回退 `window.glassNewsDesktop`）。
- `[MODIFY]` 更新 10 个 `src/platform/*-bridge.ts`（`front-page-bridge.ts`、`progress-bridge.ts`、`provenance-bridge.ts`、`dossier-bridge.ts`、`r20-bridge.ts`、`r21-bridge.ts`、`r22-bridge.ts`、`r23-bridge.ts`、`save-generated-file.ts`、`stability.ts`）改为调用 `getDesktopBridge()`（Electron 行为 100% 不变）。
- `[NEW]` `src/platform/tauri-adapter.ts`：实现 `PlatformAdapter` + `GlassNewsDesktopBridge`，调用 `src/platform/tauri-bindings.ts` 自动生成的 `commands`/`events`。**M2–M4 未移植能力返回诚实空态/「Rust M1 暂未启用」提示，绝不返回 Mock 假新闻。**
- `[MODIFY]` `src/platform/index.ts`：检测 `typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window` 时优先启用 `createTauriPlatformAdapter()`，否则保持 Electron / Browser 原逻辑。
- `[MODIFY]` 最小接入模态框/`Ctrl+K` 显隐通知：当浮层打开时若原貌网页 Child WebView2 处于激活态，自动调用 `commands.setReaderWebviewVisible(false)`，关闭后恢复 `true`。

**W3 退出门禁（M0 + M1 全量验收）**：
1. Rust 全量：`cargo check --workspace`、`cargo test --workspace`、`cargo clippy --workspace --all-targets`、`cargo deny check`。
2. WSL2 Kani：`K1`（SSRF/IP）与 `K4`（时间可信度）双 PASS。
3. 前端与契约：`pnpm typecheck`、`pnpm build:tauri`、`pnpm verify:i18n`、`node scripts/check-redline-coverage.mjs` 全部 PASS。
4. **真窗口实测**：`cargo tauri dev`（或 `build:tauri` + Release/Debug 启动）验证：
   - 零 API Key 真实刷出纯国内 27 源热点，8 档分类切换、`Ctrl+K` FTS5 检索、65/35 正文精读（含 `gnimg://` 代理图片无 CORS 报错）、免 Key 直译、5 套纸面（含 `charcoal-ink`）热切均正常；
   - `liquid-glass` 活跃 `[data-glass-host] ≤ 8`，1440×900 与 1180×760 静止与移鼠 WebGL2 绘制 = 0；
   - 65% Child WebView2 原貌网页独立隔离 Cookie，打开弹窗自动隐藏、关闭即恢复；
   - 记录实际冷启动耗时、空闲内存与构建包体积到 `plans/CURRENT.md`。
5. 冻结目录审计：`git diff -- electron/ android/ src/components/liquid-glass/ tests/fixtures/` 为空。
6. 更新 `plans/CURRENT.md`（标记 M0/M1 完成，列出已验证/未验证/WARN 项）→ `git commit` & `git push origin rust`。

---

## 5. 验证命令速查矩阵

```powershell
# PowerShell 7（每波必跑）
cargo check --workspace
cargo test --workspace
cargo clippy --workspace --all-targets
cargo deny check
pnpm typecheck
pnpm build:tauri
pnpm verify:i18n
node scripts/check-redline-coverage.mjs
git diff -- electron/ android/ src/components/liquid-glass/ tests/fixtures/

# WSL2 Ubuntu（W1 与 W3 必跑）
wsl.exe -d Ubuntu -- bash -lc 'source "$HOME/.cargo/env" && cd /mnt/d/GlassNews-Rust && cargo kani -p gn-domain --harness prove_time_provenance_no_escalation && cargo kani -p gn-net --harness prove_ssrf_ip_never_public'

# W2 实网与 CLI
cargo run -p gn-cli -- probe-cn
cargo run -p gn-cli -- sync
cargo run -p gn-cli -- list --limit 10
cargo run -p gn-cli -- search "AI"
```
