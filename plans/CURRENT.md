# Stage R17 · v0.1.1 本地开发态（工程与打包完成 · 真实语料质量门禁未达标）

当前实现：实时热点默认「头版概览」（最多三条要闻 + 两条可核对变化，空位互补）、SQLite v16 报道版本历史、适配器时间可信登记与未知时间处理、确定性报道差异引擎、主进程头版查询与只读 IPC、四语交互与设置项 `reading.frontPageDefault`。应用版本仍为 `0.1.1` 开发态，**零发布保留**（未 push / 未 tag / 未发布），`src/mobile/` 零改动，备份保持 v4。

- 规格与交接：[docs/design/r17/spec-handoff.md](../docs/design/r17/spec-handoff.md) · [brief](../docs/design/r17/brief.md) · [implementation-plan](../docs/design/r17/implementation-plan.md) · [benchmark-protocol](../docs/design/r17/benchmark-protocol.md)
- ADR：[r17-report-history](../docs/adr/r17-report-history.md) · [r17-front-page](../docs/adr/r17-front-page.md)
- 验收记录（含未达标项）：[docs/design/r17/acceptance.md](../docs/design/r17/acceptance.md)
- 术语：[GLOSSARY.md](../GLOSSARY.md)

## 本轮已落地

| Wave | 内容 | 状态 |
|---|---|---|
| W0 | R16 基线保护（三个产物哈希复核）、R17 交接文档/ADR/术语与现行规范修订 | 完成 |
| W1 | 时间策略登记 `time-provenance.ts`、五个榜单适配器去除采集时刻伪装、SQLite v16（`report_revisions` + `report_revision_stats` 触发器、时间/导语列）、版本历史 `report-history.ts`、清理纳入留存、`ProgressEvidence` 可信时间 | 完成 |
| W2 | 确定性差异引擎 `report-diff.ts`（数字+单位、日期、有限状态词；型号/年份/单位/错位/纯转载/双状态拒绝） | 完成 |
| W3 | 主进程 `front-page.ts`（完整 24h 候选、去重加权排序、要点/变化分配、覆盖与部分失败/过期/无历史）、`front-page-ipc.ts`、preload `frontPage` 桥、回访精确计数 | 完成 |
| W4 | `FrontPageOverview` / `DifferenceEvidence`、PulseView 默认概览与返回保持、设置开关与四语词典、`ProgressWorkspace` 导语展示 | 完成（源码 + 打包态 E2E 通过） |
| W5 | 真实语料验证集（90 源 / 2070 条 / 9 自然日 / 7 领域；600 冻结聚合对 + 128 调优对）、质量门禁脚本 | 数据集与门禁脚本完成；**聚合门禁 NOT_MET（P 79.22% / R 58.10%）**；变化样本 **NOT_RUN** |
| W6 | 真人体验与竞品对照 | **用户取消，不执行** |
| W7 | 全量回归、实窗脚本、性能基准、隔离打包 `release/r17/`、打包态与便携版验收 | 完成（唯一未过：`polymarket` 可选源探针 >4MB；质量门禁见 W5） |

## 已执行门禁实测（Windows 23H2 · Ryzen 7 9700X · 2026-12-17）

| 门禁 | 结果 |
|---|---|
| `pnpm typecheck` | 通过 |
| `pnpm test` | 85 文件通过 / 2 跳过；687 通过 / 15 跳过 |
| `pnpm verify:i18n` | 0 硬编码中文，209 活跃文件 |
| `pnpm verify:skill-sync` | in sync（25 tools / 4 resources） |
| `pnpm build` | 通过（含 CLI） |
| `pnpm verify:r16` | 7 文件 39 用例通过 |
| `pnpm verify:r17` | 6 文件 33 用例通过 |
| `pnpm verify:r17:quality` | **失败（预期）**：P 79.22% < 97%、R 58.10% < 90%；change-pairs NOT_RUN |
| `pnpm benchmark:r16` | inbox P95 8.47ms、趋势 P95 0.62ms、冷启动 1822ms |
| `pnpm benchmark:r17` | 头版 P95 132.44ms、差异 0.07ms、回访 0.04ms、30 天趋势 0.96ms；冷启动头版 141.4ms / 首次趋势 1110.15ms |
| `pnpm verify:desktop` | 26 项通过 |
| `pnpm verify:r7 / r10 / r11` | 8/8 · 14 项 · 35 用例 + 3 E2E 通过 |
| `pnpm verify:r9`（源码 + 打包态） | 通过（打包态 SQLite v16、0 错误） |
| 打包态 Playwright E2E | 3 passed |
| 便携版两轮重启 | 通过（SQLite 16，sources 45 → 234，同一 source 保留） |
| `npx react-doctor@0.9.23 . --yes` | 0 errors / 269 warnings / Score 63 |
| `probe:sources --json` | 102/103（默认启用源全过；可选 `polymarket` >4MB 失败）；条目 2669，可解析时间 2378，可信来源时间 2355 |
| 许可证资源 `release/r17` | unknown 0（direct 24 / packed 47 / fonts 306 / cjkFonts 101） |

## 下一步（数据质量收口）

1. 改进真实语料上的聚合质量（先处理汇总/快讯文章误合并、同实体不同事件区分、跨语言同事件），在调优集上迭代、冻结验证集只最终复测，目标回到 P ≥ 97% / R ≥ 90%。
2. 在更长观察窗或更多源上采集同事件跨时间变化，补足 ≥300 对（≥100 有效变化 + ≥150 困难负例）变更验证集并跑变化 P / R 门禁。
3. 如后续重新需要真人体验，再按 `benchmark-protocol.md` 另起试验；本轮已取消，不影响工程收口。
4. Linux / macOS 实机与签名环境补齐后分别记录。

## R17 本地产物（`release/r17/`）

| 产物 | SHA-256 |
|---|---|
| GlassNews-Setup-0.1.1-x64.exe | `bd30293f033f41e4ff715b5730afc8a93ae475a2234d7294403b134307e45ef2` |
| GlassNews-Portable-0.1.1-x64.exe | `6c1a019c9a084ccc5b42ee04a64f2c069b59ff64cb21eef052585f9fa152ef82` |
| glassnews-skill-0.1.1.zip | `fdfdd66481951d629d1f7a24ca5cbfb9a47439666897c6eb07a62d548920e283` |

## R16 本地产物（保留，哈希复核一致）

| R16 本地产物 | SHA-256 |
|---|---|
| GlassNews-Setup-0.1.1-x64.exe | `98f81c9f063aa5b5e75f6a9728dfbbcdaa0c63ca6b09a2a774721894d02c4060` |
| GlassNews-Portable-0.1.1-x64.exe | `a2e3efa1625170bff575ffb4ee3036a6be30e96fdeb98f0a402fee650fdc0650` |
| glassnews-skill-0.1.1.zip | `0504b789da02f5e1fd7bf75d79da67d914531019c2c926f1af9951547fcf7fe3` |
