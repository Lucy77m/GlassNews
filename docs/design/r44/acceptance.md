# R44 验收记录

## W0 基线

起点 main@c03ea3f，工作树干净，领先本地 origin/main 51 个提交。Node 24.22.3，pnpm 11.2.2。

- PASS：pnpm audit:prod 五档均零，check-r43-license-coverage 覆盖 493 包（69 个仅嵌套，jszip 采用 MIT），typecheck、verify:i18n、verify:skill-sync、check-design-tokens、check-core-line-limits 均退出 0。
- 原仓 React Doctor 0.9.23 离线扫描 1446 文件，桌面 10、总计 17 条警告，错误、安全、无障碍均零。官方分 NOT_RUN。
- 本机 artifacts/r44/w0 保存检查日志、local.csv（3454 文件，445301283 字节，含 .workbuddy）、tracked.txt、copy.txt 和 versions.txt。候选不意味可删除。
- R43 未跑 desktop、R17–21、R23、两个 R24 文件，本轮在 W4 核验。CI 六个常规作业外另有手动 benchmarks。Linux 断言仍为 schema 24，W4 处理。发布工作流 11 行固定旧版号留 W5。
- sweep-workbench 通过，红线 60 句，1077 条相对链接零死链。
