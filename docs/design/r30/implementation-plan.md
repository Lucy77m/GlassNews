# R30 实施计划 · W0–W6

| 波次 | 可单独提交的交付 | 收工硬门槛（加逐波 typecheck、mobile build） |
| --- | --- | --- |
| W0 | 更新 AGENTS/SPEC/CURRENT 及历史索引；先写本账本与 R30 交接/ADR | 巡检、红线、链接、AGENTS ≤10 KB、SPEC ≤18 KB，顶层仅两份计划 |
| W1 | 纸面右键、主窗安全拖放、Windows 托盘/JumpList，四语与已有桥接 | `tests/r30/windows-native-and-drop.test.ts`；四种入口/导航阻止/仅预填与命令路由定向；系统实窗与普通夹具分开 |
| W2 | 可选规则、共享 TS 口径、页内/右键/5s Undo、信源设置恢复与头版一致 | `tests/r30/personal-curation.test.ts`；混合信源、分类差异、非静默写库、重复操作与精确撤销 |
| W3 | GitHub、Dossier、Copilot、精读图片与键盘/跨日续读 | `tests/r30/deep-views-and-keyboard.test.ts`；过期请求不串页、错误/重试/焦点、Dossier ≤380、新旧用例 |
| W4 | 单源 9/10 秒软上限、后台 15/30/60 分钟冷却、主动重试不等、健康面板；双轮源/评论真实网络探针 | 冷却与同步定向；五组固定规模不改变，原始结果两轮均保留；解析修正优先、结构性坏源才 1:1 |
| W5 | A-06–09、B-07–13、C-07/09 定向修复；维护警告按规则/文件审计 | `tests/r30/sync-backoff-and-p3.test.ts`、完整单测、固定 Doctor（桌面≤10/总≤17），不触旧历史产物 |
| W6 | 隔离 Windows 实窗：正常两尺寸、日语、高 DPI 1.25/1.5、全链回归与证据 | `e2e/r30-windows-native-curation-deepviews.spec.ts` 与现有完整串行门禁（包括 perf、构建、视觉矩阵及 R7/R9/R10） |

文件分工先约定；只准当前波次落源码，后续可以只读勘察。每波用真实用户入口或生产方法配隔离资料证明行为；先保留红，再复跑原阈值。主窗/设置/数据处理发生共享改动时，由单一集成人统筹。W6 记录测试跳过、目标未达到、原仓历史告警、模拟与真实的边界，既有产物留存、新证据放 `artifacts/r30/`。
