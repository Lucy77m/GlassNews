# 当前阶段 · Stage R10 已收口

2026-12-15 · Swarm 趋势推演后端与编辑部工作台。基线 `5184f99`。R9 记录归档至 [CURRENT_20261215-r9-final.md](archive/CURRENT_20261215-r9-final.md)。

## 本地提交

| Wave | 提交 | 交付 |
| --- | --- | --- |
| 0–2 | `867d462` | `src/contracts/swarm.ts`、SQLite v12（`swarm_runs` / `swarm_interviews` / 启动自愈 / `has_swarm`）、备份 v3、provider 用量与 `AbortSignal`、分组推演引擎与访谈、`electron/ipc/swarm-ipc.ts` 与三端桥接 |
| 3–5 | `6046c6d` | `swarm-engine` 扩展（极化度 / 双语温差 / 快照回测 / 槽位解析 / 摘要）、`useSwarmRunner`、导航解冻、`SwarmView` 拆分（Header / Empty / KPI / Rail / TimelineBar）、`DualForkChart` 升级、`InterviewDrawer` 接真实模型、Markdown 导出、`verify:r10` |
| 6 | 本提交 | 文档解冻同步、`plans/CURRENT.md` 刷新与本阶段收口 |

## 实测

| 文件 | R9 行数 | R10 行数 | 门禁 |
| --- | ---: | ---: | --- |
| `electron/main.ts` | 338 | 338 | ≤ 350 |
| `electron/backend-service.ts` | 52 | 61 | ≤ 250 |
| `src/app/App.tsx` | 287 | 289 | ≤ 450 |
| `src/views/swarm/SwarmView.tsx` | 719 | 364 | ≤ 380 |
| `ArticleReaderPane.tsx` / `SourcesSection.tsx` | 497 / 238 | 未改动 | 不触碰 |

- 推演范式：`Stage 1` 群体建模 → `Stage 2` 递进时间步演化 → `Stage 3` 总评与可核验预测；三档深度 `quick [0,24,72]` / `standard [0,12,24,48,72]` / `deep [0,6,12,24,48,72]`。占比在解析层强制归一到 100.0，单步情绪变化钳位 0.35。
- 真实进度、真实中止、真实预算：`swarm:event` 逐阶段推送，`AbortController` 立即中止，原生 `usage`（OpenAI `usage` / Anthropic `input_tokens+output_tokens` / Ollama `prompt_eval_count+eval_count`）优先，缺失按字符确定性估算并标记；预算闸门按「本步提示词 + 预留输出」判断。
- 反事实分叉：复用基准群体底座与 `+0h` 锚点，`shockHour 0 | 12 | 24`，早于生效时刻零消耗继承，`parent_run_id` 持久化。`+24h` 分叉只跑 3 个时间步与总评（4 次调用）。
- 联动：研判 → 推演自动带入 `debate_runs` 核心分歧与 72h 触发信号；双语立场自动生成 `regionFocus` 群体并算预测温差；`topic_snapshots` 真实走势菱形点回测零额外 Token；`buildReviewMarkdown` / `ExportPreviewModal` 可附带推演摘要、群体演化表、拐点与分叉结论。
- 持久层：SQLite v12 每次启动把遗留 `running` 自愈为 `aborted` 并同步 `topics.has_swarm`；推演议题纳入留存保护与重算保护；备份 v3 兼容 v1/v2，按 baseline → fork → interviews 事务恢复。

## 验收证据

| 命令 | 结果 |
| --- | --- |
| `pnpm typecheck` | 通过（web + node 双工程 0 错误） |
| `pnpm test` | 49 文件 / 363 用例全通过（新增 R10 四组：持久层 5、引擎 13、运行器 10、导出与界面 8） |
| `pnpm build` | `electron-vite` 主进程 + Preload + 渲染进程构建通过 |
| React Doctor 0.9.23（已移除 `src/views/swarm/**` 忽略） | 0 错误 / 200 告警；唯一 error（`useSwarmRunner` 渲染期写 ref）已修 |
| `pnpm verify:r10` | 13/13 通过，本地回环 Mock 模型服务，16 次真实主进程调用 |
| `pnpm verify:r9` | 8/8 回归通过（五视图光学、信源体检、重算、`Ctrl+K`、划词高亮、晨报） |
| `sweep-workbench.ps1` | GlassNews `[OK]`，`plans/` 顶层 2 份 |

- R10 实窗双尺寸（`1440×900` / `1180×760`）：推演视图活跃 `[data-glass-host]` 5 个，静止与非玻璃区移鼠 WebGL2 绘制均为 `0`，无横向溢出，控制台与页面错误均为 `0`。
- 中止验证：慢响应下等到 `+0h` 锚点落盘后中止，记录状态 `aborted` 且保留 2 个时间步；预算验证：4,000 tokens 预算 + 高用量模型，`+0h` 后立即 `budget_exhausted` 截断并保留前段。
- 访谈验证：抽屉内一键追问经主进程真实模型回答，按 `(run, cohort)` 落盘，关闭重开后历史仍在，越界引用被 `invalid_citation` 拒绝。
- 导出验证：导出弹窗默认勾选「附带趋势推演摘要」，Markdown 文稿含 `## 趋势推演摘要`、群体演化表与可核验预测。

## Phase 1 审查修复（2026-12-15）

- **流式与事件隔离**：`SwarmProgressEvent` 增加 `topicId` / `seed` / `anchors` / `fork`；`useSwarmRunner` 仅接收当前专题且由本窗口拥有的运行事件，切换专题时作废在飞请求并中止上一专题推演，`reload` 增加请求序号；推演进行中主区直接按实时事件渲染时间步、KPI 与 Token 进度，`baselineDoc` 在基准推演时不再被旧基准覆盖；访谈改为绑定该 run 已持久化的分叉条件。
- **分叉锚点与条件回溯**：继承步骤保留 `+0h` 锚步元信息（缺失时由基准 seed 补齐），首步演化提示词使用基准真实极化度与最大分歧；分叉锁定父 run 深度；`doc.fork` 持久化 `variableIds / conditions / notes`，历史列表与 Markdown 导出均读取真实条件。
- **槽位提示**：默认指向本地 Ollama 且已配置云端研判模型时，推演顶部提示并可一键改用；槽位回退时提示条不再被 `ready` 状态隐藏。
- **图表对齐**：`DualForkChart` 的基准/分叉曲线、差异面积、悬停读数与节点全部按 `stepHour` 对齐。
- 验证：`pnpm typecheck` 通过；`pnpm test` 49 文件 / 370 用例全通过；`pnpm build` 通过；`pnpm verify:r10` 13/13 通过。P1/P2 审查项保留待后续阶段处理。

## Phase 2 一致性与安全加固（2026-12-15）

- **运行器状态机**：父 run 归属/状态/产出校验（跨专题、运行中、失败父 run 均显式拒绝，不再静默退化为全量基准）；Seed 调用前增加 Token 预算门禁；Stage 1 超时与用户中止分别映射 `provider_timeout / aborted`；`callStructuredProvider` 入口短路已中止信号；总评调用或校验失败统一降级为 `completed + doc.summaryWarning` 并在右栏提示。
- **IPC 信任边界**：新增 `electron/backend/swarm-provider.ts`，主进程仅按已保存且启用的 `providerId` 解析 `baseUrl / kind`，忽略渲染端地址；`swarm:abort` 必须携带运行中 `runId`（不再无差别中止全专题）；访谈同样解析宿主配置。
- **访谈与时间锚点**：访谈校验 run 与专题归属及状态（仅 completed/aborted 可访谈）；前端访谈传入最近真实锚点时刻，落盘与提示词一致。
- **删除与持久层**：递归 CTE 删除运行子树及全部访谈，任一下级运行中则拒绝删除并重算受影响专题 `has_swarm`；UI 删除增加确认与运行中禁用；`has_swarm` 口径统一为「有可回溯产物」（含带 payload 的失败运行）并在启动自愈与备份恢复后双向重算；备份导出对 `payload_json / question / cited_source_ids_json` 做密钥脱敏。
- **解析严格性**：时间步群体行按 base id 去重并限 3–5 个；访谈引用列表在截断前全量校验白名单。
- 验证：`pnpm typecheck` 通过；`pnpm test` 49 文件 / 377 用例全通过；`pnpm build` 通过；`pnpm verify:r10` 13/13、`pnpm verify:r9` 8/8 通过。

## Phase 3 清理与验证增强（2026-12-15）

- **设置接线与时间轴**：`reading.swarmStepHour`（6 / 12 小时）接入 `SwarmView` 滑块步进与自动播放；快捷刻度改由当前运行 `anchors` 派生（quick / standard / deep 均匹配），`CohortShiftBand` 占比条 `aria-label` 按实际群体数生成。
- **预测胶囊真实性**：仅 `doc.predictions[0]` 为真实模型产物时允许「记入预测复盘」，移除截断总评/固定话术兜底；同题同 claim 已复盘时禁用按钮，并在 `saveCapsule` 二次去重。
- **历史列表瘦身与留存上限**：`swarm:runs` 只返回不含完整 `doc` 的摘要（附带 `fork` 条件摘要），`useSwarmRunner` 按需经 `swarm:run-detail` 拉取当前选中/基准/父链详情；单专题超过 40 条时在收尾阶段淘汰最旧叶子记录及访谈，运行中记录与仍挂分叉的父记录不裁剪。
- **文案与测试**：快速采集选择趋势推演改为「已写入/新建并进入趋势推演」；替换自证空数组的无效单测为合成发言标记断言；新增摘要/详情、历史裁剪、父链保护、胶囊载荷与界面守卫用例；`verify:r10` 增加运行中实时时间步/Token/主区边算边画断言，以及默认本地 Ollama + 云端凭据提示一键改用场景。
- 验证：`pnpm typecheck` 通过；`pnpm test` 49 文件 / 382 用例全通过；`pnpm build` 通过；`pnpm verify:r10` 14/14 通过（流式运行中已观测到 5 个时间步 / 1000 tokens / 主区实时渲染；双尺寸 WebGL2 静止与移鼠 0 绘制、宿主 5）；`pnpm verify:r9` 8/8 通过。

## 备注

- `src/mobile/` 仍冻结，本阶段零改动；应用版本保持 `0.1.0`，未跑 Windows 打包，全部提交留在本地未推送。
- 推演仍是按需手动触发的可选增强层：零 Key 冷启动的免费实时热点、8 档分类、三层阅读、免费直译、`Ctrl+K` 与关键词过滤均不经过推演链路。
- `plans/archive/CURRENT_20261215-r9-final.md` 保留 R9 完整实测数据。
