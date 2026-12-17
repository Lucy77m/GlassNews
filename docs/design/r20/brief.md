# Stage R20 Brief · 精读体验与第三数据源（v0.1.1 开发态 · 严格零发布）

## 1. 阶段目标

在不破坏 R0–R19 全部既有能力与门禁的前提下，把 GlassNews 从「零 Key 可读全网热点」推进到「零 Key 可深度精读、可听读、可查证、可监测任意公开网页」的桌面工作台：

1. **默认全零 Key 开箱免费可用（Zero-Key Default）**，同时开放可插拔的「自定义 API Key / 本地部署服务」增强通路（Pluggable BYOK & Local Service Extension）。
2. **精读体验**：最多 6 标签精读舱、可拖拽/双击复位/折叠悬浮预览的 65/35 分栏、多引擎大报语音听读（本机系统语音 / 本地 OpenAI 兼容 TTS / 云端 OpenAI 兼容 TTS / 显式开启的 Edge 在线语音）、Spotlight 关心词轻标、信源覆盖盲点条、24h 排名微折线。
3. **双层本地情报副驾驶**：默认 Zero-AI 本地证据合成（SQLite FTS5 + 报道版本 + 溯源/传闻 + 划词摘录），可选 BYOK/Ollama 证据绑定追问（硬 Token 预算、引用白名单、可中止）。
4. **第三数据源**：声明式无脚本网页监测器（可视化点选推导 CSS Selector，零 JS 执行面、SSRF 护栏）与主题搜索源（零 Key Bing/Google News RSS + 可选 BYOK Tavily/Brave/自定义搜索 API 配额硬上限）。
5. **合规与安全不退化**：MIT 防火墙、零 GPL/AGPL 源码、`persist:reader-web` 沙箱不放宽、凭据仅 `safeStorage`、出口硬脱敏、零发布。

## 2. 核心决策

- SQLite 增量迁移至 **v19**（`r20-schema.ts`，兼容 v13–v18，启动自愈残留 `running` 副驾驶消息 → `aborted`）。
- Backup 保持 **v4**，在 `data` 增加可选 `r20` 块（网页监测、搜索源、副驾驶会话/消息），导出剥离全部 TTS/Search Key 状态标志并清洗 URL/文本，导入把残留 `running` 归一化为 `aborted`。
- 新增受保护凭据前缀：`tts-api-key:` 与 `search-api-key:`，全部加入 `isProtectedVaultKey()`，不进入 `listCredentialSummaries()`，不被 `clearAllCredentials()` 误删。
- 全部 R20 IPC 位于 `electron/ipc/r20-experience-ipc.ts`，经 `electron/ipc/index.ts` 挂载；`electron/main.ts` 保持 347/350 行零增长。
- 新增 `[data-glass-host]` 必须为 0；核心文件行数上限不变。

## 3. 不做的事

- 不修改 `tests/fixtures/r17-corpus/aggregation-pairs.json` 与 `tests/fixtures/r18-change-corpus/change-pairs.json`，不调整 R17/R18 聚类权重与质量阈值。
- 不引入任何 GPL/AGPL 源码、不引入新的重型依赖、不执行目标网页 JS、不读取 `persist:reader-web` Cookie。
- 不改变默认 27 源（纯国内）/ 56 源（全球）与 4 套可选源包锁表结果。
- 不 `git push`、不打 tag、不创建 GitHub Release；打包产物只落在 `release/r20/`。
