# R44 验收记录

## W0 基线

起点 main@c03ea3f，工作树干净，领先本地 origin/main 51 个提交。Node 24.22.3，pnpm 11.2.2。

- PASS：pnpm audit:prod 五档均零，check-r43-license-coverage 覆盖 493 包（69 个仅嵌套，jszip 采用 MIT），typecheck、verify:i18n、verify:skill-sync、check-design-tokens、check-core-line-limits 均退出 0。
- 原仓 React Doctor 0.9.23 离线扫描 1446 文件，桌面 10、总计 17 条警告，错误、安全、无障碍均零。官方分 NOT_RUN。
- 本机 artifacts/r44/w0 保存检查日志、local.csv（3454 文件，445301283 字节，含 .workbuddy）、tracked.txt、copy.txt 和 versions.txt。候选不意味可删除。
- R43 未跑 desktop、R17–21、R23、两个 R24 文件，本轮在 W4 核验。CI 六个常规作业外另有手动 benchmarks。Linux 断言仍为 schema 24，W4 处理。发布工作流 11 行固定旧版号留 W5。
- sweep-workbench 通过，红线 60 句，1077 条相对链接零死链。

## W1 清理与归档

- 从工作树移出 R39/R40 图片和静态样稿 23 个，3072567 字节，原版可查 c03ea3f。六份早期文档进入 docs/archive，四份脚本归档并校正导入，node --check 均通过。R38 度量、R39 对比度有 E2E 直接引用，R42 截图工具本轮复用。按文件名筛查未引用模块仅得到 vite-env.d.ts，属于类型入口，未删。
- 本地旧 artifacts 3452 文件共 445286954 字节转入 artifacts/r44/w1-recovery，.workbuddy 两份记录移至系统临时目录 GlassNews-r44-w1-c03ea3f。自动审批阻止递归删除，保留恢复副本，磁盘回收未达成。未改 .agents、.claude。
- sweep-workbench 0 告警，红线通过，255 份 Markdown、1053 条相对链接、零死链。

## W2 实网与代码复查

- artifacts/r44/w2/report1.json、report2.json 分别耗时 27906、28860 ms。默认均 58/59，源包均 85/86，目录 93/95、94/95。澎湃超时，单独复测原端点两次各 20 条、时间均可解析。recheck.json 追加两轮默认均 59/59，澎湃 374/3235 ms。钛媒体同一可选 RSS 在包和目录均返回空条目，HNRSS 首轮网络失败。复测全表 75 条间歇性波动，未改适配器或锁表。
- comments1.json、comments2.json 均 11/12，GitHub 403 rate_limited。未使用账号或凭据。全表健康 WARN_NOT_MET。
- check-licenses 424 包，未知与禁止项均 0，嵌套及 audit 见 W0。pnpm exec vitest run tests/r33 tests/r34 tests/r35 tests/r36 tests/r37 tests/r43 --maxWorkers=2 通过 43 文件、464 测试。复核 PDF/邮件 20/5 MiB 限制与解析清理、规则与资料检索、剪藏公开链接及快照校验、合并与备份、同步冷却和离线图片流取消。未发现需改动的确定性回归。未验证任意畸形 PDF 的最坏解析时间。

### W2 补查与修复

在 W3/W4 回归期间补查导入边界，三个新测试在修改前全部失败。错误补位 YQ= 被静默解码，20 MiB 加一字节的 PDF 仍进入解析器，子进程通信中断会直接抛出异常。现在先验证补位和解码字节数，再为文件分配缓冲区，保留合法无补位输入与换行。发送失败走统一清理路径，解除计时器并结束进程。现有 60 秒超时和页面关闭取消仍生效。

- tests/r35/pdf-import.test.ts 与 tests/r34/local-doc-pdf-eml.test.ts 合计 15/15 通过。错误输入不写数据库，恰好 20 MiB 仍可交给解析器。实测日志在 artifacts/r44/w2/boundary-before.log 与 boundary-after.log。
