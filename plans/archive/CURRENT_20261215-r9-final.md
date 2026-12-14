# 当前阶段 · Stage R9 已收口

2026-12-15 · 架构瘦身、信源体检与聚类精度调优。基线 `5422e42`。参见 [R9 施工记录](archive/CURRENT_r9-execution.md) 与 [R8 收口记录](archive/CURRENT_r8-5422e42.md)。

## 本地提交

| Wave | 提交 | 交付 |
| --- | --- | --- |
| 0 | `e803c89` | SQLite v11、R9 契约、React Doctor 配置 |
| 1 | `21ae5fc` | 裁剪 17 个闲置玻璃模块、修复无障碍与动画清理 |
| 2 | `b6e5ae9` | 拆解应用壳、阅读器、后端和 Electron 入口，保留 97 个既有 IPC 通道与 26 个后端导出 |
| 3 | `550df71` | RSS 条件请求、信源熔断、目录 v4 和实网探针 |
| 4 | `2910b53` | 设置页信源体检、批量停用与重算入口 |
| 5 | `479b20d` | 双语聚类、质心与倒排候选、安全重算和量化基准 |
| 6 | 本提交 | 实窗验收脚本、晨报快捷键修复、Windows 分发与文档收口 |

## 实测

| 文件 | 基线行数 | 收口行数 |
| --- | ---: | ---: |
| `src/app/App.tsx` | 2,160 | 287 |
| `electron/main.ts` | 1,475 | 338 |
| `electron/backend-service.ts` | 1,583 | 52 |
| `src/components/reader/ArticleReaderPane.tsx` | 1,718 | 497 |
| `src/components/settings/sections/SourcesSection.tsx` | 1,244 | 238 |

- React Doctor 0.9.23 基线 30 错误、302 告警，收口 0 错误、178 告警。应用层 `exhaustive-deps` 告警清零。热点筛选后的自动选中与收藏回退条目的自动已读继续使用回调同步。
- 信源体检结果在本次批次结束后统一回传，适配器与 RSS 延迟和冷却状态同步到列表。
- [实网探针](../artifacts/r9-sources-probe.json) 锁定 89 源，56 个默认启用源全通过。Guardian World 返回 HTTP 200，45 条均带时间。DW World 的 11 条均读到日期。目录 v4 移除 HTTP 502 的触乐和间歇 HTTP 429 的 CoinDesk 两个可选预设，同时保留用户自定义订阅和开关。美团技术和 Nikkei Asia 的源无时间字段，重复同步保留首次入库时间。
- 321 个双语实体与 70 个事件维度。Golden Benchmark 覆盖 36 组同题、30 组非同题、32 条分类。样本内 Precision、Recall、F1 与分类准确率均为 100%。最终全量测试中，1,000 个议题建索引耗时 168.14 ms，300 次匹配耗时 64.32 ms。
- 重算保护关注、置顶、研判、晨报及手动快照关联议题。分组与 FTS5 重建在同一事务内提交。SQLite v11，备份 v2，应用版本 0.1.0。
- `pnpm typecheck`、`pnpm test`（45 文件 / 327 用例）、`pnpm build`、`pnpm verify:desktop`（23/23）、`pnpm verify:r7`（8/8）、`pnpm verify:r9`（8/8）通过。R9 实窗双尺寸 5 视图最多 5 个玻璃宿主，静止与非玻璃区移鼠 WebGL2 绘制均为零，控制台和页面错误为零。信源体检、重算、搜索、目录、划词高亮和晨报快捷键通过。
- 一次与打包并行的 R6 回归在频道加载后采到一次绘制，独立复跑的全部视图静止和移鼠均为零。
- `pnpm package:win:dir`、隔离 `win-unpacked` 冒烟和 `pnpm package:win` 通过。NSIS 安装包 132,948,159 字节，Portable 便携包 119,435,307 字节。本机未配置代码签名证书。
- 总工作台巡检报告 GlassNews `[OK]`，`plans/` 顶层两份文件。另一个项目的计划目录超标提示与本阶段无关。阶段继续冻结 `Swarm` 与 `src/mobile/`，所有提交留在本地。
