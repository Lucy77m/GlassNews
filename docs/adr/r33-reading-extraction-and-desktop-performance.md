# ADR：正文抽取提质、旧机桌面性能优化与分发收口边界

**状态：** R33 W0 已确认方向（2026-12-26）；基线 `main@8273106`（R32 `v0.1.2` 桌面发布后）。本 ADR 确认方案与边界，不表示功能已交付；实施进度与实测见[验收账本](../design/r33/acceptance.md)。

## 决策

- **站点配方与 HTML 预处理放在 `electron/backend/`，不改 `src/core/`。** `src/core/article-extractor-pure.ts` 被移动端共享；把站点规则、懒加载归一与多候选打分放进主进程专属模块（`article-recipes.ts` ≤ 350 行、`article-quality.ts` ≤ 250 行），移动端代码与 `dist-mobile` 体积零影响。
- **多候选确定性打分取代单一 Readability 直出。** 同时评估 `custom_selector`（若配置）、`site_recipe`、预处理 `readability` 与 `json_ld / state_json` 候选，以正文净字数、有效段落数、链接密度惩罚、Cookie/验证模板词惩罚与标题相关度打分择优。未匹配或异常一律回退，不让自定义选择器把正文卡死。
- **严守登录墙与 WAF 前置拦截，静态状态只解析不执行。** 所有候选评估发生在 `isLoginWallHost`、`isRedirectedToLoginOrVerify`、`isWafChallengeHtml` 之后；嵌入式状态键只抽取纯静态 JSON 字面量做 `JSON.parse`，严禁 `eval` / `new Function`。
- **新增偏好只走 `SettingsV1` 可选字段与既有设置通道。** `reading.customSiteSelectors`、`desktop.lowLoadMode`、`reading.calmMode` 均带默认值，经 `readStoredSettings()` 与既有设置 IPC 在主进程/渲染层共享，因此 **SQLite 保持 v24、IPC 保持 266 名零增删、MCP 保持 51/9/7、Backup 保持 v4**。
- **性能优化分「默认消除浪费」与「可选轻负载模式」两层，零空壳开关。** 默认优化（并行启动查询、消除重复 `listFeeds`、延后启动告警检查、`WatchlistView` 懒加载、WebView 90s 闲置回收、同步 `setImmediate` 让出）不改变用户功能行为；只有用户显式开启 `lowLoadMode` 才收紧并发（6→3）、缩短回收（90s→15s）、强制动效 `'off'`（不改 `appearance.motion` 原值，关闭即恢复）与暂停非手动自动预加载（手动操作仍可用）。
- **冷静阅读模式只做显示层静默。** 隐藏侧栏角标、分类计数、专题总数、序号/上升/连榜/未读更新数与阅读器热度分，但不动数据请求、未读筛选、已读降权与 R30/R31 滚动续读；`liquid-glass` 源码与共享样式变量不动。
- **分发清单由脚本确定性生成与校验，但严格零发布。** 以 R32 公开核验的 `v0.1.2` SHA-256 为唯一数据源刷新 Scoop / Winget / Homebrew 模板清单并提供 `--check` 防漂移；不向任何上游仓库提 PR，不启用 SignPath workflow，不创建 tag/Release/安装器。`v0.1.3` 发版另等用户指令。
- **同机前后交替测量冷启动。** R31 已证明同一机器不同时段波动可达数个百分点，因此 W4 不直接拿 W0 单次基线判 5% 级变化，而是复用 W0 留档脚本在同机交替测量 `8273106` 基线构建与 W4 构建（各 ≥ 8 次弃首次）。

## 不采用

- 为选择器或模式新建 SQLite 表 / 升 v25 或新增专用 IPC：违反 R33 持久层与 IPC 冻结红线，且现有设置通道已足够。
- 直接修改 `src/core/article-extractor-pure.ts` 或 `src/i18n/index.ts` 拆同步导出：前者会改变冻结移动端抽取行为与体积，后者破坏移动端与渲染层同步 `translate()` 契约。
- 用 `eval` 执行页面内联脚本获取 `__INITIAL_STATE__` / `__NUXT__`：引入任意代码执行面，违背安全抽取红线；只接受纯 JSON 字面量。
- 把轻负载或冷静模式做成只改文案/图标的状态开关：违反「禁空壳开关」红线，四项/四处效果必须有单测与实窗断言。
- 在 R33 顺手做 Android 构建、APK 签名、上游包管理器 PR 或 `v0.1.3` 发布：超出本轮纯桌面且严格零发布授权。

相关：[简报](../design/r33/brief.md)、[交接](../design/r33/spec-handoff.md)、[计划](../design/r33/implementation-plan.md)、[验收](../design/r33/acceptance.md)、[R32 验收](../design/r32/acceptance.md)。
