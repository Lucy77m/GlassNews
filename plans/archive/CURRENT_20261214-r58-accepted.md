# 当前阶段 · Stage R5.8 性能与中栏可见即译

> 更新日期：2026-12-14

WP-1 至 WP-6 已收口。类型检查、25 个文件共 187 条单测（新增 7 条）、生产构建和隔离 Electron 实窗 55 项检查均通过。构建仍提示玻璃控件运行时同时被静态和动态导入。

- 实时热点列表栏与导航边栏共开合 12 次，宽度首帧到位，双帧最大 12.1 ms。
- 实网列表共 666 条热点，首页挂载 17 行，滚动到中段挂载 23 行。2,000 项测试覆盖窗口、overscan、选中项滚入和零高度兜底。
- 顶栏两组玻璃均为 tinted 且 WebGL2 就绪。静止与非玻璃区移动鼠标各记录 0 次 WebGL2 绘制。四个主视图在 1440×900 和 1180×760 下玻璃峰值为 4、横向溢出为 0、Console 与 Page errors 均为 0。
- 全球模式 Variety 的一条未选中标题从英文变为中文，用时 203 ms。中文标题最多两行，悬停属性保留原题，切原文模式同步恢复英文。Pitchfork 正文免费直译也通过。实窗验证覆盖此次会话，持续滚动帧率和译文准确率未做专项评估。
- 工作台巡检退出码 0，GlassNews 无告警，plans/ 顶层只有 SPEC 与 CURRENT。全局巡检另报外部独立仓库 plans 顶层 4 份文件，超过上限 2。

[实窗数据与截图索引](../artifacts/r5-desktop-verify.json) · [长列表](../artifacts/screenshots/r5-performance-rail.png) · [频道译文](../artifacts/screenshots/r5-visible-title-translation.png)

[R5.8 实施归档](archive/CURRENT_20261214-r58.md) · [R5.7 实施归档](archive/CURRENT_20261214-r57.md)

Swarm 后端及 src/mobile/ 继续冻结。

## Stage R5.6 · 探针锁定表

[三轮实测](../artifacts/r5-sources-v2-probe.md)按 8 秒内至少两轮有效且无 401/403 入选。全部为去重汇总，AI 圈保留跨板块命中。下表为新安装默认值，已保存的用户开关优先。

板块 | 国内直连 | 全球模式追加
---|---|---
综合热榜 | 知乎、微博、百度、今日头条、抖音 | Google Trends US、BBC Top、Google News US
科技与数码 | IT之家、少数派、掘金、36氪 | HN、GitHub、Product Hunt、BBC Technology、The Verge
财经快讯 | 财联社、华尔街见闻、金十 | CNBC、MarketWatch、WSJ Markets、Nikkei Asia
社会与民生 | 澎湃、腾讯、网易、凤凰 | BBC World、NPR、Guardian World、Al Jazeera
文娱与社区 | B站、游研社、机核、贴吧 | Pitchfork、Billboard、TMZ、Variety、Eurogamer
体育 | 虎扑、懂球帝、中新网体育 | BBC Sport、CBS Sports、Yahoo Sports
AI 圈 | 量子位、AIbase、爱范儿、InfoQ | Anthropic、OpenAI、DeepMind、Google AI、Hugging Face

Sky Sports 和 France 24 在 Electron 实窗返回 403，剔除。补测 CBS Sports 3/3，每轮 36 条，BBC Football 和 The Independent Sport 进入扩展池。其余合格媒体可选。Reddit 多主题未通过，仅提供自助模板。RSS 目录 v3 双区增量合并，上限各 80，并发 6，RSS 超时 10 秒。SQLite v7 原位重算分类、媒体名、子标签与顺位及时效热度，保留收藏、关注、快照、日志和正文缓存。
