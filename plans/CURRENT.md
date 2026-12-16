# Stage R14 · `v0.1.1` 本地开发版（暂不发布）

2026-12-16。基线：`main` 于 `3566f9f`（Stage R13 收口，`v0.1.0` 已公开发布）。`package.json` 切入 `0.1.1` 开发态；SQLite 保持 schema v13，工作台备份保持 v4（兼容 v1–v3），`src/mobile/` 冻结，MIT 协议防火墙与 Zero-AI First 不动摇。**零发布保护**：本阶段不执行 `git push`、`git tag`、`gh release create`，不改动远端仓库。

> **当前状态**：Wave 0、Wave 1 已完成（Windows 全回归绿）；开始 Wave 2。

## Wave 进度表

| Wave | 内容 | 状态 | 本地提交 |
|---|---|---|---|
| 0 | 账本同步与 `0.1.1` 开发态（AGENTS / SPEC / CURRENT / package.json） | 已完成 | `83e4141` |
| 1 | 合入独立 Linux 适配工作线（3 个逻辑提交）+ Windows 全回归 | 已完成 | `a40c305` `6a545e9` `eec808e` `45d31c0` |
| 2 | 单源智能代理容错回退 + 全源连通性体检弹窗 + 热榜域名防劫持 | 进行中 | 待记 |
| 3 | 原貌网页 `WebContentsView` 滚屏双语免费对照翻译 + 媒体静音 | 排队 | 待记 |
| 4 | 中 / 英 / 日 / 韩四语 i18n + 韩语免费直译 + 非中文首启网络引导条 | 排队 | 待记 |
| 5 | 双通道本地零 Key MCP Server + `glassnews` CLI + Agent Skill 包 | 排队 | 待记 |
| 6 | macOS 适配 + 三端 CI 矩阵 + SignPath.io / 包分发模板 | 排队 | 待记 |
| 7 | 全量顺序门禁、打包态验收、文档收口与零发布核验 | 排队 | 待记 |

## Wave 0 · 账本同步与 `0.1.1` 开发态（范围）

- `AGENTS.md`：标题切入 `v0.1.1 开发版 · Stage R14`；更新持久层与发版基线（`0.1.1` 开发态、可选配置字段、行数上限引用精确文件名）；新增 Stage R14 红线（单源路由/域名防劫持、原貌双语沙箱与纯文本写入、四语 i18n 与韩语直译、MCP/CLI/Skill 安全边界、零发布保护）；登记 R15 排队项。
- `plans/SPEC.md`：切入 `v0.1.1` 开发版冻结规范；新增 Stage R14 五条验收样板；新增硬禁忌第 8、9 条；验收底线更新为 `v0.1.1` 开发态。
- `package.json`：`version` 从 `0.1.0` 升至 `0.1.1`（开发态，不发布）。

## 硬红线摘要（全过程）

1. 零发布：不 push / 不 tag / 不建 Release，不改远端；`docs/assets/social-preview.miora` 保持未跟踪原样。
2. Zero-AI First & MIT 防火墙：不引入 GPL/AGPL 或竞品源码；基础热点、聚合、阅读、免费直译、原貌双语（默认免费引擎）、FTS5 搜索与只读 MCP/CLI 均不绑定付费 AI Key；不调用真实付费模型。
3. 持久层零破坏：SQLite v13、备份 v4 不变；新配置只以带默认值的可选字段进入 `SettingsV1`；MCP Token 仅经 `safeStorage` 存 `credentials.enc`（键 `local-agent-token`）。
4. 行数上限：`electron/main.ts ≤ 350`、`electron/backend-service.ts ≤ 250`、`src/app/App.tsx ≤ 450`、`src/components/reader/ArticleReaderPane.tsx ≤ 500`、`src/components/settings/sections/SourcesSection.tsx ≤ 420`、`src/views/swarm/SwarmView.tsx ≤ 380`。
5. 光学、冻结与卫生：`[data-glass-host] ≤ 8`、双尺寸稳定后静止/非玻璃区移鼠 WebGL2 绘制 = 0（不放宽断言）；Tailwind 新样式入 `@layer gn-components`；`src/mobile/` 零改动；`plans/` 顶层仅 `SPEC.md` 与 `CURRENT.md`；所有新提交署名 `Lucy77m <271613388+Lucy77m@users.noreply.github.com>`；React Doctor 0 错误；文档不写本机私密目录或隐私串。

## R15 排队项（本阶段不施工）

- 热点生命周期 / 扩散轨迹
- 暖炭黑墨夜间纸面
- 专业源包
- 规则引擎与多渠道 Webhook

## 上阶段归档（Stage R13 · `v0.1.0` 公开发布，2026-12-15 已完成）

- 公开仓库 `https://github.com/Lucy77m/GlassNews`，注记标签 `v0.1.0` 指向 `57e1bcc`，正式 Release `v0.1.0` 上传 5 个资产（Windows 安装包 / Portable / blockmap / `latest.yml` / `SHA256SUMS.txt`）；CI run `49567777369` 成功。
- 历史细节（脱敏重写、banner 截图、发布脚本）保留在 git 历史与 `CHANGELOG.md`。

## Wave 1 · 实测记录

- 合入 3 个逻辑提交（通用修复 / Linux 发行与字体 / 文档整合），临时 fetch remote 已删除；`package.json` 保持 `0.1.1`，新增 `desktopName` 与 Linux 脚本。
- `pnpm install --frozen-lockfile` 通过（新增 `@fontsource-variable/noto-sans-sc@5.3.2`，筛选安装 `install-electron` 二进制可用）。
- `pnpm typecheck` 通过；`pnpm test` 66 文件 / 538 通过 + 13 平台跳过（共 551），修复 `appImageExecutable` 在 Windows 宿主运行 Linux 夹具时的路径分隔符比较（`45d31c0`）；`pnpm build` 通过。
- `verify:desktop` 23 项 0 失败；`verify:r7` 8/8；`verify:r9` 8/8；`verify:r10` 14/14；`verify:r11` 35 单测 + Playwright E2E 1 passed；`react-doctor@0.9.23` 0 错误（198 条非错误风格告警，Score 61）。
