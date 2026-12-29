# R38 验收记录

起点 main@9ff062e。W0 基线完成。W1–W6 NOT_RUN。旧 E2E 路径调整暂无。仅在临时用户目录使用已有 QA 文章样本，数据不进入产品。

## W0

运行 node scripts/measure-chrome-budget.mjs，隔离 R30 临时库，100% CSS 尺寸。artifacts/r38-baseline/metrics.json 和 28 张 PNG 留在本机。按正文或列表前可见控件中心相差至少 9px 分行，缺少可见锚点记 null。亮暗纸面相同，热点主/中栏 4/2 行，首段 406.59 / 388.59px，6 宿主含 2 单项。收藏中栏 4 行，首项 221px。28 场景页面横向溢出均为 0。

门禁日志 artifacts/r38-w0-gates。首次单 worker 命令面板冷启动超时，单文件 7/7，双 worker 全量复跑 2269 通过、22 跳过。类型、设计、行数、红线、链接、四语、Skill、双构建、工作台、冻结检查均通过。

## W1

每波门禁通过，单测 2269 通过、22 跳过。首轮推演色板硬编码触发设计测试，改以原色混合 48% 暗纸墨色，五色在 #242320 上计算最低 5.83:1。平台朱红在徽章底上由 4.45 调至约 4.80，亮纸保留原色。分段按钮采用独立类，补齐 DossierWorkspaceIntro 图标。实窗对比度待 W5。

## W2

每波门禁通过，2269 单测通过、22 跳过。artifacts/r38-preview 的 28 场景预检中，热点主/中栏 2/2，首段均 248.59px，2 宿主，单项 0。收藏中栏仍为 4 行。

- e2e/r16-progress.spec.ts 等首条热点再打开视图菜单，按 menuitemradio 进入回访。初次因重建超时，复测通过。
- e2e/r18-rumor-and-provenance.spec.ts 先开视图菜单再点原 testid，通过。
- e2e/helpers/r30-curation-reading.ts 从菜单进入，显式返回键退出。键盘旅程通过。
- e2e/r29-ux-honesty-and-ja-layout.spec.ts 展开覆盖摘要后核实独立来源，追加 Escape 关闭断言。P18 通过。
- tests/linux-renderer-parity.test.ts 从两组顶栏玻璃收紧为一组，另保留无关宿主。就绪后命中 0，撤销就绪后恢复 1，Windows 仍为 0。
- tests/window-controls.test.ts 报摊要求 0，设置恰好 1 且至少两动作，保留展开与收起断言。

## W3

全波门禁通过。单测 2269 通过、22 跳过。100% 实窗 R31 W5.3 键盘、R34 副驾驶、R37 W4 批量导入与分页 3/3 通过。收藏中栏 3 行，首项 181px。统计展开状态按会话记忆，选题单按接口 200 上限标 200+。

- tests/r31/settings-page.test.ts 折叠状态由允许换行改为强制 8 个标签、单行、可横滚。
- e2e/r34-framing-docs-recall.spec.ts 与 e2e/helpers/r36-library.ts 范围按钮变为 radio，选中态逐处改查 aria-checked。
- e2e/r37-batch-and-library.spec.ts 直接选本地文档侧栏标签，非空库从精读主动打开导入区，两处返回改点导入本地文档。加入选题单从唯一中栏列表触发。

## W4

每波门禁通过。桌面 JSX 节点按 className 值长度（去掉最外层引号或花括号）大于 80 统计，原生按钮 143 → 16。Badge 提供五色、两尺寸与填充/描边。原 146 处小圆角也包含输入框、按钮与列表，非徽章控件使用桌面同值的控件圆角。FilterChip 支持原生 summary，保留导出键盘路径。ListRow 保留直接子按钮。研判无结果时用紧凑状态与同页来源，保留模型失败和重试原因。
