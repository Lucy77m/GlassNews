---
name: glassnews-optical-guardrails
description: GlassNews 桌面纸面、玻璃、布局或渲染性能变更时使用，不适用于纯数据任务。
---
先读 AGENTS.md、plans/SPEC.md 与 docs/ui-design-system.md。核对四套亮色和暖炭黑墨，不能删除夜间模式。保留 65/35 分栏和键盘焦点。样式进入 @layer gn-components。
滚动列表禁止逐卡玻璃。跨域图片经本地代理，记录 data-glass-ready 与 fallback。禁止修改 src/components/liquid-glass/。
串行运行 node scripts/verify-r21-visual-matrix.mjs 前确认隔离 userData。五纸面 × 四语 × 双尺寸共 40 项。每项报告截图、溢出、可见 data-glass-host ≤8、静止与非玻璃区移鼠 WebGL2 绘制均为 0。未运行如实标记。
