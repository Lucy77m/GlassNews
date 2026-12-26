# R33 交接 · 契约冻结边界、共享层护栏与旧机纪律

> 上游简报见[简报](brief.md)，分波步骤见[计划](implementation-plan.md)，验收状态见[验收](acceptance.md)。基线：`main@8273106`。

## 1. 起点与不可变基线

- 起点提交：`8273106533d75d0769a6d114f9a0ed79034da113`（`main`）。W0 开工时工作区干净；受保护未跟踪文件 `docs/assets/social-preview.miora` 在当前机器上**不存在**（`sweep-workbench.ps1` 仅校验其不被 Git 跟踪，R33 全程不新建、不跟踪该文件）。
- 桌面版本 `0.1.2`（`package.json`），Android `0.1.1`；R33 各波**不改版本号**，不生成 `release/r33/`。

## 2. 持久层、IPC 与设置契约

- **SQLite v24**：不升 schema、不改迁移、不新增表；`electron/mcp/core-service.ts` 的 `SUPPORTED_SCHEMA_VERSION=24` 不动。
- **Backup v4**：v1–v4 可读与导出排除清单不变；`customSiteSelectors` 属于普通站点偏好可随设置走既有逻辑，但不得引入任何凭据/Token/Cookie/正文缓存字段。
- **MCP 51 Tools / 9 Resources / 7 Prompts**：不增删不改签名，`pnpm verify:skill-sync` 必须保持通过。
- **266 个既有 IPC 通道名零增删**：自定义选择器与两个模式开关全部经既有设置读写通道下发主进程/渲染层；W1 在 `electron/backend/article-reader.ts` 中通过 `readStoredSettings()` 读取当前设置。
- **`SettingsV1` 仅允许以下带默认值可选扩展**：
  | 字段 | 类型与默认值 | 清洗规则与作用域 |
  | --- | --- | --- |
  | `reading.customSiteSelectors` | `Record<string, string>`，默认 `{}` | 合法小写公网域名（拒 IP/localhost/伪协议/端口非法形态）、≤ 100 条；选择器 trim 后 ≤ 256 字符、非空、拒控制字符与非法选择器语法。三处同步：`src/settings/schema.ts`、`src/settings/sanitize-preferences.ts`、`src/settings/sanitize-settings.ts` |
  | `desktop.lowLoadMode` | `boolean`，默认 `false` | 轻负载模式，默认关；4 项真实效果见[计划](implementation-plan.md) W2 |
  | `reading.calmMode` | `boolean`，默认 `false` | 冷静阅读模式，默认关；只静默显示，不改排序/已读/筛选数据逻辑 |

## 3. 冻结资产与共享层防踩坑

- **0 diff / 0 改动清单**（W4 用 `git diff 8273106` 与 W0 SHA-256 快照双重核对）：
  - `src/mobile/`、`android/`（含全部 Gradle/清单/原生插件，禁跑 Gradle）
  - `src/components/liquid-glass/`
  - `src/styles/global/themes.css`（R31 已迁入 `global/`；任务书中的旧路径 `src/styles/themes.css` 已不存在，同样保持不存在）、`src/styles/palette.ts`（共享变量既有值一个不改）
  - `artifacts/r28/`、`tests/fixtures/sources-probe.json`
  - R17 / R24 / R25 / R26 冻结聚类语料（`tests/fixtures/r17-corpus/`、`r24-xlingual/`、`r25-xlingual/`、`r26-cluster-benchmark/` 及 `clustering-golden.json`，R17/R24 受 `scripts/check-frozen-clustering-hash.mjs` 守护）
- **移动端共享文件保护**：
  - `src/core/article-extractor-pure.ts` 被移动端共享：**站点配方、Pre-Readability HTML 预处理与多候选打分一律放 `electron/backend/`**，不改 `src/core/` 正文抽取，不增加 `dist-mobile` 体积，不改变移动端抽取行为。
  - `src/i18n/index.ts` 被移动端共享且要求同步导出：**不得改动其同步 `translate()` 与 `MESSAGE_BUNDLES` 导出契约**；渲染首屏分包瘦身如需拆 i18n 懒加载词典，必须保持同步入口行为等价并通过移动首屏预算核对。
- **样式与组件隔离**：桌面新样式只写 `src/styles/desktop/*.css`（单文件 ≤ 380 行）并全部包在 `@layer gn-components`，仅由桌面入口引入；`node scripts/check-design-tokens.mjs` 全 0（0 未定义变量、0 未定义 `gn-` 类、0 `window.confirm/alert/prompt`、0 `text-white/bg-black/bg-white`、图标仅 `14/16/20`、0 写死字号）。
- **核心行数**：`electron/main.ts` 当前为 **313 行**，除脚本 ≤ 350 外，存在**既有测试 ≤ 315 行断言**（`tests/r23-deeplink-and-local-doc.test.ts:614`，余量仅 2 行，W2 必须守住 ≤315）；`backend-service.ts ≤ 250`、`App.tsx ≤ 450`、`ArticleReaderPane.tsx ≤ 500`、`SourcesSection.tsx ≤ 420`、`SwarmView.tsx ≤ 380`、`DossierWorkspace.tsx ≤ 380`。新建 `electron/backend/article-recipes.ts ≤ 350` 行、`electron/backend/article-quality.ts ≤ 250` 行。
- **冷启动文档**：`AGENTS.md ≤ 10 KB`（保守按 ≤ 10,000 B 控制）、`plans/SPEC.md ≤ 18 KB`（保守按 ≤ 18,000 B 控制），`plans/` 顶层仅 `SPEC.md` 与 `CURRENT.md` 两份。

## 4. 抽取与阅读器安全边界

- 顺序红线：先过 `isLoginWallHost` → `isRedirectedToLoginOrVerify` → `isWafChallengeHtml`，**之后**才进入站点配方 / 预处理 / 多候选择优。登录墙与 WAF 页面绝不因配方或自定义选择器放行。
- 配方与自定义选择器只用 `linkedom` / Readability 做 DOM 解析与匹配；`<img>` 懒加载属性归一 `src` 前必须通过公网安全 URL 校验（协议 http/https、非公网保留地址拒绝）。
- 静态嵌入式状态键（`__INITIAL_STATE__` / `__NUXT__` / `window.__data`）只提取纯静态 JSON 字面量用 `JSON.parse` 解析；**严禁 `eval` / `new Function`**；脚本内非 JSON 或含可执行表达式时直接放弃该候选。
- `article_cache` 表 `content_source` 列先核对 DDL 与 CHECK/索引约束，确认兼容后再决定是否扩展 `ArticleContentSource`（如 `'site_recipe'` / `'custom_selector'`），不得升 SQLite 版本；自定义选择器未匹配或为空时自动回退内置配方 / Readability 并保留非阻塞提示，不崩不空壳。
- 所有正文只输出受控 `ArticleBlock[]`，渲染层禁 `dangerouslySetInnerHTML` 注入未清洗 HTML；`SiteSelectorModal` 接入 R31 统一弹层栈与 `useDialogFocus`，Esc 逐层关闭并归还焦点，**0 `window.prompt`**、**0 新增 `[data-glass-host]`**。

## 5. 信源、协议与合规

- 默认「纯国内直连」27 源 /「全球全源」56 源、11 套默认全关源包、99 条报刊目录、12 路评论源不擅改；W4 的可选 Readability 抽样只读执行 `node scripts/probe-sources.mjs --sample-readability --report artifacts/r33/w4/probe-readability.json`，**严禁 `--write-lock`**，严禁用抽样结果改 `sources-probe.json`。
- 站点配方为 **MIT 净室实现**（只写公开 CSS 选择器与 JSON 路径，不拷贝任何 GPL/AGPL 项目源码），不新增第三方非宽松协议包，不绕过任何登录墙、付费墙或反爬验证。

## 6. 旧电脑执行纪律与诚实记账

- 本机为较老 Windows 家用机：单测一律 `pnpm exec vitest run --maxWorkers=2`（CPU 吃紧降 `--maxWorkers=1` 或分片）；性能用例单独 `pnpm test:perf`。
- 桌面实窗 E2E、`verify-r21-visual-matrix.mjs`、`verify:r7` / `verify:r9` / `verify:r10` **严格串行单窗队列**，绝不并发开窗；运行期间不开其它 Electron 实窗测量干扰冷启动计时。
- **Bash cwd 盘符必须大写**：Bash 工具默认 `process.cwd()` 为小写 `d:\GlassNews`，会导致 `isTrustedSender` 中 `expected`（小写 `file:///d:/...`）与 `frame.url`（大写 `file:///D:/...`）严格比较失败、`stability:state` 返回 null 白屏（W0 实测确认）。运行任何 Electron 实窗 / Playwright / 冷启动脚本前，须在 PowerShell 中 `Set-Location D:\GlassNews` 后执行，或在脚本/包装器中 `process.chdir` 为大写 `D:\GlassNews`（W0 冷启动脚本已内置此规范化，不改动 IPC 产品代码）。关闭测试窗口若因页面未挂载完成导致 `flushWindow` 8s 超时，会触发 `dialog.showErrorBox` 模态框卡死——务必等页面就绪后再走关闭流程，并给 `app.close()` 设置超时与进程树兜底清理。
- **先红后绿**：W1/W2 核心修复与新行为先写失败用例再改实现；首红原始日志原样保存在 `artifacts/r33/w1/`、`artifacts/r33/w2/`（`artifacts/` 已 gitignore，不入库）；不得删断言、放宽阈值。
- `NOT_RUN` / `WARN_NOT_MET` 永不写成 `PASS`：React Doctor 官方分、日语母语校对、未执行平台/签名项等按既定口径如实记 `NOT_RUN`。
