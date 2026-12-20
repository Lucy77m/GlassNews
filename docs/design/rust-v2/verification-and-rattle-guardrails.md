# GlassNews Rust v2 — Rattle 式三层验证金字塔与工程护栏

> 上级规范：[SPEC.md](../../../plans/SPEC.md) · 相关：[架构设计](architecture.md) · [数据库与迁移](schema-and-migration.md) · [实施路线图](roadmap.md)

## 1. 为什么用 Rust + 三层护栏（而不是 Rattle）

Anthropic 的 `Rattle` 展示了「让 AI 在强约束、机器可验证契约下写高可靠代码」的迷人方向，但其当前开源版是不维护的研究预览版，仅支持 x86-64 Linux、无包生态、无传统 FFI，无法支撑跨平台桌面应用。  
GlassNews Rust v2 选择在**成熟生产级 Rust 生态**里，按成本收益比最大化落地 Rattle 的核心理念：

```text
         ┌────────────────────────────────────────┐
         │  Tier 3 · Kani 形式化有界模型检验       │  ← 4 个极高风险纯逻辑安全核（WSL2/CI）
         ├────────────────────────────────────────┤
         │  Tier 2 · proptest + 冻结黄金语料回归   │  ← 边界模糊 + 600/300/244 真数据标尺
         ├────────────────────────────────────────┤
         │  Tier 1 · 编译期契约/tauri-specta/光学  │  ← 每次 cargo check 秒级拦截
         └────────────────────────────────────────┘
```

## 2. Tier 1：编译期契约与供应链防火墙

### 2.1 Rattle 风格 Newtype / Type-State 契约（落于 `gn-domain`）

让非法状态**无法表达、无法编译通过**，而不是等到运行时靠 `if` 兜底：

| 类型 | 编译期不变量 | 阻止的真实缺陷 |
| --- | --- | --- |
| `TrustedTimestamp` | 枚举变体强制区分 `SourcePublished(UtcMs)`、`SourceUpdated(UtcMs)`、`ObservedOnly { captured_ms }`、`Unknown { captured_ms }`；构造器拒绝非法及超未来 24h 时间 | 杜绝榜单采集时间伪装成发布时间（R17 红线） |
| `VerifiedPublicUrl` | 私有字段，仅能经 `gn_net::ssrf::verify_public_url()` 或逐跳重定向校验构造；确保仅 `http/https`、80/443、无凭据、非私网/回环/元数据/IPv4-mapped 私网 | 杜绝 SSRF、重定向绕过与遗漏校验（R20/R22/R27 红线） |
| `VaultSecretRef` | 仅存合法化受保护键名（ASCII 白名单 + 长度校验），**禁止实现 `Serialize` 到普通配置/备份**；明文 `SecretString` 不实现 `Display`/`Debug`（打印固定 `[REDACTED]`）且析构自动 `zeroize` | 杜绝密钥/口令/Webhook URL 泄漏至设置、SQLite、日志、Backup v4 或 MCP（R15/R21 红线） |
| `SanitizedArticleBlock` | 受控枚举（段落、标题、引用、代码、列表、图片代理 URL、链接元数据），不含任意原始 HTML 字符串 | 杜绝 XSS / 不安全富文本注入 |
| `RumorBadgeState` | `Unverified \| Corroborated \| Debunked \| ManualOverride { .. }`；类型签名强迫头版要闻生成器在编译期过滤纯 `Unverified` 传闻 | 杜绝未证实传闻溜进头版要闻（R18 红线） |
| `BackupExportPayloadV4` | 独立白名单 DTO，结构体中**物理不存在**缓存、历史、稳定性表与凭据字段 | 从根源杜绝导出隐私黑名单遗漏 |

### 2.2 `unsafe` 隔离策略

- 业务 crate 全员顶层声明 `#![forbid(unsafe_code)]`：`gn-domain`、`gn-db`、`gn-net`、`gn-ingest`、`gn-intel`、`gn-export`、`gn-sync`、`gn-ai`、`gn-mcp`、`apps/gn-cli`。
- 仅 `gn-vault`（Windows DPAPI 调用）与 `apps/desktop-tauri`（Win32 必要薄桥，如托盘/Mica/WebView2 避让）的最小隔离内部模块允许 `#[allow(unsafe_code)]`，并须逐块写清 `// SAFETY:` 不变量说明。
- **端到端 IPC 契约**：`tauri-specta` 自动从 Rust 命令/事件生成 `src/platform/tauri-bindings.ts`，CI 校验生成结果与仓内一致，消除前后端类型漂移。
- **WebView2 光学护栏**：保留 `src/components/liquid-glass/` 冻结零改动；Windows WebView2 实窗验证同视口 `[data-glass-host] ≤ 8`、1440×900 与 1180×760 稳定后静止与非玻璃区移鼠 WebGL2 绘制 = 0，外图恒走本地自定义协议代理防 CORS 污染。

### 2.3 `cargo-deny` MIT 协议防火墙（`deny.toml`）

- **允许列表**：`MIT`、`Apache-2.0`、`ISC`、`BSD-2-Clause`、`BSD-3-Clause`、`Unicode-3.0`、`Zlib`、`CC0-1.0`、`OFL-1.1`（字体独立声明）。
- **硬拒绝**：`GPL-*`、`AGPL-*`、`LGPL-*`、`SSPL-*`、`BUSL-*` 与未声明未知协议。
- **例外管控**：如后续确需纯数据文件类例外（类似 Android OkHttp Public Suffix List），须单独在 `deny.toml` 逐包写明理由并更新 `THIRD_PARTY_NOTICES.md`。
- **安全与重复依赖**：开启 `cargo-deny check advisories bans licenses sources`（CI 强制拦截已知漏洞）。

### 2.4 Workspace Clippy 门禁

```toml
[workspace.lints.rust]
unsafe_code = "forbid"
missing_debug_implementations = "warn"

[workspace.lints.clippy]
all = { level = "warn", priority = -1 }
unwrap_used = "deny"
expect_used = "warn"
panic = "deny"
todo = "deny"
```

（测试模块内允许使用 `unwrap`/`expect`；生产路径一律返回显式类型化 `Result`。）

## 3. Tier 2：`proptest` 属性测试与冻结黄金语料

### 3.1 `proptest` 核心属性测试集

| 模块 | 测试属性 |
| --- | --- |
| `gn-net::ssrf` | 对任意随机生成的 IPv4 / IPv6 / IPv4-mapped / IPv4-compatible / 链路本地 / 云元数据 / 非标端口 / 带 userinfo URL，判定永不放行；3 跳以上重定向恒拒绝 |
| `gn-domain::time` | 对任意 `i64` 时间戳，超过 `now + 24h` 永不产出 `SourcePublished`；`ObservedOnly` 永不升级为发布时间 |
| `gn-sync::merge` | 对任意随机操作序列，LWW + 墓碑合并满足**幂等性** `merge(a, a) == a`、**交换律** `merge(a, b) == merge(b, a)` 与**结合律** `merge(merge(a, b), c) == merge(a, merge(b, c))` |
| `gn-db::backup` | 随机合成工作台 + 敏感哨兵串往返 Backup v4 导入导出，输出 JSON 字节流中哨兵串与排除表出现次数恒为 0 |
| `gn-intel::report_diff` | 对任意同文本双状态、跨型号/年份/地区数字与纯转载输入，差异误报恒为 0 |
| `gn-export::wechat_html` | 对任意恶意 HTML / `javascript:` / `glassnews://` / `<a>` 输入，输出中 `<script>`、`on*=`、`<a ` 与 `glassnews://` 出现次数恒为 0 |

### 3.2 复用既有冻结黄金语料（零修改、零偷看、零放宽）

| 现有夹具路径 | 用途 | 验收原则 |
| --- | --- | --- |
| `tests/fixtures/sources-probe.json` | 实网信源锁表（纯国内 27 / 全球 56 / 11 源包 / 99 目录，244 源） | 新 Rust 采集器实网只读探针逐项比对可用性与字段完整度 |
| `tests/fixtures/clustering-golden.json` | 基础聚类回归 | 100% 通过 |
| `tests/fixtures/r17-corpus/` | 冻结 600 对聚类语料 + 128 对 tuning | 保持 SHA-256 只读；不低于 `v0.1.1` 基线（整体 P≥0.8883 / R≥0.7952），原 97%/90% 未达继续如实记 `WARN_NOT_MET` |
| `tests/fixtures/r18-change-corpus/` | 300+ 对变化验证集（含 `传闻→实锤/辟谣`） | P≥95% / R≥75% |
| `tests/fixtures/r24-xlingual/` | 跨语同题 dev/holdout | 仅用 dev 调优，holdout 不参与调参；en-zh 不低于基线 |
| `tests/fixtures/r25-xlingual/` | 已封存研究集 | 严格只读不偷看、不用于调参 |
| `tests/fixtures/r26-cluster-benchmark/` | 端到端多源聚题 B-Cubed 与顺序稳定性 | 随机入库顺序稳定性 ≥0.92、早报黑洞与链式桥接 0 误并 |

### 3.3 性能预算（不低于 Electron 基线，目标显著超越）

沿用并收紧既有 P95 预算：头版 ≤150ms（目标 ≤25ms）、单事件差异 ≤100ms（目标 ≤15ms）、传闻列表 ≤150ms、溯源包 ≤100ms、30 天趋势 ≤300ms、`askLocalLibrary` ≤120ms、`getTopicCoverage` ≤15ms、`listDossiers` ≤100ms、`weeklyReview` ≤180ms、`readingStats` ≤80ms、sync merge ≤60ms、broadsheet HTML ≤40ms。

## 4. Tier 3：Kani 形式化有界模型检验（`#[cfg(kani)]`）

针对「一旦出错就是安全/隐私/数据损坏事故」的 4 个极小纯逻辑核，编写 Kani 证明 Harness：

| Harness 编号 | 目标核 | 要证明的数学性质 |
| --- | --- | --- |
| `K1` | `gn-net::ssrf` IP/CIDR 分类器 | 穷举验证任何 IPv4/IPv6（含 `::ffff:127.0.0.1`、`::ffff:169.254.169.254`、未指定 `0.0.0.0`/`::`、链路本地 `fe80::/10`）绝不会被判为 `Public` |
| `K2` | `gn-domain::redaction` & 保护键校验 | 任何符合受保护前缀的键名必被 `is_protected_vault_key` 拦截；后缀越界或含非 ASCII 控制字符必拒绝 |
| `K3` | `gn-sync::merge` LWW + 墓碑单调状态机 | 任意两条带 `(ts, device_id)` 与墓碑标记的记录，合并函数满足确定性（无 panic）、交换律与幂等律 |
| `K4` | `gn-domain::time` 时间可信度状态机 | 任意 `(raw_ms, now_ms, policy)`，当 `policy == ObservationOnly` 或 `raw_ms > now_ms + 86_400_000` 时，输出绝不是 `SourcePublished`/`SourceUpdated` |

**执行环境与诚实记账**：
- Kani 在原生 Windows 支持受限，统一在 **WSL2 Ubuntu 或 GitHub Actions Linux runner** 执行 `cargo kani`。
- 本机若未启用 WSL2，验收账本中 K1–K4 如实标注 `NOT_RUN (requires WSL2/CI)`，绝不伪造已通过。
