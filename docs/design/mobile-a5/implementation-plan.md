# GlassNews · Mobile A5 波次与门禁

每波开头先更新台账和 [CURRENT](../../../plans/CURRENT.md)；每波完成在对话汇报实测和缺口，再进入下一波。测试原始输出归于本地忽略的 `artifacts/mobile-a5/`，不提交日志及生成产物。预先检查 `main` 与工作树的安全闸。

| 波次 | 开工与可验收的退出条件 |
| --- | --- |
| W0 | 核对两个原始输入及新批准的 `main`，只建精确本地备份引用；在未合并的精确源副本分支跑基线并区分缺项/既有红灯；补齐简报、交接、实施、验收、ADR 和 `verify:mobile:a5`（仅 A5 新测试）。不改业务代码。 |
| W1 | 在 `mobile` 先合 `main`。把脚本和四语入口取并集；保留桌面依赖钉子、供应链规范及移动原有运行能力，不引入新的依赖；锁文件从合意配置生成，不手拼。合并 preload/IPC 两边通道及 provider、评论缓存行为，保住 Desktop v23 / MCP 51/9/7 / Backup v4。逐项对照共享薄壳，附行为测试后重跑合并门禁。 |
| W2 | 只读审查并写 `audit-ledger.md`：严重度、位置、证据、影响、建议。覆盖安全/隐私、原生生命周期、密码与备份、真实信源、互通、性能与体验、无障碍与四语、未接线、测试与第三方依赖卫生。先向用户汇报 P0/P1 数量。 |
| W3 | 逐簇修 P0/P1 及证据确凿的 P2，每簇保留修复前失败、修复后通过的用例和独立提交；P3 留账。遇越界或无法裁决取舍先停问。 |
| W4 | 设置页四项收尾：关于、隐私、反馈和手动检查更新。四语、脱敏、HTTPS、首屏体积、行数、权限和依赖全部守住。 |
| W5 | 仅此波在 D 盘补模拟器与镜像、建手机/平板/折叠屏 AVD。跑 Espresso/Monkey、权限拒绝/恢复与旋转、截图、WebDAV/局域网/备份互通和公开源只读探针。镜像下载失败停报，不绕限制；真机手感/物理系统场景如实留 NOT_RUN。 |
| W6 | 全门禁与 Debug/Release/androidTest 构建、七权限双核验、体积和 R8 mapping、SHA-256、未签名产物交接；更新双端规范与手测清单。仅本波正式去掉旧 `src/mobile/` 冻结条款。 |
| W7 | 复查 desktop 干净、(已验证的) `main` 无新提交，确认 `mobile` 含此 `main` 后，执行本地 `--no-ff`；若出冲突或树不相同即停。跑 typecheck/build/移动 A1–A5/skill/i18n/Android Debug；保留分支与工作树，不推送标签或发布。 |

## W1 桌面语义审计重点

以 `dd19aa2` 对照两端变更。除了显式冲突文件，逐一核对 `mobile` 已提取共享核心的桌面文件；优先排查 `data.r23`、`local-sync-merge.ts`、`sync-engine.ts`、`local-sync-engine.ts`、`src/contracts/r21.ts`、`src/env.d.ts`。入口共存和文本不冲突不能替代回归测试。Desktop `electron/main.ts` ≤ 350 行、移动 `MobileApp.tsx` ≤ 350 行、`MobileReaderView.tsx` ≤ 450 行。W6 已将移动范围单列为双端规范，桌面光学目录继续冻结。

## 合并门禁矩阵

W0 / W1 / W6 都记录：`pnpm typecheck`；`pnpm exec vitest run --maxWorkers=2`（使用原断言，另列默认并发结果）；`verify:r17`、`r18`、`r20`–`r25`；`verify:mobile:a1`–`a4` 和新增 `a5`；桌面 `build`、`verify:i18n`、`verify:skill-sync`；`check-core-line-limits.mjs`、`check-redline-coverage.mjs`；`mobile:sync`、`test:e2e:mobile`；固定 React Doctor 0.9.23 本地诊断（外部评分未授权则 NOT_RUN）；Android Debug+JUnit、未签名 Release R8、设备脚本。

缺少命令或适用组件时，明确是该分支无此门禁，而不是通过。固定用例失败要保存原结果，不能用受控复核覆盖原失败。阶段新增用例只放 `tests/mobile-a5/`。Android 工具链、缓存与临时大文件在 D 盘，桌面真实窗口验证和包装不在 A5 范围内。
