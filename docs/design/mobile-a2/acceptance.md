# GlassNews Mobile Stage A2 收官验收报告（`mobile` 分支 · 严格零发布）

- **基线**：Mobile Stage A1 收官 `3530eda` / 桌面端 Stage R22 收官 `dd19aa2`
- **工作分支与目录**：`D:\GlassNews-mobile`（git worktree，分支 `mobile`，独立于 `D:\GlassNews` `main`）
- **开发态版本**：`v0.1.1`（桌面端 SQLite v21 零破坏；移动端 SQLite / IndexedDB schema v2）
- **发布策略**：严格仅本地 `mobile` 分支按波次提交，零 `git push` / 零 `git tag` / 零 GitHub Release。

---

## 一、Wave W0–W6 提交台账

| 波次 | Commit | 核心交付 |
| --- | --- | --- |
| Wave W0 | `a1dd3a5` | 安装 5 个 MIT 依赖（`@noble/hashes`、`@capacitor/network`、`@capacitor/haptics`、`@capacitor/filesystem`、`@capacitor/splash-screen`），更新 `THIRD_PARTY_NOTICES.md`、`package.json` `verify:mobile:a2`，撰写 A2 设计文档与 2 篇 ADR，创建 D 盘可控工具链脚本 `scripts/setup-android-toolchain-d.ps1` 与升级 `scripts/build-android-debug.ps1` |
| Wave W1 | `687a586` | 抽离零 Node/Electron/linkedom/Buffer 纯 TS 核心至 `src/core/`（评论聚合与净化、SimHash 转载折叠与来源线索、WebDAV AES-256-GCM + scrypt 加密、R21 同步合并与墓碑），桌面端 R21 `bookmark`/`tracking` 可选参数零破坏互通 |
| Wave W2 | `aded03a` | 移动端存储幂等升级 schema v1 → v2（`highlights`、`audio_states`、`feed_groups`、`feed_group_members`、`comment_cache`、`sync_tombstones`、`sync_passthrough_entities`、`local_sync_runs`），`createSelfHostedMobileFetch`（禁 3xx 重定向），Vault/TTS/ShareTarget/Device 原生桥接 |
| Wave W3 | `e9b258b` | 移动端业务引擎：按需评论与免费翻译、WebDAV 双向加密同步（含桌面实体无损透传）、TTS/播客统一听读控制器、段落划线批注、离线预缓存包、Backup v4 脱敏扩展 |
| Wave W4 | `9b1bd17` | 3 个零第三方依赖 Java 插件（`GlassNewsVaultPlugin`、`GlassNewsTtsPlugin`、`GlassNewsShareTargetPlugin`）与 `MainActivity` 注册、Manifest 权限加固（仅 `INTERNET` + `ACCESS_NETWORK_STATE`）、Adaptive Icon & SplashScreen、JUnit 4 单测与 GitHub Actions workflow 升级 |
| Wave W5 | `d7a20f8` | 四语（`zh-CN` / `en` / `ja` / `ko`）`mobile-a2.ts` 词典 + 全量移动端 UI 升级（热点页静音/Spotlight/未读过滤/离线包、话题覆盖透镜与转载折叠、精读页进度条/划线/图片灯箱/按需评论/迷你听读条、收藏库第 5 分段划线、设置页 WebDAV/关键词/听读三卡片） |
| Wave W6 | 本次提交 | 6 份 A2 单测套件 + `e2e/mobile-a2.spec.ts` + 独立安全/互通自审与加固修复 + 全量 12 项门禁验证 + 本验收报告 |

---

## 二、独立安全与互通自审记录（Wave W6）

1. **桌面 ↔ 移动端 WebDAV 加密完全互通**：`tests/mobile-a2-sync-crypto-and-merge.test.ts` 实测验证桌面端 `encryptSyncPayload` (`node:crypto`) 与移动端 `encryptSyncPayloadPure` (`Web Crypto + @noble/hashes scrypt`) 双向加解密字节级互通，口令错位或密文篡改均硬抛错，空口令兼容明文信封。
2. **桌面独有实体无损透传与墓碑不复活**：实测验证 `annotation`、`evidence`、`brief` 等桌面端实体经移动端接收并持久化至 `sync_passthrough_entities` 后，再次上传时完整回传不丢失；墓碑记录后旧版本实体不会复活。
3. **自建 WebDAV 回环地址加固修复（审计发现并已修复）**：审计 `src/mobile/native/http-bridge.ts` 发现共享的 `assertSafeSelfHostedUrl` 为兼容桌面本地服务放行了 loopback，而在移动端 WebDAV 场景下仅应允许公网 `https://` 或显式开启局域网开关后的 `https://` RFC1918 地址。已在 `createSelfHostedMobileFetch` 中新增显式 loopback（`127.0.0.1` / `localhost` / `::1`）拦截并补齐单测覆盖。
4. **3xx 重定向硬拦截**：自建 WebDAV 无论原生层（`disableRedirects: true`）还是 Web 回退层遇到任意 3xx 均直接抛出异常，防止携带 `Authorization: Basic` 凭证跨源泄露。
5. **零明文凭证与零生产代理泄露**：全仓 `src/mobile/` 零 `localStorage` 调用，WebDAV 密码与同步口令仅经 Keystore/Vault 保管；`Backup v4` 导出明确剔除 `comment_cache` 与所有凭证字段；`dist-mobile/assets/*.js` 产物扫描确认 0 处 `linkedom` / `ipcRenderer` / `electron/main` / `node:` 模块协议 / `__gn_dev_fetch` / `__GN_MOBILE_TEST_FETCH_BASE__`。
6. **React 健壮性与无障碍加固**：Wave W6 自审同步消除了 `src/mobile/` 中 5 处渲染期 `ref.current` 写入、1 处自定义弹窗（改用原生 `<dialog open>`）及多处循环内串行 `await`，将 `react-doctor` 分数提升至 **86 / 100 (Great)**（0 errors / 0 security / 0 accessibility）。

---

## 三、12 项验证门禁实测结果

| # | 门禁项 | 命令 / 检查项 | 实测结果 | 详细数据 |
| --- | --- | --- | --- | --- |
| 1a | Mobile A1 单测 | `pnpm verify:mobile:a1` | **PASS** | 5 files, 23 tests passed |
| 1b | Mobile A2 单测 | `pnpm verify:mobile:a2` | **PASS** | 6 files, 22 tests passed |
| 2 | 移动端构建与产物扫描 | `pnpm mobile:sync` + 扫描 `dist-mobile/assets/*.js` | **PASS** | 2476 modules, 9 Capacitor plugins 同步成功；9 个 JS 产物中 `linkedom` / `ipcRenderer` / `electron/main` / `node:` 模块协议 / `__gn_dev_fetch` / `__GN_MOBILE_TEST_FETCH_BASE__` 均为 **0 命中** |
| 3 | 移动端 E2E（A1 + A2） | `pnpm test:e2e:mobile` | **PASS** | 4/4 passed（`mobile-a1.spec.ts` 3/3 + `mobile-a2.spec.ts` 1/1；双视口 `390×844` & `412×915` × 5 纸感主题 × 4 语种，0 横向溢出，0 `[data-glass-host]`，0 XSS，0 console/page errors） |
| 4 | TypeScript 类型检查 | `pnpm typecheck` | **PASS** | `tsconfig.web.json` + `tsconfig.node.json` 均 0 errors |
| 5 | 国际化静态检查 | `pnpm verify:i18n` | **PASS** | 346 活跃文件 0 硬编码中文 UI 字符串 |
| 6 | Skill/MCP 同步检查 | `pnpm verify:skill-sync` | **PASS** | 46 tools / 8 resources / 6 prompts 一致 |
| 7 | React Doctor 体检 | `npx --yes react-doctor@0.9.23 . --yes` | **PASS** | **Score: 86 / 100 (Great)**，0 errors / 0 security / 0 accessibility（≥ 85 达标） |
| 8 | 桌面 R21 / R22 回归 | `pnpm verify:r21` & `pnpm verify:r22` | **PASS** | 全部通过，桌面端零退化 |
| 9 | 全仓单元测试 | `pnpm exec vitest run --maxWorkers=4` | **PASS** | 127 passed \| 3 skipped (130 files)；899 passed \| 20 skipped (919 tests)，0 failed |
| 10 | 桌面端生产构建 | `pnpm build` | **PASS** | main / preload / renderer / CLI 全部构建成功 |
| 11 | 架构与护栏红线 | 行数、diff 与静态扫描 | **PASS** | `electron/main.ts` = 348 行（≤ 350，与 `dd19aa2` diff 为空）；`src/components/liquid-glass/` diff 为空；`src/mobile/MobileApp.tsx` = 346 行（≤ 350）；`plans/` 顶层仅 `SPEC.md`、`CURRENT.md`（及 `archive/`）；`src/mobile/` 0 Mock / 0 `dangerouslySetInnerHTML` / 0 裸 hex / 0 `<12px` / 0 `localStorage` |
| 12 | Android 工具链探测 | `scripts/build-android-debug.ps1 -CheckOnly -RunTests` & `scripts/setup-android-toolchain-d.ps1 -CheckOnly` | **CHECK_ONLY PASS / BUILD NOT_RUN** | 探测结果：本机仅检测到 `D:\tools\jdk-25.0.5.1+2`（不支持 JDK 25），`D:\tools\jdk-21` 与 `D:\Android\Sdk` 未安装；`setup-android-toolchain-d.ps1 -CheckOnly` 退出码 0，未向 C 盘或系统环境变量做任何写入 |

---

## 四、诚实标注：`NOT_RUN` 项与后续真机验证路径

以下项目因当前机器尚未在 D 盘安装 JDK 17/21 与 Android SDK（严格遵守「禁止静默下载/禁止污染 C 盘/禁止修改全局注册表与环境变量」红线）而未在本机执行，特此如实标注为 **`NOT_RUN`**：

- `android/gradlew.bat testDebugUnitTest`（Android 原生 JUnit 4 单元测试） — **`NOT_RUN`**
- `android/gradlew.bat assembleDebug`（Android Debug APK 编译打包） — **`NOT_RUN`**
- Android 真机 / 模拟器安装、Keystore 硬件加密实测、系统 `ACTION_SEND` 分享目标与系统 TTS 实机联调 — **`NOT_RUN`**

如需在本机 D 盘一键配置隔离工具链并执行构建，可显式运行：

```powershell
pwsh.exe -NoProfile -File scripts/setup-android-toolchain-d.ps1 -Apply
pwsh.exe -NoProfile -File scripts/build-android-debug.ps1 -RunTests
```

或直接触发仓库内 `.github/workflows/android-debug.yml` 的手动 `workflow_dispatch` 在云端验证 JUnit 4 与 Debug APK 构建。
