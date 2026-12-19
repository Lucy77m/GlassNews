# R27 简报：彻底审阅修复阶段

R26 收口后（本地 `main` 基线 `1fc25bf`），GlassNews 主干防线（凭据隔离、沙箱开关、CSP、行数/红线门禁）均在位，但审阅发现风险集中在"防线之间的缝"：Electron 会话未注册权限/下载处理器、SSRF 只做主机名字面校验而无 DNS 解析后复核、更新器关闭代码签名校验、CLI/MCP 以读写方式打开 SQLite 并吞掉错误、CI 并发运行计时敏感测试且遗漏多道既有门禁；另有设置损坏静默重置、读者代理应用失败缓存错位、未捕获异常不计入崩溃断路器、启动全表更新、回源环（loopback）MCP 缺少 Host 白名单与鉴权限速等中危问题。

R27 的目标是：在 W0 完成 5 轨补审并立账（预置 18 条 + 新发现 51 条，含 0 条新 P0），随后按 W1 → W2 → W2.1（重做 W0，五轨只读补审与立账）→ W2.2（重走 W1 安全修复与验收）→ W2.3（重走 W2 数据层、MCP/CLI、设置与并发修复及验收）→ W3 → W4 → W5 → W6 在本地 `main` 分波执行，将 P0/P1/P2 全部清零、P3 登记入账，并重跑全量双端门禁收口。严禁放宽任何阈值、行数/性能/React Doctor 门禁或冻结质量基线。

这一轮严格零发布：版本保持 `v0.1.1` 开发态，SQLite 保持 schema v23，Backup 保持 v4，MCP 保持 51 Tools / 9 Resources / 7 Prompts，既有 IPC 通道名不变，Android 保持精确 7 项权限，不生成 `release/r27/`，不 push / 不打 tag / 不建 Release。详见[交接](spec-handoff.md)、[实施计划](implementation-plan.md)、[验收账本](acceptance.md)。
