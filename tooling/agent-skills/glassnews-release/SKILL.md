---
name: glassnews-release
description: GlassNews 发行准备、包清单或历史产物校验时使用。无关任务跳过。
---
先读 AGENTS.md、plans/SPEC.md 和 plans/CURRENT.md，按当前阶段约束执行。

只读审查 electron-builder.yml、scripts/pack-skill.mjs、vite.mobile.config.ts、capacitor.config.ts。核对许可证和开发文件排除。禁止签名、推送、打标、发布或生成 R26 安装包。

按历史版本比较 SHA256SUMS 和签名状态。用临时损坏样本验证拒绝，旧包不能代表当前版本。

只报告可复核的命令、结果、脱敏证据及未验证项。失败保留现场，不降标。
