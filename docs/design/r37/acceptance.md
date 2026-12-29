# R37 验收 · 收得进

基线 `main@ff70999`。只做本地验证，原始记录在 `artifacts/r37/`。未实测记 `NOT_RUN`，未达标记 `WARN_NOT_MET`。[计划](implementation-plan.md) · [交接](spec-handoff.md)

| 项目 | 通过标准 | 状态 |
| --- | --- | --- |
| W0 | 核对基线、冻结清单与文档账本，静态与移动基线通过 | `PASS` |
| W1 | 协议校验、回环桥安全边界、凭据脱敏/剥离、本地文档分页与筛选 | `PASS`（16/16 定向单测） |
| W2 | 双浏览器 MV3 扩展权限白名单、四语等价、提取/构建审计 | 待实施 |
| W3 | 确认前零写库零外发，确认后稍后读/选题单/本地快照闭环与设置引导 | 待实施 |
| W4 | 顺序批量导入与取消、左侧栏检索/筛选/超 200 篇分页/入选题单与性能 | 待实施 |
| W5 | 真实 Chromium 扩展实跑、全量串行终检、冻结 0 差异与账本收口 | 待实施 |

## 已知基线

[R36](../r36/acceptance.md) 在 `ff70999` 本地收口：100% 缩放 R36 5/5、R9 8/8、R10 14/14、R21 40/40 全过，369 项冻结 0 diff，移动首屏 521,516 B；`verify-r7` 实网流式重排与 150% DPI 1px 舍入如实记 `WARN_NOT_MET`。R37 不发布、不使用用户数据库。

## 实测记录

### W0

- 起点 `main@ff70999` 工作区干净（`## main...origin/main [ahead 23]`，ahead 为本地提交、零推送）。核对了 `deep-link-service.ts`（`MAX_URL_LENGTH=2048`，`clip` 仅 `url/title`，公网校验完备）、`capture-ipc.ts`（`r23:local-docs-list/get/import/remove` 等）、`QuickCaptureModal.tsx`（333/340 行，已拆 `useCapturePanel`/`CaptureTarget`/`CaptureFields`）、`LocalDocsPane.tsx`（单文件选择）、`WatchlistRail.tsx`（本地文档子视图仅一行提示）、`settings-service.ts`（`isProtectedVaultKey` 与 safeStorage 密钥库）、`local-doc-importer.ts`（`listLocalDocs` 无分页）。
- `artifacts/r37/w0/frozen.txt` 覆盖 R36 全部 369 项并以当前哈希复算 0 差异，另纳入 `package.json`、`pnpm-lock.yaml`、`tests/r30/windows-native-and-drop.test.ts`，共 372 行（368 实际文件 + 4 缺席项）。
- 建立 R37 文档账本（简报/交接/计划/验收/ADR）并更新 `AGENTS.md`、`plans/SPEC.md`、`plans/CURRENT.md`、`docs/INDEX.md`、`docs/roadmap.md`。基线静态与移动构建结果见 `artifacts/r37/w0/*.log`。

### W1

- 新增 `src/contracts/r37.ts`、`electron/backend/public-url.ts`（纯 Node 公网 URL 校验，`deep-link-service.ts` 原导出保持兼容）、`electron/clipper-bridge.ts`、`electron/ipc/domains/r37-capture-ipc.ts`、`src/platform/r37-bridge.ts`；`electron/ipc/index.ts` 注册 `registerR37CaptureIpc`，`preload.ts` 暴露 `r37` 桥，`main.ts` 保持 314 行 0 行新增。
- `glassnews://clip` 升级：仅 clip 路由上限 4,096 字符（其余仍 2,048），`quote` ≤ 1,200 字符且禁控制字符，`intent` 严格白名单，`feed` 走公网 SSRF 校验；`DeepLinkRoute` clip 分支与 runtime 原始 URL 保留扩展字段，仍零写库零抓网。
- 本机回环桥默认关闭、仅绑 `127.0.0.1`、默认端口 47,621（可配 1024–65,535）；全端点强校 `Host === 127.0.0.1:<port>`、Origin 白名单（空或 `chrome-extension://` / `moz-extension://`，硬拒 http/https/null/file）与 `X-GlassNews-Clipper-Token`（常量时间比较），合法扩展 Origin 回显 CORS 与 `Vary: Origin`，仅放行扩展预检；`POST /v1/clip` 强制 `application/json`、载荷 ≤ 2 MB（超限 413）、快照 ≤ 1.5 MB、限流 15 次/分钟（429）、待确认队列 ≤ 20 条（超限 429），校验通过只入内存待确认队列并尝试聚焦主窗推送 `r37:clip-incoming`，退出经 `registerShutdownTask` 关闭。
- 配对 Token `clipper-bridge-token:default` 仅存 `safeStorage`（`gnc_` 前缀随机值），加入 `isProtectedVaultKey`、MCP 文本/载荷脱敏、Backup v4 `stripSecretsDeep` 强制 `enabled:false` / `hasTokenConfigured:false` 并剥离一切 token；`desktop.clipperBridge` 以可选字段接入设置模式/清洗（旧设置精确形状与旧单测不变，缺失时由 `resolveClipperBridgeSettings` 回落默认 `{ enabled: false, port: 47621 }`）。
- 本地文档导入器保留 `listLocalDocs()` 原 200 条接口，新增 `queryLocalDocsPage()` 支持 5 格式真实计数、标题/文件名/作者多词检索与任意偏移分页；`LocalDocImportInput` 新增 `sourceUrl`/`author`/`publishedAt`/`clipOrigin`，公网 URL、来源标签严格校验，出版时间仅接受明确 ISO 日期/时间，缺失或无效时不伪造 `published_at`，只在 `sourceMeta` 写 `capturedAt` 与 `sourceUrl`。
- 定向单测 `tests/r37/clipper-bridge-security.test.ts` 9/9 + `tests/r37/deep-link-and-local-docs-query.test.ts` 7/7 共 16/16 通过（错 Token 401、错 Host 403、网页/null/file Origin 403、扩展 Origin CORS/预检、错 Content-Type 415、非法载荷 400、超 2 MB 413、15/min 429、20 条队列上限、Token 轮换即时吊销、仅 127.0.0.1、Backup v4 零 token、MCP 脱敏、受保护保险箱键、230 篇文档超 200 条分页与筛选）。类型、四语、Skill 同步、设计变量、核心行数、红线、链接、桌面构建与移动构建通过；移动入口 `assets/index-3SDhg-9j.js` 521,884 B（≤ 819,200 B）；冻结 372 项 0 差异。
