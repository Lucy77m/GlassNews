# GlassNews · Mobile A5 简报

**目标**：把手机端收口到可并入本地 `main` 的 Android 候选版。保留桌面 R23–R25 的既有行为与移动 A1–A4 的能力。合并后应可构建、可安装，且能用门禁证明不是只在浏览器预览中可用。

先在 `mobile` 合入桌面、留证并做语义复核，再按严重度修缺陷，完成四项设置页收尾，用本机模拟器验证，最后在本地 `main` 执行 `--no-ff` 合入。保留 `mobile` 分支和工作树。

**不做**：桌面新功能或 v0.1.1 桌面修缺陷、桌面打包/实窗/视觉矩阵/物理演练、README 与 CHANGELOG 发版改写、公开发布、签名密钥。R23–R25 的桌面功能不顺便移植手机，互通兼容所需最小改动除外。

- [交接规范](spec-handoff.md)
- [执行计划](implementation-plan.md)
- [实测台账](acceptance.md)
- [并入策略与双端红线 ADR](../../adr/mobile-a5-merge-and-dual-platform-guardrails.md)
