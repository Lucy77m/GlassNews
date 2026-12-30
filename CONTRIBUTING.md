# Contributing to GlassNews

First off: thanks for caring about a news reader that works **before** you type an API key. 🫡

## 5 秒原则（先看这个）

每次动手前先问一句：**「如果用户不填任何 API Key、不手动贴 RSS，这次改动能不能让他更爽地免费刷实时热点？」**
如果答案是否定的，而基础热点链路还没打穿，请先让路。

## 本地跑起来

前置条件：

| 工具 | 版本 |
| --- | --- |
| 桌面 | Windows 10 / 11 x64、Linux x64 或 macOS 对应的 arm64 / x64；平台打包条件见 [签名与分发说明](docs/CODE_SIGNING.md) |
| Node.js | `package.json` 声明 `>= 22.14.0`；复现 CI 和生产信源探针请使用 Node 24 |
| pnpm | `11.x`（CI 锁定 `11.2.2`，`pnpm-lock.yaml` 为 lockfile v9） |
| Android | PowerShell 7、JDK 17 或 21、安装所需 Android SDK（`minSdk=26`、`compileSdk/targetSdk=37` 为当前构建配置） |

```bash
pnpm install --frozen-lockfile
pnpm dev
```

## 验证命令

| 命令 | 作用 |
| --- | --- |
| `pnpm typecheck` | TypeScript 双工程类型检查（web + node） |
| `pnpm test` | Vitest 单元测试（`tests/**/*.test.ts`） |
| `pnpm test:perf` | 独立串行性能门禁，计时阈值与输入不得更换 |
| `pnpm build` | `electron-vite` 构建主进程 / preload / 渲染进程 |
| `pnpm verify:desktop` | 真实 Electron 窗口五视图验收（顺序执行，勿并发开窗） |
| `pnpm verify:r7` / `verify:r9` / `verify:r10` / `verify:r11` | 专项实窗回归（顺序执行） |
| `pnpm probe:sources` | 信源实网只读探针（`--json` 输出） |
| `pnpm package:win` | 生成 Windows NSIS 安装包与 Portable 便携版到 `release/` |
| `pnpm package:linux` / `pnpm package:mac` / `pnpm package:skill` / `pnpm package:clipper` | 对应宿主的构建与打包，不等于公开发布；macOS 成品架构须另行核查 |
| `pwsh.exe -NoProfile -File scripts/archive/verify-r11-portable.ps1` | 便携版隔离验收（需先打包） |
| `pnpm mobile:sync` / `pnpm verify:mobile:a1` 至 `pnpm verify:mobile:a5` / `pnpm test:e2e:mobile` | 同步 Android Web 资源，运行共享核心、移动功能和浏览器测试 |
| `pwsh.exe -NoProfile -File scripts/build-android-debug.ps1 -RunTests` | Windows 构建 Debug APK 并跑本地 JVM 用例；不需要发行签名，不代表真机/正式 APK 验收 |
| `pnpm verify:i18n` / `pnpm verify:skill-sync` | 四语键及 Skill/MCP 契约校验 |

> 真实 Electron 窗口验收脚本必须**顺序执行**，不要并发开窗抢焦点。若终端继承了 `ELECTRON_RUN_AS_NODE=1`，跑 `pnpm verify:r7` 前请清除该环境变量。`scripts/verify-r11-portable.ps1` 请通过 `pwsh.exe -NoProfile -File` 运行。

## 代码与设计红线

1. **看新闻不依赖 AI**：实时热点拉取、同题聚合、8 档分类、三层站内阅读、免费直译、`Ctrl+K` 检索与关键词过滤绝不能绑定付费或 BYOK 模型。AI 研判 / 趋势推演 / 群体访谈 / AI 精译永远是按需可选增强。
2. **双网络模式与真数据诚实**：纯国内直连默认覆盖 30 源，显式切换全球全源后覆盖 59 源（含国内 30）；11 套可选源包默认关闭，95 条目录不改开箱源集。采集器单源隔离，公开每轮健康状态；稳定性门槛不等于第三方接口永远可达。禁止用 Mock、空壳开关或伪刷新冒充真实数据。
3. **MIT 协议防火墙**：只引入可核验的许可材料，禁止拷入 GPL/AGPL 源码或绕过登录墙。字体 OFL、Android 中一份原样附带的 MPL-2.0 后缀数据单独列在 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)，不能把例外扩大为应用代码许可证。原貌网页的 `WebContentsView` 保留 `persist:reader-web` 独立沙箱。
4. **编辑大报**：保持亮色纸面与暖炭黑墨夜间纸面、`220/56px` 侧栏、`44px` 融合顶栏与桌面 `65/35` 主轴。移动端守住触控布局、字号、四语和无障碍；不要把桌面光学宿主引到移动端。
5. **光学与性能护栏**：`liquid-glass` 仅用于悬浮导航胶囊、主动作按钮、滑动解锁与精选浮窗；同视口活跃 `[data-glass-host] ≤ 5`；1440×900 与 1180×760 稳定后静止及非玻璃区移鼠 WebGL2 绘制必须为 0。外部图片统一经本地 `backend:proxy-image` 转发。
6. **样式隔离与模块边界**：Tailwind v4 新样式落入 `@layer gn-components`，禁止在 `globals.css` 顶层写未分层的全局 `*` / `button` 重置；不要把多视图堆进单个 `App.tsx`。
7. **本地隐私**：桌面使用 Electron 主进程、本机 SQLite 与受控网络；移动使用 Capacitor 及本机存储，`src/mobile/`、`src/core/` 不引入 Node/Electron。零遥测、零官方云账号不等于零联网；翻译与可选服务按 [隐私边界](SECURITY.md) 使用。可选 AI 事实论断回指真实 `SourceItem` ID，模拟内容标记「模拟推演 · 非真实发言」。
8. **冻结与上限**：版本桌面 `0.2.0`、Android `0.1.1`，桌面 SQLite v25、Backup v4、既有 IPC 通道名不删改、MCP 51 Tools / 9 Resources / 7 Prompts；移动存储 v4、Android 精确 7 项权限。`src/components/liquid-glass/` 保持零改动。核心行数、计时、移动首屏 819,200 B、冻结聚类语料及 [SPEC](plans/SPEC.md) 中的硬门禁不放宽；React Doctor 本地 0 error / 0 security / 0 a11y、警告桌面 ≤10、总计 ≤17，统一禁用遥测、供应链扫描、远端评分和缓存，不填一个未经运行的官方分。

## 提交 PR

- 一个 PR 只做一件事；先开 Issue 对齐方向更稳妥。
- 填好 PR 模板自检清单，跑过 `pnpm typecheck && pnpm test && pnpm build`。
- 调整信源前先跑实网探针。失效源仅以同层、同语、同类的真实公开源等量维护；锁表更新需可复核，网络抖动不算结构故障、历史锁表不算今天的实测。
- 禁止提交或贴出 API Key、`credentials.enc`、`.env`、个人路径与备份、Android keystore、签名口令。只在隔离测试资料上跑真实桌面窗口。

## 反馈与安全

- 使用问题与点子：GitHub Discussions
- Bug / 功能请求：GitHub Issues（请使用模板）
- 安全问题：请走私密渠道 [Security Advisories](https://github.com/Lucy77m/GlassNews/security/advisories/new)，详见 [SECURITY.md](SECURITY.md)。
