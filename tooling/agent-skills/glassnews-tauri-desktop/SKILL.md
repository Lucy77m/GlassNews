---
name: glassnews-tauri-desktop
description: GlassNews Tauri v2、tauri-specta 强类型命令/事件、src/platform/tauri-adapter.ts、gnimg 图片协议或 65% Child WebView2 变更时使用。纯算法或数据库任务跳过。
---
先读 AGENTS.md、plans/SPEC.md、plans/CURRENT.md 与 docs/design/rust-v2/architecture.md，按当前阶段约束执行。

从 src/platform/desktop-bridge.ts 与 src/platform/tauri-adapter.ts 追踪到 apps/desktop-tauri/src/ 命令与事件。所有 DTO 显式使用 `#[derive(Serialize, Deserialize, specta::Type)]` 与 `#[serde(rename_all = "camelCase")]`；src/platform/tauri-bindings.ts 必须由 tauri-specta 自动生成，严禁手改或回退字符串 IPC。

electron/、android/、src/components/liquid-glass/ 严格只读，禁止修改；禁止向 src/ 引入 Node 或 Electron 专属 API；M2–M4 未移植能力返回诚实空态，严禁返回 Mock 假新闻。

原貌网页 65% Child WebView2 必须绑定独立 profileIdentifier（严禁后台采集器读取其 Cookie），弹窗/Ctrl+K/抽屉开启时立即隐藏避让 Win32 Z-Order，双语对照仅允许纯 textContent 注入。外部图片恒走 http://gnimg.localhost/<token> 自定义协议。

必跑 `cargo check -p desktop-tauri`、`cargo clippy -p desktop-tauri --all-targets`、`pnpm typecheck` 与 `pnpm build:tauri`。只报告可复核的命令、结果、脱敏证据及未验证项；失败保留现场，不降标。
