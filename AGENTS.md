# GlassNews — Agent Instructions

## 1. 冷启动最小读入

新窗口接手本项目时，**只先读以下 3 个文件**：
1. 本文件（`AGENTS.md`）
2. [plans/SPEC.md](plans/SPEC.md)（冻结层目标、黄金样板与硬禁忌）
3. [plans/CURRENT.md](plans/CURRENT.md)（当前阶段任务与续接状态）

## 2. 目录边界与 `docs/` 按需索引

- `plans/` 根目录**只允许存在 2 份文件**：`SPEC.md` 与 `CURRENT.md`；`plans/archive/` 为历史归档，**默认不读取**。
- `docs/` 为深度设计文档库，**禁止开局全量读入**，请按当前任务定向翻查：
  - **一站式项目总设计文档（含介绍、参考仓库清单、全部架构与路线图）** → [docs/DESIGN.md](docs/DESIGN.md)
  - 需求、4 大视图交互与功能边界 → [docs/product-spec.md](docs/product-spec.md)
  - 亮色视觉规范、`liquid-glass` 控件使用矩阵与防 CORS/掉帧护栏 → [docs/ui-design-system.md](docs/ui-design-system.md)
  - Local-First + BYOK 架构、JSON 数据契约与桌面/后端选型对比 → [docs/system-architecture.md](docs/system-architecture.md)
  - 上游开源项目清单、MIT/Apache vs GPL/AGPL 协议防火墙 → [docs/upstream-ecosystem.md](docs/upstream-ecosystem.md)
  - Phase 0 到 Milestone 5 分阶段路线图与验收门禁 → [docs/roadmap.md](docs/roadmap.md)

## 3. 项目硬红线（不可违背）

1. **MIT 协议防火墙**：GlassNews 采用 MIT License。只允许集成或魔改 MIT / Apache-2.0 等宽松协议底座；**严禁向本仓库拷入任何 GPL / AGPL 上游源码**（如 `MiroFish`、`BettaFish`、`TrendRadar`、`Folo`、`RSSHub`），也严禁引入已停更或存在高合规风险的爬虫（如 `NanmiCoder/MediaCrawler`）。
2. **亮色杂志视觉红线**：坚持微暖白/浅雾灰亮色现代杂志风格 + 克制使用 `bilalgursen/liquid-glass`；**v1 严禁做黑底霓虹赛博风，也严禁在 v1 分散精力做暗黑主题**。
3. **WebGL2 与 CORS 防护**：`liquid-glass` 仅用于悬浮导航、主动作按钮、滑动解锁与精选浮窗；所有外部图片与头像必须经本地后端代理转发，禁止跨域图片污染 WebGL2 DOM 折射画布。
4. **100% Local-First + BYOK**：零注册、零官方云端服务器，不上传 API Key 或本地浏览与推演记录；核心事实论断必须回溯至信源 ID/链接。
5. **黄金样板门禁**：未完成并经用户验收 Milestone 1（全 4 视图亮色可交互 UI 原型）前，禁止大面积编写后端采集或复杂群体仿真业务代码。

## 4. 常用命令与验收方式

- 构建 / 检查 / 测试命令：待 Milestone 1 初始化前端/桌面工程后补充。
- 总工作台只读巡检：
  ```powershell
  pwsh.exe -NoProfile -File <agent-workbench>\scripts\sweep-workbench.ps1
  ```

## 5. 阶段收口自动归档

阶段完成或方案被替换时，主动运行总工作台归档脚本并刷新 `plans/CURRENT.md`：

```powershell
pwsh.exe -NoProfile -File <agent-workbench>\scripts\archive-plan.ps1 -ProjectPath "." -ResetCurrent
```
