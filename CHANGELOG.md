# Changelog

All notable changes to GlassNews are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-15

> GlassNews 首个公开正式版本（Windows x64 本地构建，未签名；HTTPS + `latest.yml` SHA-512 校验）。公开仓库：<https://github.com/Lucy77m/GlassNews>。

### Added

- **免费实时热点引擎（Zero-AI First）**：零注册、零登录、零 API Key 开箱拉取国内直连公开热榜/RSS；支持「纯国内直连 ↔ 全球全源」双网络模式、单源超时/冷却/熔断与真实健康遥测、89 源实网锁定表。
- **8 档分类与零 AI 聚类**：同题跨平台聚合、独立「AI 圈」跨板块聚合与顶部主题筛选、独立「体育」与文娱细分；重算保护用户关联议题并事务维护 FTS5 检索索引。
- **方案 B `4+1` 亮色编辑大报界面**：`实时热点`（65% 头版专题精读 + 35% 实时流）/ `平台与频道`（报摊总览卡片墙 ↔ 单源精读）/ `GitHub 开源`（零登录榜单、搜索、README 与 Releases）/ `关注与收藏` / 可选 `AI 研判台`；4 套矿石纸面、`220/56px` 侧栏、`44px` 融合顶栏与统一 `65/35` 中轴。
- **三层应用内阅读与翻译**：`@mozilla/readability` + `linkedom` 受控正文块、富媒体卡片与热搜关联全文、受控 `WebContentsView` 原貌网页模式（`persist:reader-web` 独立沙箱）；默认免 Key 多路免费直译并可一键切换 AI 精译/DeepL。
- **桌面个人工作台**：关注生命周期与变化日志、今日晨报与四类提醒、三色高亮批注、离线快照、本地笔记库直写、`Ctrl+K` FTS5 全库检索、`J/K/O/S` 键盘刷流、`Ctrl/Cmd+Shift+G` 独立快捕窗、2×/3× DPI 海报与 Markdown 导出。
- **按需可选 AI 增强**：多方研判（5 视角 `[S#]` 证据引用）、趋势推演 Swarm（三档深度、真实阶段进度与 Token 用量、真实中止、反事实分叉、模拟群体访谈与失败用量回读）、预测复盘 45° 校准曲线；所有模拟内容永久标记「模拟推演 · 非真实发言」。
- **本地持久层与备份**：Electron 主进程单栈（TypeScript + `node:sqlite` WAL + Electron `net.fetch`），SQLite schema **v13**；单文件工作台备份 **v4**（兼容读取 v1–v3，不含密钥/离线正文/图片，恢复前保留回滚副本）；OS `safeStorage` 凭据加密；零遥测。
- **Windows 桌面化与打包**：非提权每用户 NSIS 安装包与 Portable 便携版；单实例锁、窗口几何记忆、系统托盘与关闭策略、打包态开机自启、2 MiB 脱敏轮转日志、渲染窗 CSP、应用内检查更新（便携版只查不覆写）；三态 AUMID 隔离（安装版/便携版/开发态）与失效临时目录开始菜单快捷方式自愈。

### Changed

- **R13 开源公开与更新通道**：绑定 GitHub 仓库 `Lucy77m/GlassNews` 与 `electron-builder` GitHub publish 通道；应用内更新默认指向 GitHub Releases（`GLASSNEWS_UPDATE_FEED_URL` 保留最高优先级，打包态仅放行 loopback；`GLASSNEWS_DISABLE_UPDATE_CHANNEL=1` 可显式关闭）；新增 GitHub Actions CI、Issue/PR 模板与 `CONTRIBUTING.md`；双主题 SVG Banner、5 张 1440×900 实窗截图、`1280×640` 社交分享封面与双语 README 重构；`SECURITY.md` / `CHANGELOG.md` 转正。
- **R12 发版前收尾**：整合 `AGENTS.md` 与 `plans/SPEC.md` 为 v0.1.0 现行基线；刷新核心文档、双语 README 与 1440×900 实窗截图；新增本变更日志与 `SECURITY.md`；补齐 `package.json` 开源元数据。
- **仓库瘦身**：清理本地试包/截图/日志构建积压，删除历史遗留过程文档与零引用脚本；信源锁表迁移至 `tests/fixtures/sources-probe.json`；压缩 `plans/archive/` 为唯一里程碑总归档 `HISTORY_R0_R11.md`。
- **同步计数诚实化**：`saveSource` 逐项比对语义字段给出真实 `changed`，同步引擎不再把未变化条目计为 `updated`，仅在新增或真实变化时写快照。
- **交互与可靠性**：跨专题研判后台完成状态隔离、访谈可取消并回显失败用量、独立快捕窗先落盘失败可重试不丢输入、移除大库冷启动无上限全量预取与关注页全量变化读取、修复 `DualForkChart` 嵌套交互与 `ArticleToolbar` 悬空 Promise。

### Fixed

- 修复便携版触发系统通知后因错误 AUMID 指向已删除 `%TEMP%` 快捷方式导致 Windows 11 任务栏全部窗口图标变白纸的问题；便携版不再写入开机自启，快捕窗补齐图标。
- 修复访谈取消与解析失败场景下的错误码与 Token 用量透明度。
- 修复 R11 审阅发现的备份关联证据缺失、手动快照保护、强刷正文回退、同域 RSS 归属、索引待更新队列与频道排序一致性等问题。

### Security

- 强制 MIT 协议防火墙，不集成 GPL/AGPL 源码或绕过登录墙/反爬的侵入式爬虫。
- 原貌网页模式运行于独立 `persist:reader-web` 沙箱分区，分区 Cookie 不与后台采集共享。
- 备份文件与导出 Markdown 脱敏，不包含任何 API Key、Cookie、离线正文或图片；详情见 [SECURITY.md](SECURITY.md)。

[0.1.0]: https://github.com/Lucy77m/GlassNews/releases/tag/v0.1.0

