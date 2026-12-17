# R18 信息质量与溯源底座 × 风声与传闻观察室

## 目标

Stage R18 落实方案 A：先把 GlassNews 的「信息准度、转载去噪、一手溯源、来源发现」打穿成可核对的本地底座，再在同一套溯源与状态模型上落地 **「风声与传闻观察室」**（覆盖科技/AI、财经、社会、文娱吃瓜、体育与综合），同时开放 3 个零 Key 只读 MCP/CLI 工具（25 → 28 Tools），为 Stage R19（公众号·B站·小红书创作流工作台）锁定底层证据包契约。

## 目标用户与核心任务

- **日常资讯读者**：零注册、零 API Key，打开头版不被未证实传闻和五家通稿转载刷屏；想看爆料、吃瓜、小道消息与后续辟谣/实锤时，一键切入「风声与传闻」独立工作区。
- **信息核对者与创作者**：点击任意多源事件，默认折叠相似转载、直接看到中性溯源标签（一手出处线索 / 最早观测 / 二级转述），并可按需点击嗅探目标网站的公开 RSS/Atom/JSON Feed。
- **Agent / MCP 用户**：通过 `list_rumors`、`get_topic_provenance`、`get_source_quality` 三个零 Key 只读工具离线拉取结构化时间线、可引用数字/原句证据与信源信噪比。

## 关键范围（Wave W0–W7）

1. **W0**：修复 `polymarket` 4MB 响应体超限（恢复 103/103 探针通过），锁定 R16/R17 产物与冻结 600 对聚合集只读 SHA-256 基线。
2. **W1**：通用化升级同题聚合引擎（早报黑洞拦截、高信息量专名权重、词形/缩写归一、互斥事件过滤、跨语种增强），并采集冻结 ≥300 对真实公开变化验证集（含 `传闻→实锤/辟谣`）。
3. **W2**：SQLite v17 增量迁移（`source_provenance`、`topic_rumor_state`），确定性 4-gram Shingle / 64-bit SimHash 相似转载折叠与一手出处线索提取，接入头版覆盖去重。
4. **W3**：多语传闻识别与 6 档领域分类、5 态状态机（`unverified / confirmed / debunked / disputed / market_signal`）、双向原句证据回溯、头版隔离与 24h 实锤/辟谣进变化位、新增默认关闭的可选公开源包 `rumors-signals`（先探针通过后锁表）。
5. **W4**：按需点击触发的站内 RSS/Atom/JSON Feed 嗅探（SSRF 硬防护）、本地 30 天信源信噪比体检与未订阅高频一手域名推荐、隐藏话题/降权信源与阅读降噪设置。
6. **W5**：5 个新 IPC 通道（独立模块 `electron/ipc/r18-provenance-ipc.ts`，`main.ts` 零增长）、65/35 `RumorDeskWorkspace`、`FeedDiscoveryButton`、`SourceQualityPanel`、主实时流传闻角标与隐藏开关、多源相似转载折叠、四语 i18n 全量收口。
7. **W6**：MCP / CLI / Skill 扩展至 28 Tools / 4 Resources，按 Q8 优先级锁定 `get_topic_provenance` 证据包 JSON 契约，过 `verify:skill-sync`。
8. **W7**：全量回归（`verify:r18`）、性能压测（`benchmark:r18`）、实窗验收与 E2E、隔离打包 `release/r18/` 与验收账本收口（严守零发布）。

## 非目标（明确留给 R19 或持续冻结）

- **留给 R19**：桌面端选题单看板（Topic Dossier）UI、公众号/B站/小红书三平台导出器、BibTeX/CSL-JSON/Zotero/思源笔记集成、基于证据包的 AI 核查与起纲。
- **持续冻结**：`src/mobile/`、云同步与账号体系、登录墙侵入式爬虫、GPL/AGPL 源码、暗黑赛博风与纯黑、`git push` / `git tag` / Release 正式发布。
