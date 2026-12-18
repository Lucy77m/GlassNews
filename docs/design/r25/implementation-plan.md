# Stage R25 实施计划（`v0.1.1` 开发态 · 严格零发布）

> **主题**：Windows 壳层与通知精修 × 稳定性清障 × 真机演练桥接 × 跨语精度补强  
> **基线提交**：`ae3d08a`（Stage R24 收官；SQLite v23，Backup v4，51 MCP Tools / 9 Resources / 7 Prompts，`electron/main.ts` 312/350 行）  
> **持久层与契约**：保持 **SQLite v23**、**Backup v4**、**MCP 51/9/7** 与既有 `SettingsV1` 零破坏（本阶段不升级数据库版本、不新增 MCP 工具、不改动设置页结构）  
> **执行原则**：全部波次 W0–W7 均必须完成，不设顺延项；任意一项卡住立即停下回报；严格零发布（禁止 `git push` / `git tag` / `gh release`）

---

## 1. 目标与根因诊断（基于实盘代码与本机证据）

### 1.1 任务栏图标回退为 Electron 原子图标的完整根因（已实证）

本轮对代码与本机 Windows Shell 实测发现，图标「又变回 Electron 原子图标」并非图标资产损坏（`build/icon.ico` 含 7 帧至 256×256，`release/r24/` 的 Setup / Portable / win-unpacked 可执行文件内嵌图标均正确），而是 **3 重原因叠加**：

1. **开始菜单快捷方式污染（本机已实测确认）**：本机 `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Electron.lnk`（2026-12-18 02:22 生成）指向 `D:\GlassNews\node_modules\electron\dist\electron.exe`，`IconLocation=,0`（Electron 原子图标），且其 `IPropertyStore` 中的 `System.AppUserModel.ID`（`{9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3}`, pid=5）正是 **`com.glassnews.app.dev`**。开发态下任何一次 `new Notification().show()` 都会促使 Windows Toast 层寻找匹配 `com.glassnews.app.dev` 的开始菜单 `.lnk`，缺位时 Electron 自动生成的 `Electron.lnk` 使用默认原子图标并永久劫持 Windows 11 任务栏分组图标。
2. **开发态 `setAppDetails` 缺参失效**：[windows-shell.ts](file:///d:/GlassNews/electron/windows-shell.ts#L73-L77) 的 dev 分支仅传了 `appId`、`appIconPath`、`relaunchDisplayName`，**漏传 `relaunchCommand`**。按 Win32 `IPropertyStore` 与 Electron 官方契约，`relaunchCommand` 与 `relaunchDisplayName` 必须成对提供，否则两者均被系统忽略，任务栏直接回退采用 `Electron.lnk` 的原子图标。
3. **无自动化窗口属性门禁**：现仅有单测 mock `setAppDetails`，缺少对真实运行态窗口句柄（HWND）的 `SHGetPropertyStoreForWindow` 实测校验。

### 1.2 系统通知一直挂着不自动退场的根因

经排查，应用内 Toast（[toast-store.ts](file:///d:/GlassNews/src/lib/toast-store.ts#L19)）已具备 2.6s / 5s 自动消失，渲染进程无 Web `Notification` 调用；实际「弹出来一直挂着」的是主进程 **4 处分散的原生 `new Notification(...)`**：
- [main.ts](file:///d:/GlassNews/electron/main.ts#L132)（首次隐藏到托盘提示，不查免打扰/静音）
- [background-sync.ts](file:///d:/GlassNews/electron/background-sync.ts#L172)（后台同步重要变化批提醒）
- [rule-notifications.ts](file:///d:/GlassNews/electron/backend/rule-notifications.ts#L14)（规则推送，且缺失点击聚焦主窗口回调）
- [desktop-ipc.ts](file:///d:/GlassNews/electron/ipc/desktop-ipc.ts#L182)（`notification:show-due-review` 到期复盘提醒，不查免打扰/静音）

这 4 处均未设置自动 `close()`、未持有防 V8 GC 强引用、无去重与并发限流。Electron 在 Windows 上通过 `notification.close()` 可实现确定性 3 秒退场（用户已明确接受其代价：同时从 Windows 通知中心移除）。

### 1.3 R24 遗留代码 Bug 与验收欠账

代码深度审阅还发现 **4 个潜伏在 R24 中的真实 Bug + 1 个文档/命令断链 + 2 项遗留主线**：
1. **稳定性重启破坏便携态且误报异常退出**：[r24-stability-ipc.ts](file:///d:/GlassNews/electron/ipc/r24-stability-ipc.ts#L48-L56) 与 [crash-guard.ts](file:///d:/GlassNews/electron/stability/crash-guard.ts#L56) 调用裸 `app.relaunch(); app.exit(0)`，既未走 [desktop-ipc.ts](file:///d:/GlassNews/electron/ipc/desktop-ipc.ts#L140-L162) 的便携版 `PORTABLE_EXECUTABLE_FILE` / AppImage 启动器解析，又因 `app.exit(0)` 跳过 `quit` 钩子导致 `.session-running` 哨兵残留，重启后必然误报「上次异常退出」。
2. **睡眠/唤醒事件销毁期空指针**：[power-network.ts](file:///d:/GlassNews/electron/stability/power-network.ts#L27-L31) 直接调用 `window()?.webContents.send('stability:changed')`，未判 `isDestroyed()`。
3. **存储故障标志永不自清**：[storage-fault.ts](file:///d:/GlassNews/electron/stability/storage-fault.ts#L9-L29) 触发一次 `ENOSPC / SQLITE_BUSY` 后 `storage.fault` 永久锁死直至整应用重启，缺少可写恢复后自动清除闭环。
4. **无托盘时单实例与深链不置前**：[main.ts](file:///d:/GlassNews/electron/main.ts#L155-L160) `second-instance` 中 `if (!trayService) return` 导致无托盘态二次点击图标或拉起 `glassnews://` 深链时主窗口不会恢复置前。
5. **长跑命令缺失**：[manual-checklist.md](file:///d:/GlassNews/docs/design/r24/manual-checklist.md#L26) 写了 `pnpm soak:r24 --hours 2`，但 [package.json](file:///d:/GlassNews/package.json#L86-L89) 中根本不存在该脚本。
6. **跨语同题精度欠账**：R24 holdout 70 对仅 P **0.9000** / R **0.3000**（`WARN_NOT_MET`），[clustering-xlingual.ts](file:///d:/GlassNews/electron/backend/clustering-xlingual.ts#L315-L371) 存在长导语稀释 Jaccard、导语级数字/年份硬冲突误杀正例、缺少泛宏实体标题动词门控导致同公司不同事件误合并、缺 `trillion/万亿/兆` 与中文 `¥` 归属、`xl:` 候选索引未覆盖显著拉丁专名等通用算法短板。
7. **Electron 补丁回补未落盘**：R24 W6 已记录 `electron@45.8.2`（45.x 安全补丁）为 `RECORDED_NOT_APPLIED`。

---

## 2. 用户已确认决策（D1–D13，不可擅自变更）

| 编号 | 决策项 | 已确认方案 |
| --- | --- | --- |
| D1 | 图标问题范围与修复边界 | 根治 `pnpm dev` 任务栏图标（同时加固解包/便携/安装全形态）：补齐 dev `relaunchCommand`；授权非测试态写入 `%APPDATA%\Microsoft\Windows\Start Menu\Programs\GlassNews (Dev).lnk`（带 GlassNews 图标 + `com.glassnews.app.dev`）；安全迁移指向本仓或 `com.glassnews.app.dev` 的陈旧 `Electron.lnk`。窗口标题保持 `GlassNews`。 |
| D2 | 窗口壳层实测门禁 | 通过 `SHGetPropertyStoreForWindow` 实测真实窗口 HWND 的 `AppUserModel.ID` 与重启图标，覆盖 dev / `win-unpacked` / Portable 三形态。 |
| D3 | 通知 3 秒自动退场 | 全部桌面系统通知（托盘提示、重要变化、规则推送、到期复盘）统一 3 秒后 `close()`；接受在 Windows 上同时移出通知中心；不改设置页结构。 |
| D4 | 通知统一入口与守卫 | 新建 `electron/desktop-notice.ts` 收归全部 4 处调用（强引用防 GC、退出清计时器、click 竞态安全、点击规则通知也唤起主窗口），并加源码静态守卫测试禁止其他文件直接 `new Notification`。 |
| D5 | 通知防刷屏与策略收紧 | 同标题 60 秒去重、同时最多 3 条活跃通知、超出合并为「另有 N 条」；托盘提示与到期复盘也严格尊重免打扰时段与 `mutedUntil`。 |
| D6 | R24 4 个稳定性 Bug 修复 | 统一便携/AppImage 安全重启（并主动清理哨兵防误报）；`power-network` 销毁判空；`storage.fault` 写入恢复后自动清除；移除无托盘 `second-instance` 早退。 |
| D7 | 真机演练桥接边界 | 混合模式、不提权、不碰真实用户库：磁盘写满与损坏库恢复在隔离临时目录自动化演练；睡眠唤醒、物理断网、2 小时长跑提供交互式证据采集脚本与手动清单自动判定 `PASS/FAIL`。 |
| D8 | 真实长跑脚本 | 新增 `pnpm soak:r25`（支持 `--hours 2` 与 `--minutes N` 快速冒烟），隔离目录采样主/渲染进程 RSS、DB/WAL 与事件数，自动判定并出 JSON 报告。 |
| D9 | 跨语同题独立集与标注 | 新建 `tests/fixtures/r25-xlingual/` ≥300 对（`dev ≥150` / `holdout ≥150`），按连通分量切分防文章/URL/标题/事件跨区，与冻结 600 对及 R24 233 对三向零重叠；Codex 按写死规范逐对标注并附理由；审计 holdout 前生成 30 对盲抽清单供用户抽检；holdout 仅审计一次。 |
| D10 | 跨语目标与红线 | 精度优先：R25 holdout 硬目标 **P ≥ 0.95**、软目标 **R ≥ 0.40**；不达标如实 `WARN_NOT_MET`；冻结 600 对只读且 `zh-zh` / `en-en` / overall / en-zh 不退化；R24 fixture 原样不动。 |
| D11 | Electron 安全补丁 | 同 45.x 主版本内升级至最新 `45.8.x` 补丁版，全量门禁与 E2E 验证无回归。 |
| D12 | 持久层与打包约定 | 保持 SQLite v23 / Backup v4 / MCP 51-9-7 不变；隔离打包输出到 `release/r25/`；锁定 `release/r16…r24` 哈希零变动；严格零 push / 零 tag / 零 Release。 |
| D13 | 执行完备性 | **全部必须完成，不设顺延项**；任一波次被外部网络、权限或不可控故障卡住时立即停下并附证据回报。 |

---

## 3. 架构变更总览

```mermaid
flowchart LR
  subgraph Shell["W1 · Windows 壳层与图标"]
    WS["electron/windows-shell.ts\nsetAppDetails(dev/pkg/portable)\nensureDevStartMenuShortcut\nmigrateStaleDevElectronShortcut"]
    MWL["main-window-lifecycle.ts\ncapture-window.ts\nnativeImage + setIcon"]
    GATE["scripts/verify-r25-window-shell.ps1\nSHGetPropertyStoreForWindow\n(dev / unpacked / portable)"]
    WS --> MWL --> GATE
  end

  subgraph Notice["W2 · 统一 3 秒桌面通知"]
    CALLS["main.ts / background-sync.ts\nrule-notifications.ts / desktop-ipc.ts"]
    DN["electron/desktop-notice.ts\n• 强引用 Set 防 GC\n• 3000ms close() + unref\n• 60s 去重 / 并发≤3 / 溢出合并\n• 免打扰与 mutedUntil 统一拦截"]
    GUARD["tests/r25-desktop-notice.test.ts\n源码静态守卫(0 处裸 new Notification)"]
    CALLS --> DN --> GUARD
  end

  subgraph Stab["W3/W4 · 稳定性清障与真机桥接"]
    REL["electron/relaunch.ts\nflush + clearSentinel + portable/AppImage"]
    PWR["power-network.ts (isDestroyed 判空)"]
    IO["storage-fault.ts (成功写入自动 clearFault)"]
    DRILL["scripts/soak-r25.mjs\nscripts/verify-r25-hardware-drill.mjs"]
    REL & PWR & IO --> DRILL
  end

  subgraph XL["W5 · 跨语精度补强"]
    COL["collect/build-r25-xlingual.mjs\n连通分量切分 · ≥300 对\n三向零重叠校验"]
    ENG["clustering-xlingual.ts\n标题/导语分离冲突\n泛宏实体门控 + 单位/繁简归一\nxl: 显著拉丁词索引"]
    AUD["tests/r25-quality.gate.ts\n单次 holdout 审计 + 30 对盲抽清单"]
    COL --> ENG --> AUD
  end
```

---

## 4. 需要用户留意的风险与审阅要点

> [!IMPORTANT]
> **风险 1 · 本机开始菜单文件改动（已获 D1 明确授权，但须严格隔离测试态）**  
> `ensureDevStartMenuShortcut()` 与 `migrateStaleDevElectronShortcut()` 会操作 `%APPDATA%\Microsoft\Windows\Start Menu\Programs\`。为避免 Vitest / Playwright / `verify-*` 污染真实环境，代码必须严格守卫：仅当 `process.platform === 'win32' && !app.isPackaged` 且**未命中任何测试隔离信号**（`VITEST`、`PLAYWRIGHT_TEST`、`GLASSNEWS_DISABLE_SHELL_SHORTCUT=1`、`--user-data-dir` 指向系统临时目录）时才操作真实开始菜单；删除 `Electron.lnk` 前必须校验其 target 命中本仓 `node_modules\electron\dist\electron.exe` **或** `appUserModelId === 'com.glassnews.app.dev'`。

> [!WARNING]
> **风险 2 · 跨语独立 300 对数据集与 Electron 45.8.x 补丁依赖外网**  
> W5（采集 ≥300 对全新真实 en-zh 公开新闻）与 W6（安装 Electron 45.8.x 二进制）需要外网可达。按 D13 约定，**若 Codex 沙箱无外网或无法拉取真实源/Electron 包，必须立即停下回报，严禁合成/伪造新闻对、严禁从冻结 600 对或 R24 数据集拷贝样本、严禁跳过补丁静默放行**。

> [!CAUTION]
> **风险 3 · 跨语零作弊与 R24 门禁保护**  
> 禁止修改 `tests/fixtures/r17-corpus/` 与 `tests/fixtures/r24-xlingual/` 的任何字节；禁止拿 R24 `holdout` 或 R25 `holdout` 调参；R25 算法改动必须严格遵守 `zh-zh` / `en-en` 路径逐比特不变，且不得用 `docs/redlines/` 改写破坏 `scripts/check-redline-coverage.mjs`（该脚本锁定比对 `51229c8:AGENTS.md` 中的 R14–R23 10 阶段 58 条目 60 句，**R14–R23 文件与 `COVERAGE.md` 原行不得改动**）。

> [!NOTE]
> **风险 4 · 物理硬件动作仍需用户本机配合最后一步**  
> Codex 可自动完成隔离盘写满演练、损坏库恢复实窗演练与 3 分钟 `soak:r25` 冒烟；但「笔记本真实合盖睡眠/唤醒」「真实关闭 Wi-Fi/飞行模式」「2 小时真实长跑」以及「30 对跨语标注抽检」最终需由用户在自己机器上按 W4/W5 交付的脚本与清单执行并回填结论。

---

## 5. 分波次详细实施方案（W0–W7）

每波结束均须单独提交本地 `main`（作者统一 `Lucy77m <271613388+Lucy77m@users.noreply.github.com>`），提交前至少通过 `pnpm typecheck` 与本波相关 Vitest 测试。

---

### Wave W0 · 基线锁定、账本先改与规格建立

#### [NEW] `docs/design/r25/implementation-plan.md`
原样复制本计划文件入仓。

#### [NEW] `docs/design/r25/spec-handoff.md` · `brief.md` · `acceptance.md`（骨架） · `hardware-drill-checklist.md`（骨架）
明确 R25 范围、D1–D13 决策、验收标准与手动真机回填表格模板。

#### [NEW] `docs/adr/r25-windows-shell-and-notifications.md` · `docs/adr/r25-xlingual-precision.md`
记录：
1. Windows AUMID + Start Menu `.lnk` + `IPropertyStore` 成套属性契约，以及 3 秒 `close()` 通知中心的明确权衡；
2. R25 跨语标注规范（正例「同一具体事件」、难负例「同实体不同事件 / 同题材不同数字或日期 / 盘点综述 / 立场评论」、连通分量防泄漏切分规则、三向零重叠规范）。

#### [MODIFY] `AGENTS.md` · `plans/SPEC.md` · `plans/CURRENT.md` · `GLOSSARY.md`
- 遵循「先改账本再动代码」：切换现行开发态为 Stage R25（SQLite v23，Backup v4，MCP 51/9/7）；
- **红线守恒护栏**：不得改动 `docs/redlines/r14.md`…`r23.md` 与 `docs/redlines/COVERAGE.md` 中既有 R14–R23 表格行；可将 R24 补充归档到 `docs/redlines/r24.md` 并在 `AGENTS.md` 末尾切为 `## R25 开发态补充`，立即运行 `node scripts/check-redline-coverage.mjs` 确认 PASS；
- 采集改动前基线存 `artifacts/r25/`：`typecheck`、`pnpm test`、`verify:r24`、`verify:r24:quality`、`check-core-line-limits`、`release/r16…r24` 顶层文件 SHA-256 存 `artifacts/r25/release-r16-r24-before.sha256`。

---

### Wave W1 · 任务栏图标根治与 Windows 壳层全形态加固

#### [MODIFY] `electron/windows-shell.ts`
1. 补齐 `ApplyWindowAppDetailsOptions` 的可选 `appPath?: string` 参数；
2. 修复 dev 分支（`!options.isPackaged`），成套写入 `appId`、`appIconPath`、`appIconIndex: 0`、`relaunchCommand`、`relaunchDisplayName`：
```ts
const execPath = options.execPath ?? process.execPath
const appPath = options.appPath?.trim()
const relaunchCommand = appPath ? `"${execPath}" "${appPath}"` : `"${execPath}"`
win.setAppDetails({
  appId: 'com.glassnews.app.dev',
  ...(validIcon ? { appIconPath: validIcon, appIconIndex: 0 } : {}),
  relaunchCommand,
  relaunchDisplayName: 'GlassNews',
})
```
3. 新增可测试的纯逻辑 + 依赖注入接口：
   - `isIsolatedTestUserData(argv, env, tempRoots)`：识别 `VITEST`、`PLAYWRIGHT_TEST`、`GLASSNEWS_DISABLE_SHELL_SHORTCUT === '1'` 或 `--user-data-dir=` 落在系统临时目录时返回 `true`，绝不触碰真实开始菜单；
   - `ensureDevStartMenuShortcut(options)`：在 `win32 && !isPackaged && !isolated` 下，通过 `shell.writeShortcutLink(shortcutPath, 'replace', { target: execPath, args: appPath, cwd: appPath, icon: validIcon, iconIndex: 0, appUserModelId: 'com.glassnews.app.dev', description: 'GlassNews (Dev)' })` 写入/更新 `%APPDATA%\Microsoft\Windows\Start Menu\Programs\GlassNews (Dev).lnk`；若已存在且目标、图标、AUMID 全部一致则幂等跳过；
   - `migrateStaleDevElectronShortcut(options)`：检查 `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Electron.lnk`；通过 `shell.readShortcutLink` 读取 `target` 与 `appUserModelId`，**仅当** `appUserModelId === 'com.glassnews.app.dev'` **或** `target` 规范化后匹配当前仓库的 `node_modules/electron/dist/electron.exe` 时才删除并写 info 日志；否则 `reason: 'unrelated-shortcut'` 原样保留；
   - `syncWindowsShellIdentity(options)`：组合 `cleanupStaleTempStartMenuShortcut` +（dev 时）`ensureDevStartMenuShortcut` + `migrateStaleDevElectronShortcut`，供 `electron/main.ts` 单行调用。

#### [MODIFY] `electron/main-window-lifecycle.ts` · `electron/capture-window.ts`
- 使用 `nativeImage.createFromPath(appIcon)`（非空时同时传给 `new BrowserWindow({ icon })` 并在 win32 上显式 `window.setIcon(iconImg)` 双保险设置 `WM_SETICON` 大小图标）；
- 调用 `applyWindowsWindowAppDetails` 时传入 `appPath: app.getAppPath()`；
- 保持窗口标题为 `'GlassNews'`。

#### [MODIFY] `electron/main.ts`
- 将原 `cleanupStaleTempStartMenuShortcut({ logger })` 替换为 `syncWindowsShellIdentity({ isPackaged: app.isPackaged, isPortable: isPortableBuild(), iconPath: resolveAppIconPath(), appPath: app.getAppPath(), logger })`（行数净增量 ≤ 2 行，远低于 350 行红线）。

#### [NEW] `scripts/verify-r25-window-shell.ps1` · `scripts/verify-r25-window-shell.mjs`
- `verify-r25-window-shell.ps1`：使用 C# P/Invoke 调用 `shell32.dll!SHGetPropertyStoreForWindow(IntPtr hwnd, ref Guid iid, out IPropertyStore store)` 读取真实可见窗口的：
  - `PKEY_AppUserModel_ID` (`{9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3}`, pid=5)
  - `PKEY_AppUserModel_RelaunchIconResource` (pid=3)
  - `PKEY_AppUserModel_RelaunchCommand` (pid=2)
  - `PKEY_AppUserModel_RelaunchDisplayNameResource` (pid=4)
  - `SendMessage(hwnd, WM_GETICON, ICON_BIG/ICON_SMALL)` 验证非零图标句柄；
- `verify-r25-window-shell.mjs`（接入 `package.json` 的 `"verify:r25:shell"`）：
  - 形态 1（**dev**，隔离 `--user-data-dir`）：断言 `appId === 'com.glassnews.app.dev'`、`relaunchIcon` 指向 `build\icon.ico,0`、`relaunchCommand` 非空、`WM_GETICON` 非空；
  - 形态 2（**win-unpacked**，`release/r25/win-unpacked/GlassNews.exe`）：断言 `appId === 'com.glassnews.app'`、`relaunchIcon` 指向 `build\icon.ico,0`、`relaunchCommand` 指向 `GlassNews.exe`；
  - 形态 3（**Portable**，`release/r25/GlassNews-Portable-0.1.1-x64.exe`）：断言 `appId === 'com.glassnews.app.portable'`、`relaunchIcon` 指向 `GlassNews-Portable-0.1.1-x64.exe,0`（而非 `%TEMP%`）、`relaunchCommand` 指向便携 exe；
  - 输出 JSON 证据至 `artifacts/r25/window-shell-report.json`。

#### [NEW] `tests/r25-windows-shell.test.ts`（并保持 `tests/r12-windows-shell.test.ts` 全绿）
覆盖 dev/pkg/portable 的 `setAppDetails` 成套参数、测试态隔离守卫、开发态快捷方式写入与幂等更新、仅迁移匹配本仓/dev AUMID 的 `Electron.lnk`（绝不误删其他项目 `Electron.lnk`）。

---

### Wave W2 · 统一 3 秒自动退场桌面通知（`electron/desktop-notice.ts`）

#### [NEW] `electron/desktop-notice.ts`
核心契约与实现要点：
```ts
export const DESKTOP_NOTICE_AUTO_DISMISS_MS = 3000
export const DESKTOP_NOTICE_DEDUPE_WINDOW_MS = 60_000
export const DESKTOP_NOTICE_MAX_ACTIVE = 3

export interface DesktopNoticeRequest {
  title: string
  body: string
  category: 'tray-hint' | 'alert-batch' | 'rule' | 'due-review' | 'overflow-summary'
  /** 默认 true：校验免打扰时段与 mutedUntil */
  respectQuietAndMute?: boolean
  /** 默认 true：受 60 秒同标题去重与并发≤3 约束 */
  dedupe?: boolean
  onClick?: () => void
  settings?: unknown
  now?: Date
}
```
关键行为：
1. **全局聚焦回调注入**：`configureDesktopNotice({ onFocusMainWindow, getSettings, localeT })`，默认所有通知点击均先取消自动关闭计时器、唤起主窗口，再执行可选附加回调（如到期复盘导航到复盘队列）；
2. **统一免打扰与静音校验**：读取 `settings.reminders`（`mutedUntil`、`quietHoursEnabled`、`quietHoursStart`、`quietHoursEnd`），复用 [alerts.ts](file:///d:/GlassNews/electron/backend/alerts.ts#L59-L80) 的 `isAlertMuted()` 与 `isWithinQuietHours()`；托盘首次提示与到期复盘同样受其约束；
3. **60 秒同标题去重**：按归一化标题 `title.trim().toLowerCase()` 记录上次展示时间戳，60 秒内重复触发直接返回 `{ shown: false, reason: 'deduped' }`（同时清理过期条目防止 Map 增长）；
4. **并发上限 3 条 + 溢出合并**：维护强引用集合 `activeNotices: Set<ActiveNotice>`；当 `activeNotices.size >= 3` 时，将溢出条目累计计数并在短防抖窗（如 250ms）或有空位时合并发出单条四语汇总通知（`r25.noticeOverflowTitle` / `r25.noticeOverflowBody`），避免叠屏刷屏；
5. **强引用 + 3000ms 自动 `close()` + 竞态安全**：
   - `notice.show()` 后立即入 `activeNotices` 并设置 `timer = setTimeout(() => safeClose(entry), 3000)`，调用 `timer.unref?.()`；
   - `click` 事件：先标记 `clicked = true`、`clearTimeout(timer)`、执行 `onClick()`、`safeClose(entry)`；
   - `close` / `failed` 事件：清计时器并从 `activeNotices` 删除，幂等防重入；
   - `disposeDesktopNotices()`：在 `main.ts` 的 `will-quit` 中调用，清空全部定时器、关闭残余合并器并清空 `activeNotices` 与去重状态（单测提供 `resetDesktopNoticeStateForTests()`）。

#### [MODIFY] 4 处通知调用点 + `electron/main.ts` + 四语本地化
- [main.ts](file:///d:/GlassNews/electron/main.ts#L131-L139)：移除 `Notification` 直接导入，改调 `showDesktopNotice({ title, body, category: 'tray-hint', settings: current })`；在 `whenReady` 注入 `configureDesktopNotice(...)`，在 `will-quit` 调用 `disposeDesktopNotices()`；
- [background-sync.ts](file:///d:/GlassNews/electron/background-sync.ts#L171-L184)：移除 `Notification` 直接导入，改调 `showDesktopNotice({ title, body, category: 'alert-batch', settings: rawSettings })`；
- [rule-notifications.ts](file:///d:/GlassNews/electron/backend/rule-notifications.ts#L1-L16)：移除 `Notification` 直接导入，改调 `showDesktopNotice({ title: first.title, body: first.body, category: 'rule', settings: { reminders } })`，天然补齐点击唤起主窗口与 3 秒自动退场；
- [desktop-ipc.ts](file:///d:/GlassNews/electron/ipc/desktop-ipc.ts#L180-L194)：移除 `Notification` 直接导入，改调 `showDesktopNotice({ title, body, category: 'due-review', settings: readStoredSettings(), onClick: () => { ... send('app:navigate-review-queue') } })`；
- [src/i18n/locales/{zh-CN,en-US,ja-JP,ko-KR}/r25.ts]（及 `electron/i18n-main.ts`）：新增溢出合并通知的四语文案键，过 `pnpm verify:i18n`。

#### [NEW] `tests/r25-desktop-notice.test.ts`
1. **源码守卫测试**：递归扫描 `electron/` 与 `src/`（排除 `src/mobile/`、`src/components/liquid-glass/`、`electron/desktop-notice.ts`），断言零处裸 `new Notification(`；
2. **假时钟行为测试**：2999ms 未关闭 → 3000ms 自动 `close()`；点击后取消定时器且只触发一次回调；强引用在 `close`/`failed`/3000ms 后完全释放；`disposeDesktopNotices()` 清空所有挂起定时器；60 秒同标题去重、61 秒放行；并发达到 3 条后第 4–6 条合并为单条「另有 3 条提醒」；免打扰时段与 `mutedUntil` 下托盘提示和到期复盘均返回 `suppressed`。

---

### Wave W3 · R24 稳定性与单实例 4 个真实代码 Bug 修复

#### [NEW] `electron/relaunch.ts`
统一跨平台/便携态安全重启协调器：
```ts
export function relaunchGlassNews(options: {
  flushWindowState?: () => void
  clearSentinel?: () => void
  onBeforeQuit?: () => void
  isPortable?: boolean
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  argv?: string[]
  useExitAfterRelaunch?: boolean
}): boolean
```
逻辑：
1. 调用 `flushWindowState?.()`；
2. 主动调用 `clearSentinel?.()` 删除 `.session-running`（哪怕后续走 `app.exit(0)`，重启后也绝不误报「上次异常退出」）；
3. 复用 `isPortableBuild()` 解析 Windows `PORTABLE_EXECUTABLE_FILE` 或 Linux `APPIMAGE`（验证可执行权限），构造 `launcher = portableExe ? { execPath: portableExe } : undefined`，过滤 `--hidden`；
4. 调用 `onBeforeQuit?.()`（将 `ctx.isQuitting = true`），调用 `app.relaunch(...)`，常规路径走 `app.quit()`，已关闭 DB 的恢复路径（如 `restore-snapshot`）可指定 `useExitAfterRelaunch: true` 走 `app.exit(0)`（因哨兵与状态已在步骤 1–2 落盘清理，绝不残留）。

#### [MODIFY] `electron/stability/crash-guard.ts` · `electron/ipc/r24-stability-ipc.ts` · `electron/ipc/desktop-ipc.ts`
- `crash-guard.ts` 导出 `clearActiveSentinel()`（供安全重启显式清除 `.session-running`），并将崩溃弹窗 `choice === 2` 的裸 `app.relaunch(); app.exit(0)` 改为调用 `relaunchGlassNews({ clearSentinel: clearActiveSentinel, useExitAfterRelaunch: true })`；
- `r24-stability-ipc.ts` 的 `stability:restore-snapshot` 与 `stability:enter-normal-mode` 全部改调 `relaunchGlassNews(...)`（补齐 `ctx.isQuitting = true`、窗口 flush、哨兵清理与便携 exe 解析）；
- `desktop-ipc.ts` 的 `desktop:relaunch` 复用同一 `relaunchGlassNews(...)`，消除重复代码。

#### [MODIFY] `electron/stability/power-network.ts`
- 新增 `notifyStabilityChanged(getWindow)`：严格判 `win && !win.isDestroyed() && !win.webContents.isDestroyed()` 后再 `send('stability:changed')`，替换第 27、31 行裸调用。

#### [MODIFY] `electron/stability/storage-fault.ts` · `electron/ipc/r24-stability-ipc.ts` · `src/app/components/StabilityBanner.tsx`
- `storage-fault.ts` 新增 `clearFault()`（当 `storage.fault` 非空时置空并触发 `storage.notify()`）；在 `assetWrite` 写入成功时自动调用 `clearFault()`；新增 `probeStorageWritable(db)`（轻量安全探针，例如检查库可写/执行只读+写回滚事务），在健康检查与横幅重试按钮时验证磁盘已恢复可写后自动清除故障状态；
- `StabilityBanner.tsx`：当故障解除（`state.fault === ''`）时自动收起故障提示，且故障态下允许触发一次恢复探测而不强制重启整应用。

#### [MODIFY] `electron/main.ts`
- 第 155–160 行 `second-instance`：移除错误的 `if (!trayService) return`，改为仅在 `!app.isReady() || isQuitting` 时跳过；无论托盘是否启用，二次启动或 `glassnews://` 深链均可靠恢复并聚焦主窗口。

#### [NEW] `tests/r25-stability-fixes.test.ts`
逐项回归 4 个 Bug（便携版重启传 `execPath: PORTABLE_EXECUTABLE_FILE`、恢复快照与崩溃重启后哨兵文件被移除、销毁窗口期间 `suspend`/`resume` 零异常、模拟 `ENOSPC` 后恢复写入 `storage.fault` 自动清空、无托盘下 `second-instance` 正常调用 `showAndFocusMainWindow`）。

---

### Wave W4 · 真机稳定性演练桥接与 `pnpm soak:r25`

#### [NEW] `scripts/soak-r25.mjs` + [MODIFY] `package.json`
- 新增 `"soak:r25": "node scripts/soak-r25.mjs"`（支持 `--hours 2`、`--minutes 3`、`--interval-sec 30`、`--packaged`）；
- 全程在隔离 `--user-data-dir=<temp>` 运行，绝不触碰真实用户库；
- 周期采样主进程 + 渲染子进程 RSS（Windows `Get-CimInstance`/`process.memoryUsage`）、`glassnews.db` + `-wal` + `-shm` 字节、`stability_events` / `health_snapshots` 行数（通过只读 `DatabaseSync`）；
- 结束时正常关闭窗口并校验：退出码 0、无哨兵残留、稳态内存增长 ≤ 25%、`stability_events ≤ 500`、`health_snapshots ≤ 400`、`PRAGMA integrity_check === 'ok'`；输出 `artifacts/r25/soak-report.json`。

#### [NEW] `scripts/verify-r25-hardware-drill.mjs` · `scripts/verify-r25-hardware-drill.ps1` + [MODIFY] `package.json`
新增 `"verify:r25:drill": "pwsh.exe -NoProfile -File scripts/verify-r25-hardware-drill.ps1"`，分两种模式（零提权、零碰真实用户库）：
1. **自动模式（默认，Codex 在 W7 直接执行）**：
   - **磁盘写满隔离演练**：在隔离 userData 下通过受控 `ENOSPC/SQLITE_FULL` 故障边界注入（清晰标为 `controlled-fault-injection` 而非冒充物理满盘），验证：触发告警横幅 → 缓存写暂停 → 用户资产写显式报错不静默吞错 → 解除故障后 `storage.fault` 自动清除并恢复正常写入；
   - **损坏库恢复实窗演练**：在隔离目录生成真实自动备份 → 破坏 `glassnews.db` 文件头 → 启动实窗选择「取消」验证损坏库字节未被修改 → 再次启动确认恢复验证 `db-snapshots/before-restore-*` 留存原文件副本、主窗口正常进入 SQLite v23 且数据完整；
   - **短时长跑冒烟**：调用 `node scripts/soak-r25.mjs --minutes 3` 确认采样器与判定逻辑端到端可用。
2. **真机交互桥接模式（`-Interactive`，供用户本机执行物理动作并自动采集证据）**：
   - 引导用户完成：**① 合盖/睡眠 ≥ 15 分钟再唤醒**（监听 `stability_events` 中 `resume-catchup` 与错峰耗时，确认无刷新雪崩）→ **② 断开 Wi-Fi / 开飞行模式再恢复**（验证听读暂停、离线诚实态、恢复后自动补刷）→ **③ 运行 `pnpm soak:r25 --hours 2`**；
   - 自动采集日志与 SQLite 只读快照，逐项判定 `PASS / FAIL / NOT_RUN`，输出 `artifacts/r25/hardware-drill-report.json` 并生成可直接粘贴回填的 Markdown 摘要写入 `docs/design/r25/hardware-drill-checklist.md`。

#### [MODIFY] `scripts/verify-r6-desktop.mjs`（仅补强失败诊断，绝不放宽断言）
针对 R24 中 `verify:desktop` 偶发 GitHub 实时接口超时，在失败分支输出 HTTP 状态/耗时/具体阶段上下文，保留原超时与全部断言不变。

---

### Wave W5 · 跨语同题独立 ≥300 对集与精度补强

#### 5.1 独立零泄漏数据集构建

#### [NEW] `scripts/collect-r25-xlingual.mjs` · `scripts/build-r25-xlingual-fixtures.mjs` · `scripts/check-r25-xlingual-overlap.mjs`
- **真实公开源采集**：覆盖科技/AI、芯片/消费电子、财经/央行、宏观/地缘、航天/科学、气候/灾害、国际体育七大板块公开免登录 RSS + Google News 双语查询；
- **硬停机守则**：若沙箱无外网导致有效候选不足构建 ≥300 对（且正负例均衡：目标各 120–180 对），**立即停下回报用户，严禁合成/伪造样本，严禁拷贝冻结 600 对或 R24 样本**；
- **连通分量零泄漏切分**：
  1. 以 `item.id`、规范化 URL、规范化标题指纹和 `event` 聚类 ID 为边构造无向图；
  2. 求全部连通分量，按分量最小键 SHA-256 排序后贪心分配到 `dev`（目标 ≥150 对）与 `holdout`（目标 ≥150 对），确保 **dev 与 holdout 之间 0 共享文章、0 共享 URL、0 共享标题指纹、0 共享事件簇**；
  3. 产物落盘 `tests/fixtures/r25-xlingual/{items.json, pairs.json, manifest.json, SHA256SUMS}`（每对必含符合 ADR 规范的 `rationale`）；
- **三向零重叠门禁** `scripts/check-r25-xlingual-overlap.mjs`：
  1. R25 vs 冻结 R17 600 对（标题 + URL 零重叠）；
  2. R25 vs R24 377 条/233 对（标题 + URL 零重叠）；
  3. R25 `dev` vs R25 `holdout`（item ID + 标题 + URL + 事件簇零重叠）。
- **30 对人工盲抽清单** `docs/design/r25/xlingual-spotcheck-30.md`：在任何 holdout 审计前，按 `pair.id` 确定性 SHA-256 抽取 15 条 `dev` + 15 条 `holdout`（仅列标题、摘要、标签、理由，不含模型打分），供用户抽检复核。

#### 5.2 通用 IR / 语言学算法改进（仅在 `dev` 上开发迭代）

#### [MODIFY] `electron/backend/clustering-xlingual.ts` · `electron/backend/clustering.ts` · `electron/backend/data/bilingual-entities.*` · `electron/backend/data/bilingual-event-verbs.*`
严格保持「仅当一条标题主导语种为 `zh`、另一条为 `en` 时生效，`zh-zh` / `en-en` 逐比特不变」：
1. **标题 vs 导语分离冲突判定**：
   - 标题级型号/年份/日期/同单位数字冲突 → 保持硬阻断 `'conflict'`；
   - 导语级年份/数字不一致不再一刀切 `'conflict'`，改为温和惩罚因子（如 `× 0.72`），避免长导语里的背景年份或对比估值误杀真实跨语同题（提升 Recall）；
2. **泛宏实体门控与标题级动词锚定（主攻 Precision ≥ 0.95）**：
   - 识别高频泛宏实体（通用国家/地区/超大型科技巨头/高频货币与指数，复用通用领域表而非样本特化）：若两篇仅共享单个泛宏实体（或仅共享该实体对应的单个拉丁词），则必须同时具备以下至少一项**标题级**强佐证才能越过 0.24 阈值：
     - 标题级共享具体事件动词家族（排除仅在导语出现的背景动词）；
     - 标题级共享精确数字/币种/百分比或日期锚点；
     - 标题级共享第二个独立非泛实体或具体型号（如 `iphone-18`、`gpt-5`）；
   - 将事件动词提取拆为 `titleVerbs`（全权重）与 `excerptOnlyVerbs`（低权重，不单独充当 `hasStrongAnchor`），根治「导语背景句提了一句去年裁员/诉讼导致同公司不同事件误合并」的 FP；
3. **抗长导语稀释的实体重合度量**：
   - 标题实体单独计算高权重重叠（`titleEntShared`），导语实体仅作为补充佐证，并用混合重叠系数（`0.6 * overlapCoeff + 0.4 * jaccard`）替代单一全文 Jaccard，防止一侧长导语稀释另一侧短标题；
4. **数字 / 币种 / 繁简与两岸通用译名归一修复**：
   - `UNIT_SCALE` 补齐 `百/hundred`、`万亿/兆/trillion/tn`；
   - `¥/￥` 结合上下文判定：出现 `日元/日圆/日本/yen/jpy` 判 `jpy`，中文商品/财报语境判 `cny`；
   - 扩充 `T2S_MAP` 覆盖新闻高频繁体字，并补充静态词典中缺失的通用新闻高频实体与事件动词族（总 JSON 体积严格 ≤ 500 KiB、CC0/MIT 合规、零网络）；
5. **跨语候选召回索引补全**（[clustering.ts](file:///d:/GlassNews/electron/backend/clustering.ts#L572-L578)）：
   - `xl:` 索引除 `extractEntityKeys(text.rawTitle)` 外，同时索引跨语显著拉丁专名与型号 token（如 `xl:${target}:lat:${tok}`，仅针对长度 ≥4 或含数字的非停用专名），让不在词典中的新产品/新公司也能进入跨语候选池，且完全不触碰同语候选池。

#### [NEW] `tests/r25-quality.gate.ts` · `vitest.r25-quality.config.ts` · `tests/r25-xlingual-clustering.test.ts` + [MODIFY] `package.json`
- 新增 `"verify:r25": "vitest run tests/r25"` 与 `"verify:r25:quality": "vitest run --config vitest.r25-quality.config.ts"`；
- 算法冻结后对 R25 `holdout`（≥150 对）仅审计一次，输出带源码 SHA-256 指纹的 `artifacts/r25/quality-report-<ts>.json`；
- 硬断言：R25 数据集 SHA256SUMS 完整、三向零重叠、dev/holdout 零泄漏、冻结 600 对 `zh-zh` 1.00/1.00、`en-en` ≥0.8840/0.7886、overall ≥0.8883/0.7952、en-zh R ≥0.35；
- 软记账：R25 holdout `P ≥ 0.95`（硬目标）、`R ≥ 0.40`（软目标），未达标如实记 `WARN_NOT_MET`，绝不二次调参或放宽阈值。

---

### Wave W6 · Electron 45.8.x 安全补丁、CI 与文档同步

#### [MODIFY] `package.json` · `pnpm-lock.yaml`
- 升级 `electron` 至 npm 上 `45.8.x` 当前最新补丁版本（同 45.x 内，不做 major 跳跃）；
- 运行 `pnpm audit --prod`（断言 0 漏洞）、`node scripts/check-licenses.mjs`（断言 unknown=0 / GPL·AGPL=0）；记录实际安装版本与 Chromium/Node/V8 版本号至 `artifacts/r25/electron-patch-applied.json`。

#### [MODIFY] `.github/workflows/ci.yml` · `README.md` · `README.en.md` · `CHANGELOG.md` · `AGENTS.md` · `plans/SPEC.md` · `plans/CURRENT.md` · `GLOSSARY.md`
- CI 对齐（仅配置，不推送不触发）：在 `verify-windows` 增加 `pnpm verify:r25`、`node scripts/check-r25-xlingual-overlap.mjs`，YAML 语法校验通过；
- 中英文 README、CHANGELOG、`plans/CURRENT.md` 同步 R25 变更，替换过时的 `soak:r24` 文案引用为 `soak:r25`；
- 运行 `node scripts/check-redline-coverage.mjs`、`node scripts/check-markdown-links.mjs`（0 死链）、`pwsh.exe -NoProfile -File sweep-workbench.ps1`（0 告警）。

---

### Wave W7 · 全量门禁、三形态壳层实测与 `release/r25/` 隔离打包收口

1. **隔离打包至 `release/r25/`**（绝不覆写根 `release/` 与 `release/r16…r24`）：
   - `pnpm build`
   - `pnpm exec electron-builder --win nsis portable --publish never --config.directories.output=release/r25`
   - `GLASSNEWS_SKILL_OUTPUT_DIR=release/r25 pnpm package:skill`
   - 生成 `release/r25/SHA256SUMS.txt`；比对 `artifacts/r25/release-r16-r24-before.sha256` 断言历史包哈希零变动；执行资源审计（unknown=0 / CJK 字体完整）。
2. **严格顺序执行实窗与壳层验证**（运行前清除 `ELECTRON_RUN_AS_NODE`，禁止并发开窗）：
   - `pnpm verify:r25:shell`（dev / `release/r25/win-unpacked/GlassNews.exe` / `release/r25/GlassNews-Portable-0.1.1-x64.exe` 三形态 `SHGetPropertyStoreForWindow` 全部 PASS）
   - 在本机真实 dev 启动一次（不带测试隔离标记），验证 `%APPDATA%\Microsoft\Windows\Start Menu\Programs\GlassNews (Dev).lnk` 已生成（指向 `build\icon.ico` + `com.glassnews.app.dev`）且陈旧 `Electron.lnk` 已迁移清理
   - `pnpm verify:r25:drill`（自动化隔离磁盘写满演练 + 损坏库恢复实窗演练 + 3 分钟 `soak:r25` 冒烟）
   - `pnpm verify:desktop` → `pnpm verify:r7` → `pnpm verify:r9` → `pnpm verify:r10` → 打包态 `node scripts/verify-r9-desktop.mjs --packaged`（指向 `release/r25/win-unpacked/GlassNews.exe`）→ `pwsh.exe -NoProfile -File scripts/verify-r11-portable.ps1 -Package release/r25/GlassNews-Portable-0.1.1-x64.exe`
3. **回填验收报告**：更新 `docs/design/r25/acceptance.md`、`docs/design/r25/hardware-drill-checklist.md`、`plans/CURRENT.md`，清晰区分已实测 PASS/FAIL 与需用户本机完成的物理硬件步骤与 30 对跨语抽检。

---

## 6. 验证矩阵

### 6.1 自动化门禁清单（W7 全量必跑）

| 类别 | 命令 | 验收标准 |
| --- | --- | --- |
| 类型与构建 | `pnpm typecheck` / `pnpm build` | 0 错误；首包 `index-*.js ≤ 1.8 MiB` 且不显著回涨 |
| 单元与阶段门禁 | `pnpm test` / `pnpm verify:r17`…`r25` | 全部绿灯；R25 新增测试预计 ≥ 50 条 |
| 跨语质量门禁 | `pnpm verify:r18:quality` / `pnpm verify:r24:quality` / `pnpm verify:r25:quality` | 冻结 600 对不退化；三向零重叠 PASS；R25 holdout P ≥ 0.95（未达如实 `WARN_NOT_MET`） |
| 国际化与 MCP | `pnpm verify:i18n` / `pnpm verify:skill-sync` | 0 漏译；51 Tools / 9 Resources / 7 Prompts |
| 性能基准与实网探针 | `pnpm benchmark:r18`…`r24` / `pnpm probe:sources --json` | 既有预算零回归；探针如实记账 |
| E2E 与光学视觉 | `pnpm test:e2e` / `node scripts/verify-r21-visual-matrix.mjs` | 全绿；40/40 组合 `[data-glass-host] ≤ 8`、静止/移鼠 WebGL2 绘制 = 0 |
| 健康与卫生守卫 | `npx --yes react-doctor@0.9.23 . --yes` / `check-core-line-limits` / `check-licenses` / `check-redline-coverage` / `check-markdown-links` / `sweep-workbench.ps1` | React Doctor 0 error 且分数 ≥ 86；`main.ts ≤ 350`；0 未知许可；0 死链；`src/mobile/` 与 `src/components/liquid-glass/` diff 为空；`plans/` 顶层 2 份 |
| 壳层与实窗 | `pnpm verify:r25:shell` / `pnpm verify:r25:drill` / `verify:desktop` / `r7` / `r9` / `r10` / `--packaged` / `r11:portable` | 顺序执行全绿（若 `verify:desktop` 仍遇外网波动须如实附诊断日志记账） |

### 6.2 需用户本机手动核验的收尾清单

1. 运行 `pnpm dev`，肉眼确认 Windows 11 任务栏图标已恢复为 GlassNews 图标（不再是 Electron 原子图标），且开始菜单仅见 `GlassNews (Dev)` 而不再见 `Electron`。
2. 在应用内触发一次系统通知（如关闭窗口到托盘或触发规则提醒），肉眼确认 **3 秒后自动退下**，且点击通知能在 3 秒内唤起主窗口。
3. 审阅 `docs/design/r25/xlingual-spotcheck-30.md` 中的 30 对跨语标注样本，确认标注一致性。
4. 按 `docs/design/r25/hardware-drill-checklist.md` 运行 `pwsh.exe -NoProfile -File scripts/verify-r25-hardware-drill.ps1 -Interactive` 完成真实合盖睡眠唤醒、物理断网恢复，以及可选的 `pnpm soak:r25 --hours 2` 真实 2 小时长跑。
