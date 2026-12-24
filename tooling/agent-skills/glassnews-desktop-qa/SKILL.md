---
name: glassnews-desktop-qa
description: GlassNews Tauri v2 Windows 真实桌面窗口、冷启、内存、Child WebView2、重启恢复或 UIA 验证时使用。纯单测任务跳过。
---
先读 AGENTS.md、plans/SPEC.md 和 plans/CURRENT.md，按当前阶段约束执行。

必须使用独立 GLASSNEWS_RUST_DATA_DIR 隔离目录，确认无并行实窗，按进程 PID 与 HWND 锁定实例；区分 tauri dev、Debug/Release 解包与便携形态，拒绝使用真实用户库或关闭其他窗口。

实窗核验冷启耗时、空闲内存（分记主进程与 WebView2 进程）、5 套纸面热切、Ctrl+K 检索、65/35 精读与 gnimg 外图无 CORS 报错、Child WebView2 显隐避让、退出清理与重开；可选结合 winapp-ui-automation 查控件树。

未达标项（如冷启 >500ms 或开原貌页内存超标）如实记 WARN_NOT_MET，外网超时保留原失败，不降标。

只报告可复核的命令、实测数据、脱敏证据及未验证项；失败保留现场。
