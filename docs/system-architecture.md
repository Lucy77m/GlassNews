# 系统架构、Electron 单栈与数据契约

> 适用桌面 `v0.2.0`（待发布，Stage R44）：SQLite **v25**、Backup **v4**、MCP **51 工具 / 9 资源 / 7 提示词**，默认来源国内 30 个、全球合计 59 个。
> 带 Stage 或“增补”标记的小节是当时的记录，其中的版本与数量以[现行规范](../plans/SPEC.md)为准。

---

## 1. 整体分层架构

```mermaid
flowchart TD
    subgraph UI["Layer 1 · 亮色编辑大报前端 (React 19 + TypeScript + Tailwind v4)"]
        V1["实时热点 · 65% 头版 + 35% 实时流"]
        V2["平台与频道 · 报摊总览 / 单源精读"]
        V3["GitHub 开源 · 榜单 / 搜索 / README / Releases"]
        V4["关注与收藏 · 晨报 / 高亮 / 离线 / 备份"]
        V5["AI 研判台 (可选) · 多方研判 / 趋势推演 / 预测复盘"]
        X["全局快捕 Ctrl+Shift+G + Ctrl+K + PNG/MD 导出"]
    end

    subgraph Bridge["Layer 2 · 沙盒 Preload & IPC 契约层"]
        IPC["contextBridge 白名单 IPC（保留全部既有通道）"]
        IMG["本地图片代理 backend:proxy-image"]
        KEY["OS safeStorage 凭据加密 (可选 AI Key / GitHub PAT)"]
    end

    subgraph Core["Layer 3 · Electron 主进程单栈 (TypeScript + node:sqlite + Electron net.fetch)"]
        NET["双网络模式路由 cn-direct ↔ global · 代理与合规"]
        ADP["免费热榜/RSS/官方适配器 · 单源隔离/冷却/健康遥测"]
        CLU["零 AI 同题聚类 · 8 档分类 · 重算保护 · FTS5 同步"]
        RDR["三层阅读 (@mozilla/readability + linkedom + WebContentsView)"]
        SVC["晨报 / 高亮 / 离线 / 笔记库 / 备份恢复 / 更新 / Swarm 推演"]
    end

    subgraph Store["Layer 4 · 本地持久化"]
        SQL["userData/glassnews.db (SQLite WAL · schema v15)"]
        FILES["settings.json / credentials.enc / workspace / offline-media / backups"]
    end

    UI --> Bridge --> Core --> Store
```

---

## 2. 技术栈锁定（Electron 主进程单栈）

| 维度 | 正式方案 | 说明 |
| :--- | :--- | :--- |
| 运行时 | **Electron 45 + TypeScript + React 19 + Vite** | 单仓库桌面端；`src/mobile/` 冻结 |
| 数据库 | **Node 内置 `node:sqlite`（WAL）** | 零 Python/uv/Python SQLite 绑定，安装包开箱可用 |
| 网络 | **Electron `net.fetch`** | 天然兼容系统代理与自定义代理，单源超时隔离 |
| 正文清洗 | **`@mozilla/readability`（Apache-2.0）+ `linkedom`（ISC）** | 主进程输出结构化 `ArticleBlock[]`，无原生依赖 |
| 样式 | **Tailwind CSS v4 + `@layer` 隔离** | `globals.css` 组件样式全部位于 `@layer gn-components` |
| 更新 | **`electron-updater`（MIT）** | 默认 GitHub Releases 通道 `https://github.com/Lucy77m/GlassNews`（最高优先级 `GLASSNEWS_UPDATE_FEED_URL`，打包态仅放行 loopback；`GLASSNEWS_DISABLE_UPDATE_CHANNEL=1` 显式关闭；开发态停在 `dev`）；便携版只查不覆写 |

---

## 3. Zero-AI First 核心链路

1. **双网络模式**：`cn-direct` 仅调度国内实测稳定源；`global` 叠加海外公开源；`tests/fixtures/sources-probe.json` 锁定 89 源基线。
2. **单源隔离容错**：超时/冷却/熔断更新 `source_adapters_state` / `feeds`，保留上次成功缓存；单源失败不拖垮总列表；`feed_sources` 关联订阅归属。
3. **零 AI 聚类与分类**：中文 bigram + 英文/数字/实体加权 + 72h 候选窗口 + 本地译文索引；8 档分类（含独立「AI 圈」跨板块聚合与体育）；重算保留用户关联议题，事务内更新 FTS。
4. **三层应用内阅读**：纯净增强 → 富媒体卡片与关联报道 → `WebContentsView` 原貌网页（`sandbox:true`、`contextIsolation:true`、`nodeIntegration:false`、`webSecurity:true`、`persist:reader-web`；严禁后台采集读取分区 Cookie）。
5. **免费直译与 AI 精译**：默认 `free-direct` 多路免 Key 自动降级 + 本地缓存；按需切换 BYOK/DeepL/Ollama 精译重译。
6. **可选 AI 增强**：统一 `settings.byok.slots`（`fastDebateModel` / `translateModel` / `reportModel` / `swarmAgentModel`）；密钥仅入 `safeStorage`，事实论断绑定真实 `SourceItem` ID 与 URL；模拟推演与访谈永久标记「模拟推演 · 非真实发言」。

---

## 4. SQLite 数据契约（v14 起的核心表）

- **核心新闻**：`sources`（来源、分类、AI 标签、热度、`source_label`、`network_tier`、`culture_tags_json`）、`topics`（专题、摘要、分类、`is_ai_related`、`ai_tags_json`、`has_debate`、`has_swarm`）、`topic_sources`、`topic_snapshots`、`topic_changes`、`article_cache`。
- **采集与健康**：`feeds`、`feed_sources`（独立订阅归属）、`current_board`（最近成功榜单）、`source_adapters_state`（遥测/条件请求验证值/冷却）。
- **逐出保护与身份**：`workspace_state`（追踪/置顶/收藏/胶囊等）、`manual_save` 与 `manual` 兼容保护、`topic_identity_map`（主进程分配身份，歧义人工处理）、`briefing_article_refs`（晨报自动缓存引用）。
- **检索与队列**：`search_index_docs` + FTS5 `trigram`、`index_pending`（触发器事务记录变动，查询前补齐）。
- **推演与访谈**：`swarm_runs`（`payload_json` 含 seed/timeline/steps/brief/predictions/fork；`parent_run_id`、启动自愈、历史上限）、`swarm_interviews`（按 `(run_id, cohort_id)` 存储）、`interview_failed_usage`（失败/越界 Token 用量，用于回读与透明计费）。
- **R15 生命周期与自动化（v14 纯增量）**：`sources` 新增 `first_seen_at / last_seen_at / consecutive_runs / best_rank / prev_rank / rank_delta` 生命周期列；新表 `source_rank_history`（单源排名观测，按 `source_id` 最多保留最近 96 条）、`rule_matches`（`(rule_id, entity_kind, entity_id)` 幂等命中）、`webhook_deliveries`（去重键与投递审计）；旧 v13 库通过 `ensureColumn` + `CREATE TABLE IF NOT EXISTS` 幂等升级并回填存量行，`schema_meta.version = '14'`。
- **保留期与备份**：自动离线内容至少 90 天且受最后一份关联晨报保护；用户主动固定/批注/历史归属优先。`retentionDays` 同步清理超期排名历史、规则命中与投递日志（投递日志至少保留最近 500 条 / 30 天）。
- **备份 v4**：单文件 JSON，保留工作台、新闻证据、来源、引用、推演父子与访谈；读取兼容 v1–v4；绝不包含密钥、Webhook URL/Token/Secret、Cookie、`persist:reader-web` 会话、离线正文或图片（导出时 `hasSecretConfigured` 强制 `false`）；恢复前刷写队列、预检、确认并写 `.bak` 回滚副本。

---

## 5. Windows 桌面壳与安全边界

- **身份与图标**：`electron/windows-shell.ts` 三态 AUMID：安装版 `com.glassnews.app`、便携版 `com.glassnews.app.portable`、开发态 `com.glassnews.app.dev`；主窗与快捕窗绑定 `setAppDetails`；启动时清理指向失效 `%TEMP%` 路径的开始菜单 `.lnk`，绝不误删正常安装快捷方式。
- **便携边界**：禁用开机自启写入（避免 `%TEMP%` 路径进入注册表）；更新只查不覆写；重启使用 `PORTABLE_EXECUTABLE_FILE`。
- **桌面可靠性**：单实例锁、原子窗口几何记忆、系统托盘与关闭策略、后台定时同步、2 MiB 脱敏轮转日志、渲染窗 CSP。
- **IPC 与隐私**：`contextBridge` 白名单暴露；零遥测、零云账号、零官方服务器；更新与外部请求遵循代理配置。

---

## 6. 模块边界与行数上限

| 模块 | 约束 |
| :--- | :--- |
| `electron/main.ts` | 应用生命周期/窗口/托盘接线，≤ 350 行 |
| `electron/backend-service.ts` | 后端兼容门面，≤ 250 行 |
| `src/app/App.tsx` | 应用壳与路由，≤ 450 行 |
| 正文阅读器 | ≤ 500 行 |
| 信源设置容器 | ≤ 420 行 |
| `src/views/swarm/SwarmView.tsx` | ≤ 380 行 |
| `src/mobile/` | 严格冻结，`git diff -- src/mobile/` 为空 |

---

## 7. R11 收口与 ADR 决策（已吸收）

- **备份 v4**（[adr/r11-backup.md](adr/r11-backup.md)）：仅存 ID 无法回溯关联证据；v4 替换工作台同时保留新闻、合并证据并处理冲突；验证空库及已有库回读。
- **主题身份迁移**（[adr/r11-identity.md](adr/r11-identity.md)）：双端各自分配 ID 造成悬空引用；主进程统一分配身份，旧记录只合并唯一匹配，歧义人工处理；验证引用与重复迁移。
- **核心术语基线**：专题身份由主进程分配；关联证据包括来源、引用和历史；手动快照兼容 `manual_save` 与 `manual`；离线固定由用户主动发起，晨报缓存随最后一份关联晨报到期；成功同步至少有一源成功或确认未变化；合成推演内容必须显式标记「模拟推演 · 非真实发言」。
- **实测与延后项**：详见 [plans/archive/HISTORY_R0_R11.md](../plans/archive/HISTORY_R0_R11.md)。大模块拆分、非错误风格告警、容量压测、四纸面键盘焦点矩阵、正式签名与升级卸载矩阵延后至 v0.1.x。


---

## 8. R14 架构增补（`0.1.1` 开发态）

### 8.1 双网络会话与单源路由（`electron/backend/source-routing.ts` / `net-client.ts` / `source-connectivity.ts`）

- 双 Electron session 分区：`glassnews-net`（自定义代理或系统策略）与 `glassnews-direct`（显式 `setProxy({ mode: 'direct' })`）。
- `resolveSourceRoutePlan()`：未配置代理或目标为本机回环/私网/局域网 → 仅直连无 fallback；已配置代理时按 `sourceProxyModes[id|url]`（缺省 `auto`，按 `networkTier` 选首选）与另一通路互为唯一备选。
- `shouldFailoverRoute()`：仅 timeout / network / TLS / 连接重置 / DNS 等传输层错误允许单次切换；`NetHttpError`（4xx/5xx）与 `parse_empty` 恒不切换；开关诊断不改写已保存设置。
- `domain-guard.ts`：公开热榜适配器 `EXPECTED_SOURCE_DOMAINS` 白名单校验协议（仅 http/https）、拒绝本机私网主机并计数拦截；Hacker News 等合法外链聚合源显式 `allowExternal/openRedirect`。

### 8.2 原貌网页双语与静音（`reader-bilingual-runtime.ts` / `reader-bilingual.ts` / `reader-webview.ts`）

- `persist:reader-web` 沙箱参数不变；脚本仅经 `webContents.executeJavaScriptInIsolatedWorld(1003, …)` 注入，网页主世界无法访问，不暴露任何 IPC/Node/密钥。
- 运行时以 `createElement('span') + textContent` 写入纯文本译文，跳过 `code/pre/nav/footer/` 自身节点与过短/数字/目标语言文本；视口内块优先，滚屏增量派发；`restore()` 彻底移除注入节点与标记。
- 调度器以 generation token 作废导航/还原/切换引擎后的在途批次；按 `(engine, model, targetLang, textHash)` 缓存，相同文本在途合并；默认 `free-direct`，`byok-llm` / `deepl` 仅手动切换且需已配置模型。
- 媒体静音：监听 `media-started-playing` / `media-paused` 维护 `audible`，`toggleMute` 切换用户静音偏好，隐藏窗口时始终强制静音。

### 8.3 四语 i18n（`src/i18n/` / `electron/i18n-main.ts`）

- 强类型 `UiLocale = zh-CN | en-US | ja-JP | ko-KR`；四份词典约束为同一 `I18nKey` 键集，`tests/r14-i18n.test.ts` 强制键集等价、无空串与 `{placeholder}` 一致。
- `SettingsV1.appearance.language?: 'system' | UiLocale` 可选字段；`applySettingsToDocument` 同步 `<html lang>` 与 `data-locale`；主进程托盘与应用菜单走 `electron/i18n-main.ts`。
- 免费直译目标语言新增 `ko`（Microsoft `ko` / Google `ko` 映射）。

### 8.4 本地零 Key MCP / CLI / Agent Skill（`electron/mcp/`、`cli/index.ts`、`skills/`）

- `tools-registry.ts` 为单一事实源：4 Resources + 19 工具（12 只读 / 5 写 / 2 AI）；`protocol.ts` 实现 MCP 2025-03-26 JSON-RPC 2.0（stdio 逐行帧与 Streamable HTTP POST）。
- `core-service.ts` 纯 Node 直读 `node:sqlite`（WAL + `busy_timeout=5000`）与 `settings.json`，提供只读查询、正文清洗读取、免费直译；写/同步/AI 动作受 `SettingsV1.agentApi.allowWrites / allowAiExecution`（默认 false）门控，独立模式返回 `DESKTOP_REQUIRED`，持有令牌时可桥接桌面回环端点。
- `loopback-server.ts` 默认关闭、仅监听 `127.0.0.1`（拒绝 `0.0.0.0` 等）、拒绝任何 `Origin` 头请求、Bearer Token 经 SHA-256 归一后 `timingSafeEqual` 常量时间比较；`/api/v1/health` 免鉴权且不含敏感信息。
- Token 以 `safeStorage` 加密写入 `credentials.enc` 键 `local-agent-token`，不进入 `settings.json`、日志、备份 v4 或凭据摘要列表；所有工具输出经 `redaction.ts` 递归硬脱敏。
- `cli/index.ts` 构建为 `out/cli/glassnews.mjs`（`bin.glassnews`），支持 `glassnews mcp` 与全部子命令、统一 JSON 信封 `{ ok, data, error }`；`skills/glassnews-assistant/` 文档由 `scripts/generate-skill-docs.mjs` 自动生成并以 `pnpm verify:skill-sync` 校验，`scripts/pack-skill.mjs` 产出 `release/glassnews-skill-0.1.1.zip`。

### 8.5 三端打包与分发准备

- `electron/app-menu.ts` 仅 macOS 挂载原生菜单，Win/Linux 保持无原生菜单栏；`electron-builder.yml` 新增 macOS dmg（arm64/x64、`publish: null`、`icon: build/icon.icns`），保留已验证的 win 与 linux 目标；`.github/workflows/ci.yml` 为 Windows/Linux/macOS 三端非发布矩阵；签名策略与分发模板见 [CODE_SIGNING.md](CODE_SIGNING.md)。

### 8.6 持久层零破坏兼容

- R14 新增配置仅以可选字段加入 `SettingsV1`（`sources.sourceProxyModes`、`appearance.language`、`agentApi`），旧 `settings.json` 与备份导入自动补默认值。SQLite 在 R14 期间保持 v13、备份 v4；R15 起 SQLite 纯增量升级至 **v14**，备份继续 v4。

---

## 9. R15 架构增补（`0.1.1` 开发态）

### 9.1 生命周期与扩散雷达（`src/contracts/lifecycle.ts` / `electron/backend/lifecycle.ts`）

- 同步事务批在写入 `current_board` 前读取上一轮在榜集合，维护 `consecutive_runs`（离榜重登重置为 1）、`prev_rank`、`rank_delta = prev - current`（上升为正）、`best_rank`、`first_seen_at`、`last_seen_at`；`source_rank_history` 仅在排名变化或距上次观测 ≥ 10 分钟时写入并裁剪为每源 96 条。
- 零 AI 确定性徽章：`new`（首次发现 ≤ 120 分钟或首轮 ≤ 180 分钟）、`surging`（`rankDelta ≥ 5` 或 2h 内新增 ≥ 2 平台）、`evergreen`（`consecutiveRuns ≥ 6`）。
- `backend:topic-timeline` 返回跨平台扩散跳跃序列（按平台首次出现时间排序、接力偏移分钟、中外首发传导时差）与各源排名折线；`backend:burst-radar` 返回 24h 分时段热力矩阵与飙升/新上榜/跨平台/中外时差 4 榜。实时热点内以双态切换呈现，不增加左侧导航条目。

### 9.2 规则引擎与 9 通道 Webhook（`src/contracts/automation.ts` / `electron/backend/rule-engine.ts` / `webhook-formatters.ts` / `webhook-dispatcher.ts`）

- `SettingsV1.automation?: AutomationSettings` 仅存非敏元数据（规则、渠道类型/名称/触发/静默时段/选项）；Webhook URL、签名密钥、Auth Header 仅经 `safeStorage` 存 `credentials.enc` 键 `webhook-secret:<channelId>`。
- 规则条件支持 `matchMode: 'all' | 'any'` 与关键词/排除词/平台/分类/最低热度/跨平台数/温差/生命周期状态；动作含动态智能频道（可钉侧栏）、置顶加亮、静默屏蔽、自动收藏、自动离线正文（守卫 `offlineMediaLimitMb`）、桌面提醒、Webhook 推送；`rule_matches` 幂等落盘并对新命中触发副作用。
- 9 通道原生负载零依赖（`node:crypto`）：飞书卡片/HMAC、钉钉 Markdown/HMAC、企业微信 Markdown、Telegram HTML 转义、Bark、ntfy Headers、Discord Embeds、Slack Blocks、通用 JSON + `X-GlassNews-Signature-256`。
- `validateWebhookEndpointUrl` 仅放行 `https://` 与显式本机 `http://127.0.0.1 / localhost / [::1]`，硬拒绝 `file:`/`javascript:`/`data:`/`169.254.169.254`/`0.0.0.0` 等；`webhook_deliveries` 持久化去重（重启不重推）、静默时段、单渠道冷却（≥ 30s）、12s 超时传输错误最多重试 1 次；所有输出与错误经 `redaction.ts` 脱敏。

### 9.3 可选专业源包（`src/contracts/source-packs.ts`）

- 4 套默认关闭源包：`ai-research`（arXiv cs.AI/cs.CL/cs.LG + `hf_papers`）、`macro-markets`（`polymarket` + 美联储/SEC/ECB 官方 RSS）、`dev-security`（Lobsters/Cloudflare Blog/CISA）、`east-asia-jp-kr`（Hatena IT/NHK/GeekNews）；`hf_papers` 与 `polymarket` 为只读公开 API 适配器并登记 `expectedDomains`（`huggingface.co` / `polymarket.com`）。
- `SettingsV1.sources.{enabledSourcePacks, disabledPackSources}` 可选字段；纯国内默认 27 源，全球默认共 56 源；`probe:sources` 覆盖全部源包，先实网全绿再锁表。

### 9.4 暖炭黑墨纸面与跟随系统（`src/styles/palette.ts` / `globals.css` / `desktop-ipc.ts`）

- 第 5 套纸面 `charcoal-ink`（`isDark: true`，暖炭底 `#131312` / 纸面 `#1E1D1A` / 象牙墨字 `#ECE8E0` / 古铜金 `#C99E61`，WCAG AA ≥ 4.5:1）；`getLightGlassCardOptics` / `getExportLightOptics` 按主题返回烟熏矿石玻璃参数。
- `SettingsV1.appearance.{followSystemDark?, preferredLightTheme?}` 可选默认 `false` / `studio-white`；`desktop:sync-window-theme` 同步窗口 `setBackgroundColor` 与 `nativeTheme.themeSource`；渲染层监听 `prefers-color-scheme` 热切 `data-paper` 与 `<html class="dark">`；`globals.css` 浅色 inset 阴影统一为 `--inset-highlight` / `--inset-shadow` token。

### 9.5 四语全视图与 Agent/MCP 扩展

- 四语词典按域拆分（`common / pulse / channels / watchlist / github / aiDesk / settings / modals`），`zh-CN` 仍为键名单一事实源；`scripts/check-i18n-coverage.mjs`（`pnpm verify:i18n`）静态校验词典与活跃桌面 TSX 0 漏译。
- `McpAccessLevel` 扩展 `'webhook'`；`AgentApiSettings.allowWebhookPush?: boolean`（默认 `false`）；`tools-registry.ts` 扩展至 25 Tools / 4 Resources（17 只读 / 5 写门控 / 1 Webhook 门控 / 2 AI 门控）；`send_webhook_digest` 禁止 URL 参数（`src/contracts/webhook-push.ts` 严格白名单 `channelId/title/summary/items`，条目仅 `title/url/summary` 且 URL 仅 `http:`/`https:`，最多 8 条）、仅限已配置启用 `channelId`、每渠道 15s 冷却、强制速率限制与 `webhook_deliveries` 审计（去重键 `agent:<channelId>:<nowMs>:<hex>`）。
- `electron/mcp/webhook-push.ts` 的 `createAgentWebhookPushController` 在 `callTool` 层与控制器层双重校验 `allowWebhookPush`、渠道凭据与服务端 `validateWebhookEndpointUrl`，复用 `sendManualDigestToChannel`（`force: true, cooldownMs: 0`）发送，返回值仅含渠道名/类型/结果状态/时间/摘要标题与条目数，错误经 `redactSensitiveText` 脱敏；错误码 `WEBHOOK_DISABLED / WEBHOOK_RATE_LIMITED / WEBHOOK_DELIVERY_FAILED / CHANNEL_NOT_FOUND / CHANNEL_DISABLED / CHANNEL_NOT_CONFIGURED / INVALID_ARGUMENT`。
- `list_webhook_channels` 仅返回渠道非敏元数据、`maskedEndpoint`、安全选项（仅 `barkLevel/ntfyPriority/useProxy`，不含 `telegramChatId/ntfyTopic/barkGroup`）与投递统计；`listCredentialSummaries()` 跳过 `local-agent-token` 与 `webhook-secret:*`，`clearAllCredentials()` 不误删这两类键；`redaction.ts` 将 `hasSecretConfigured` 列为安全布尔指标。
- CLI 新增 `timeline / burst / rules / packs / webhooks / push` 子命令映射，`skills/glassnews-assistant/` 的 `SKILL.md` 与 `references/tools-and-cli.md` 由 `scripts/generate-skill-docs.mjs` 生成并经 `pnpm verify:skill-sync` 校验（25 tools / 4 resources），Webhook 推送前强制要求先取得用户确认。

## Stage R16 持久层

SQLite v15 增量记录来源观测、事件进展、确认与排除。备份 v4 保存主线设置。

## Stage R17 持久层与头版服务

SQLite v16 增量新增 `report_revisions`（事件/来源/观测序号/标题/公开导语/时间依据/内容键）与 `report_revision_stats` 触发器汇总，并为 `sources` 增加 `time_basis` / `source_updated_at`、为 `topic_observations` 增加 `excerpt` / `time_basis`。适配器时间策略集中在 `electron/backend/time-provenance.ts`；版本写入见 `report-history.ts`；确定性差异引擎见 `report-diff.ts`；主进程头版服务 `front-page.ts` 经 `electron/ipc/front-page-ipc.ts` 暴露只读 `backend:get-front-page-overview` / `backend:get-report-difference`，preload 挂载 `frontPage` 桥。不新增 AI 调用与外部网络请求，备份保持 v4。

## R29 与 R34 持久层（现行基线 v25）

- **v24**：`sources` / `topics` 增加 `ai_circle_tier`；`search_index_docs.fts_rowid` 让删除按主键定位。
- **v25**：重建 `local_imported_docs`，保留全部旧行，格式扩展到 PDF 与 `.eml`，增加作者、发布时间、页数和来源信息；`article_highlights` 增加间隔回顾字段。
- v13–v24 的旧库都能直接升级。迁移前保存 `pre-v25` 快照，滚动保留 2 份。

## Stage R18–R24 持久层与恢复契约（当时基线 v23）

- 增量迁移链：v17 溯源/传闻 → v18 选题单 → v19 网页监测/搜索源/副驾驶 → v20 生态同步/播客/周报/向量缓存 → v21 外部评论缓存与双轨源包列 → v22 阅读历史/已存搜索/纠偏/本地导入文档 → **v23 `stability_events`（≤500）与 `health_snapshots`（≤400）**；所有旧库 v13–v22 幂等升级。
- 启动顺序：`recoverPendingRestore()` → `prepareDatabase()`（迁移前快照 / `quick_check` / 损坏库恢复对话 / 失败标记）→ 崩溃守卫与哨兵 → 后台同步与 IPC。损坏库经用户确认恢复最近自动备份后保留当前损坏副本并**继续启动**；迁移失败回退 v22 快照后退出并在下次启动重试迁移。
- 稳定性边界：事件与健康采样仅存本机，不进 Backup v4、不进 MCP 输出；诊断包只读脱敏摘要；Migration 前快照使用 `wal_checkpoint(TRUNCATE)` 后安全复制（失败回退 `VACUUM INTO`），滚动保留 2 份。
- R24 新 IPC 统一经 `electron/ipc/r24-stability-ipc.ts` 注册，`electron/main.ts` 312/350 行；`SettingsV1.maintenance.autoRetention`、`SettingsV1.stability.crashRecovery`、`SettingsV1.appearance.motion`、`SettingsV1.appearance.uiScale` 均为带默认值的可选字段；MCP 保持 51 Tools / 9 Resources / 7 Prompts。
- 跨语聚类完全离线：`electron/backend/clustering-xlingual.ts` + `data/bilingual-entities.json`（3328 条）/`bilingual-event-verbs.json`，仅中英标题组合进入新分支，`zh-zh`/`en-en` 路径与冻结 600 对阈值不变。
