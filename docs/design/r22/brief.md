# Stage R22 Brief · 全站回顶与键盘流 × 双轨源包扩容与报刊目录 × 合规外部真实热议（v0.1.1 开发态 · 严格零发布）

## 1. 阶段目标

在不破坏 R0–R21 全部既有能力与门禁的前提下，把 GlassNews 的日常高频刷资讯与精读体验推进到「顺手、不遮挡、信源深广、评论区合规可用」：

1. **全站统一防遮挡一键回顶 + 键盘速览流 + 释放右栏视野**：纯 CSS 零玻璃 `ScrollToTopButton`（滞回阈值、rAF 节流、reduced-motion 降级、6 秒「回到原位」撤销胶囊、纯 SVG 阅读进度环）绝不使用全局 `fixed`，内置 `RailColumn` 并覆盖 20+ 长滚动容器与弹窗；`WebContentsView` 原貌网页经隔离世界 `scrollToTop()` + 工具栏回顶按钮；移除 `LiveWireRail` 重复盲点条释放右栏视野；`useEditorialNavigationKeys` 提供 `Home`/`g g`/`G`/`J`/`K`/`M`/`C` 键盘速览流。
2. **双轨新闻源大扩容 + 内置精选报刊目录 + 报摊落地文件夹树**：`SourcePackDefinition.networkMode` 支持 `cn-direct` 与 `global` 双轨；新增 6 套默认关闭可选专业源包（3 `cn-direct` + 3 `global`）与零登录 JSON 适配器 `zhihu_daily`；60+ 条实测 HTTPS「精选报刊目录」可搜索/过滤/一键订阅并加入本地文件夹；报摊落地 R21 `feed_groups` 嵌套文件夹筛选、同步、批量已读与能力微标；全部先实网探针 100% 通过后锁表。
3. **合规三层外部真实网友评论系统**：L1 12 路公开免登录只读评论 Provider（国内 6 + 全球/标准 6，含标准 RSS `<wfw:commentRss>`）；L2 同事件跨平台热议聚合 + 按需 HN Algolia URL 反查；L3 登录墙/无评论诚实降级，绝不绕过登录墙或读取 `persist:reader-web` Cookie；100% 按需触发 + SQLite v21 TTL 缓存（20 分钟 / LRU ≤ 1,500）+ 单域 800ms 限流 + singleflight；XSS 纯文本净化零 `dangerouslySetInnerHTML`、SSRF 硬护栏；评论免 Key 直译与一键摘录至 R19 选题单；可选按需 AI 观点提炼（硬 Token 预算 + `[C1]..[Cn]` 白名单 + 明确标注非模拟推演）。
4. **持久层、MCP 与工程门禁**：SQLite v21（`external_item_id` / `comment_rss_url` / `external_comment_cache`）幂等兼容 v13–v20，Backup 保持 v4 不导出评论缓存；MCP 扩至 46 Tools / 8 Resources / 6 Prompts；四语 `r22.ts` 全覆盖；行数、光学（0 新增玻璃宿主、双尺寸五纸面 0 绘制）、React Doctor ≥ 85、5×4×2 视觉矩阵 40/40、`release/r22/` 隔离打包与双轮便携实窗。

## 2. 核心决策

- SQLite 增量迁移至 **v21**（`electron/backend/r22-schema.ts`，幂等兼容 v13–v20，`schema_meta.version = '21'`）。
- Backup 保持 **v4**，严禁导出 `external_comment_cache`；新增设置全部为带默认值可选字段（`byok.commentSynthesisTokenBudget` 默认 `4000`、新 `SourcePackId` 默认关闭、`shortcuts.keymap` 可选槽位）。
- 全部 R22 IPC 位于 `electron/ipc/r22-discussions-ipc.ts`，经 `electron/ipc/index.ts` 挂载；`electron/main.ts` 保持 347/350 行零增长。
- 全部评论协议客户端（12 路公开只读 + HN Algolia + 标准评论 RSS 解析）纯 TypeScript / 原生 `fetch` 自研，零新增重型依赖、零 GPL/AGPL 源码、零 WBI 签名破解。
- 新增 `[data-glass-host]` 严格为 0；核心文件行数上限不变；`src/components/liquid-glass/` 严禁修改；`src/mobile/` 零改动。
- 严格先探针后锁表：6 套新源包 + `zhihu_daily` + 精选报刊目录全部经实网 `pnpm probe:sources --json` 100% 通过后 `--write-lock`。

## 3. 不做的事

- 不修改冻结验证集 `aggregation-pairs.json` / `change-pairs.json` / `clustering-golden.json`，不降低任何既有阈值或性能预算。
- 不引入任何 GPL/AGPL 源码、不引入新的重型 npm 依赖、不调用真实付费模型（AI 提炼单测全程 Mock）。
- 不绕过微博/知乎/抖音/小红书/X/Reddit 等登录墙，不读取 `persist:reader-web` Cookie，不后台静默批量扫描评论。
- 不改变默认 27 源（纯国内）/ 56 源（全球）开箱集；新源包全部默认关闭。
- 不 `git push`、不打 tag、不创建 GitHub Release；打包产物只落在 `release/r22/`；不修改 `release/r16..r21/` 既有产物与 `docs/assets/social-preview.miora`。
