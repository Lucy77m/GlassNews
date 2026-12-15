# Stage R13 · `v0.1.0` 开源公开准备、更新通道绑定与门面升级（Stage A 已收口，等待 Stage B 确认）

2026-12-15。基线：R12 收口后 `main`（原 57 条本地历史已重写脱敏）。版本保持 `0.1.0`，SQLite 保持 schema v13，工作台备份保持 v4，`src/mobile/` 冻结，MIT 协议防火墙与 Zero-AI First 不动摇。

> **最高红线**：本轮只执行 Stage A（全部本地工作）。**未创建远端仓库、未添加 remote、未推送任何代码或 Tag、未发布 Release**；全部本地验收与发布套件已就绪，等待用户审阅并明确批准后再执行 Stage B。

## Wave 1 · 外部备份 + 57 条历史隐私脱敏（已完成）

- 外部完整备份：`D:\glassnews-pre-r13-backup.bundle`，`git bundle verify` 返回 `is okay`，`The bundle records a complete history.`（包含重写前 18 个 refs、57 条提交）。
- 局部身份：`user.name = Lucy77m`、`user.email = 271613388+Lucy77m@users.noreply.github.com`。
- 使用 `git filter-branch --force`（外部 `D:\r13-tools\tree-filter.mjs` / `msg-filter.mjs`）重写全部 57 条提交：
  - `--env-filter`：全部作者/提交者统一为 `Lucy77m <271613388+Lucy77m@users.noreply.github.com>`；
  - `--msg-filter`：`6f3a629`「chore: initialize project skeleton from agent-workbench」→「chore: initialize GlassNews project skeleton」；
  - `--tree-filter`：仅处理 `.md/.ts/.tsx/.mjs/.js/.json/.yml/.yaml/.ps1/.txt` UTF-8 文本，二进制 PNG/ICO/ICNS 未触碰；外部私密路径/项目名 → 中性表述，Windows 本机用户目录在文档改为 `%USERPROFILE%`/`%APPDATA%`/`%LOCALAPPDATA%`、测试改为 `C:\Users\tester`，本地工作台路径改为 `<agent-workbench>` 占位，仓库盘符路径改为 `<repo-root>`。
- 清理 `refs/codex/*` 树快照引用与 `refs/original`，执行 `git reflog expire --expire=now --all` 与 `git gc --prune=now --aggressive`（`.git` 由约 14 MB 降至约 6.9 MB）。
- 零泄露自检（全部通过）：`git rev-list --count HEAD` = 57（重写后、R13 提交前）；`%an <%ae>` 与 `%cn <%ce>` 唯一均为 `Lucy77m <271613388+Lucy77m@users.noreply.github.com>`；7 项指定敏感串（本机用户目录、外部私密项目名/路径、本地工作台路径、仓库盘符路径、历史邮箱片段）`git log --all -S` 全部 0 命中。
- 重写后立即执行 `pnpm typecheck && pnpm test`：通过（56 测试文件 / 447 用例）。

## Wave 0–3 · 代码、文档与视觉门面（已完成并分别提交）

- **Wave 0**：`plans/CURRENT.md` 切入 Stage R13（commit `f460904`）。
- **Wave 2**（commit `ebce04f`）：
  - `package.json` 写入 `author: Lucy77m`、`homepage`/`repository`/`bugs`、`engines.node >= 22.14.0`；`LICENSE` 与 `electron-builder.yml` copyright 更新为 `Copyright (c) 2026 Lucy77m`；`electron-builder.yml` 新增 GitHub publish（`owner: Lucy77m`、`repo: GlassNews`、`releaseType: release`），保留 `win.verifyUpdateCodeSignature: false`。
  - `electron/release-config.ts`：保留最高优先级 `GLASSNEWS_UPDATE_FEED_URL`（打包态仅放行 loopback）；`GLASSNEWS_DISABLE_UPDATE_CHANNEL=1` 返回 `{ configured:false, provider:'none', forceDevUpdateConfig:false }`；默认返回 GitHub 通道（`owner:'Lucy77m'`、`repo:'GlassNews'`、`downloadPageUrl: https://github.com/Lucy77m/GlassNews/releases/latest`）。
  - `electron/updater-service.ts`：`ensureUpdaterBound()` 补齐 `provider === 'github'` 分支并显式 `setFeedURL({ provider:'github', owner, repo, releaseType:'release' })`；关闭开关给出友好文案；开发态停在 `dev` 不请求 GitHub API；`openDownloadPage()` 可打开 `releases/latest`。
  - `tests/r7-updater.test.ts` 更新并扩充至 10 用例：默认 GitHub、关闭开关、打包态拒绝远程 feed 回落 GitHub、GitHub `setFeedURL` 与 `openDownloadPage()`、开发态不调用 API。
  - `SECURITY.md` / `CHANGELOG.md` 转正（`## [0.1.0] - 2026-12-15` 与 `[0.1.0]` 链接）；新增 `.github/workflows/ci.yml`（Windows + pnpm 11.2.2 + Node 24，`--frozen-lockfile` → typecheck → test → build，concurrency 去重）、Issue 表单 3 份、PR 模板与 `CONTRIBUTING.md`。
- **Wave 3**（commit `6342166`）：
  - 新增双主题宽幅 SVG Banner：`docs/assets/hero-banner-light.svg`（12,039 B）、`docs/assets/hero-banner-dark.svg`（12,045 B），均 `960×220`，复用 `build/icon.svg` 矿石纸面 + 钴蓝边栏 + 倾斜液态玻璃折射镜标志、细线分隔、大报衬线 `Glass/News` 字标与克制副标。
  - 5 张 1440×900 实窗截图：重截 `screenshot-realtime.png`（332,698 B，头条「GPT-6.3 Astra 发布后，我觉得不用急着学 AI 了」，15 条信源、副标题干净且不含「点击查看原文>」）；保留 `screenshot-channels.png`（355,576 B）与 `screenshot-reader.png`（518,385 B）；新截 `screenshot-github.png`（220,960 B，Trending 列表 + `obra/superpowers` README 完整精读，0 失败图 0 占位）；新截 `screenshot-swarm.png`（225,158 B，零费用本地 loopback 模型完成真实热点「GPT-6.3 Astra…」基准推演 + 反事实分叉，展示 `DualForkChart` 双轨曲线、群体动态、+72h 与「模拟推演 · 非真实发言」标注）。
  - `docs/assets/social-preview.png`：Playwright Chromium 渲染，严格 `1280×640`、512,374 B（< 1 MB），含暖矿石纸面底纹、图标、`Glass/News`、「《信息 Is All You Need》」、`Zero-AI First · 100% Local-First · MIT` 胶囊与右侧浮动 65/35 实窗卡片。
  - 重构 `README.md` 与 `README.en.md`：居中首屏 `<picture>` 双主题 Banner + 主口号（中文「《信息 Is All You Need》」/ 英文「Information Is All You Need.」）+ 两排 shields.io 徽章 + 语言切换 + 页内锚点；章节严格按「为什么 / 下载安装 / 实机颜值 / 4+1 玩法 / 架构 Mermaid / 源码跑起 + 13 条脚本折叠 / FAQ / 路线图·参与·致谢」，无假奖杯/Star 曲线/二维码/邮箱。
  - 同步 `AGENTS.md`、`plans/SPEC.md`、`docs/DESIGN.md`、`docs/roadmap.md`、`docs/product-spec.md`、`docs/system-architecture.md` 的更新通道描述并清除残留本机路径/外部项目描述；保留全部红线与冻结边界。

## Wave 4 · 全量顺序验收实测（最终代码，顺序执行，禁止并发开窗）

| 门禁 | 实测结果 |
|---|---|
| `pnpm typecheck` | 通过（web + node 双工程 0 错） |
| `pnpm test` | 56 测试文件 / **449** 用例全部通过（约 4.3 s，含新增 GitHub updater 2 用例） |
| `pnpm build` | 通过（main / preload / renderer 构建成功） |
| `pnpm verify:r11` | r11 专项 2 文件 **35** 用例通过 + Playwright 独立桌面 E2E **1 passed**（4.3 s） |
| `pnpm verify:desktop` | **23 项 / 失败 0 项**；五视图双尺寸宿主最多 5、静止/移鼠绘制 0、无溢出；控制台/页面 0 错误 |
| `pnpm verify:r7` | **8/8 PASS**（清除继承的 `ELECTRON_RUN_AS_NODE` 后运行；Loopback 更新通道发现 v9.9.9、单实例 dupExitCode=0） |
| `pnpm verify:r9` | **8/8 PASS**（隔离桌面、双尺寸光学、信源体检、重算、`Ctrl+K`、正文目录/高亮、晨报、0 错误退出码 0） |
| `pnpm verify:r10` | **14/14 PASS**（流式基准、双尺寸零绘制、回测叠画、分叉、中止保留、预算截断、访谈持久化、Markdown 导出、模型提示、0 错误） |
| `npx --yes react-doctor@0.9.23 . --yes` | **0 错误**，197 条非错误风格警告（Score 61；与 R12 持平，按红线延后 v0.1.x） |
| `pnpm probe:sources --json` | **89/89 通过**（启用源 56/56 通过，0 失败源） |
| `pnpm package:win` | 通过；`release/` 产出完整 4 件（未签名、`--publish never`），`latest.yml` 已生成 |
| `latest.yml` 校验 | YAML 合法：`version: 0.1.0`、`path: GlassNews-Setup-0.1.0-x64.exe`、`sha512` 长度 88、`size: 133012955`，`files[]` 同 url；`releaseDate: 2026-12-15T14:41:00.759Z` |
| `node scripts/report-r11-resources.mjs release` | 直接依赖 23、打包清单 47、**未知许可证 0**、woff2 字体 208；许可集合 OFL-1.1 / Apache-2.0 / Python-2.0 / ISC / MIT / BSD-2-Clause / BlueOak-1.0.0 |
| 打包态 `node scripts/verify-r9-desktop.mjs --packaged` | **3/3 PASS**（隔离桌面、打包应用加载渲染器与 SQLite v13、控制台 0 错误/退出码 0）；运行环境带 `GLASSNEWS_DISABLE_UPDATE_CHANNEL=1`（此时远端 Release 尚未创建，显式关闭以避免未建库时的 404 轮询日志干扰，未修改任何断言） |
| 打包态 `pnpm test:e2e` | **1 passed**（7.0 s，`GLASSNEWS_TEST_EXE=release/win-unpacked/GlassNews.exe` 且 `GLASSNEWS_DISABLE_UPDATE_CHANNEL=1`） |
| `verify-r11-portable.ps1` | **两轮 PASS**：SQLite v13，运行源 355 → 395，完整性 `ok`，`retained: true`，退出码 0；经 `pwsh.exe -NoProfile -File` 运行并清除 `ELECTRON_RUN_AS_NODE`、带 `GLASSNEWS_DISABLE_UPDATE_CHANNEL=1`；报告写入 `artifacts/reports/packaged-report.json` |
| 仓库卫生 | 项目 Markdown 20 文件 / 151 条相对链接 **0 死链**；`git diff -- src/mobile/` 与 `git diff b86f275 -- src/mobile/` 均为空；`plans/` 顶层仅 `CURRENT.md` 与 `SPEC.md`；`plans/archive/` 仅 `.gitkeep` + `HISTORY_R0_R11.md`；`docs/assets/social-preview.png` = `1280×640` / 512,374 B |
| 核心行数红线 | `electron/main.ts` 349/350、`electron/backend-service.ts` 61/250、`src/app/App.tsx` 286/450、`ArticleReaderPane.tsx` 498/500、`SourcesSection.tsx` 238/420、`SwarmView.tsx` 374/380 |

### 最终发布产物 SHA-256（`release/SHA256SUMS.txt`，共 377 B）

| 产物 | 大小（字节） | SHA-256 |
|---|---:|---|
| `release/GlassNews-Setup-0.1.0-x64.exe` | 133,012,955 | `5a92d0a8af5836b7937b320a38f36f8f61c8ae8da599a99852b5f7346d4a1b08` |
| `release/GlassNews-Portable-0.1.0-x64.exe` | 119,477,933 | `4b36bb665a72f6bb95e8846d9df390e5717dc80ca5972c618c3f46e5caa958c4` |
| `release/GlassNews-Setup-0.1.0-x64.exe.blockmap` | 139,327 | `8469dd31e7aded23dc6d45ef68c5be9d8fb131d4bb137c008c9c270301d7c46b` |
| `release/latest.yml` | 355 | `106360b1b101570442b20f0d086f8864ce5e83b68e0fba313b6238d2a9cecec1` |

### 最终零泄露复核（含 R13 全部提交）

- 备份包路径：`D:\glassnews-pre-r13-backup.bundle`（已验证完整可回滚）。
- 全历史作者与提交者唯一：`Lucy77m <271613388+Lucy77m@users.noreply.github.com>`。
- 7 项指定敏感串（本机用户目录、外部私密项目名/路径、本地工作台路径、仓库盘符路径、历史邮箱片段）`git log --all -S` 均为 **0 命中**；工作树 `git grep` 同类扫描亦为 0。
- 本地无 remote、无 tag、无远端仓库引用；`artifacts/` 与 `release/` 均被 `.gitignore` 忽略，不进入提交历史。

## Stage B 发布套件（已生成，仅本地；**未执行**）

- 双语 Release Notes：`artifacts/r13/release-notes-v0.1.0.md`（含《信息 Is All You Need》、核心亮点、Setup vs Portable 选型、Windows SmartScreen 说明、精确 SHA-256 表、已知边界；中英双语）。
- 一键幂等发布脚本：`artifacts/r13/publish-v0.1.0.ps1`（UTF-8、适配 PowerShell 7，已通过 `Parser::ParseFile` 语法检查，**只生成未执行**）。脚本流程：
  1. 校验 `gh` 登录为 `Lucy77m`、工作区干净、全历史零泄露与 SHA-256 资产完整；
  2. `gh repo create Lucy77m/GlassNews --public --description "…" --homepage "https://github.com/Lucy77m/GlassNews"`（已存在则跳过）；
  3. 配置 12 个 Topics，开启 Discussions / Issues / Private Vulnerability Reporting，关闭空 Wiki 与 Projects；
  4. `git remote add origin https://github.com/Lucy77m/GlassNews.git` 并 `git push -u origin main`；
  5. 创建带注记标签 `v0.1.0` 并推送；
  6. `gh release create v0.1.0 --title "GlassNews v0.1.0 — 《信息 Is All You Need》" --notes-file artifacts/r13/release-notes-v0.1.0.md --latest --verify-tag`（**不带 `--prerelease`**，正式 Release 便于自动更新识别），上传 5 个资产：Setup、Setup blockmap、Portable、`latest.yml`、`SHA256SUMS.txt`；
  7. 打印仓库 / Release / CI 链接，并提醒在 Settings → General → Social preview 上传 `docs/assets/social-preview.png`。

## 等待用户批准 Stage B

1. 请审阅重构后的 `README.md` / `README.en.md`、5 张 1440×900 截图、`docs/assets/hero-banner-{light,dark}.svg`、`docs/assets/social-preview.png`。
2. 请审阅 `artifacts/r13/release-notes-v0.1.0.md` 与 `artifacts/r13/publish-v0.1.0.ps1`。
3. 确认后执行：`pwsh.exe -NoProfile -File artifacts/r13/publish-v0.1.0.ps1`（需本机 `gh` 已以 `Lucy77m` 登录；执行前可先确认 `gh auth status`）。
4. 截至本文件收口：**尚未创建远端仓库、未推送任何代码或 Tag、未发布 Release**。
