# 系统架构、Electron 单栈与数据契约（System Architecture · v0.1.1 开发态）

> 更新日期：2026-12-16（Stage R14 本地开发完成，暂不发布）  
> 本文档定义 GlassNews 的 **Zero-AI First + 100% Local-First** 技术架构、Electron 主进程单栈、SQLite v13 契约、双网络模式与可选 BYOK 路由边界。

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
        SQL["userData/glassnews.db (SQLite WAL · schema v13)"]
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

## 4. SQLite v13 数据契约

- **核心新闻**：`sources`（来源、分类、AI 标签、热度、`source_label`、`network_tier`、`culture_tags_json`）、`topics`（专题、摘要、分类、`is_ai_related`、`ai_tags_json`、`has_debate`、`has_swarm`）、`topic_sources`、`topic_snapshots`、`topic_changes`、`article_cache`。
- **采集与健康**：`feeds`、`feed_sources`（独立订阅归属）、`current_board`（最近成功榜单）、`source_adapters_state`（遥测/条件请求验证值/冷却）。
- **逐出保护与身份**：`workspace_state`（追踪/置顶/收藏/胶囊等）、`manual_save` 与 `manual` 兼容保护、`topic_identity_map`（主进程分配身份，歧义人工处理）、`briefing_article_refs`（晨报自动缓存引用）。
- **检索与队列**：`search_index_docs` + FTS5 `trigram`、`index_pending`（触发器事务记录变动，查询前补齐）。
- **推演与访谈**：`swarm_runs`（`payload_json` 含 seed/timeline/steps/brief/predictions/fork；`parent_run_id`、启动自愈、历史上限）、`swarm_interviews`（按 `(run_id, cohort_id)` 存储）、`interview_failed_usage`（失败/越界 Token 用量，用于回读与透明计费）。
- **保留期与备份**：自动离线内容至少 90 天且受最后一份关联晨报保护；用户主动固定/批注/历史归属优先。
- **备份 v4**：单文件 JSON，保留工作台、新闻证据、来源、引用、推演父子与访谈；读取兼容 v1–v3；绝不包含密钥、Cookie、`persist:reader-web` 会话、离线正文或图片；恢复前刷写队列、预检、确认并写 `.bak` 回滚副本。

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

- SQLite 维持 schema **v13**、备份 **v4**；新增配置仅以可选字段加入 `SettingsV1`（`sources.sourceProxyModes`、`appearance.language`、`agentApi`），旧 `settings.json` 与备份导入自动补默认值。
