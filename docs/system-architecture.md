# 系统架构、Electron 单栈与数据契约（System Architecture · v0.1.0）

> 更新日期：2026-12-15  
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
