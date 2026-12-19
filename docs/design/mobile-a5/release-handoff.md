# GlassNews · Mobile A5 W6 交接与发版前置清单

- **状态**：W6 已完成；W7（并入本地 `main`）尚未执行，等待用户明确授权。仍为严格零发布：未 push、未打 tag、未创建 Release，`mobile` 分支与工作树保留；桌面 `main` 未被本次 W6 改动。
- **源码基线**：`7ac4f9ba3824503865ab697f61184ee5fe8b6896`（本文件所在文档收口提交只改文档，不改应用代码、依赖、权限或 schema）。W1 已把桌面 R23–R25 合入 `mobile`；W3–W5 的产品与测试变更均在此基线上完成。
- **验证范围**：W6 机器可测门禁、未签名 Debug/Release/androidTest 构建与产物核对；W5 已记录的隔离模拟器证据保持原边界。未实测项见下文与[实物手测清单](w5-public-probes-and-manual-checklist.md)，逐项门禁输出见[验收台账](acceptance.md)。

## 未签名产物（本地、Git 忽略，不入库）

归档目录：`artifacts/mobile-a5/w6/release/`；同目录 `SHA256SUMS.txt` 以 `<sha256>  <file>` 记录全部五项。构建在精确提交 `7ac4f9ba` 的干净 LF 隔离副本中以离线 Gradle、已审计的本地 Maven 材料与断网守护完成；`networkAttempt=false`。

| 产物 | 字节数 | SHA-256 |
| --- | ---: | --- |
| `app-release-unsigned.apk` | 10,560,292 | `7fc6a4076ab42cbc3c60befb19c23ea531ff70428128735520d0253cd776b5ad` |
| `app-release.aab` | 7,832,451 | `e1a554113ce05963767f73a0b05ceb439deb7646b56b510092b4fdffdf0712ca` |
| `mapping.txt`（R8） | 14,486,283 | `66e56b60d95b274349e49d80642d7b158b0e6bac0c4e9a83b517c8055e746b59` |
| `app-debug.apk` | 16,122,153 | `ba854782cb26b5a3350f6c8b8153e7d3671ae5855c04b0d6d0349357a2c31f26` |
| `app-debug-androidTest.apk` | 696,958 | `99161a76c4582bdb06d5d08df3839686034e062ff83b4b40313fbd05a62a6122` |

回执与原始日志在 `artifacts/mobile-a5/w6/`：`android-build-receipt.json`、`android-build-run.log`、`aab-manifest-audit.log`、`js-gates-status.txt` 与各门禁日志。Build 前提：`applicationId=com.glassnews.app.mobile`、`versionCode=102`、`versionName=0.1.1`；两份 release 产物均未签名、非 debuggable；合并清单、aapt2 与 AAB 独立清单核对均精确七项权限；`allowBackup=false`、`usesCleartextTraffic=false`；N09 法律材料（26 份固定文本 + 17 项 JS 归属清单 + 8 字体 + 4 ABI + 唯一原样 PSL + AAB 89 项 Maven 坐标）通过；首屏主入口 502,274 B ≤ 819,200 B，0 `.woff` / 8 `.woff2`。

## 签名指南（密钥由用户本人生成和保管）

W6 与 A5 全程未生成、未读取、未使用任何正式 Android 签名密钥。当前 release 产物是未签名候选，不可直接作为正式发行包。

1. **生成密钥（由用户自行执行，密钥材料不入库、不写进文档或日志）**：用 `keytool` 生成用户自持的 keystore，记录 alias 与口令到个人密码管理器。建议将文件放在仓库之外或受严格控制的位置；`.gitignore` 不应纳入任何 keystore。正式签名前确认 `git status` 不出现密钥材料。
2. **提供签名参数（二选一）**：
   - 本地未入库的 `android/keystore.properties`：`storeFile`、`storePassword`、`keyAlias`、`keyPassword` 四个属性（该文件被 `.gitignore` 忽略，禁止提交）。
   - 或环境变量：`GLASSNEWS_KEYSTORE_PATH`、`GLASSNEWS_KEYSTORE_PASSWORD`、`GLASSNEWS_KEY_ALIAS`、`GLASSNEWS_KEY_PASSWORD`（只在实际签名构建的进程内设置，结束后清除）。
3. **构建与校验**：配置好签名参数后运行 `pwsh.exe -NoProfile -File scripts/build-android-release.ps1`（不要加 `-UnsignedOnly`），按需要指定输出目录；脚本会执行 R8、产出签名 APK/AAB、核对七项权限、`allowBackup=false`、`usesCleartextTraffic=false`、体积与首屏预算，并运行 N09 法律材料检查。不要跳过该脚本再手工打包。
4. **签名后复核**：对正式产物重新运行 `apksigner verify --verbose` / `jarsigner -verify`、`aapt2 dump permissions` 与 AAB 独立清单检查，保存 SHA-256 到发布记录；正式产物与 W6 未签名候选的 SHA-256 必然不同，不要混写。
5. **停止条件**：若签名环境或密钥来源不明确、`keystore.properties` 被误加入 Git 索引，或出现未审阅的签名配置改动，停止并先询问用户。

## 发版文案待办（不属于 A5，留给发布阶段）

- `CHANGELOG.md`：把 R14–R25 与 Mobile A1–A5 合并整理为 `0.1.1` 条目；当前 A5 按范围未改写历史发版条目。
- `README.md` 与 `README.en.md`：增加手机端（Capacitor 9 Android、免登录/免 Key 实时热点、可选 BYOK、WebDAV/局域网直传、离线阅读与听读）说明，并移除仍称 `src/mobile/` 为冻结占位目录的旧文案。
- `THIRD_PARTY_NOTICES.md`：发布前复核 Capacitor 9、AndroidX、OkHttp/Okio、Kotlin、字体与仅原样附带的 MPL-2.0 Public Suffix List 数据（132,737 B，SHA-256 `c75ab827afd7ffff59a51b14729c25dbfc3b45237eb40ccf02bec7b7d44304a4`），确认与最终 APK/AAB 内的 `verify-android-notices.ps1` 结果一致；无新增 GPL/AGPL 或未登记依赖。
- 双端规范已在 W6 统一：`AGENTS.md`、`plans/SPEC.md`、`plans/CURRENT.md` 保留桌面红线并新增移动 A1–A5 红线，移除旧 `src/mobile/` 冻结条款，七项权限基线一致；发布时按用户指令再更新版本说明，不在此处预改。

## 仍为 NOT_RUN 与保留未验项

### 桌面与发布阶段（A5 范围外，均未执行）

- 桌面 R25 W7 的 Windows 三形态 HWND / 快捷方式实测、桌面打包与实窗验收、桌面视觉矩阵（5 纸面 × 4 语 × 双尺寸）、物理睡眠/断网/两小时长跑演练、`verify:desktop`/`verify:r7`/`verify:r9`/`verify:r10`/`verify:r11` 等实窗回归。A5 只做了不退化门禁，不代替这些验收。
- 正式 Windows NSIS / Portable / Linux / macOS 产物：本机为 Windows，`pnpm package:linux` 与 `pnpm package:mac*` 未运行，Linux 与 macOS 实机及打包结果均无法在本机验证（`NOT_RUN`）。本波未运行任何桌面打包。
- 正式签名与所有发布动作：未生成密钥、未签名正式包、未修改远端、未 push/tag/Release。正式发版、签名、CHANGELOG/README 文案改写与解除零发布保护都需要用户明确下令。
- React Doctor 官方分数：未授权向外部服务发送诊断，记 `NOT_RUN`；本地诊断 0 errors / 0 security / 0 accessibility，110 条 warning（105 maintainability、2 performance、3 bugs）。

### 移动端模拟器/浏览器无法覆盖或 W5 仍保留的限制

- `verify-android-device.ps1` 在 W6 重跑为 **NOT_RUN**（退出码 2：未请求隔离 AVD；脚本从不选择现有或物理设备）。W6 没有重做 W5 的设备用例，也不把 W5 历史结果冒充 W6 新实测。
- 公开只读探针：W5 三条各一次原生 GET，可确认返回新内容 0/3，状态 `UNKNOWN`；当前隔离 Android 网络把两个公开域名解析到 198.18.0.0/15 被生产地址规则拒绝。保留失败与未测，不绕过滤；需在正常公网 DNS 且获新授权的隔离网络复验。详见[公开取样与手测清单](w5-public-probes-and-manual-checklist.md)。
- 屏幕旋转与折叠重排：旋转受模拟器图形/系统崩溃阻塞（未装应用的系统设置也能复现 SIGABRT），未通过；折叠姿态连续性只在原窗口宽度下验证，外屏/跨断点重排未证实。需在正常镜像或实体机先确认系统设置可旋转，再复测阅读连续性与三帧截图。
- LAN 配对与私有 WebDAV 设备端：W5 隔离来宾仍有 IPv4/IPv6 默认路由，宿主别名不可达，未启动真实桌面配对；主机回环/夹具结果不等同设备端配对、拒绝、指纹不符、错误配对码、超时与私有 WebDAV。需在无默认路由且隔离对端可达环境复验。
- 实体设备项目全部 `NOT_RUN`：真耳机与音频按键、锁屏媒体控制手感、Doze 真实触发与真实网络切换/耗电、实体桌面 4×2 小组件刷新、实体触屏/手势/捏合与铰链手感；另含 TalkBack、200% 系统字号、旧版 Android、真实系统剪贴板/默认浏览器交接、真实 GitHub 更新检查与真机触网。
- 浏览器 E2E（17/17）只代表桌面 Chromium 合成视口，不代表真实 Android WebView、辅助技术或真实外网。模拟器已有证据包括 40 组合/80 张纸面×语言截图、通知拒绝、强停后设置持久化、文件双向互通、折叠姿态连续性、Monkey 短测与主机 WebDAV/配对回归；均按 W5 台账逐项保留边界，详见[验收台账](acceptance.md)与[设备台账](audit-ledger.md)。

## W7 交接前置（尚未执行）

1. 桌面 `main` 工作树的已跟踪文件必须先由用户清理干净（当前用户另有 `plans/CURRENT.md` 的既有未提交改动，不属于本工作树，未被改动、还原或吸收）。
2. 确认本地 `main` 没有新提交（A5 开始基线为用户确认的 `c17fed5`；若 `main` 前进，需回到 `mobile` 重新 `git merge main` 并重跑门禁）。
3. 用户明确授权后才在桌面工作树执行 `git merge --no-ff mobile`，确认 `git diff mobile main` 为空，并在 `main` 上重跑快速门禁与一次 Android Debug 构建；若出现冲突、树不同或任何环境异常，立即停下询问。
4. 保留 `mobile` 分支与工作树；不 push、不打 tag、不建 Release。

## 零发布保护

“零发布保护”在本阶段持续有效。只有在发布阶段由用户明确下令后，才可解除签名、发布文案与正式发版限制；解除前不做 `git push` / `git tag` / GitHub Release，也不生成或接触正式签名密钥。
