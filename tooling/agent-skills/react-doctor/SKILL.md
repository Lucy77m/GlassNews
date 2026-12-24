---
name: react-doctor
description: GlassNews 现役 src/ React 19 界面变更后执行本地静态质量复核。纯 Rust 后端或数据库任务不触发。
---
先核对 AGENTS.md 的当前规则（严禁改动 src/components/liquid-glass/）。在项目根目录使用隔离安装的 react-doctor 0.9.23，参数为 `. --yes --no-telemetry --no-supply-chain --no-score`。缺失时报告受阻，不拉取 latest。

分别记录 errors、security、accessibility 和总警告，前三项必须为零且警告 ≤40，官方评分记 NOT_RUN。对照改动前基线，列出新增问题位置，不自动修复或上传。
