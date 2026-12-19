# R27 交接：决策、边界与波次

唯一施工依据是[实施计划](implementation-plan.md)；本页只用于定位已锁定决策与验收证据边界。起点为本地 `main` 的 `1fc25bf`（R26 W6 收口提交），上一阶段实测见 [R26 验收](../r26/acceptance.md)。

| 决策 | 实施约束 | 验收证据 |
| --- | --- | --- |
| D1 修复范围 | 审阅 + 修复：**P0/P1/P2 全部清零，P3 登记入账**（W5 顺手处理 B-02 与 N-01 版本前置检查）；不升 schema v23、不增删 MCP 51/9/7、不改既有 IPC 通道名、Backup v4 不变、`SettingsV1` 仅带默认值的可选字段扩展。 | [验收账本](acceptance.md) 发现台账逐项销号；W6 卫生核对。 |
| D2 SSRF 解析后复核 | `electron/backend/dns-guard.ts` 在 `getBackendFetch` 统一咽喉与手动重定向每一跳接入；域名解析后**只拦** `127.0.0.0/8`、`::1`、`169.254.0.0/16`、`fe80::/10`、元数据地址、`0.0.0.0`/`::` 及其 IPv4-mapped/compatible 形式；**不拦** RFC1918 / `100.64/10` / `198.18/15`（兼容 Clash fake-ip/TUN）；DNS 失败交给 fetch 报错；代理路径不做本地解析；本机 Ollama / 本机 TTS / loopback WebDAV 经显式 `allowLoopback` 豁免；TOCTOU 残余风险写入 ADR。Android OkHttp 已具备解析后 IP 校验（W0 轨 D 核实），移动侧不新增改动。 | `tests/r27/dns-guard.test.ts`；`probe:sources --json` 244/244、`probe:comments` 12/12 不退化；ADR 记录残余风险。 |
| D3 权限与下载 | 默认拒绝；仅放行 `fullscreen`、`clipboard-sanitized-write`；`will-download` 默认取消并提示；`defaultSession`、`persist:reader-web`、捕获窗口会话一律安装策略；不得读取或改写该分区 Cookie。 | `tests/r27/session-permissions.test.ts`；`verify:r7`、`verify:r10` 串行实窗；四语提示键。 |
| D4 更新链 | **不引入代码签名**，只加固选项（`autoDownload=false`、`autoInstallOnAppQuit=false`、`allowDowngrade=false`、feed 白名单、sha512 校验）并用测试锁定；"无签名验证"进入风险账本与发版前置清单，记 `WARN_NOT_MET`（风险接受）；不改 `electron-builder.yml` 签名开关。 | `tests/r27/updater-hardening.test.ts`；[CODE_SIGNING.md](../../CODE_SIGNING.md) 发版前置清单。 |
| D5 计时测试 | 阈值一字不改；`vitest.config.ts` 默认 `maxWorkers=2` 并拆独立串行 `perf-serial` project；契约测试锁定断言文本哈希；新增 `pnpm test:perf`。 | `tests/r27/perf-assertions-locked.test.ts`；连续 3 次默认 `pnpm test` 全绿。 |
| D6 构建链漏洞 | 先试升级 `electron-builder` 并只 `--dir` 到临时目录验证，失败回退 `package.json` 与 `pnpm-lock.yaml` 并如实记 `WARN_NOT_MET`；新增 `scripts/audit-prod.mjs` + `pnpm audit:prod` 强制官方 npm 源。 | `audit:prod` 输出；临时目录校验后清理；不生成 `release/r27/`。 |
| D7 MCP/CLI | 读工具以只读方式打开数据库、不再设 `PRAGMA journal_mode=WAL`、返回明确错误码 `DB_BUSY` / `DB_UNAVAILABLE` / `SCHEMA_NEWER_THAN_SUPPORTED`；工具/资源/提示数量与名称不变。 | `tests/r27/mcp-db-errors.test.ts` 6 场景；`verify:skill-sync` 51/9/7。 |
| D8 读者代理失败 | **fail-closed**：`lastAppliedProxy` 仅在 `setProxy` 成功后赋值；失败重试一次，仍失败上报 `reader-web:state`（`proxy-failed`）并拒绝打开，给出重试入口。 | `tests/r27` 代理单测；`verify:r9`/`verify:r10` 实窗。 |
| D9 补审 | W0 按 5 轨补审并立账；D1–E 新发现并入对应波次；若发现新 P0 立即停止汇报。 | [验收账本](acceptance.md) W0 台账（0 新 P0）。 |
| D10 冻结资产 | `release/r16..r25/` 顶层哈希零变动；`plans/` 顶层仅 `SPEC.md` 与 `CURRENT.md`；`docs/assets/social-preview.miora` 保持原样未跟踪；不改 `D:/GlassNews-mobile` 与本地 `backup/*` 分支；冻结 600 对、R24 holdout 70 对、R25 封存集不偷看不打印不调参。 | W6 卫生核对与哈希比对。 |

## 不可违背硬红线与停止条件

1. SQLite schema v23、Backup v4、MCP 51 Tools / 9 Resources / 7 Prompts、所有既有 IPC 通道名、`SettingsV1` 仅可选字段扩展。
2. `src/components/liquid-glass/` 零 diff；同视口 `[data-glass-host] ≤ 8`；双尺寸静止/移鼠 WebGL2 绘制 = 0；新增 CSS 全部落入 `@layer gn-components`；不引入纯黑、霓虹、发光边框。
3. 性能、行数、React Doctor（0 error / 0 security / 0 a11y）门禁不得放宽；计时测试阈值一字不改；冻结聚类语料与留出集不偷看不调参。
4. Android 精确 7 项权限；`src/core/`、`src/mobile/` 零 Node/Electron 导入；移动首屏 JS ≤ 819,200 B。
5. 严格零发布：不 `git push`、不打 tag、不建 Release、不生成 `release/r27/`；版本保持 `0.1.1` 开发态；凭据、`.env`、令牌不读取不输出；React Doctor 一律加 `--no-telemetry --no-supply-chain --no-score`，官方分记 `NOT_RUN`。
6. 遇以下情况立即停止并汇报证据，不得猜测或降标绕过：任一冻结契约将被破坏；需要放宽任何阈值/断言；Android 清单出现第 8 项权限；解析后 SSRF 校验使默认源探针通过率下降且无法在不放宽规则下消解；修复需要升 schema 或改 MCP 工具集合；W0 发现新的 P0；需要读取/输出任何密钥、令牌、`.env` 或凭据。

## 波次顺序

严格按 **W0 补审与立账（只读 + 文档）→ W1 安全 P1 → W2 → W2.1（重做 W0，五轨只读补审与立账）→ W2.2（重走 W1 安全修复与验收）→ W2.3（重走 W2 数据层、MCP/CLI、设置与并发修复及验收）→ W3 前端/移动/Android → W4 测试/CI/依赖 → W5 P2 清零与 P3 登记 → W6 全量门禁收口** 在本地 `main` 分波提交（Author `Lucy77m`）。每波先 `pnpm typecheck` 与本波定向测试通过，先改台账再提交；实窗验证严格串行（不并发开窗）；命令优先 `pwsh.exe`，含嵌套引号/管道/多行/中文的命令写入 UTF-8 `.ps1` 后执行。证据与未实测项统一登记到[验收账本](acceptance.md)。
