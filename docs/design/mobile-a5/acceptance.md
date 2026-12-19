# GlassNews · Mobile A5 验收台账

## W7 并入前复核 · mobile M2 `1676319`（2026-12-19）

**W7 已获用户批准；`main` 的 `--no-ff` 并入尚未执行。** 用户确认保留桌面 R25 的 CURRENT 澄清段落：本地 `main` 已单独提交 `727309f`（M1，仅改 `plans/CURRENT.md`，身份 `Lucy77m`）；未跟踪的 `docs/assets/social-preview.miora` 保持原样且未纳入提交（前后 SHA-256 均为 `811206b645847eb09d9f8f53f7bcb2cd0067d03add74d805d4f3a83e9f6655fd`）。M1 已普通合入 `mobile` 为 `1676319`（M2，零冲突），`plans/CURRENT.md` 同时保留移动双端状态与 R25 澄清；M2 相对 `7ac4f9b` 的非文档 diff 为空。

在 M2 上重跑完整门禁（日志与回执位于忽略目录 `artifacts/mobile-a5/w7/`）：

| 项 | M2 实测结果 |
| --- | --- |
| typecheck / build / i18n | PASS；i18n 438 个活跃桌面文件 0 硬编码中文告警 |
| 全量 Vitest 默认并发 | 1435 通过 / **2 失败** / 22 跳过：既有 R22 受保护素材 ENOENT，以及 R9 默认并发下 250ms 查询断言实测 447.23ms（R25/W0 已记录的偶发并发超限）；原始失败保留 |
| 全量 Vitest `--maxWorkers=2` | 1436 通过 / **1 失败** / 22 跳过：仅既有 R22 素材 ENOENT；与默认结果分列，不混写、不改断言 |
| verify:r17 / r18 / r20 / r21 / r22 / r23 / r24 / r25 | 33 / 19 / 31+1 跳过 / 32+1 跳过 / 69 通过+1 失败+1 跳过（同一既有 ENOENT） / 70+1 跳过 / 80+1 跳过 / 71 通过 |
| verify:mobile:a1–a5 | 23 / 26 / 35 / 36 / 237（59 文件）全通过 |
| 行数 / 红线守恒 / Markdown 链接 | PASS；core 行数全部在限内；红线 10 阶段/58 条/60 句；链接 148 份/532 条/0 死链 |
| verify:skill-sync | 工作树 CRLF 原始 exit 1；精确 LF Git blob 隔离复核 PASS（51 Tools / 9 Resources / 7 Prompts），证据 `artifacts/mobile-a5/w7/skill-sync-lf.log` |
| mobile:sync / test:e2e:mobile | PASS；首屏 `assets/index-CmISY820.js` 502,274 B ≤ 819,200 B，0 `.woff` / 8 `.woff2`；E2E 17/17（1.3 分钟） |
| React Doctor 0.9.23（本地隔离 LF 克隆） | 扫描 916 文件，0 errors / 0 security / 0 accessibility，110 warnings（105 maintainability、2 performance、3 bugs）；官方评分 NOT_RUN |
| Android 精确离线构建（Base=M2） | PASS；JVM 13 套件 60/60；Debug、androidTest、未签名 Release APK/AAB、R8 `mapping.txt` 均生成；合并清单、aapt2 与 AAB 独立解析均精确七权限；隐私标志、未签名证据、N09 法律材料与 AAB 89 项 Maven 坐标通过；产物归档 `artifacts/mobile-a5/w7/release/` 并含 `SHA256SUMS.txt`；回执 `artifacts/mobile-a5/w7/android-build-receipt.json` |
| verify-android-device.ps1 | NOT_RUN（退出码 2：未请求隔离 AVD） |

M2 的 Release APK（10,560,292 B）、AAB（7,832,451 B）、`mapping.txt`（14,486,283 B）与 W6 归档摘要一致（`7fc6a407…` / `e1a55411…` / `66e56b60…`）；Debug APK 与 androidTest APK 因每次合成调试签名/打包不同：`b6cb0f26d975299abd8da7e47c7f9cf37ccc4e7138c0208972824388174d14e0`（16,122,153 B）、`7f6d2af6751626e8782129d1187c0871202f97fa9433eac6fcbb5d6233513b82`（696,958 B，实际摘要以归档 `SHA256SUMS.txt` 为准）。

## W6 最终验收 · 本地 mobile / 代码基线 `7ac4f9b`（2026-12-19）

**W6 已完成，W7 尚未执行。** 本波只做双端门禁复测、未签名 Debug/Release/androidTest 构建与产物交接、双端规范收口；不开始并入 `main`，不 push、不打 tag、不建 Release，不动桌面工作树既有改动。W6 的产品代码与 W1–W5 验收基线一致（W6 提交只改文档），产物来自精确提交 `7ac4f9ba3824503865ab697f61184ee5fe8b6896` 的干净 LF 隔离副本。原始日志与回执在本地忽略目录 `artifacts/mobile-a5/w6/`；未签名产物与发版前置见[交接清单](release-handoff.md)。

### 门禁逐项实测

| 门禁 | 实测结果 | 分类 / 说明 |
| --- | --- | --- |
| `pnpm typecheck` | PASS（Web + Node，0 错误） | 新增回归 0 |
| 全量 Vitest，默认并发 | 220 文件通过 / 1 失败 / 4 跳过；1436 通过 / 1 失败 / 22 跳过 | 失败为旧 R22 硬读受保护未跟踪素材 `docs/assets/social-preview.miora`，该文件不在移动工作树且不得创建或复制；W0/W1 已记录为基线红灯，**合并引入 0** |
| 全量 Vitest，`--maxWorkers=2` | 220 文件通过 / 1 失败 / 4 跳过；1436 通过 / 1 失败 / 22 跳过 | 同一既有失败；受控结果与默认结果分列，未删断言、未跳过失败用例 |
| `verify:r17` / `r18` / `r20` / `r21` | 33 / 19 / 31+1 跳过 / 32+1 跳过 | 通过；跳过沿用既有 |
| `verify:r22` | 69 通过 / 1 失败 / 1 跳过 | 同一既有素材 ENOENT；其余通过 |
| `verify:r23` / `r24` / `r25` | 70+1 跳过 / 80+1 跳过 / 71 通过 | 通过（`verify:r19` 不在本波实施计划指定清单，未重跑） |
| `verify:mobile:a1` / `a2` / `a3` / `a4` | 23 / 26 / 35 / 36 全通过 | 通过 |
| `verify:mobile:a5` | 59 文件 237/237 通过 | 通过 |
| `pnpm build` | PASS | 桌面主进程、Preload、渲染层与 CLI 构建 |
| `pnpm verify:i18n` | PASS；438 个活跃桌面文件 0 条硬编码中文告警 | 通过 |
| `pnpm verify:skill-sync` | 工作树 pnpm 包装命令 exit 1（CRLF 换行导致字节比较不一致）；精确 LF Git blob 隔离复核 PASS：`skill docs in sync (51 tools / 9 resources / 7 prompts)` | 环境换行边界，非代码漂移；沿用 W0/W1 的精确 Git 字节复核方式。原始失败与 LF 证据分别保留，未改脚本 |
| `node scripts/check-core-line-limits.mjs` | PASS：`electron/main.ts` 309/350、`electron/backend-service.ts` 60/250、`App.tsx` 294/450、`ArticleReaderPane.tsx` 309/500、`SourcesSection.tsx` 292/420、`SwarmView.tsx` 258/380 | 通过 |
| `node scripts/check-redline-coverage.mjs` | PASS（10 阶段 / 58 原始条目 / 60 句；基线 `51229c8`） | 通过 |
| `node scripts/check-markdown-links.mjs` | PASS（148 份 Markdown / 531 条相对链接 / 0 死链；含本波新增交接与验收文档） | 通过 |
| `pnpm mobile:sync` | PASS；首屏主入口 `assets/index-CmISY820.js` **502,274 B ≤ 819,200 B**；0 `.woff` / 8 `.woff2`；静态 JS 观察口径 48 文件共 2,705,666 B（仅观察，非硬门） | 通过 |
| `pnpm test:e2e:mobile` | PASS，17/17（1.4 分钟，0 跳过） | 浏览器合成手机/平板视口，不等同 Android 设备 |
| React Doctor 0.9.23（本地隔离 LF 副本） | 扫描 916 文件，**0 errors / 0 security / 0 accessibility**，110 条 warning（105 maintainability、2 performance、3 bugs），退出码 0；使用 `--no-telemetry --no-supply-chain --no-score` | 无错误；官方评分因未授权外发诊断记 `NOT_RUN` |
| Android Debug + JUnit + androidTest + Release（精确离线构建） | PASS；13 个 JVM 套件 **60/60**；生成 Debug APK、androidTest APK、未签名 Release APK/AAB、R8 `mapping.txt`；合并清单（debug/release）与 aapt2（debug/release APK）及 AAB 独立清单解析均**精确七项权限**；`allowBackup=false`、`usesCleartextTraffic=false`、Release 非 debuggable；APK/AAB 均未签名；N09 法律材料与 AAB 89 项 Maven 坐标通过 | 断网离线 Gradle、无网络尝试、未触碰签名输入（空目录哨兵）；`instrumentation=NOT_RUN` |
| `pwsh.exe -NoProfile -File scripts/verify-android-device.ps1` | **NOT_RUN**（退出码 2：未请求隔离 AVD；脚本不选择既有或物理设备） | 未计为通过；设备证据沿用 W5 并保留其缺口 |

### 七项权限与 Android 产物核对

期望集合（省略 `android.permission.`）：`INTERNET`、`ACCESS_NETWORK_STATE`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK`、`POST_NOTIFICATIONS`、`RECEIVE_BOOT_COMPLETED`、`ACCESS_LOCAL_NETWORK`。合并 debug/release 清单、aapt2 debug/release APK、AAB 内 `base/manifest/AndroidManifest.xml` 独立解析五处结果一致，均为上述七项且无额外项。AAB 审计同时确认 `package=com.glassnews.app.mobile`、`versionCode=102`、`versionName=0.1.1`、`applications=1`、`allowBackup=0`、`usesCleartextTraffic=0`、`debuggable=-1`。

| 未签名产物（归档于 `artifacts/mobile-a5/w6/release/`） | 字节数 | SHA-256 |
| --- | ---: | --- |
| `app-release-unsigned.apk` | 10,560,292 | `7fc6a4076ab42cbc3c60befb19c23ea531ff70428128735520d0253cd776b5ad` |
| `app-release.aab` | 7,832,451 | `e1a554113ce05963767f73a0b05ceb439deb7646b56b510092b4fdffdf0712ca` |
| `mapping.txt` | 14,486,283 | `66e56b60d95b274349e49d80642d7b158b0e6bac0c4e9a83b517c8055e746b59` |
| `app-debug.apk` | 16,122,153 | `ba854782cb26b5a3350f6c8b8153e7d3671ae5855c04b0d6d0349357a2c31f26` |
| `app-debug-androidTest.apk` | 696,958 | `99161a76c4582bdb06d5d08df3839686034e062ff83b4b40313fbd05a62a6122` |

- APK 未签名证据：`apksigner verify --verbose` 返回 `DOES NOT VERIFY` / `ERROR: Missing META-INF/MANIFEST.MF`；AAB 证据：`jarsigner -verify` 输出 `no manifest.` / `jar is unsigned.`。Release 签名配置未打开，未读取任何密钥或口令。
- N09 法律材料：APK 与 AAB 各有 26 份固定离线材料 + 17 项 JS 归属清单、8 个字体成员、4 个 ABI 原生库；唯一原样 PSL 132,737 B 摘要匹配；AAB 外部 Maven 坐标/摘要 89 项匹配；`THIRD_PARTY_NOTICES.md` 与 `LICENSE` 与包内法律文本逐字节一致。
- 构建过程记录：`artifacts/mobile-a5/w6/w6-native-7ac4f9ba/`（隔离克隆与原始 Gradle 日志），回执 `artifacts/mobile-a5/w6/android-build-receipt.json`，AAB 独立审计日志 `artifacts/mobile-a5/w6/aab-manifest-audit.log`，`SHA256SUMS.txt` 同上归档目录。

### 静态红线与双端规范核对

- `src/mobile/` 与 `src/core/` 对 `node:`/`electron`/Node 内建模块导入 0 处；`src/mobile/` 中 `dangerouslySetInnerHTML`、`window.confirm`、裸 `target="_blank"`、`data-glass-host`、硬编码 hex、`@/data/mock` 均 0 处；`src/core/` 无危险 HTML、确认弹窗、裸新窗口、玻璃宿主或 Mock 引用（仅 `keyword-filter.ts` 注释提及 `dangerouslySetInnerHTML` 字样）。
- `android/app/src/main/AndroidManifest.xml` 明文保留七项 `uses-permission`（另以 `tools:node="remove"` 移除库带入的额外权限），`allowBackup=false`、`usesCleartextTraffic=false`；最终合并清单与打包产物复核结果见上表。
- `electron/main.ts` 309/350 行；`src/mobile/MobileApp.tsx` 251/350 行；`src/mobile/views/MobileReaderView.tsx` 321/450 行；`src/components/liquid-glass/` 相对桌面基线 `c17fed5` 与工作区均 0 diff。
- `plans/` 顶层仅 `SPEC.md` 与 `CURRENT.md` 两份（`archive/` 目录保留只读历史）；`package.json` 依赖未在 W6 增加。双端规范由 W6 的 `35e4074` 与本记录所在文档提交统一：保留桌面全部红线与 R23–R25 契约，新增移动 A1–A5 红线，移除旧 `src/mobile/` 冻结条款，七项权限与 `docs/design/mobile-a5/spec-handoff.md` 对齐。

### W6 的 NOT_RUN 与保留未验清单（不夸大）

- 桌面与发布阶段：桌面 R25 W7 三形态 HWND/快捷方式、桌面打包与实窗、桌面视觉矩阵、物理睡眠/断网/两小时长跑、`verify:desktop`/`verify:r7`/`verify:r9`/`verify:r10`/`verify:r11`；Linux/macOS 产物与实机；正式签名、正式发布与文案改写；React Doctor 官方分数。以上均为 `NOT_RUN` 或本波范围外，A5 的不退化门禁不代替它们。
- 移动端：`verify-android-device.ps1` 为 `NOT_RUN`（未请求隔离 AVD，不以既有证据补记）；W5 保留的公开只读内容 0/3（Android DNS 将两公开域名解析到 198.18.0.0/15 并被生产规则拒绝）、旋转（模拟器系统崩溃在无应用时亦复现）、设备端 LAN 配对/私有 WebDAV（来宾仍有默认路由且宿主别名不可达）、外屏/跨断点重排、TalkBack/200% 字号/旧系统、真耳机与锁屏媒体手感、Doze 真实触发、实体桌面小组件刷新、实体触屏与捏合手感、真实系统剪贴板/浏览器交接、真机触网与真实 GitHub 更新检查。W5 已取得的隔离模拟器证据（40 组合/80 图、通知拒绝、强停后设置持久化、文件双向互通、折叠姿态连续性、Monkey、主机 WebDAV/配对回归）按原边界保留，不替代上述未测项。详见[公开取样与实物手测清单](w5-public-probes-and-manual-checklist.md)与下文 W5 收口记录。

## W5 收口 · 附未验项，可交接 W6

**截至 2026-12-19，已完成本波可执行验证和阻塞归因，未达到全部设备场景通过。** 无新增已证实产品 P0/P1。W6 未开始，未签正式包、未合入桌面、未发布。

- 已验手机和平板各 5 项基础仪器用例、7 权限及 8 个项目插件，拒绝通知、强停后恢复、40 组合 80 张图、折叠姿态连续性、手机短压、文件往返与主机 WebDAV。设备均为隔离模拟器。原生用例由项目入口定向执行，未声称执行默认全设备 connected 任务。
- [设备台账](audit-ledger.md)记录三项限制。公开读取 0/3 可确认新内容，Android DNS 对照两域名均被地址规则拒绝。系统设置在未装应用时也能复现旋转崩溃。LAN 在隔离条件下宿主别名不可达。相关应用实测、外屏尺寸重排及[实物清单](w5-public-probes-and-manual-checklist.md)均保留，正式发布前仍需评估。
- 本轮 A5 59 文件 **237/237**，Web/Node 类型检查通过。744092ac 离线构建 254 项任务，JVM **60/60**，Debug 和 androidTest 同一合成签名，摘要见 `artifacts/mobile-a5/w5/native-debug-744092ac/debug-pair-receipt.json`。下文历史计数与当时状态仅供追溯。

### 12 月 19 日续验 · 历史检查点

**未全通过**。文件往返、折叠姿态连续性、单轮手机压力通过。旋转被模拟器系统崩溃中断，LAN 配对未满足路由隔离条件，详见[设备台账](audit-ledger.md)。[公开实测](w5-public-probes-and-manual-checklist.md)三项各触发一次原生 GET，可确认新内容 0/3，HTTP 均未知。物理设备项目仍 NOT_RUN。最终运行器对应的本地 A5 测试 59 文件、235/235，不替代设备结论。

- **Monkey 短测通过**。ff4406fd 手机 `device-phone-cb6d022f400f4ec68a5c0cfda22241f0`，无引导主界面及原生库已验证。前台 MainActivity，种子 20261219，120/120、五类丢弃均 0、正常结束且退出 0。20:16:22 起的来宾压力窗口中应用 PID 5900、系统 PID 4558 均未变，未见 FATAL、ANR 或 StrictMode。准备阶段系统进程有变化，不计入稳定运行时长。先前 5f875c39… 虽报告 120，存在翻盖注入拒绝且无完成标记，仍记失败。后一次排除硬件键盘翻盖，不含长稳、横竖屏或权限验证。

以下证据在本地忽略目录 `artifacts/mobile-a5/w5/`。每个设备目录均有 `w5-device-receipt.json`。

- **折叠姿态连续性通过**。23b252c 的 `device-fold-642cc1a2ad7a44d1a7f1820534be84fb`，Android 回读 OPENED(3) → CLOSED(1)。同一进程、同一 Activity、同一收藏页保留三项。已复核两张 PNG 及各自摘要。两图均 1768×2208，网页宽均 673 CSS px，不能证明外屏或跨断点重排。取证传输时系统进程已变化，不能据此断言系统稳定。
- **文件双向互通通过**。ff4406fd 启动 `device-phone-20705089101c494c93ffee7579a915f8`，同一对调试 APK 在 `device-phone-32dd26b106814806b3c5ca8ada879221` 完成 11 个阶段。桌面 v23 普通备份首次／重放 2／2 条，追加 .gnxfer 后首次／重放 3／3 条。原 Activity 销毁，新 WebView 在同任务、同进程重读三项。文件选择结果由测试提供，原生分享 Intent 被截获，未发送给外部接收方。
- 手机导出 2,661 B，SHA-256 `6614af8fb045475f9e36a8f9f43f10a1bade7362402b1c36fa4ded6b31facbc7`。独立桌面 SQLite v23 读取这些字节，恢复 3 条、重放新增 0、保留接收端独有收藏、取消无写入、完整性 ok。桌面证据在 `avd-files-build-ff4406fd1c26bacaa21b1aa846a700bf0c5f51bb/artifacts/mobile-a5/w5/avd-files-849f464f0e144cc4975142acd8a7385f/verified-exact-w5-roundtrip.json`，SHA-256 `3ecb983fcefa884fd6c89f9804c0b72e07bc14ed9be3afd07d249708c43e579e`。Android 单独回执保留原始未回导状态。

W4 关闭后才开 W5。最初尚无 W5 设备结果，原生编译、JVM、浏览器或本机 HTTP 夹具不等价于已在 Android 上运行。按本波[账本](audit-ledger.md)分别登记环境、设备、跨端、截图矩阵、外部只读探针及实物不可测项，保留失败和当前未测。

**W5 检查点（不是最终门禁）**：标准手机、平板、折叠三个受控 AVD 已创建，首台 API 37 已在独立服务启动并确认离线。主机真实 TLS 回环同步 2/2，双端文件导入/导出、配对处理的隔离回归 18/18；它们不能代替设备上的网络／权限／生命周期、公开探针、40 组合截图。相关提交见[W5 账本](audit-ledger.md)，实际读数保存在被忽略的 W5 取证目录。实物未验证项目另见[手测清单](w5-public-probes-and-manual-checklist.md)。

**W5 第二次检查（仍在执行）**：API 37 的独立手机、平板各有 5/5 原生基础用例，另有真实失败：后续仪器运行曾被系统服务重启打断，独立手机试验也未抵达通知提示。对无 App 的同镜像，系统截图仍给出相同的非 PNG 错误；不能把模拟器图形故障记为视觉通过或产品故障。双向桌面文件、真实设备前台配对和三条公开读取只收录各自实际运行所得。详见[W5 账本](audit-ledger.md)。

**纸面与语言矩阵已验（23b252c）：** Android 17 手机、平板各 5 种纸面 × 4 种语言 × 隐私和收藏两页，共 40 组合、80 张真实原始 PNG。暖炭时钟/状态图标对比度由 1.10:1 提升到两形态均 18.59:1；四浅纸均 ≥17.67:1。不再有旧图短时导入提示遮挡。字体、七权限标签、无横溢出和来源均纳入独立复核；不外推到 TalkBack、放大字体、旋转折叠或物理设备。见 [运行标识、原件与核验边界](audit-ledger.md)。

**W5 视觉复验前的检查点（历史）：** 手机端已实际拒绝系统通知权限并回到可用收件箱；手机 40 张和展开折叠屏 2 张均取自 27c17de，不能用它们验最新暖炭修复、平板或同页折叠。最新设备程序已能区分 Android 文件导出与桌面回读、公开请求 PREPARED 与真正 HTTP；尚未取得的结果不计通过。[按设备／功能逐项结果](audit-ledger.md)。

**W5 视觉新发现：** 手机 40 原图的组合与尺寸成立，但暖炭 8 帧的系统状态栏近乎白字浅底（1.1005:1）；因此“全组合有真图”不能当成“所有视觉都合格”。修复须复测，详见 W5-UI-01。另有三帧被合成导入提示暂时遮住局部正文，不采用修图处理。

**W5 设备进展：启动/数据恢复已实测，手机视觉 20 个组合已验。** 同一 27c17de 调试包已从全新 Android 17 手机进入正常界面。在真实设置写入独立合成关键词、显式强停并确认旧进程消失后，新应用进程读取了原词；未重装、清库或退回内存。 旧版 WAL 合同 3 项红、同环境的早期真机恢复失败也各自留证，并没有被后来的通过覆盖。手机端另有一整轮 40 张系统截图；平板等其他项目尚需本波单列核验。[运行、校验值与环境限制见账本](audit-ledger.md)。

**W5 早先修后检查（27c17de，历史）**：Android 端 SQLite 的 WAL 设置原本用了不允许返回行的执行方法。用查询接口替代后，12 组宿主回归共 49 项通过，断网、干净的 Android 17 手机也真实出现导航与设置，不再停在存储错误页。另一轮已从真实设置写入合成内容；模拟系统在任务缩略图阶段退出，强停后重读当时尚未验证。见[完整证据与边界](audit-ledger.md)。这次没有清库、改存储格式或降低验收线。

**原始失败（历史，W5-STORE-01）**：以上首屏不可达现已在 6ec3e5f 的精确 Android 调试包复核为生产存储错误页，不是白屏、错误宿主或“少等几秒”。真正失败的存储操作尚待查明。诊断用例执行完只表示观察成功，不代表应用通过。

## W4 最终验收 · 本地 mobile / fb4bf59（2026-12-19）

设置页四个收尾功能已完成。**这是 W4，不是 W5 设备验收，也不是最终发布。** 改动、边界及 5 个本地实现提交见[账本](audit-ledger.md)。仅查看桌面 main 状态；未读取、改动、撤销或合并用户文件的正文，GitHub、正式签名及发布渠道均未使用。

| 检查 | 实测结果 |
| --- | --- |
| 路径、界面和辅助阅读 | 原配置全量浏览器 **17/17**，0 跳过；设备宽度 390/820，四个入口仅在设置页。四语与权限七项都真正渲染，四种语言的可访问按钮、Back 路由和权限文字验过。诊断剪贴板、Android 浏览器和 GitHub 响应是受控替身，不是实机。 |
| 功能与回归 | 干净候选 **51 套、213/213**，包括 W4 与既有 A5、桌面更新、Linux 发现和选定 A3/A4；两个独立副本均通过。这不等于整仓默认测试。首次 211 通过/2 失败；隐私页 10px 字号按原门槛改为相对字号，React 测试同步真实动态导入后再读弹窗；未删断言、加超时或跳过测试。 |
| 离线资产与语言 | 关于能逐份读到 26 份固定许可文件和 17 个 JS 许可全文（后者在一份索引，共 27 件资产）。四语新键 73/73（说明/许可 52、反馈 7、更新 14），键与占位符完全相同。首屏没有导入这四个功能页面实现；合法文件按需本地读取。 |
| 构建、体积、静态约束 | Web/Node typecheck、移动 Vite、i18n、Skill 同步、核心行数与红线检查均通过；MobileApp 251/350 行，MobileReaderView 321/450 行。主入口 **502,280 / 819,200 B**，W3 为 521,992 B；含入口和静态导入的 15 份 JS 共 **1,373,921 B**（W3 1,365,067 B），后者仅观察，不假称首入口或另设指标。两个口径均非真机耗时。 |
| Android 本地构建 | 离线 Gradle、Debug/发行候选、仪器包编译，JVM **59/59**。复核精确七权限、八个自有插件、实际 89 项 Maven 归档，APK/AAB 两份发行候选均未签名；反馈链接/应用资源与打包网页在 APK/AAB 校验。没有安装到设备或运行仪器测试。 |

**本波未签名产物**（只作 W4 验证，非 W6 交付）：

- APK：`artifacts/mobile-a5/w4/android-native-fb4bf591/android/app/build/outputs/apk/release/app-release-unsigned.apk`，10,560,232 B，SHA-256 `a24594cd5bc0f97984928ce7b97b4b1bd8fd1f5f49cd8e34157a80bd25525fc3`。
- AAB：`artifacts/mobile-a5/w4/android-native-fb4bf591/android/app/build/outputs/bundle/release/app-release.aab`，7,830,237 B，SHA-256 `13cda4d86f99123e3d06b46c5a0f7ad7714eb5a7d20c356d00f66c661dbbeced`。

**原始证据**（本地、Git 忽略）：组合 `artifacts/mobile-a5/w4/lead/run-7961657433100/commit.json`；同目录 `bundle-audit.json`（懒加载/四语/首屏）和 `exact-source-link.json`（相对 W3 变动的 58 个源码/测试路径与验收候选逐字节一致）；浏览器 `artifacts/mobile-a5/w4/ui-final-fb4bf59/run-267b71aa-4a09-4e7c-96ed-6b909cbe3a8f/receipt.json`；Android `artifacts/mobile-a5/w4/android-native-fb4bf591/receipt.json`；生产许可浏览器 `artifacts/mobile-a5/w4/about-licenses-browser-r1/receipt.json`。实际系统剪贴板、用户默认浏览器、Android 运行/系统权限、真网络 GitHub 及跨端实测仍为 NOT_RUN。

## W4 开始 · 设置页收尾

开始时 0/4；标准与边界见本波[开账](audit-ledger.md)。验收取四个入口真实设置页交互、离线许可/隐私、受控更新响应与未加参数的系统反馈交接；四语、懒加载、权限依赖、首屏主 chunk、行数均须复核。未实测的系统剪贴板、浏览器跳转与设备网络不计通过。

## W3 最终验收 · 本地 mobile / `2cc4766`（2026-12-19）

**修复 39/39；不是发布，也不是 W5 真机验收。** 四个 P0、十六个 P1、十九个 P2 均有独立旧失败/新通过或可验证实包失败/修复记录，详见 [按根因提交的账本](audit-ledger.md)。P3 四项不在修复范围。桌面 main HEAD 仍为 c17fed5；只读观察到 plans/CURRENT.md 有用户确认的小改动，已获准独立继续 mobile，没有改写、还原或默认吸收该变更，W7 再核。移动源码收干净，没有 push、tag、Release 或正式签名。

| 对象 | 在干净 2cc4766 上的证据 |
| --- | --- |
| 所有 A5 测试 | 40 个文件，126/126；旧合成日常功能跨 A1–A4 + N06 21 文件，96/96。后者是选定兼容套件，不是整个仓库单测。 |
| 前端/工程 | Web/Node 类型、移动 Vite 生产构建、四语、技能同步、核心行数、旧版红线均通过。首屏主入口 521,992 / 819,200 B；HTML 声明的全部静态 JS 1,365,067 B（8 个，另列观察，不作为硬上限）。 |
| 移动浏览器 | 原 Playwright 移动配置（无筛选），13/13，跳过 0；报告见 `artifacts/mobile-a5/w3/resume-ui/formal-final-2cc4766/run-649ab4bf-41b1-4a63-b756-2128e777f395/receipt.json`。合成浏览器不冒充真实 Android、TalkBack 或真实网络。 |
| Android | 实际 R8/unsigned APK+AAB、JVM 53/53、仪器包只编译。两包身份均为 `com.glassnews.app.mobile`，非调试、未签名、精确七权限、8 个应用原生插件。 |
| APK | 10,536,051 B，SHA-256 `25a731d16bc7db364481a58c0cd924de406dbbadd179af436e1790e64566f561`。 |
| AAB | 7,804,310 B，SHA-256 `f33768ecd29c0829ecf41d809166044679fe274358cd42bacad96258d880263c`。 |
| 实际法律材料 | APK/AAB 各 26 个独立固定文件加 1 个含全部 17 项 JS 归属原文的清单；8 字体、4 ABI、89 项原生 Maven 元数据；唯一原样 PSL 132,737 B，SHA-256 `c75ab827afd7ffff59a51b14729c25dbfc3b45237eb40ccf02bec7b7d44304a4`。所有 71 份核对的 clean production web 资源与实包逐字节一致。 |
| 证据位置 | `artifacts/mobile-a5/w3/resume-lead-frozen/advance-2cc4766/`；Android 原始 `artifacts/mobile-a5/w3-native/okhttp-exact-2cc4766/receipt.json`。 |

- OkHttp 5.5.1 的标准系统 TLS/主机校验保留；既有独立局域网核对机制不变。用户先同意受审 Android 单一直接依赖，再只允许一份原样 MPL 后缀数据，最后同意共用原生请求（含 WebDAV）若沿显式代理无法核实目的地址则明确拒绝，不能偷偷改直连。以上都不是对新增权限、其他许可证、其他直连或发布的批准。
- 已保留 OkHttp 5.5.1 命中 CVE-2026-129482 的组件记录：本应用没有启用该公告所指自定义 CertificatePinner，不能因此宣称库本身已修复。保留受支持版本更新和真实设备测试门禁。
- 原 APK/AAB 旧阶段 85 个坐标不能当作新版本；实际 89 项中新增 OkHttp、Okio 根/平台四坐标，Startup/Kotlin 两个既有组件升级，83 项保持。MPL 数据以 Apache 库内独立资源分发，不改变项目自身许可证，来源和题注随包可查。未签名包是本地验收材料。
- 尚未证明：实体手机/授权 AVD、代理或透明 VPN 实际网络、系统权限弹窗、操作系统返回键/读屏、真实 WebDAV/NAS 和跨端 LAN、正式发布均未在 W3 运行；W5/W6 按原门槛继续，不削弱标准。

### 补充独立证据（先前精确版本）

- 4d9e7cd 精确快照（含 N09 与修正后的旧 A1 合成源）：A5 37 个测试文件、119/119；Web/Node 型检、移动生产构建、四语/技能/核心行数/红线全过。另 20 个 A1–A4 旧套件加 N06 共 96/96（不是整个仓库）。旧用例五个不同来源却都使用同一域，原有校验始终会过滤四个；在不删旧断言的情况下，修正合成来源并显式确认五行实际写入、过滤为零。
- c8e13de 真实临时 Chromium 的生产 IndexedDB 入库：两次不同失败（一处事务中断，一处已发出若干成功写请求后发生约束错误）均回滚；旧数据未动；正常重试、关闭并重启浏览器，导入结果仍在。不是把模拟适配器的断言当浏览器结果；原始 JSON 在 artifacts/mobile-a5/w3/resume-ui/idb-v4-browser-audit/。
- 原有 819,200 B 硬上限专指首屏**主入口**。W1 真 APK 与 c8e13de 生产构建的主入口分别 501,449 B / 520,935 B，均在限内；HTML 实际声明的未压缩全部静态 JS（主入口 + 预加载，非硬门）分别 1,340,034 B / 1,364,017 B，增长 23,983 B，约 1.79%。这不是实机传输量或冷启动用时。
- 用户已另外批准仅原样附带 OkHttp 5.5.1 的这一份 MPL-2.0 公共后缀数据，不批准其他 MPL；AAR 与固定上游标签/原始清单已逐字节核实，精确数据来源为 [PSL commit bf32ba1](https://github.com/publicsuffix/list/blob/bf32ba1ae6228a185ebf297d636f1c6541149c45/public_suffix_list.dat)。此证据本身不是加入 OkHttp 后的双包验证。


## W0 · 未合并基线（2026-12-19）

`mobile` 以 `513b2ce`、桌面以用户确认的 `c17fed5` 为基线。原 `91f514f` 仍单独留存。三个本地备份分支已同一 Git 引用事务建立并回读：`backup/mobile-a4-final` → `513b2ce`、`backup/main-r25-pre-a5` → `91f514f`、`backup/main-r25-c17fed5-pre-a5` → `c17fed5`。没有开始 W1 合并。

实测共同祖先 `dd19aa2`，桌面/移动独有提交数 35/36。只在隔离副本预演：重叠 23 个路径、移动侧涉及 47 个 `electron/` 文件；13 个文本冲突与输入清单吻合。预演不修改两份实际工作树。分支输入取自精确 Git 提交，不复制用户未跟踪文件；未在桌面工作树运行会写文件的命令。

| 门禁 | `mobile` 原分支隔离副本 | `main` 原分支隔离副本 |
| --- | --- | --- |
| 按锁文件安装依赖 | PASS，正常冻结安装；首次离线报缺离线元数据，另行正常安装通过，未更改年龄策略或锁文件 | BLOCKED，`ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION` 拒绝尚未满 24 小时的 `electron@45.8.2`（发布时间北京时间 12 月 18 日 12:13:53.593；预计 12 月 19 日 12:14 起越过年龄线，仅指这一年龄条件） |
| `typecheck` | PASS | `pnpm` 包装命令受年龄策略牵连失败；既装依赖直跑命令体 PASS |
| 全量 Vitest，默认并发 | 973 通过 / 1 失败 / 20 跳过；R9 查询 352.71 ms > 250 ms | 直跑 1077 通过 / 3 失败 / 22 跳过；R9 查询 342.16 ms > 250 ms，另有 R14 换行与旧 R22 缺少受保护本地素材 |
| 全量 Vitest，2 workers | 974 通过 / 0 失败 / 20 跳过 | 最终直跑 1079 通过 / 1 失败 / 22 跳过；只剩旧 R22 读取受保护的未跟踪文件。不是全绿 |
| `verify:r17` | 33 通过 | 直跑 33 通过 |
| `verify:r18` | 19 通过 | 直跑 19 通过 |
| `verify:r20` | 31 通过 / 1 跳过 | 直跑 31 通过 / 1 跳过 |
| `verify:r21` | 32 通过 / 1 跳过 | 直跑 32 通过 / 1 跳过 |
| `verify:r22` | 70 通过 / 1 跳过 | 直跑 69 通过 / 1 失败 / 1 跳过，同一受保护素材边界 |
| `verify:r23` / `verify:r24` / `verify:r25` | NOT_APPLICABLE，未合并分支无这些脚本 | 分别直跑 70 通过 / 1 跳过；80 通过 / 1 跳过；71 通过。未重评分 R25 研究留出集 |
| `verify:mobile:a1` / `a2` / `a3` / `a4` | 分别 23/23、26/26、35/35、36/36 | NOT_APPLICABLE，未合并分支无这些脚本 |
| 桌面 `build` | PASS | `pnpm` 包装失败；既装依赖直跑 `electron-vite build` 与 CLI 构建 PASS |
| `verify:i18n` | PASS，391 个活跃桌面文件、0 中文硬编码告警 | PASS，327 个活跃桌面文件、0 中文硬编码告警 |
| `verify:skill-sync` | 精确 Git 文件字节下 PASS，46/8/6 | 直跑精确文件字节 PASS，51/9/7 |
| 核心行数、红线覆盖脚本 | NOT_APPLICABLE，未合并分支无两只桌面脚本；A1–A4 已有静态门禁照跑 | 两项 PASS；红线 10 阶段、58 条、60 句校验通过 |
| `mobile:sync` | PASS，首屏 JS 498,935 / 819,200 B；0 个 `.woff`，8 个 `.woff2` | NOT_APPLICABLE，无同步脚本和 Android 工程 |
| `test:e2e:mobile` | PASS，7/7；手机和平板浏览器冒烟，不是 Android 设备演练 | NOT_APPLICABLE |
| React Doctor 0.9.23（仅本地） | 0 错误 / 103 警告 | 0 错误 / 99 警告 |
| React Doctor 官方分数 | NOT_RUN，未授权外发诊断 | NOT_RUN，未授权外发诊断 |
| Android Debug + JUnit | PASS，JUnit 7 套件、38/38 通过；合并清单和 aapt2 均核验精确 6 权限 | NOT_APPLICABLE |
| Android 未签名 Release | PASS，未签名 APK、AAB、R8 mapping 均已生成；合并清单、aapt2、首屏体积、包体通过 | NOT_APPLICABLE |
| Android 编译 androidTest APK | PASS，生成 androidTest APK；未运行设备测试 | NOT_APPLICABLE |
| Android 设备验证 | NOT_RUN，脚本退出 2，无授权测试设备与模拟器；本机未装 emulator/AVD | NOT_APPLICABLE |
| 新增 `verify:mobile:a5`（W0 变更） | PASS，2/2；不计入纯 A4 基线测试数 | NOT_APPLICABLE |

### Android W0 产物（基线副本）

在未合并的移动基线目录生成，仅作 W0 证据，不是 A5 安装交付或发布。以下路径相对于隔离副本。

| 产物 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `android/app/build/outputs/apk/debug/app-debug.apk` | 15294891 | `e7525656259bd0c6eac9a213dc0e0f19d524bf9aa1ab3db69d2177946665cce6` |
| `android/app/build/outputs/apk/release/app-release-unsigned.apk` | 10276314 | `146ef500ccdf726da6d079812f6fc55d5279cdc9ecd5631dc67a434297a1339a` |
| `android/app/build/outputs/bundle/release/app-release.aab` | 7356275 | `f103eb4460d1b5176b5d381c4f4f229c332bec6908ffa38819d579df5c2b7a66` |
| `android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk` | 600439 | `64108f00bcd060b11502253dd2ec2709cf09448ff55651a21e2c8cb8b41502ca` |
| `android/app/build/outputs/mapping/release/mapping.txt` | 12542346 | `c1ef66ec1cd78588ec2f7938f00bdfc13ecd37fa975c7b0b5cb7add76ad4f949` |
### 如何解释红灯与未测

- 桌面隔离副本按预期拒绝新装锁定依赖。未启用临时旧例外，也未关闭 `minimumReleaseAge` 或运行期检查。独立验证仅复制先前安装的当前桌面依赖，24 个直接版本逐项与锁文件一致（含 Electron 45.8.2），保留锁文件及发布约束；原样 `pnpm` 失败与直接运行脚本体两条证据各自独立，后者不等于新装绿灯。
- R14 旧测试匹配 LF。Windows 外围检出转换导致初次失败；仅将隔离副本的相关文件恢复为同一提交的精确 Git blob 字节，R14 原断言 12/12，受控全量只剩 R22 的旧素材依赖。Skill 检查也按精确 blob 字节重跑，没改脚本或产品。原始失败保留。
- `main` 的旧 R22 测试硬读取 `docs/assets/social-preview.miora`。它不是 Git 的一部分，而且受保护。隔离副本有意不复制它，原断言返回 ENOENT；没有检查、复制、伪造或改动素材，也没有删断言。W1 不能把这个基线边界改记为绿灯或当作新回归；在需要改变测试策略时先取得批准。
- 默认和受控 Vitest 记录不混用，未删除/放宽断言，跳过不计通过。Android 首次运行的签名变量空字符串问题来自隔离启动环境，原始错误保留；复核不依赖正式签名，签名配置从不打开。
- 关闭 React Doctor 上报、API 评分及联网依赖诊断；本地 Node 网络防护没有捕获外连尝试。分数、实际安装/分发、真机/模拟器未实测项不得借历史 A4 或 R25 的结果充作本轮通过。
- 本地原始证据按桌面/移动分别保存在 `artifacts/mobile-a5/baseline/main/` 和 `artifacts/mobile-a5/baseline/mobile/`；保留 pnpm 年龄拒绝、默认并发原始失败、受控复核、Android 原始日志及干跑冲突清单。W0 未启动桌面实窗、打包或发布。

## W1 · 合并后验证（2026-12-19）

- 在 mobile 普通合并经用户确认的 c17fed5；冲突解决与目录逐项核对见 [W1 合并语义审计](merge-audit.md)。不写主工作树、不重写两端历史、不发布。
- 使用仓库两端 CI 同钉 pnpm 11.2.2 重算锁：SHA-256 a1672a453de8ea82bbeb4421e96c320b6a922bc1d229bb98ab528b8d44cfea2f。21 个直接运行时版本不变，运行时闭包 87 → 87，仅 semver 7.7.4 → 7.8.6（保留桌面既有安全覆盖）；没有额外运行时依赖或新包，npm integrity 与两端已有锁一致。Electron 精确 45.8.2。
- 原始策略实测拒绝未成熟 Electron；pnpm 12 初次自动加例外、且重算引入新运行时可选 peer，未采纳。用户只授权这次 A5 在隔离目录对 Electron 45.8.2 加精确临时例外；其余版本仍严格 1440 分钟。冻结安装 501 包通过，隔离配置已恢复原始字节，实际工作树、Git 锁及可提交 workspace 未收录新例外。到北京时间 12:13:53.593 前，普通未加例外的安装仍可能被同一条年龄规则拒绝。
- 只认下表锁安装后的实测。此前旧移动依赖单跑仅作诊断，不替代本轮正式门禁。

| 门禁 | 实测 |
| --- | --- |
| typecheck／W1 定向 | PASS；定向 52 通过 |
| 全量 Vitest（2 workers） | 1205 通过、1 失败、22 原有跳过；同 W0 基线的 R22 缺少未跟踪受保护素材 |
| R22 单跑 | 69 通过、1 失败、1 原有跳过；原失败为 ENOENT，未打开/复制真实素材、未弱化断言 |
| 其他 R17–R25／移动 A1–A5 | r17 33 通过 / 0 跳过；r18 19 通过 / 0 跳过；r20 31 通过 / 1 跳过；r21 32 通过 / 1 跳过；r23 70 通过 / 1 跳过；r24 80 通过 / 1 跳过；r25 71 通过 / 0 跳过；mobile-a1 23 通过 / 0 跳过；mobile-a2 26 通过 / 0 跳过；mobile-a3 35 通过 / 0 跳过；mobile-a4 36 通过 / 0 跳过；mobile-a5 6 通过 / 0 跳过 |
| 桌面 build、四语/i18n、skill-sync、行数与红线归档 | PASS；418 个桌面文件无硬编码中文警告，MCP 51/9/7，main.ts 309/350；未做桌面实窗、打包或物理测试 |
| mobile:sync 与浏览器端 E2E | PASS；7/7，首屏 501449 / 819200 字节，.woff 0，.woff2 8 |
| React Doctor 0.9.23 | 本地全扫描 911 文件，0 错误 / 103 警告；外部评分与供应链外传扫描 NOT_RUN |
| Android Debug + JUnit | PASS；7 套件，38/38；合并清单和 aapt2 均精确 6 权限 |
| Android 未签名 Release、androidTest APK | PASS；未签名 APK/AAB、R8 mapping、Debug instrumentation APK；未运行设备测试 |
| Android 仪器测试 | NOT_RUN；隔离 adb 为空，脚本退出 2；不以设备未跑当作通过 |

首次 Playwright 缺 CI Chromium，用仓库既有本机 Chrome 模式重试；浏览器实测暴露 W1 合并后的 Node 聚类依赖，按审计最小适配后才绿，未改测试配置、阈值或断言。第一轮 Gradle 的进程环境曾把清空的合成签名变量留下空值；改成真正移除后重跑，不触碰正式签名。React Doctor 第一次因候选目录位于父工作树下而枚举 0 源文件，结果作废；阻止读取父 Git 元数据后做本地全扫描。原始失败、修正与最终实测均保存在被忽略的 W1 验收日志。前端没有运行真实模型或打包发布。

| 隔离候选中的 Android 产物 | 字节 | SHA-256 |
| --- | ---: | --- |
| android/app/build/outputs/apk/debug/app-debug.apk | 15609766 | b559b4fad8e6253052b4c5547114b676109d48e497e3dd841193e7c68f65f309 |
| android/app/build/outputs/apk/release/app-release-unsigned.apk | 10306986 | 418dd89e5c356e3c5923add28873ec22f7091d24e2403af268b412174895f433 |
| android/app/build/outputs/bundle/release/app-release.aab | 7386947 | fdf4fd1246a40256731e10055c2e54db2989b75921278aaf005c11f53f86c43e |
| android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk | 600439 | 64108f00bcd060b11502253dd2ec2709cf09448ff55651a21e2c8cb8b41502ca |
| android/app/build/outputs/mapping/release/mapping.txt | 12542346 | c1ef66ec1cd78588ec2f7938f00bdfc13ecd37fa975c7b0b5cb7add76ad4f949 |

W1 只收口合并，不替代 W5 模拟器与 W6 交接。数据互通、设备/隐私与未接线缺口继续走 W2 只读账本，不先改业务。

<!-- A5-W3-INT-CHECKPOINT -->

## W3 · 可复核的阶段过程（2026-12-19）

截至本地 `2cc4766`，W3 已逐项提交 **39/39**（P0 4/4、P1 16/16、P2 19/19）；全部 P0/P1/P2 已有代码和 W3 修前/修后收据。P3 四项只登记，未改。W4、W5 设备与 W6 最终发行门禁未开始。

- [逐簇账本](audit-ledger.md) 列出独立本地提交、修前失败与修后结果。B01 旧桌面恢复/新子集 35/35。S15 老备份与本机已有墓碑两种顺序都验证，N18 与旧 S02 三种驱动一起重放；没有动桌面 main。
- 精确 b33ec22：A5 30 文件、89/89，Web/Node 类型、移动生产构建、四语、技能同步、行数/红线全部过。另对精确 c8e13de 运行全套 A5、Web/Node 类型检查、移动生产构建、四语、技能同步、核心行数和 R14–R23 红线，均通过。此后新增提交需在最终合并态再次运行。
- Android 里程碑是 b33ec22 + 冻结的 N09 法律文本，不是 W6 最终包：W1 原始 APK/AAB 各自缺 notices，基准新包均为未签名、非 debuggable，实际两个最终 manifest 均核实恰好七权限；47/47 JVM，instrumentation APK 仅编译。APK 10,350,399 B（SHA-256 d12facdddcf2561d821c2227bb9c6d1fce26ef2c7259f62d7471b4b7ae62d9a1），AAB 7,437,048 B（cc23ccf7695a20540cc6ced06ad29ef8a645ec3e557f340c060445cb7d29dbe7）。各含 22 份固定文本及17项 JS 原文，8份字体、4 ABI；该版本 AAB 的85项 Maven 坐标是新增 OkHttp **前**的数目。@capacitor/synapse 对 ISC/MIT 的两处原始声明均保留，不能将其解释成整体法务结论。
- 屏幕阅读器、系统返回键、真机/模拟器权限弹窗、真实跨端 LAN/WebDAV、签名正式发布等均未由此完成。W3 无推送、标签、发布、真用户数据或凭据。
<!-- A5-W3-INT-CHECKPOINT-END -->

## W3 · 原生候选留档与后续用户决定（独立于 W6）

- 本地 mobile 的已签依赖/许可提交 b23a4b7；未接入 S04/N17 新传输。本次留档时 Git 索引为空，桌面 main 的 c17fed5 受跟踪内容未变。原生 V3 的 16 个文件另行冻结，未推送/签名/发布。
- 安全/兼容取舍：旧 CapacitorHttp 与后台使用 URL.openConnection，原先未禁止系统代理选择；没有发现应用内代理控制或已测的旧设备代理兼容承诺。V3 对单个目的若必须经显式 HTTP/SOCKS 代理但不能核实上游连接，则拒绝，不静默直连。此路由选择会影响使用共用原生读取层的前后台和图片，以及 WebDAV 等；系统透明 VPN 与显式代理不同，真实环境未跑。
- 认可的 OkHttp 版本和 PSL 例外不自动批准原生行为变化。恢复时先读用户选择，再核桌面/移动 HEAD、暂存区、冻结的 16 文件 SHA/S04-N17 V3 patch。工作区可能已保留相同草稿，不要重复套补丁。若明确同意，按隔离快照重放 6 条旧失败与对应修后断言，再仅提交这16项并跑 W3 全套；若不同意，保持现行原生入口，不能删安全数据、降低 TLS/地址校验或静默改直连来跳过选择。
- 本地候选档：artifacts/mobile-a5/w3-curated-s04-n17-native-v3.patch，SHA-256 5d94026dee84d5b8ccf127ed320f8225f7b75a36fc3fee7bdf084f6e403824bc；artifacts/mobile-a5/w3/resume-lead-frozen/hold-native-proxy-decision.json 可核对准确文件与构建输入。
- 最终候选 native 证据 artifacts/mobile-a5/w3-native/okhttp-combined-final2/receipt.json；源码 29 路径逐字节相同。650 个 Gradle 任务、JUnit 53/53，instrumentation APK 仅编译。R8 mapping 14,474,383 B；两个 release 均未签名、非 debuggable、7 权限；8 个应用插件未增加。APK 10,536,063 B，SHA-256 075d13a59998a81fc02d38223fe2f51f0a93e2e9a68c77131490496c9091fbb1；AAB 7,804,320 B，SHA-256 d9ea9c24c79336e866d6742a01b1a6c45cb7248dadc5c991b2f472691a13af64。
- 双包均含 26 份固定离线材料与 1 份涵盖 17 个 JS 归属的清单、8 字体与 4 ABI，并逐字节核对唯一的 132,737 B PSL。Release Maven 85→89：新增 OkHttp/Okio 各两个坐标；Startup 1.1.1→1.2.0、Kotlin stdlib 2.2.20→2.2.21，其余 83 项未变。已有非导出 Startup provider 仅加入平台 metadata；没有实际启动耗时/联网结论。
- 补证：合成普通 PNG 经生产 TS 桥和浏览器解码/点开/取消；浏览器本身未加载原图地址，非真实 Android 套接字。W5 仍需验证系统权限、设备生命周期与经过同意的跨端互通；以上不是 W6 候选或发布许可。

**停靠点之后的决定**：用户已明确同意“地址无法核实时拒绝，不改直连”。适用于共用原生读取路径（包括 WebDAV）实际经显式系统代理而无法核实目标地址的请求，独立 LAN 专用通道不在其中。以上“待确认”是留档时状态，不是继续工作的阻塞；新增授权不等于设备已经实测。
