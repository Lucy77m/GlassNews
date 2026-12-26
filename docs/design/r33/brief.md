# R33 简报 · 正文抽取提质 × 旧机性能瘦身 × 冷静阅读 × 分发收口（仅桌面）

> **状态：W0 立账已确认（2026-12-26），W1、W2 已完成定向验收，W3、W4 待实施。** 当前进度见 [CURRENT](../../../plans/CURRENT.md)，门槛见 [SPEC](../../../plans/SPEC.md)，边界见[交接](spec-handoff.md)，步骤见[计划](implementation-plan.md)，判定见[验收](acceptance.md)，决策理由见 [ADR](../../adr/r33-reading-extraction-and-desktop-performance.md)。
> 基线：`main@8273106`（`8273106533d75d0769a6d114f9a0ed79034da113`），即 R32 `v0.1.2` 桌面正式发布收口后的本地 `main`。桌面版本保持 `0.1.2`（R33 不提前改版本号发版），Android 伴侣端沿用 `v0.1.1` 签名 APK。

## 目标

在不增加注册/Key 门槛、不升 SQLite、不增 IPC、不动移动端的前提下，让老旧 Windows 家用电脑上的桌面端「正文更干净、启动更轻快、阅读更安静」，并把桌面分发清单与文档收口到可复用状态。

1. **正文抽取提质（W1）**：Pre-Readability 懒加载图片与 `<noscript>` 还原、噪点容器剥离、内置声明式高频站点配方、静态嵌入式 JSON 状态解析（禁 `eval`）、多候选确定性打分择优；支持用户单域名 `customSiteSelectors`；阅读器失败卡片提供「切换原貌网页 / 重试抽取 / 外部浏览器打开 / 配置本站正文选择器」直达闭环。
2. **旧机性能瘦身与轻负载模式（W2）**：默认消除启动 `listClusters` / 状态查询串行瀑布与重复 `listFeeds()`、延后启动告警检查至窗口后空闲拍、`WatchlistView` 懒加载与分包优化、`WebContentsView` 原貌网页闲置自动回收（默认 90s）、同步源任务完成间隙 `setImmediate` 让出与默认并发 6。可选 `desktop.lowLoadMode`（默认 `false`）开启 4 项真实可验证效果。
3. **冷静阅读模式（W3 前的 W2 同波交付）**：可选 `reading.calmMode`（默认 `false`），从设置 → 阅读（锚点 `reading-calm-mode`）与 `Ctrl+K` 命令面板一键切换，静默 4 类计数/热度角标噪音，保留「只看未读」、已读降权与 R30/R31 滚动续读。
4. **分发脚本与文档收口（W3）**：零依赖 `scripts/sync-packaging-manifests.mjs` 同步 Scoop / Winget / Homebrew 三份清单至 R32 已公开核验的 `v0.1.2` SHA-256，清除全部 `0.1.1` 与 `TO_BE_FILLED`；对齐 `CODE_SIGNING.md`、`DESIGN.md`、`roadmap.md`；补校 5 块非核心日语并同步总览文档。

## 现状与目标

| 维度 | 基线现状（`8273106`） | R33 目标 | 判定口径 |
| --- | --- | --- | --- |
| 正文抽取 | 单一路径 Readability 为主，部分站点懒加载图缺失或被 Cookie/推荐横幅干扰 | 多候选打分择优，110 字级 Cookie 短模板不误当正文；支持单域名自定义选择器 | 离线 HTML 夹具 + 可选只读抽样 |
| 启动查询 | `listClusters` 与状态查询存在串行等待，`listFeeds` 在切 view / 状态更新时重复触发 | `listClusters` 返回即刻提交首屏；消除冗余 `listFeeds()` | 单测 spy 计数 + 实窗 |
| 原貌网页进程 | 关闭后 `WebContentsView` 渲染进程长期驻留 | 默认 90s（轻负载 15s）闲置销毁并可无缝重开 | 假时钟单测 + 实窗重开 |
| 轻负载 / 冷静模式 | 无 | 各 4 项真实效果，非空壳开关 | 专项单测 + W4 实窗 |
| 包管理器清单 | 残留 `0.1.1` / `TO_BE_FILLED` | 对齐 `v0.1.2` 已核验 SHA-256，`--check` 通过 | 脚本 `--check` + 单测 |

## 硬边界（全程不可违背）

- **纯桌面端**：移动端暂停冻结直至用户指令解冻——`src/mobile/`、`android/` 全程 **0 diff**，严禁调用 Android Studio / Gradle / APK / 模拟器；仅以纯 Vite 的 `pnpm build:mobile` 守共享核心无 Node/Electron 导入与移动首屏 JS ≤ 819,200 B。
- **严格零发布**：严禁 `git push`、`git tag`、创建 GitHub Release、生成 `release/r33/` 安装器、向 Scoop/Winget/Homebrew 上游提 PR，`.github/workflows/signpath-release.yml` 保持 `.example` 未激活状态。`v0.1.3` 发版由用户后续另行指令。
- **契约与冻结资产**：SQLite **v24**、Backup **v4**、MCP **51/9/7**、既有 **266 个 IPC 名**零增删；`SettingsV1` 只加带默认值可选字段；默认 27/56 源、11 套默认全关源包、99 条报刊目录、12 路评论源不变；严禁绕登录墙/WAF 与 GPL/AGPL 或非宽松协议依赖。
- **诚实记账**：先红后绿，首红原始日志留存 `artifacts/r33/`（不入库）；旧机单测 `--maxWorkers=2`（可降 1 或分片），性能测试 `pnpm test:perf` 单跑，实窗与视觉矩阵严格串行；未实测 `NOT_RUN`、未达标 `WARN_NOT_MET`。
