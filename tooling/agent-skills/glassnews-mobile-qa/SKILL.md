---
name: glassnews-mobile-qa
description: GlassNews Android 模拟器或移动网页回归时使用。无关任务跳过。
---
先读 AGENTS.md、plans/SPEC.md 和 plans/CURRENT.md，按当前阶段约束执行。

先读 scripts/android-device-gate.ps1 与当前工作树约束。核实独立 ADB 服务、AVD 名和序号，逐一记录手机、平板、折叠屏。禁止默认设备回退、全局清日志或借用旧 mobile 树。

pnpm verify:mobile:a5 和 pnpm test:e2e:mobile。设备上另验前后台、旋转、纸面、语言和截图。精确七权限，首包逼近 550 KB 即停。

只报告可复核的命令、结果、脱敏证据及未验证项。失败保留现场，不降标。
