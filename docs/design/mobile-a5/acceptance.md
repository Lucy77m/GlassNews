# GlassNews · Mobile A5 验收台账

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
