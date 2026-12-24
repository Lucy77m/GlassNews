---
name: glassnews-optical-guardrails
description: GlassNews 桌面纸面、Liquid Glass、布局、WebView2 光学性能或外图代理变更时使用，不适用于纯数据或后端任务。
---
先读 AGENTS.md、plans/SPEC.md 与 docs/ui-design-system.md。核对 4 套亮色矿石纸面与暖炭黑墨 charcoal-ink（禁纯 #000000 与赛博霓虹，不可删除夜间模式）；保留 65/35 分栏与键盘焦点环；自定义样式进入 Tailwind v4 `@layer gn-components`。

严格冻结 src/components/liquid-glass/（零改动）。滚动列表禁止逐卡玻璃；外部图片恒经 http://gnimg.localhost/<token> 本地代理防 CORS 污染 WebGL2 画布；模态框/Ctrl+K/抽屉打开时立即隐藏 65% Child WebView2 避免 Win32 Z-Order 遮挡。

WebView2 实窗于 1440×900 与 1180×760 核验可见 `[data-glass-host] ≤ 8`，稳定后静止与非玻璃区移鼠 WebGL2 绘制均为 0，并记录 data-glass-ready 与 fallback（旧 scripts/verify-r21-visual-matrix.mjs 仅作 Electron 历史对照，待 Tauri 矩阵对齐后复跑 40 格）。

只报告可复核的实测数据、截图路径与未运行项；超标立即停手汇报，不放宽预算。
