# Stage R14 · `v0.1.1` 本地开发版（开发与本地验收完成 · 暂不发布）

2026-12-16。基线：`main` 于 `3566f9f`（Stage R13 收口，`v0.1.0` 已公开发布，资产仅含 Windows x64）。`package.json` 为 `0.1.1` 开发态；SQLite 保持 schema **v13**，工作台备份保持 **v4**（兼容 v1–v3），`src/mobile/` 冻结；MIT 协议防火墙与 Zero-AI First 不动摇。**零发布保护**：本阶段所有提交仅在本地 `main`，未执行 `git push` / `git tag` / `gh release create`，远端仓库与已发布 `v0.1.0` 资产未改动。

> **当前状态**：Wave 0–7 全部完成，本地门禁全绿。等待用户明确指令后再发布 `v0.1.1`。

## Wave 进度表（本地提交）

| Wave | 内容 | 状态 | 本地提交 |
|---|---|---|---|
| 0 | 账本同步与 `0.1.1` 开发态（AGENTS / SPEC / CURRENT / package.json） | 已完成 | `83e4141` |
| 1 | 合入 Linux 适配工作线（3 个逻辑提交）+ 文档整合 + Windows 全回归 | 已完成 | `a40c305` `6a545e9` `eec808e` `45d31c0` `e92695c` |
| 2 | 单源智能代理容错 + 全源连通性体检弹窗 + 热榜域名防劫持 | 已完成 | `564e087` |
| 3 | 原貌网页 `WebContentsView` 滚屏双语免费对照翻译 + 媒体静音 | 已完成 | `ad8791c` |
| 4 | 中 / 英 / 日 / 韩四语 i18n + 韩语免费直译 + 非中文首启网络引导条 | 已完成 | `f8b6930` |
| 5 | 双通道本地零 Key MCP Server + `glassnews` CLI + 官方 Agent Skill | 已完成 | `8193283` |
| 6 | macOS 适配 + 三端 CI 矩阵 + SignPath / Scoop·Homebrew·Winget 模板 | 已完成 | `80e33a8` |
| 7 | 全量顺序门禁、打包态验收、文档收口与零发布核验 | 已完成 | 见下方本地提交清单 |

## Wave 0–6 交付要点

- **Wave 1**：合入通用桌面修复（缓存正文离线直开、GitHub Releases 即时刷新、原貌清会话恢复、凭据/密钥环同步、小窗与托盘修复、关闭/恢复生命周期栅栏）、Linux x64 发行支持（AppImage/deb、`publish: null`、沙箱 `build/linux/AppRun`、离线 `@fontsource-variable/noto-sans-sc` + OFL 许可）、Linux 验收文档；修复 `appImageExecutable` 在 Windows 宿主运行 Linux 夹具时的路径分隔符比较；`package.json` 保持 `0.1.1`。
- **Wave 2**：`source-routing.ts`（`auto/direct/proxy`、回环/私网恒直连、仅传输层故障单次切换、HTTP 4xx/5xx 与 `parse_empty` 不切换）、`net-client.ts` 双分区 `glassnews-net` / `glassnews-direct` 与路由感知抓取、`domain-guard.ts` 白名单与计数、`source-connectivity.ts` + `SourceConnectivityDialog`（只读单项/全量体检、路由编辑、自动切换标记）；`SettingsV1.sources.sourceProxyModes` 可选字段；新增 `r14-source-routing` / `r14-domain-guard` 单测。
- **Wave 3**：`reader-bilingual-runtime.ts` 隔离世界运行时（仅 `createElement + textContent`、视口优先、跳过代码/导航/页脚/自身节点/数字/目标语言、一键还原）、`reader-bilingual.ts` 调度器（免费直译默认、AI 精译/DeepL 切换、`(engine, model, targetLang, textHash)` 缓存、在途去重、generation 取消）、`reader-webview.ts` 媒体状态与静音、`reader-ipc.ts` 新通道、`ArticleToolbar.tsx` 工具栏控件与 `useReaderWebBilingual` hook；`ArticleReaderPane.tsx` 保持 498 行；新增 `r14-reader-bilingual` 单测（含静音回归）。
- **Wave 4**：`src/i18n/` 四语强类型词典与 `useI18n`、`electron/i18n-main.ts` 托盘/菜单四语、`SettingsV1.appearance.language` 热切换与 `<html lang>` 同步、非中文界面「纯国内直连」可关闭全球全源引导条、韩语 `ko` 免费直译映射、`@layer gn-components` 日韩字体回退栈；新增 `r14-i18n` 单测（键集等价/无空串/占位符一致/韩语映射）。
- **Wave 5**：`electron/mcp/`（`protocol.ts` MCP 2025-03-26 JSON-RPC 2.0、`tools-registry.ts` 4 Resources + 19 工具单一事实源、`core-service.ts` 纯 Node `node:sqlite` WAL + busy_timeout=5000 + 免费直译 + 桌面桥接、`redaction.ts` 硬脱敏、`loopback-server.ts` 仅 `127.0.0.1` / 常量时间 Bearer / 拒绝 `Origin` / 端口冲突提示）、`electron/ipc/mcp-ipc.ts`（默认关闭、`safeStorage` 存 Token、状态掩码、客户端配置按需组装）、`cli/index.ts` 构建 `out/cli/glassnews.mjs`（`bin.glassnews`）、`AgentAccessSection.tsx` 设置区块、`skills/glassnews-assistant/` + 自动生成文档/校验/自写 ZIP 打包脚本；新增 `r14-mcp-protocol` / `r14-loopback-security` / `r14-cli` 单测。
- **Wave 6**：`electron/app-menu.ts`（仅 macOS 挂载原生菜单，Win/Linux 无原生菜单栏；`main.ts` 346 行）、`electron-builder.yml` 新增 mac dmg（arm64/x64、`icon: build/icon.icns`、`publish: null`）、`package:mac` / `package:mac:dir`、三端非发布 CI 矩阵（Windows / Linux / macOS 含 `verify:skill-sync`）、`docs/CODE_SIGNING.md`、`.github/workflows/signpath-release.yml.example`、`packaging/manifests/{scoop,homebrew,winget}` 模板。

## Wave 7 · 全量顺序门禁实测（按序执行，禁止并发开窗）

| 门禁 | 实测结果 |
|---|---|
| `pnpm typecheck` | 通过（web + node 双工程 0 错） |
| `pnpm test` | **73 测试文件 / 601 通过 + 13 平台跳过（共 614）** 全绿 |
| `pnpm verify:skill-sync` | 通过（`19 tools / 4 resources` 文档与注册表同步） |
| `pnpm build` | 通过（main / preload / renderer + `out/cli/glassnews.mjs`） |
| `pnpm verify:r11` | r11 专项 **35 用例** 通过 + Playwright 独立桌面 E2E **1 passed** |
| `pnpm verify:desktop` | **23 项 / 失败 0 项**；双尺寸五视图宿主最多 5、静止/移鼠绘制 0、无溢出、控制台/页面 0 错误 |
| `pnpm verify:r7` | **8/8 passed**（清除 `ELECTRON_RUN_AS_NODE` 后运行；Loopback 更新发现 v9.9.9、单实例 dupExitCode=0） |
| `pnpm verify:r9` | **8/8 passed**（隔离桌面、光学、信源体检、重算、Ctrl+K、目录/高亮、晨报、0 错误） |
| `pnpm verify:r10` | **14/14 passed**（流式推演、双尺寸零绘制、回测、分叉、中止、预算截断、访谈、Markdown 导出、0 错误） |
| `npx --yes react-doctor@0.9.23 . --yes` | **0 错误**（Score 62；205 条非错误风格告警，按红线不阻塞本阶段） |
| `pnpm probe:sources --json` | **89/89 通过**（0 失败源） |
| `pnpm package:win` | 通过；`release/` 产出 `GlassNews-Setup-0.1.1-x64.exe`、`GlassNews-Portable-0.1.1-x64.exe`、`.blockmap`、`latest.yml`（均未签名、`--publish never`） |
| `pnpm package:skill` | 通过；`release/glassnews-skill-0.1.1.zip`（7,330 B，2 文件，自写 ZIP store/deflate + CRC32） |
| `node scripts/report-r11-resources.mjs release` | 直接依赖 24、打包清单 47、**未知许可证 0**、woff2 306、Noto Sans SC 子集 101；许可集合 OFL-1.1 / Apache-2.0 / Python-2.0 / ISC / MIT / BSD-2-Clause / BlueOak-1.0.0；修复 Windows 宿主 asar 路径分隔符导致的正则资源提取失败 |
| 打包态 `node scripts/verify-r9-desktop.mjs --packaged` | **3/3 PASS**（`GLASSNEWS_DISABLE_UPDATE_CHANNEL=1`；隔离桌面、打包应用加载渲染器与 SQLite v13、0 错误退出码 0） |
| 打包态 `GLASSNEWS_TEST_EXE=release/win-unpacked/GlassNews.exe pnpm test:e2e` | **1 passed**（6.1 s） |
| `pwsh.exe -NoProfile -File scripts/verify-r11-portable.ps1` | **两轮 PASS**（默认已更新为 `release/GlassNews-Portable-0.1.1-x64.exe`；SQLite 13，sources 20 → 235，exit 0） |

### 本地 `0.1.1` 构建产物（未发布）

| 产物 | 大小（字节） | SHA-256 |
|---|---:|---|
| `release/GlassNews-Setup-0.1.1-x64.exe` | 137,591,511 | `2fa6a922847923da830929ae98bc5c26b55406fbdb31a15bd3a06becca371a15` |
| `release/GlassNews-Portable-0.1.1-x64.exe` | 124,053,357 | `a061f6e7386ae7df41938e2b028c86f5787f579ce8eac7bece82bdb2ae3a13df` |
| `release/latest.yml` | 355 | `42aa4b0dffbc67bc0929592b989c7dda33c46a9910d68f9e63ab8860d3a6c402` |
| `release/glassnews-skill-0.1.1.zip` | 7,330 | — |

> `release/` 中仍保留历史 `0.1.0` 资产文件（仅本地忽略目录，未上传、未删除已发布 Release）。

## 仓库卫生与红线核验

- 核心文件行数：`electron/main.ts` **346/350**、`electron/backend-service.ts` **60/250**、`src/app/App.tsx` **286/450**、`src/components/reader/ArticleReaderPane.tsx` **498/500**、`src/components/settings/sections/SourcesSection.tsx` **252/420**、`src/views/swarm/SwarmView.tsx` **374/380**。
- `plans/` 顶层仅 `CURRENT.md` 与 `SPEC.md`；`plans/archive/` 仅 `.gitkeep` 与 `HISTORY_R0_R11.md`。
- `git diff -- src/mobile/` 为空（全程零改动）；`src/mobile/` 冻结。
- 全仓 Git 跟踪 Markdown **0 死链**；`docs/assets/social-preview.miora` 保持未跟踪原样（不提交、不删除）。
- 全部提交作者/提交者唯一为 `Lucy77m <271613388+Lucy77m@users.noreply.github.com>`。
- 未引入任何 GPL/AGPL 依赖或竞品源码；未知许可证 0；MCP/CLI/i18n/双语运行时仅用 Node 内置与既有锁定依赖。
- 本地 `main` 仅领先 `origin/main` **11 个提交**，**未 push、未打 tag、未建 Release**；临时 fetch remote 已删除，`origin` 仍为 `https://github.com/Lucy77m/GlassNews.git`。
- `SettingsV1` 新增字段全部带默认值且可选；旧 `settings.json` / 备份 v4 可读；SQLite 保持 v13、备份保持 v4；MCP Token 仅存 `credentials.enc` 的 `local-agent-token`，`settings.json`、状态接口、备份与凭据摘要均不含明文 Token。

## 未验证项与如实说明

1. **macOS 实体机运行未验证**：已配置 `mac:` dmg（arm64/x64）、`electron/app-menu.ts` 与 macOS CI job，但本机为 Windows，未在 macOS 上生成或启动 dmg；CI 尚未推送到远端执行。
2. **Linux 实机桌面/GPU 未在本轮 Windows 宿主复跑**：沿用已合入的 Linux 验收文档与 CI `verify-linux` 脚本；本轮 Windows 验证仅证明合入对 Windows 零回归。
3. **SignPath.io 签名流程未执行**：仅提供政策文档与 `.example` 草稿工作流，未提交签名申请、未使用任何证书/密钥；Windows 打包产物仍未签名。
4. **四语 i18n 覆盖边界**：四语词典、键集/占位符门禁、壳层导航、顶栏、设置分节、外观语言热切、原貌双语工具栏、Agent 设置、托盘/应用菜单与相对时间已接入；部分旧视图（历史长尾面板/提示文案）仍保留中文原文，尚未做到 100% 全量逐句替换，后续可继续补齐。
5. **未调用任何真实付费模型**：所有新增 AI 相关路径默认关闭并通过开关门控，测试仅使用本地夹具或注入替身。

## 后续（等待明确发布指令后）

- 复核文档、填写 Scoop/Homebrew/Winget 哈希、执行 `v0.1.1` 标签与 Release 发布流程（本阶段严格未做）。
- R15 排队项：热点生命周期/扩散轨迹、暖炭黑墨夜间纸面、专业源包、规则引擎与多渠道 Webhook。
