# GlassNews Rust v2 — 实施路线图（M0 → M5）

> 上级规范：[SPEC.md](../../../plans/SPEC.md) · 相关：[架构设计](architecture.md) · [数据库与迁移](schema-and-migration.md) · [三层验证护栏](verification-and-rattle-guardrails.md)

## 1. 推进原则

- **垂直切片优先**：每阶段产出真实可运行、可测、可自用的产物，绝不做空壳 Mock 样板。
- **Zero-AI 顺序铁律**：M1–M3 全程打穿免费实时热点、精读、情报与印刷导出；可选 AI 排至 M4。
- **Windows x64 优先**：Linux、macOS、Android 保持冻结。

## 2. 里程碑总览

| 阶段 | 目标 | 状态 |
| --- | --- | --- |
| **M0** | 工具链初始化 + Tauri v2/WebView2 真窗（`liquid-glass` 光学 + `tauri-specta` + 65% Child WebView2 避让 PoC） | 待拍板后启动 |
| **M1** | Zero-AI 最小真实闭环（国内 27 源、`STRICT` v1、DPAPI、SSRF、图片协议、`gn-cli`、`tauri-adapter.ts`） | 未开始 |
| **M2** | 全源池（全球 56 / 11 源包 / 99 目录）+ `gn-intel` 与冻结 600/300/244 黄金基准 | 未开始 |
| **M3** | 深读舱、12 路评论、TTS/播客、65% Child WebView2 双语、Typst PDF、3:4 图卡与界面精修 | 未开始 |
| **M4** | R19 创作、R20 监测、R21 生态同步、可选 `gn-ai`、MCP 51/9/7、`v0.1.1` 无损导入器 | 未开始 |
| **M5** | 稳态自愈、四语无障碍、Kani 证明（WSL2/CI）、Windows NSIS/Portable 打包与退役 `electron/` | 未开始 |

---

## 3. 各阶段范围与硬退出门禁

### M0 · 工具链与 Tauri v2 / WebView2 技术探针
- **范围**：安装/核验 `rustup`（stable MSVC）、Build Tools、`lld`、`cargo-deny`、`tauri-cli` 与 WebView2 Runtime；创建 Workspace 骨架、`deny.toml`、`.cargo/config.toml` 与 `apps/desktop-tauri`；挂入现有 `src/` 编辑大报前端。
- **硬退出门禁**：
  - `cargo check --workspace` 与 `cargo deny check` 0 错误、0 GPL/AGPL；
  - Tauri v2 真窗启动 `<500ms`、5 套纸面正常、**`liquid-glass` 在 WebView2 下 `[data-glass-host] ≤ 8` 且 1440×900 / 1180×760 静止与非玻璃区移鼠 WebGL2 绘制 = 0**；
  - `tauri-specta` 自动生成 `src/platform/tauri-bindings.ts` 并跑通首个往返命令；
  - 65% Child WebView2（`profileIdentifier` 隔离）打开 `Ctrl+K`/模态框自动隐藏、关闭即时恢复（无 Z-Order 遮挡）。
- **非目标**：暂不写采集业务、暂不改 `src/components/liquid-glass/` 与 `electron/`。

### M1 · Zero-AI 最小真实阅读闭环
- **Crates**：`gn-domain`、`gn-vault`、`gn-db`、`gn-net`、`gn-ingest`、`apps/gn-cli`、`apps/desktop-tauri`、`src/platform/tauri-adapter.ts`。
- **交付**：6 个 Newtype 契约；Windows DPAPI 保险箱；完整 `STRICT` Schema v1 九域 DDL/WAL/FTS5（目录 `%APPDATA%\GlassNews-Rust`）；解析后 SSRF + 单源 `auto/direct/proxy`（4xx/5xx/429 不换路）+ `gnimg://` 图片代理；纯国内 27 源适配器 + RSS/Atom + `dom_smoothie` 正文清洗 + 多路免费直译；`gn-cli`（`sync`/`list`/`read`/`search`）；前端接通 `实时热点` 65/35、8 档分类、`Ctrl+K` FTS5 与离线空态。
- **硬退出门禁**：零 Key 真实拉取国内 27 源落盘 `STRICT` v1；`proptest` SSRF/时间测试全绿；实窗无假数据、无 CORS 污染。

### M2 · 全源池与确定性情报引擎对齐
- **Crates**：`gn-ingest`、`gn-intel`、`apps/desktop-tauri`。
- **交付**：全球 56 源、11 套默认全关源包、99 条目录、`平台与频道`、`GitHub 开源`；同题聚合 + 离线双语词典 + 4-gram SimHash 转载折叠 + R17 头版 5 条与 `report-diff` + R18 溯源与风声传闻观察室 + R15 生命周期/爆发雷达/If-Then 规则 + R16/R23 实体 30 天档案与人工合并/拆分可撤销纠偏。
- **硬退出门禁**：244 源实网只读探针通过；冻结 600 对、300+ 对变化、R24 holdout、R26 B-Cubed 全量零作弊跑通（未达旧门槛如实记 `WARN_NOT_MET`）；所有 P95 ≤ 基线；`gn-intel` 0 依赖 `gn-ai`。

### M3 · 深读舱、热议、Child WebView2 双语、Typst PDF 与界面精修
- **Crates**：`gn-ingest`、`gn-intel`、`gn-export`、`apps/desktop-tauri`、`src/`。
- **交付**：多标签精读（≤6）、可拖拽分栏、阅读历史（≤2000，不进备份）、4 类批注、Spotlight、微折线、`Ctrl+F`、12 路公开评论与 TTL 缓存、TTS（SAPI/local/openai/edge）与播客队列/睡眠定时、Zero-AI 本地证据副驾驶与盲点条、65% 隔离 Child WebView2 原貌网页（`textContent` 滚屏双语 + 静音 + `Ctrl+F` + 弹窗避让）、**Typst 印刷级 PDF**、零 JS HTML/Markdown、3:4 PNG 图卡；在稳定主干上顺手完成界面精简与 Windows 11 原生打磨（零新增玻璃宿主）。
- **硬退出门禁**：12 路评论逐跳 SSRF 与 XSS 净化通过；`wechat_html` 0 个 `<a>`/0 处 `glassnews://`；WebView2 Cookie 隔离与避让实窗通过；40 格视觉矩阵光学达标。

### M4 · 创作、生态同步、可选 AI、MCP 51/9/7 与 `v0.1.1` 无损导入
- **Crates**：`gn-export`、`gn-sync`、`gn-ai`、`gn-mcp`、`gn-db`、`apps/gn-cli`、`apps/desktop-tauri`。
- **交付**：R19 选题单/三平台创作/学术引用/Vault/思源直推；R20 无脚本网页监测与主题搜索源；R21 FreshRSS/Miniflux/OPML 2.0/WebDAV/本地文件夹 LWW+墓碑+E2E 同步/24h 调度/7 天周报/TLS SMTP/9 通道 Webhook/证书 Pinning LAN 直传；可选 `gn-ai`（研判/推演强制模拟标记/硬预算+引用白名单/灰区 Embedding）；单二进制 `gn-mcp` **51 Tools / 9 Resources / 7 Prompts** 与完整 `gn-cli`；**`v0.1.1` SQLite v23 与 Backup v4 只读无损导入器**及可逆 Backup v4 导出。
- **硬退出门禁**：`proptest` LWW 与 Backup 零泄漏通过；MCP 51/9/7 契约与脱敏回归通过；`v0.1.1` 合成 v23 库导入 `STRICT` v1 五类用户资产行数与哈希 100% 一致。

### M5 · 稳态加固、Kani 证明、四语无障碍、Windows 打包与退役
- **范围**：崩溃断路器（5 分钟 ≥3 次入安全模式）、异常退出哨兵、脱敏诊断包、`quick_check` 恢复确认、迁移快照、留存预览；`zh-CN/en-US/ja-JP/ko-KR` 四语等价、`uiScale` 90–130%、动效三态、焦点环与键盘速览流；`glassnews://` 只读深链与便携版禁写注册表；**K1–K4 Kani 证明（WSL2/CI）**；Windows x64 NSIS/Portable + 单二进制 CLI/MCP + Skill 打包验收；经最终确认后退役旧 `electron/`（保留 `src/`、`tests/fixtures/` 与历史文档）。
- **硬退出门禁**：Tier 1/2/3（Kani 未跑环境须如实记 `NOT_RUN`）、包体积/内存/冷启实测达标、许可 `unknown=0`/`GPL·AGPL=0`、0 凭据泄漏。
