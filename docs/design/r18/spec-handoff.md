# R18 规格与实现交接

## 已确认决策（锁定）

| 编号 | 主题 | 锁定决策 |
|---|---|---|
| 1A | 传闻观察室入口 | 「实时热点」顶栏右侧与「上次看完之后」并列的独立工作区按钮「风声与传闻」→ 65/35 `RumorDeskWorkspace`（6 档领域分类 + 5 种证实状态），不新增一级导航与玻璃宿主 |
| 2A | 头版与实时流隔离 | R17 头版默认排除纯未证实传闻（`unverified`）；仅当 24h 内发生 `传闻→已实锤` 或 `传闻→已辟谣` 且双向原句可定位且未被排除时，允许竞争「重要变化」位；35% 实时流保留条目但挂 `传闻待证` 印刷角标 + 一键「隐藏未证实传闻」开关 |
| 3A | 信源供给与免责 | 不改默认 27/56 源池；现有全量源自动分拣 + 修复 `polymarket` + 至多新增 1 套默认关闭的可选公开源包 `rumors-signals`（零登录墙，先实网探针 100% 通过后锁表）；常驻中立免责标识「公开线索汇总 · 未经本应用独立核实」，支持用户本地手动覆写状态并保留自动判定 |
| 4A | R17 质量门禁红线 | 冻结 600 对聚合验证集只读且哈希锁定，严禁针对冻结集特化规则或改阈值；补齐 ≥300 对真实公开变化验证集（含 `传闻→实锤/辟谣`），目标变化 P≥95% / R≥75%；聚合若未达 97%/90% 必须如实记为 `FAIL/WARN` 并输出误差归因 |
| 5A | 信息质量默认行为 | 多源列表默认折叠相似转载（可一键展开），头版权重与传闻佐证数扣除转载重复；中性溯源标签（`一手出处线索 / 最早观测 / 二级转述 / 相似转载`）；站内 RSS/Atom/JSON 嗅探仅按需点击触发（绝不后台静默扫描）；信源体检增补重复率/一手率/失败率与高频未订阅一手域名推荐；支持隐藏话题/降权信源与恢复 |
| 6A | MCP/CLI 扩展 | 新增 3 个零 Key 只读工具（25 → 28 Tools / 4 Resources）：`list_rumors`、`get_topic_provenance`、`get_source_quality`，同步更新 `SKILL.md` 并过 `verify:skill-sync` |
| Q8 | R19 证据包契约优先级 | `get_topic_provenance` 优先强化：① 一手源头与可信时间线、③ 可引用关键数字/原句出处与多方观点对比；其次 ② 传闻→实锤/辟谣证据链 |

## 架构与数据契约

### SQLite v17（幂等兼容 v13/v14/v15/v16）

- `source_provenance`：`source_id` (PK FK CASCADE)、`shingle_sig`、`reprint_group_key`、`is_reprint`、`provenance_kind`（`primary_clue | earliest_observed | secondary_attribution | syndicated_reprint | unknown`）、`cited_outlet`、`cited_domain`、`rumor_signal`（`none | rumor | confirmed | debunked | disputed | market_signal`）、`rumor_snippet`、`computed_at`。
- `topic_rumor_state`：`topic_id` (PK FK CASCADE)、`rumor_domain`（`tech-ai | finance-biz | society | ent-gossip | sports | general`）、`auto_state`（`none | unverified | confirmed | debunked | disputed | market_signal`）、`user_override_state`、`user_override_note`、`user_override_at`、`before_source_id`、`before_snippet`、`after_source_id`、`after_snippet`、`transitioned_at`、`updated_at`。
- 维护策略：`storage-maintenance.ts` 级联清理；存在 `user_override_state` 的事件纳入 `recluster.ts` 的 `protectedTopics`。工作台备份维持 **v4**，新增溯源与传闻分析表留在本地 SQLite。

### IPC 通道（`electron/ipc/r18-provenance-ipc.ts`，`electron/main.ts` 保持 ≤350 行）

- `backend:list-rumors`
- `backend:get-topic-provenance`
- `backend:set-rumor-override`
- `backend:discover-feed`
- `backend:get-source-quality`

### 设置扩展（`SettingsV1` 向后兼容可选字段）

- `reading.hideUnverifiedRumorsInWire?: boolean`（默认 `false`）
- `reading.collapseSyndicatedReprints?: boolean`（默认 `true`）
- `reading.hiddenTopicIds?: string[]`（默认 `[]`，上限 500）
- `sources.downweightedSources?: string[]`（默认 `[]`）

### 安全、性能与行数预算

- **SSRF 防护**：`feed-discovery.ts` 仅允许公网 `http:` / `https:`，硬拒绝本机回环、私网、云元数据与含凭据 URL；响应体 ≤ 2 MB，超时 ≤ 8s，候选路径探测 ≤ 3 次，且仅由用户点击触发。
- **行数红线**：`electron/main.ts ≤ 350`、`electron/backend-service.ts ≤ 250`、`src/app/App.tsx ≤ 450`、`src/components/reader/ArticleReaderPane.tsx ≤ 500`、`src/components/settings/sections/SourcesSection.tsx ≤ 420`、`src/views/swarm/SwarmView.tsx ≤ 380`。
- **性能目标（10 万来源 / 100 万观测）**：头版 P95 ≤ 150ms、传闻观察室列表 P95 ≤ 150ms、单事件溯源包 P95 ≤ 100ms、差异 P95 ≤ 100ms、30 天趋势 P95 ≤ 300ms。
- **视觉与光学**：`[data-glass-host] ≤ 8`，静止与非玻璃移鼠 WebGL2 绘制 = 0，亮色 4 套 + 暖炭黑墨（`charcoal-ink`）一致。

## 相关文档

- 目标与背景：[brief.md](brief.md)
- 波次执行索引：[implementation-plan.md](implementation-plan.md)
- 验收矩阵：[acceptance.md](acceptance.md)
- ADR：[r18-provenance-and-rumors.md](../../adr/r18-provenance-and-rumors.md) · [r18-quality-gate.md](../../adr/r18-quality-gate.md)
