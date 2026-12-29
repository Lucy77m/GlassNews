# R38 验收记录

起点 main@9ff062e。W0 基线完成。W1–W6 NOT_RUN。旧 E2E 路径调整暂无。仅在临时用户目录使用已有 QA 文章样本，数据不进入产品。

## W0

运行 node scripts/measure-chrome-budget.mjs，隔离 R30 临时库，100% CSS 尺寸。artifacts/r38-baseline/metrics.json 和 28 张 PNG 留在本机。按正文或列表前可见控件中心相差至少 9px 分行，缺少可见锚点记 null。亮暗纸面相同，热点主/中栏 4/2 行，首段 406.59 / 388.59px，6 宿主含 2 单项。收藏中栏 4 行，首项 221px。28 场景页面横向溢出均为 0。

门禁日志 artifacts/r38-w0-gates。首次单 worker 命令面板冷启动超时，单文件 7/7，双 worker 全量复跑 2269 通过、22 跳过。类型、设计、行数、红线、链接、四语、Skill、双构建、工作台、冻结检查均通过。
