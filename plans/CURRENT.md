# Stage R18 · v0.1.1 本地开发态（启动施工：信息质量与溯源底座 × 风声与传闻观察室）

当前阶段：在 Stage R17（SQLite v16）基线上推进 **Stage R18（SQLite v17）**——打穿同题聚合升级、相似转载折叠与一手出处线索、风声与传闻观察室（6 档领域 × 5 态证实状态 × 头版隔离 × 双向原句证据卡）、按需站内 RSS 嗅探与信源信噪比体检、以及 3 个零 Key 只读 MCP/CLI 工具（25 → 28 Tools，锁定 R19 创作流证据包契约）。应用版本维持 `0.1.1` 开发态，**零发布保留**（不 push / 不 tag / 不发布），`src/mobile/` 零改动，备份保持 v4。

- 规格与交接：[docs/design/r18/spec-handoff.md](../docs/design/r18/spec-handoff.md) · [brief](../docs/design/r18/brief.md) · [implementation-plan](../docs/design/r18/implementation-plan.md)
- ADR：[r18-provenance-and-rumors](../docs/adr/r18-provenance-and-rumors.md) · [r18-quality-gate](../docs/adr/r18-quality-gate.md)
- 验收记录：[docs/design/r18/acceptance.md](../docs/design/r18/acceptance.md)（R17 基线验收见 [R17 acceptance](../docs/design/r17/acceptance.md)）
- 术语：[GLOSSARY.md](../GLOSSARY.md)

## Stage R18 波次进度

| Wave | 内容 | 状态 |
|---|---|---|
| Phase 0 | R16/R17 干净本地提交；R18 规格/ADR/术语/现行账本落盘锁定 | 完成 |
| W0 | `polymarket` 4MB 修复（103/103 探针）；R16/R17 产物与冻结 600 对聚合集只读 SHA-256 基线 | 进行中 |
| W1 | 通用化聚合引擎升级 + 采集冻结 ≥300 对真实公开变化集 + `verify:r18:quality`（零作弊门禁） | 待执行 |
| W2 | SQLite v17（`source_provenance`, `topic_rumor_state`）+ Shingle/SimHash 转载折叠与一手出处线索 + 头版覆盖去重 | 待执行 |
| W3 | `report-diff` `debunk` 规则 + `rumor-engine` 6 档/5 态/双向证据/手动覆写 + 头版隔离 + `rumors-signals` 源包 | 待执行 |
| W4 | 按需点击站内 RSS/Atom/JSON 嗅探（SSRF 硬防护）+ 本地 30 天信源信噪比体检 + 隐藏话题/降权源设置 | 待执行 |
| W5 | `r18-provenance-ipc.ts` + `RumorDeskWorkspace` + `FeedDiscoveryButton` + 实时流传闻角标/开关 + 多源转载折叠 + 四语收口 | 待执行 |
| W6 | MCP / CLI / Skill 扩展至 28 Tools / 4 Resources（`list_rumors`, `get_topic_provenance`, `get_source_quality`）+ `verify:skill-sync` | 待执行 |
| W7 | `verify:r18` + `benchmark:r18` + 桌面 E2E + 串行实窗回归 + 隔离打包 `release/r18/` 与验收收口 | 待执行 |

## R17 本地产物（保留，只读基线）

| 产物 | SHA-256 |
|---|---|
| GlassNews-Setup-0.1.1-x64.exe | `bd30293f033f41e4ff715b5730afc8a93ae475a2234d7294403b134307e45ef2` |
| GlassNews-Portable-0.1.1-x64.exe | `6c1a019c9a084ccc5b42ee04a64f2c069b59ff64cb21eef052585f9fa152ef82` |
| glassnews-skill-0.1.1.zip | `fdfdd66481951d629d1f7a24ca5cbfb9a47439666897c6eb07a62d548920e283` |

## R16 本地产物（保留，只读基线）

| R16 本地产物 | SHA-256 |
|---|---|
| GlassNews-Setup-0.1.1-x64.exe | `98f81c9f063aa5b5e75f6a9728dfbbcdaa0c63ca6b09a2a774721894d02c4060` |
| GlassNews-Portable-0.1.1-x64.exe | `a2e3efa1625170bff575ffb4ee3036a6be30e96fdeb98f0a402fee650fdc0650` |
| glassnews-skill-0.1.1.zip | `0504b789da02f5e1fd7bf75d79da67d914531019c2c926f1af9951547fcf7fe3` |
