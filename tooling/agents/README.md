# GlassNews Rust v2 开发环境与 Agent 技能

适用于 `rust` 分支（Windows x64 · Rust Core + Tauri v2）。在仓库根目录使用 PowerShell 7，先读 `AGENTS.md`、`plans/SPEC.md` 和 `plans/CURRENT.md`。此处只维护开发技能与本地恢复工具，产品助手另见 [官方技能](../../skills/glassnews-assistant/SKILL.md)。

## 技能清单概览（共 21 项）

- **11 项项目自研技能**（源在 `tooling/agent-skills/`）：
  - Rust 与验证：`glassnews-rust-core`、`glassnews-formal-verification`
  - 桌面与光学：`glassnews-tauri-desktop`、`glassnews-desktop-qa`、`glassnews-optical-guardrails`、`react-doctor`
  - 采集与数据：`glassnews-source-adapter`、`glassnews-sqlite-migration`
  - M2–M5 阶段契约：`glassnews-clustering-evaluation`、`glassnews-mcp-contract`、`glassnews-release`
- **10 项外部锁定技能**（均经 MIT / Apache-2.0 许可核查并锁定 40 位提交与 SHA-256，见 [manifest.json](manifest.json)）：
  - Rust / Tauri：`rust-best-practices`（Apollo）、`rust-async-patterns`（wshobson）、`tauri-rust`、`tauri-security`（fxckcode）
  - 现役前端与 Windows UIA：`vercel-react-best-practices`、`tailwind-design-system`、`accessibility-engineering`、`winapp-ui-automation`、`playwright-best-practices`、`vitest`
- 已移除与 `rust` 分支冲突或冻结的旧技能：`glassnews-desktop-development`、`glassnews-mobile-qa`、`electron-best-practices`、`android-cli`、`android-emulator-qa`、`android-performance`。

## 新工作树恢复

1. 先运行 `node tooling/agents/check.mjs`，在临时目录验证预览、恢复、幂等、Claude 映射、冲突保护、错误摘要与路径越界拒绝。
2. 运行 `node tooling/agents/restore.mjs --plan --claude` 预览 11 项项目技能恢复与 `.claude/skills/` 映射，核对 `ADD`/`OK`/`EXTERNAL`/`LINK_ADD` 后改为 `--apply --claude` 执行。目标主目录为 `.agents/skills`（Antigravity 与 Codex 共用），`.claude/skills` 仅建立指向对应目录的本地链接（两者均已在 `.gitignore` 中忽略）。
3. 恢复 10 项外部锁定技能：
   - 运行 `node tooling/agents/fetch.mjs` 从锁定提交稀疏检出到本地临时缓存并记下 `Cache:` 路径（不执行任何上游脚本）；
   - 运行 `node tooling/agents/restore.mjs --external "<Cache>" --plan --claude` 预览并校验 SHA-256，确认无误后将 `--plan` 换成 `--apply`。
4. 更新任意技能或摘要时，必须先在临时目录验证，经确认后同步更新 `manifest.json` 并复跑 `node tooling/agents/check.mjs`。遇到 `Conflict:` 立即停止，不强制覆盖。

## 配套工具与里程碑边界

- `setup.ps1`：按需在 `artifacts/agent-tooling/` 隔离安装 `react-doctor`、`winappcli`、`@modelcontextprotocol/inspector` 等本地工具（不污染项目依赖或系统 PATH）。
- `winapp.mjs`、`inspect.ps1`、`boundaries.mjs`、`preview.mjs`：沿自 `v0.1.1` Electron 基线的历史脚本，分别计划在 **W3（Tauri 真窗）**、**M4（`gn-cli mcp`）**、**M5（Electron 退役）** 切换为 Rust / Tauri 入口；在此之前严禁拿它们对 `rust` 分支产物下替代性结论。
