# Contributing to GlassNews

First off: thanks for caring about a news reader that works **before** you type an API key. 🫡

## 5 秒原则（先看这个）

每次动手前先问一句：**「如果用户不填任何 API Key、不手动贴 RSS，这次改动能不能让他更爽地免费刷实时热点？」**
如果答案是否定的，而基础热点链路还没打穿，请先让路。

## 本地跑起来

前置条件：

| 工具 | 版本 |
| --- | --- |
| Windows | 10 / 11 x64（v0.1.0 仅发布 Windows 构建） |
| Node.js | `>= 22.14.0`（CI 使用 Node 24） |
| pnpm | `11.x`（CI 锁定 `11.2.2`，`pnpm-lock.yaml` 为 lockfile v9） |

```bash
pnpm install --frozen-lockfile
pnpm dev
```

## 验证命令

| 命令 | 作用 |
| --- | --- |
| `pnpm typecheck` | TypeScript 双工程类型检查（web + node） |
| `pnpm test` | Vitest 单元测试（`tests/**/*.test.ts`） |
| `pnpm build` | `electron-vite` 构建主进程 / preload / 渲染进程 |
| `pnpm verify:desktop` | 真实 Electron 窗口五视图验收（顺序执行，勿并发开窗） |
| `pnpm verify:r7` / `verify:r9` / `verify:r10` / `verify:r11` | 专项实窗回归（顺序执行） |
| `pnpm probe:sources` | 信源实网只读探针（`--json` 输出） |
| `pnpm package:win` | 生成 Windows NSIS 安装包与 Portable 便携版到 `release/` |
| `pnpm verify:r11:portable` | 便携版隔离验收（需先打包） |

> 真实 Electron 窗口验收脚本必须**顺序执行**，不要并发开窗抢焦点。若终端继承了 `ELECTRON_RUN_AS_NODE=1`，跑 `pnpm verify:r7` 前请清除该环境变量。`scripts/verify-r11-portable.ps1` 请通过 `pwsh.exe -NoProfile -File` 运行。

## 代码与设计红线

1. **Zero-AI First**：实时热点拉取、同题聚合、8 档分类、三层站内阅读、免 Key 免费直译、`Ctrl+K` 检索与关键词过滤绝不能绑定付费或 BYOK 模型。AI 研判 / 趋势推演 / 群体访谈 / AI 精译永远是按需可选增强。
2. **双网络模式与真数据诚实**：`纯国内直连` 默认 100% 可用，再叠加显式切换的 `全球全源`；采集器单源隔离容错并暴露真实健康状态。禁止空壳开关、禁止生产路径写死 Mock 假新闻、禁止伪刷新按钮。
3. **MIT 协议防火墙**：只允许 MIT / Apache-2.0 / ISC / BSD 等宽松协议依赖；严禁拷入 GPL / AGPL 源码（如 `MiroFish`、`BettaFish`、`TrendRadar`、`Folo`、`RSSHub`），严禁引入登录墙侵入式爬虫。原貌网页模式的 `WebContentsView` 必须锁定 `persist:reader-web` 独立沙箱。
4. **亮色编辑大报**：v1 不做暗黑模式、不做黑底霓虹赛博风。保持 4 套矿石纸面、`220/56px` 侧栏、`44px` 融合顶栏与统一 `65/35` 中轴。
5. **光学与性能护栏**：`liquid-glass` 仅用于悬浮导航胶囊、主动作按钮、滑动解锁与精选浮窗；同视口活跃 `[data-glass-host] ≤ 8`；1440×900 与 1180×760 稳定后静止及非玻璃区移鼠 WebGL2 绘制必须为 0。外部图片统一经本地 `backend:proxy-image` 转发。
6. **样式隔离与模块边界**：Tailwind v4 新样式落入 `@layer gn-components`，禁止在 `globals.css` 顶层写未分层的全局 `*` / `button` 重置；不要把多视图堆进单个 `App.tsx`。
7. **本地隐私**：Electron 主进程单栈（TypeScript + `node:sqlite` WAL + `net.fetch`），零遥测、零云端账号；可选 AI 事实论断必须回指真实 `SourceItem` ID，模拟内容必须标记「模拟推演 · 非真实发言」。
8. **冻结与上限**：`src/mobile/` 持续冻结；应用版本保持 `0.1.0`，SQLite schema 保持 v13，备份保持 v4，不扩默认源池；`electron/main.ts ≤ 350` 行、`electron/backend-service.ts ≤ 250` 行、`src/app/App.tsx ≤ 450` 行等核心行数上限不可突破；React Doctor 活跃桌面端 0 错误。

## 提交 PR

- 一个 PR 只做一件事；先开 Issue 对齐方向更稳妥。
- 填好 PR 模板自检清单，跑过 `pnpm typecheck && pnpm test && pnpm build`。
- 新增或调整默认信源前，先跑 `pnpm probe:sources --json` 实网探针并更新锁表，不要凭印象写配置。
- 任何私密数据（API Key、`credentials.enc`、本地路径、个人备份）都不要提交到仓库或贴进 Issue。

## 反馈与安全

- 使用问题与点子：GitHub Discussions
- Bug / 功能请求：GitHub Issues（请使用模板）
- 安全问题：请走私密渠道 [Security Advisories](https://github.com/Lucy77m/GlassNews/security/advisories/new)，详见 [SECURITY.md](SECURITY.md)。
