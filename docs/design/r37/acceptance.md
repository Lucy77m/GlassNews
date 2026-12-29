# R37 验收 · 收得进

基线 `main@ff70999`。只做本地验证，原始记录在 `artifacts/r37/`。未实测记 `NOT_RUN`，未达标记 `WARN_NOT_MET`。[计划](implementation-plan.md) · [交接](spec-handoff.md)

| 项目 | 通过标准 | 状态 |
| --- | --- | --- |
| W0 | 核对基线、冻结清单与文档账本，静态与移动基线通过 | `PASS` |
| W1 | 协议校验、回环桥安全边界、凭据脱敏/剥离、本地文档分页与筛选 | 待实施 |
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
