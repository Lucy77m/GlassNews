# ADR R20-01 · 多标签精读、可调分栏、多引擎听读与双层级副驾驶

- 状态：已采纳（Stage R20）
- 日期：2026-12-17

## 背景

R19 的精读面是单文章、固定 65/35 分栏、无听读、无本地证据副驾驶。用户希望在不引入付费 API Key 依赖的前提下，获得更接近现代编辑大报的精读体验：同时对比多篇报道、按需调整分栏比例、在通勤/整理场景听读正文与晨报、并在阅读现场即可查证本地证据（可选升级为大模型追问）。

## 决策

1. **多标签精读舱（最多 6 标签）**
   - `src/lib/reader-tabs.ts` 维护纯函数标签状态（添加、激活、关闭、上限 6、去重按规范化 URL）；
   - `ReaderTabDeck` 包装 `ArticleReaderPane`，不修改阅读器内部状态机；标签条无 `[data-glass-host]`；
   - `Ctrl+W` 关闭当前标签，中键/`Ctrl+Click`/列表按钮新标签打开；切换标签自动同步单实例 `WebContentsView` URL。

2. **可调分栏（26%–45%，默认 35%）**
   - `SettingsV1.appearance.splitRailPercent?` 可选持久化；
   - 拖拽调宽手柄与折叠悬浮预览触发条都使用绝对定位叠层，**不增加网格列**；
   - `SplitWorkspace` 在未设置或值为 35 时严格输出 `minmax(0, 35%)`，保证 `1180×760` 下 `[data-workspace-rail]` 精确 `336px`、`ratio === 0.35`，折叠时宽度精确 `0px`；
   - 双击手柄复位 35%。

3. **多引擎语音听读（Broadsheet Audio）**
   - 统一调度器 `src/lib/broadsheet-audio.ts`：`system` 走 Web Speech API 按语言匹配声线；`local-tts` / `openai-tts` 由主进程合成音频流并返回给 `<audio>`；`edge-online` 默认关闭、显式开启、失败明确降级回退 `system` 并由 UI 提示；
   - 主进程 `tts-service.ts` 强制：本地 TTS 默认仅 loopback，`allowLanLocalTts` 显式开启才放行私网；永远拒绝 `169.254.169.254` / `0.0.0.0` 与非 `http(s)`；`redirect: 'error'`；15s / 15MB 上限；
   - 云端 Key 仅经 `safeStorage` 存 `credentials.enc` 的 `tts-api-key:cloud`（本地 TTS 可选 Bearer 为 `tts-api-key:local`），纳入 `isProtectedVaultKey()` 与脱敏清单；
   - 支持正文逐段高亮/点击跳段、头版五件事与今日晨报队列连播、倍速 0.8x–2.0x、暂停/续播/上一条/下一条、跨视图不中断。

4. **双层级本地情报副驾驶**
   - **默认层（Zero-AI，零 Key）**：`electron/backend/library-qa.ts` 直接聚合 `search_index` FTS5、`report_revisions` + 差异要点、`source_provenance` + `topic_rumor_state`、`article_highlights`，输出 `[S1]..[Sn]` 可跳转证据、时间线摘要与传闻/未知时间诚实提示；
   - **增强层（可选 BYOK / Ollama）**：`electron/backend/copilot-runner.ts` 仅使用用户已配置的服务商（`byok.slots.reportModel`），受 `copilotTokenBudget`（默认 6000）硬预算、`AbortSignal` 中止、引用 ID 白名单校验；含 `unverified`/`debunked` 议题自动带风险/辟谣标注；异常终态必须落库 `failed`/`aborted`；
   - 会话持久化于 `copilot_sessions` / `copilot_messages`（SQLite v19），启动自愈把残留 `running` 标记为 `aborted`。

5. **Spotlight 纯视觉关心词层**
   - `spotlight-match.ts` + `buildAnnotatedSegments` 第三层 `spotlightSpans`；只做视觉标注，不参与划词高亮字符偏移计算；过滤 <2 字噪词与单段 16 处上限。

## 后果

- 新增 4 张表与 2 个受保护凭据前缀；Backup 保持 v4 并增加可选 `data.r20`。
- 无新增重型依赖；不改变既有聚类、头版与差异逻辑。
- 所有 AI 能力仍为严格可选、按需触发并诚实提示外发与计费。
