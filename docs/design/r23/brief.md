# Stage R23 Brief · 体验收口 × 闭环打通 × 工程拆弹（v0.1.1 开发态 · 严格零发布）

## 1. 阶段目标

在 Stage R14–R22 连续完成能力建设后，R23 不再盲目堆砌新孤岛，而是收口「发现性、外部闭环、日常精读、信号升维、工程拆弹」，让 `v0.1.1` 从「功能极强」走向「打开即顺手、一切可闭环、随时可收敛」：

1. **发现性收口（W2）**：设置中心跨 8 分节实时搜索（四语同义词 + 仅看已修改项）、`SourcesSection` 13 面板归并 4 组可折叠手风琴；`Ctrl+K` 全库检索扩展至选题单/传闻/周报/99 条报刊目录/缓存评论/本地文档，并支持确定性检索语法与 `saved_searches` 保存/置顶/调用；动作清单补齐 R15–R23 全部高频入口；首次冷启动改为首页顶部可关闭无玻璃「场景快配条」（零阻塞弹窗，切网络模式必须显式确认）；`HelpGlossaryModal` 覆盖 R14–R23 概念与完整快捷键速查表（全局 `?` 唤起）。
2. **外部闭环（W3）**：`glassnews://` 只读路由与剪藏路由（严格 SSRF 白名单、`clip` 绝不静默写库或抓网、便携版禁写注册表）；零安装 Bookmarklet；`QuickCaptureModal` 主次重排为「干净精读 / 稍后读 / 选题单」，AI 退回次级；主进程 `.md/.html/.txt` 本地文档安全导入为受控 `ArticleBlock[]`；导出回跳链（公众号安全 HTML 严禁任何外链）。
3. **每日精读闭环（W4）**：最近阅读历史（本地裁剪 ≤ 2,000，绝不入备份）；播客/听读队列、断点续播与睡眠定时；单篇纯净 Markdown / 零 JS HTML / 离屏无 JS PDF 导出与字体/栏宽热切；批注 4 类语义分类与导出。
4. **信号升维与纠偏（W5）**：Zero-AI 确定性实体 7/30 天全景档案；可撤销人工合并/拆分纠偏并在重聚类与同步中保真；零作弊聚类攻坚（冻结验证集只读、门槛不放宽、如实披露）；12 路评论实网只读探针与前端排序筛选。
5. **跨模块打通（W6）**：AI 研判/推演默认优先去重一手来源、注入传闻风险指令、可选附带已缓存真实公开评论摘要（明确与模拟推演隔离）；研判/推演/复盘/GitHub 仓库接入选题单；GitHub 新 Release 聚合提示条与本地相关热点；R23 IPC 统一挂载。
6. **工程拆弹与准发版收敛（W7–W9）**：Renderer 首包 `React.lazy` 拆包至 ≤ 1.8 MB（保留完整 Noto Sans SC 离线字体）；React Doctor 0 错并达 ≥ 92/100；自动滚动本地备份（默认关闭、零密钥）与硬脱敏诊断包；四语 `r23.ts` 与 MCP 51 Tools / 9 Resources / 7 Prompts；24 项性能基准；`release/r23/` 隔离打包与全量文档同步。

## 2. 核心决策

- SQLite 增量迁移至 **v22**（`electron/backend/r23-schema.ts`，幂等兼容 v13–v21）；Backup 保持 **v4**，新增可选 `data.r23`（`savedSearches` / `topicCurationOverrides` / 受限 `localImportedDocs`），**绝不导出 `reading_history`**。
- 全部 R23 设置均为 `SettingsV1` 带默认值的可选字段；旧 `settings.json` 与 v1–v4 备份保持可读。
- 新增 IPC 全部位于 `electron/ipc/r23-experience-ipc.ts`，经 `electron/ipc/index.ts` 挂载；`electron/main.ts` 先拆弹至 ≤ 315 行并保持不增长。
- 核心文件先行拆弹：`main.ts` / `ArticleReaderPane.tsx` / `SwarmView.tsx` / `App.tsx` / `SourcesSection.tsx` / `backend-service.ts` 全部满足 R23 行数上限。
- 严禁修改 `src/components/liquid-glass/`；新增 `[data-glass-host]` 严格为 0；双尺寸五纸面四语 40/40 且静止/移鼠 0 绘制。
- 聚类冻结验证集哈希锁定只读，97% P / 90% R 门槛不放宽；不达标如实 `WARN_NOT_MET`。
- 零新增重型 npm 依赖、零 GPL/AGPL 源码、零真实付费 AI 调用（单测全 Mock）。

## 3. 不做的事

- 不修改 `plans/archive/`、`release/r16..r22/` 既有产物、`docs/assets/social-preview.miora`。
- 不改变 `src/mobile/`（`git diff -- src/mobile/` 必须为空）。
- 不绕过任何登录墙、不读取 `persist:reader-web` Cookie、不引入侵入式爬虫。
- 不在前端使用 `dangerouslySetInnerHTML`；公众号安全 HTML 不允许出现 `<a>` 或 `glassnews://`。
- 不引入新一级导航；不破坏 `4+1` 信息架构与编辑大报光学规范。
- 不 `git push`、不打 tag、不创建 GitHub Release；不在本机执行系统级 NSIS 安装。
- 未实测项（R17 真人 30 秒任务与竞品对照、可选 Embedding 真实外部提供方、Linux/macOS 实机与代码签名）保持 `NOT_RUN`，不得宣称已达成。
