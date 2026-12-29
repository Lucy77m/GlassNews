# R41 验收记录

W0 基线 main@7d69253。双构建成功，R39 隔离资料窗四页截图与统计保存在 artifacts/r41/w0。W1–W7 见下文，全部完成。
W1 类型检查、6 文件 35 测试通过。正文配方新增 27 站。订阅地址保留原参数，文章独立去追踪。懂球帝实测 12 条，description 和 b_description 可同时为空，保留署名。澎湃单次 1142 ms，不能据此认定长期稳定。质量 IPC 保留 backend:get-source-quality 和原 days 校验。

## W2 桌面信源

共享层由 src/core/sources-bridge.ts 导出，用户确认改用桌面覆盖表与显式解析。移动仍读原表。Node 24.22.3 默认 strip-only 不支持冻结核心的构造参数属性，探针命令显式使用 transform-types。
改前两轮均 56/56 默认通过，240/244 总通过。改后两轮默认均 59/59（国内 30，全球增量 29），237/237 至少一次通过，236 稳定，非默认 hnrss 一轮失败。Google Trends 10/10 唯一且有摘要，重复率从 R40 锁表 0.9 到 0。80 个独立 URL 配方与 Readability 同页比较，44 个文本更长，≥200 字符均 57/80，成功率提升 WARN_NOT_MET，长度不等同质量。
- 默认关 tieba、tmz、pitchfork、billboard、wsj-markets、economic-times-markets，保留手动。
- 默认开 chinanews、geekpark、v2ex、ruanyifeng、arstechnica、simonwillison、mit-tr-ai、the-decoder、dw-world。
- 11 包保留，目录 99→95，镜像 37→34。cn-leiphone 两轮 403、gl-pcgamer 两轮网络失败、cn-dgtle 35.5 天，三者从包和目录移除，cn-ftchinese-news 43.2 天移出目录。无自动退订。
- HTTPS 终点更新 abc-international、cn-cyzone、gl-githubblog、gl-bloomberg-markets、gl-bloomberg-tech、gl-archdaily、pod-99pi。正式漂移 0。
- 类型检查与 81 项测试通过。证据 artifacts/r41/pre.json、pre2.json、formal.json。

旧测试行号（旧起行,行数→新起行,行数）。改用桌面注册表，精确核对新默认分类、镜像与锁表数量，停用样例由退役雷锋网换成仍在包中的 Appinn。

- tests/cn-adapters.test.ts 14→14、444→444、514,3→514,3、537→537
- tests/r22-sources-and-directory.test.ts 13→13、18→18、29→29、57→57、238→238
- tests/r26-w3-source-health.test.ts 4,4→4,4、75→75、80→80、84→84、89→89、94→94、97→97、127→127、163,2→163,2、188→188
- tests/r26-w4-runtime-source-health.test.ts 47→47、50→50、77→77、82→82、96→96、99→99、227→227、237→237
- tests/r56-sources-and-ranking.test.ts 14→14、22→22、41→41,4

## W3 质量与排序

W3 由 Codex 起稿，额度停止后由 Claude 接手收尾。`front-page.ts` 883 行拆为 348 行加 `front-page-scoring.ts`。评级公式与样本不足 3 条免扣按交接执行，报告追加 A/B/C 汇总。
专题首篇与代表标题共用同一排序，专题来源列表首位即代表来源。中外同题仍先取中文来源，只有中文一侧全是热搜词条时才用外文标题。转载判定完成后再校正一次多源标题。
无正文热搜单源在头版乘 0.78，开启优先深度报道后乘 0.52，不删除，并在「为什么在这里」说明。
类型检查通过，定向 63 文件 349 项通过、2 项按原条件跳过。旧测试改动，只补新增的热搜降权解释，原断言保留。

- tests/r35/interests.test.ts 131、133
- tests/r35/topic-visibility.test.ts 142

## W4 入口收拢

- 关注与收藏侧栏 6 项收为 4 组。`WatchTab` 六个值与全部深链入口保留，组内在列表栏顶切换。原来藏在列表头的「我的主线」改为「个人追踪轨」分段，只在关注组出现，空状态补了说明。
- 头版标题栏新增「每日快报」，有未读提醒时带点。风声观察室、实体档案、上次以来归入「深度工具」菜单，原 `data-testid` 保留，进入后有统一返回条。
- 筛选面板新增「优先深度报道」，去掉跳信源设置的入口。被挡话题仍可点开查看，没有话题被挡时只显示文字。
- 顶栏「场景快配」移到设置的信源页常驻。频道目录里的「管理」去掉，管理信源保留侧栏底和报摊页头，各空状态与故障页的求助按钮不动。
- 报摊只给异常源标问题，最多两条，条件为连续失败 3 次、停更超 30 天、强付费墙、5 条以上样本且转载率达 60%。
- Ctrl+K 补上次以来、个人追踪轨、信源质量体检，其余三项原已可达。
- G1 实窗 1440×900 与 1180×760 通过，无横向溢出，玻璃宿主不超过 5。截图存本机 artifacts/r41/g1。

旧测试改动，原断言目标保留。

- tests/channels-newsstand.test.ts，样例标题只有 3 字，会被 W1 的 4 字门槛过滤，改为更长标题
- tests/r23-settings-and-search.test.ts，目录计数改对桌面目录，承接 W2
- tests/r30/editorial-context-menu.test.ts，去掉已移除的入参
- e2e/r38-chrome-budget.spec.ts、r39-workspaces.spec.ts、r39-papers.spec.ts、r19-creator-dossier.spec.ts、r21-ecosystem-and-polish.spec.ts、r16-progress.spec.ts、helpers/r30-curation-reading.ts，选择器改到四组与分段，R38 侧栏项数由 6 改 4
- e2e/r16-progress.spec.ts 在 R39 改掉「7 / 30 天趋势」标签后已失效，本轮只改入口选择器，未修，记 WARN_NOT_MET

## W5 设置页

- 8 栏并成 5 栏：外观与阅读、信源与质量、AI 与模型、效率与连接、数据与维护。旧栏名 `reading`、`shortcuts`、`agent` 经 `settings-navigation-map.ts` 落到新栏的对应位置，命令面板与听读引擎入口照旧可用。
- 低频内容收进 9 个默认折叠组，首次展开才挂载。搜索或旧入口定位到组内时先展开再滚动。
- 信源栏首屏直出网络与场景预设、质量总览、体检、核心平台与默认 RSS。总览给出 A/B/C 数量、正文可读率、付费墙率和逐源评分，默认列评级最低的 6 个。没有阅读样本时显示「—」，不写 0%。
- 「停用停更与连续失败的源」改为先确认，确认框列出源名和原因。范围是停更超 30 天或连续失败 3 次的 RSS，不动核心平台。
- 右侧预览只在外观与阅读栏出现，其他栏表单居中，最宽 840px。`SettingsInspector.tsx` 674 行减到 157 行，`SourcesSection.tsx` 303 行，两项上限已写进行数检查。
- 除外观栏外，各栏按需加载。
- 「恢复本页默认」的范围随栏位重划。外观与阅读栏保留兴趣倾向、隐藏话题、分类移出和正文规则；效率与连接栏保留自动化规则、推送渠道、快报计划与笔记库，原来的清空规则改为组内单独按钮并二次确认；数据与维护栏没有可整栏恢复的设置，不再显示按钮。
- G2 实窗五栏的折叠态与展开态在 1440×900 和 1180×760 通过，无横向溢出，玻璃宿主不超过 5。截图存本机 artifacts/r41/g2。

旧测试改动。

- tests/r29/settings-focus、r29/ja-desktop-layout、r31/settings-page、r23-settings-and-search，栏数由 8 改 5。逐项核对真实锚点的用例改为先展开全部折叠组再查，覆盖面不减；锚点前缀断言改为允许旧前缀，归属由新用例核对
- tests/r29/settings-focus，折叠跳转用例的目标由体检改为关键词规则，因为体检已移到首屏
- tests/r29/settings-inspector-context，摘要卡按方案删除，对应三条用例改为只有外观栏有预览、数据栏无整栏恢复；五个导航键的断言改查快捷键页
- tests/r31/settings-shortcuts-and-reset、tests/settings，按新的恢复范围与栏位改写，新增保留个人规则的断言
- tests/r30/personal-curation-settings、r30/settings-shortcut-targets、r30/ui-composition、r37/capture-confirm，改组件位置与分组名
- tests/r30/source-health-checkup、r26-w1-regressions，停用问题源加了确认，新增取消后不变的断言
- tests/r22-mcp-and-skill，目录计数改对桌面目录，承接 W2
- e2e/r20、r21、r29、r31、r33、r35、r37、r38、r39-papers、r39-workspaces 与 helpers/r29-ja-geometry，改栏名、栏数，并先展开所在折叠组。r29 的场景快配重开改为在设置信源栏核对常驻预设，承接 W4
- e2e/helpers/r29-electron-fixture，固定 100% 缩放，与 R30 夹具一致；本机为 150% 时原夹具的尺寸断言无法成立
- e2e/r38-chrome-budget 选题单入口补上 W4 遗漏的一处；e2e/r39-workspaces 右缘对齐改为在无预览的栏之间比较，外观栏仍逐项核对自身对齐

W5 改动涉及的 10 个实窗用例文件共 33 条，首轮 24 过 9 败，9 条均为用例侧原因，修后单独重跑全过，产品代码未因此改动。tests/r31/layer-stack 命令面板一条在并行时失败过一次，单独重跑两次通过，留待 W7 全量核对。

## W6 包体、代码与仓库

- 样例数据移出生产包。工作台初始状态改为空，译文样例只在开发构建的浏览器预览里加载，生产构建整段剔除。`format.ts` 两个写死样例话题名的无用函数一并删除。
- 站点选取、规则编辑、推送渠道、连通性检查、网页监测五个弹窗改为首次打开时加载。Vite 未分块告警由 10 条降到 0。
- 入口脚本 659.55 kB 降到 567.01 kB，主进程 4,041.99 kB 变为 4,048.11 kB，入口样式 448.50 kB 变为 448.21 kB。
- 十个一行 schema 壳删除，引用改指 `migrations/`。与共享核心相关的兼容桥保留。
- 25 个零引用脚本移入 `scripts/archive/` 并建索引，移除 11 条对应命令。benchmark-r16、r17 由 CI 经 pnpm 命令调用，verify-r6-desktop、verify-linux-resources、report-r11-resources、soak-r25、r25-drill-runtime、R17 与 R25 语料脚本仍有引用，均留原处。归档脚本只做语法检查，未实际运行，记 NOT_RUN。
- 删除本轮后无人使用的 73 个文案键（四语同步）和无引用的 EditorialCurationTrigger。
- 类型、设计变量、行数、四语、巡检、链接、双构建通过。实窗 r41 两条（1440）与 r35 规则试跑一条通过，站点选取、推送渠道、连通性、网页监测弹窗未单独实窗验证。单测全量首轮 2296 过 3 败，修后三个文件重跑全过，未再跑全量，留 W7。

旧测试改动。

- tests/translation.test.ts，样例译文改为显式注册，新增未注册时按未翻译计数的断言
- tests/r8-fts-search.test.ts 目录计数改对桌面目录，tests/ui-declutter-helpers.test.ts 的 Pitchfork 改为手动开启，均承接 W2
- tests/r19 至 r23 迁移测试改导入路径，tests/r23-performance.test.ts 改提示里的脚本路径

## W7 收口

起点 `7d69253`，只做本地提交，未推送、未打标签、未发布。W0–W2 由 Codex 完成，W3 起由 Claude 接手。

| 检查 | 结果 |
| --- | --- |
| 双工程类型检查 | 通过 |
| 单测 `unit` 分六片并行 | 2299 通过，21 按原条件跳过，0 失败 |
| 性能组 `perf-serial` 单独串行 | 9 通过，1 跳过 |
| 桌面构建 | 通过，未分块告警 0 |
| 移动构建 | 通过，首屏主入口 524,271 B，上限 819,200 B，W0 为 522.83 kB；HTML 声明的全部静态脚本 1,441,336 B，仅观察 |
| 四语、MCP Skill 51/9/7、设计变量、核心行数 | 通过 |
| 巡检、红线守恒、仓内链接 | 通过 |
| 冻结目录对 `7d69253` | 0 差异 |
| 收口实窗，指定 8 份加 r33，串行 | 20 通过，0 失败 |
| 补跑 r39-papers、r19、r30、r37-batch，串行 | 首轮 16 通过 4 失败，修正后 4 条单独重跑通过 |

四条失败都在 r30 的日文与缩放夹具，仍按 W4 前的旧标签找「企画リスト」「保存した記事」。只改 e2e/helpers/r30-ja-deepviews.ts 与 r30-dpi-optics.ts 的入口，产品代码未动。e2e/r41-entry-and-quality.spec.ts 新增按需加载弹窗用例，连同 r33 的站点选取，五个弹窗都已实窗打开。

体积与数量前后对比。

| 项目 | W0 | W7 |
| --- | --- | --- |
| 渲染端入口脚本 | 659.55 kB | 567.01 kB |
| 渲染端总量 | 18,005,276 B | 17,997,483 B |
| 主进程总量 | 4,053,793 B | 4,059,912 B |
| 命令行 | 2,447,778 B | 2,453,354 B |
| 设置页源码 | 85 份 14,291 行 | 86 份 13,980 行 |
| `scripts/` 归档外文件 | 108 | 83 |
| `electron/backend` 文件 | 226 | 221 |
| 全仓受管文件 | 2,597 | 2,617 |
| 设置栏目 | 8 | 5 |
| 关注与收藏入口 | 6 | 4 |

渲染端总量几乎没变，省下的是启动时加载的部分。全仓文件数增加来自新拆出的模块、测试和文档。

信源实网，改前与改后各两轮，同一天测得。

| 项目 | 改前 | 改后 |
| --- | --- | --- |
| 默认源通过 | 56/56 | 59/59 |
| 全部源通过 | 240/244 | 237/237，其中 1 个一轮失败 |
| 停更 | 3 | 0 |
| 域名漂移 | 9 | 0 |
| 默认源有摘要的条目占比，按源平均 | 69.9% | 71.1% |

正文配方与 Readability 同页比较，成功率均为 57/80，未提升，记 WARN_NOT_MET。

G3 前后对照见本机 `artifacts/r41/g3/G3.png`，头版、关注与收藏、报摊、设置四页已自看，无错位与横向溢出。

未实测，记 NOT_RUN。全套 R7、R9、R10、R21 历史实窗矩阵，macOS 与 Linux 实窗，React Doctor 官方分，日韩母语校对，归档脚本的实际运行。150% 缩放未做整站检查，只有 R30、R38 既有用例涉及。
已知未修。e2e/r16-progress.spec.ts 等待 R39 已移除的「7 / 30 天趋势」，记 WARN_NOT_MET。
