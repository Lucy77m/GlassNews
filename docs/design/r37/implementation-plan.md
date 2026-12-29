# R37 实施计划 · 收得进

2026-12-29 从本地 `main@ff70999` 继续。用户授权按 W0–W5 全自动闭环推进并分波本地提交，严格零发布，移动端绝对冻结。入口见[简报](brief.md)、[交接](spec-handoff.md)、[验收](acceptance.md)、[ADR](../../adr/r37-browser-clipper-and-batch-capture.md)。

| 波次 | 交付与判定 |
| --- | --- |
| W0 | 核对基线、冻结清单（372 项）与文档账本，刷新 AGENTS/SPEC/CURRENT/INDEX/roadmap |
| W1 | `glassnews://clip` 升级、本机回环桥、Token 脱敏与 Backup 剥离、本地文档分页查询、2 条 `r37:*` IPC 与全量安全单测 |
| W2 | Chromium/Firefox MV3 零常驻权限扩展共享源码、纯 Node 构建脚本、权限与四语审计单测 |
| W3 | `QuickCaptureModal` 确认面板升级（摘录/意图/RSS/快照入本地文档）与设置页伴侣引导、定向单测与实窗 |
| W4 | 受控批量导入队列（≤20 文件、顺序可取消）与本地文档左侧栏（搜索/格式计数/50 条分页/入选题单）、性能与实窗 |
| W5 | 真实 Chromium 扩展端到端实测、全量串行终检、冻结哈希复核、账本收口与本地提交 |

## 风险与验证

1. **静默写入与静默联网**：协议链、回环桥与扩展均只预填 `QuickCaptureModal`；实窗验证确认前 SQLite 写入与外网请求为 0，回环桥只入待确认队列。
2. **本地端口与跨源风险**：DNS 重绑定、网页 Origin CSRF、错 Token、超大载荷、限流与 SSRF 逐项单测；只绑 `127.0.0.1`，全端点校验 Host/Origin/Token，失败无指纹并关闭连接。
3. **凭据泄露**：Token 只存 `safeStorage`，加入 `isProtectedVaultKey`、MCP 脱敏与 Backup v4 剥离，导出永不含口令且强制关闭状态。
4. **冻结与行数**：`main.ts` 达 314/315 行，0 行新增；`QuickCaptureModal.tsx` 达 333/340 行，新 UI 拆独立组件；不触碰全窗拖拽单文件规则与旧测试。
5. **PDF 并发与分页性能**：批量导入严格顺序逐个执行防 PDF 独立进程峰值；3,000 篇本地文档分页筛选 P95 ≤ 40ms；保持 `listLocalDocs()` 原接口。
6. **零打扰与诚实**：回环桥默认关闭；扩展只申请 4 项权限；不支持页面、超限、扫描件 PDF 与取消均如实提示；旧脚本禁改，150% DPI 结果单列。
