# R26 简报：架构瘦身、信源体检与聚类精度调优

GlassNews 在 R25 与 Mobile A5 并入后，需要一次可核对的中度工程收口：桌面端与共享核心各有一套聚类实现造成分叉，多个桌面源码文件膨胀到近千行，本地 React Doctor 仍有近百条警告；默认信源中存在时间解析失败与长期停更的僵尸源，离线探针也缺少新鲜度与两轮故障分类；同题聚合在桥接误并、排障词干与跨语精度上仍有欠账，R21 遗留的 Embedding 重排器尚未真正接线。

R26 的目标是：把聚类内核合拢到 `src/core/clustering/` 并保持移动端零 Node 依赖与首包体积纪律；拆瘦桌面十大隐形巨文件并保留原路径兼容导出；把本地 React Doctor 警告从 99 压到 ≤ 40（保持 0 errors / 0 security / 0 accessibility）；修复应用内信源健康两处现网 Bug 并扩展离线探针；对解析器与信源表做事网体检后的 1:1 维护；在防过拟合防火墙下完成同语、跨语与可选 Embedding 灰区重排三轨调优，并建立独立的 R26 端到端聚题基准。

这一轮不发布：版本保持 `v0.1.1` 开发态，SQLite 保持 schema v23，Backup 保持 v4，MCP 保持 51 Tools / 9 Resources / 7 Prompts，不生成 `release/r26/` 桌面安装包。详见[交接](spec-handoff.md)、[实施计划](implementation-plan.md)、[验收账本](acceptance.md)。
