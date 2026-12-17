# ADR: Stage R19 MCP Prompts 协议扩展与证据绑定可选 AI

- **状态**：已锁定（Accepted）
- **日期**：2026-12-17

## 背景

外部 Agent（Claude Desktop / Codex / CLI）需要不仅能读取 GlassNews 选题单与证据包，还能直接调用标准化的防幻觉创作/核查 Prompt 模板；同时桌面端需要开箱即用的确定性草稿自检，以及按需触发、严格绑定真实证据的可选 BYOK/Ollama 起纲与事实核查。

## 决策

1. **MCP 工具与资源面（33 Tools / 5 Resources / 4 Prompts）**：
   - 新增 3 个只读工具：`list_dossiers`、`get_dossier_packet`、`build_creator_brief`；
   - 新增 2 个写门控工具（受 `agentApi.allowWrites` 门控且默认关闭）：`save_dossier`、`export_dossier_to_vault`（严禁接受任意路径，仅落盘已绑定 Vault 的 `Dossiers/`）；
   - 新增 Resource：`glassnews://dossiers`；
   - 在 `protocol.ts` 的 `initialize` 声明 `capabilities.prompts = { listChanged: false }`，实现 `prompts/list` 与 `prompts/get`，提供 `wechat_article`、`bilibili_script`、`xiaohongshu_cards`、`fact_check_dossier` 4 个标准 Prompt，注入脱敏后的真实证据包与零幻觉/时间诚实/传闻风险硬规则。
2. **零 AI 确定性自检**：`src/lib/dossier-self-check.ts` 确定性核对引用标号越界、草稿中未在证据包出现的数字/日期、涉及 `unverified`/`debunked` 议题未附风险提示、以及对 `unknown` 时间信源断言发布日期的风险。
3. **证据绑定可选 AI**：`electron/backend/dossier-ai-runner.ts` 复用 `callStructuredProvider` 与 `byok.slots.reportModel`，受 `AbortSignal` 中止控制与 `dossierTokenBudget` 硬上限约束；对 `citedSourceIds`/`citedHighlightIds` 执行白名单校验，编造 ID 剔除并降级 `needs_verification`，输出必带「AI 辅助草稿 · 请人工复核」标识，全部测试使用本地 Mock，零真实付费模型调用。
