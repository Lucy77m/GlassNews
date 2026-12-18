# GlassNews 当前开发状态（`mobile` 分支 · Mobile Stage A2 已收官 · 严格零发布）

- **当前阶段**：**Mobile Stage A2 已收官（Wave W0–W6 全部完成）**（基于 Mobile Stage A1 `3530eda` 与桌面 Stage R22 `dd19aa2`；`v0.1.1` 开发态；桌面端 R1–R22 零退化；`mobile` 分支严格零发布）
- **基线提交**：A1 收官 `3530eda` / 桌面 R22 收官 `dd19aa2`（SQLite v21，46 MCP Tools / 8 Resources / 6 Prompts）
- **当前数据库版本**：桌面端 SQLite **v21**（零破坏）；移动端 SQLite / IndexedDB **schema v2**（幂等升级完成，兼容旧 `'read_item'` 墓碑）
- **Mobile Stage A2 波次进度（Wave W0–W6）**：
  - [x] Wave W0（安装 5 个 MIT 依赖 `@noble/hashes` / `@capacitor/network` / `@capacitor/haptics` / `@capacitor/filesystem` / `@capacitor/splash-screen`，更新 `THIRD_PARTY_NOTICES.md`、`package.json` `verify:mobile:a2`，撰写 A2 设计文档与 2 篇 ADR，创建 D 盘可控工具链脚本 `scripts/setup-android-toolchain-d.ps1` 与升级 `scripts/build-android-debug.ps1`，更新 `AGENTS.md` 与 `plans/CURRENT.md`）
  - [x] Wave W1（抽离零 Node/Electron/linkedom/Buffer 纯 TS 核心至 `src/core/` + 桌面 R21 `bookmark`/`tracking` 可选参数零破坏互通）
  - [x] Wave W2（移动端存储幂等升级 schema v1 → v2 + `createSelfHostedMobileFetch` + Vault/TTS/ShareTarget/Device 原生桥接）
  - [x] Wave W3（移动端业务引擎：评论、WebDAV 同步、听读控制、划线批注、离线预缓存包与 Backup v4 脱敏扩展）
  - [x] Wave W4（3 个零第三方依赖 Java 插件与 `MainActivity` 注册、Manifest 加固、Adaptive Icon 与 SplashScreen、JUnit 4 单测与 CI 升级）
  - [x] Wave W5（四语 `mobile-a2.ts` 词典 + 全量移动端 UI 升级）
  - [x] Wave W6（6 份 A2 单测 + `e2e/mobile-a2.spec.ts` + 独立安全/互通自审 + 全量 12 项门禁 + `docs/design/mobile-a2/acceptance.md`）
- **Mobile Stage A2 验收留证**：[docs/design/mobile-a2/acceptance.md](../docs/design/mobile-a2/acceptance.md)（全部 PC 自动化门禁 PASS，`react-doctor` Score 86/100 Great；Gradle JUnit / APK 与真机验证如实标注 `NOT_RUN`）
- **Mobile Stage A1 验收留证**：[docs/design/mobile-a1/acceptance.md](../docs/design/mobile-a1/acceptance.md)
- **桌面端基线验收**：[docs/design/r22/acceptance.md](../docs/design/r22/acceptance.md)
- **发布状态**：仅本地 `mobile` 分支按波次提交，严格零 `git push` / 零 `git tag` / 零 GitHub Release。
