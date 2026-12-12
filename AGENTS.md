# GlassNews — Agent Instructions

## 1. 冷启动最小读入

新窗口接手本项目时，**只先读以下 3 个文件**：
1. 本文件（`AGENTS.md`）
2. `plans/SPEC.md`（冻结层目标、黄金样板与硬禁忌）
3. `plans/CURRENT.md`（当前阶段任务与续接状态）

## 2. 目录与上下文边界

- `plans/` 根目录只允许存在 `SPEC.md` 与 `CURRENT.md`；`plans/archive/` 为历史归档，**默认不读取**。
- `docs/`（架构/接口）或 `refs/`（设定/参考资料）按任务需要定向翻查，**禁止开局全量读入**。
- 未通过 1 个最小垂直切片（黄金样板）验收前，禁止批量铺写全文或全站。

## 3. 常用命令与验收方式

- 构建 / 检查 / 测试命令：（待按项目补充）

## 4. 阶段收口自动归档

阶段完成或方案被替换时，主动运行总工作台归档脚本并刷新 `plans/CURRENT.md`：

```powershell
pwsh.exe -NoProfile -File <agent-workbench>\scripts\archive-plan.ps1 -ProjectPath "." -ResetCurrent
```
