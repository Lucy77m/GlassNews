# R11 本地验收记录 · 2026-12-15

**已完成 Windows 本地构建与隔离验证。阶段保持开放。** 本地门禁可复跑，已知失败保留记录。见[审阅追踪](audit-report.md)及[当前任务](../../../plans/CURRENT.md)。实际工程检查使用 Node 24.14.1、pnpm 11.2.2、React Doctor 0.9.23、Electron 45.7.0。应用版本 0.1.0，未签名、未安装、未推送或发布。

## 实测

下表文件名相对已忽略目录 `artifacts/r11/`。历史试包不作为交付物。以 `final/` 为准。

|项|结果|证据和限制|
|---|---|---|
|双工程类型、三端构建|PASS|pnpm typecheck、packFinal.log。渲染入口 1940.18 kB，Glass 运行时、AI、设置与导出已分包，原动态导入冲突未出现|
|单测和 E2E|PASS|regression-report.json 51 文件 418 例。r11Complete.log 专项 35 例及独立 Electron E2E 1 例。原 382 例保留，版本、打包参数和关联专题样本随契约修改|
|迁移|PASS|database-migration-report.json。隔离 SQLite 在生产 DDL 的 v7–12 检查点生成，重复升级及失败回滚、integrity_check、foreign_key_check。未使用真实用户旧库|
|备份和保护|PASS|backup-restore-report.json。v1–3 导入、v4 空库与冲突、必需查询失败、推演父子与脱敏。通过数据库、索引、文件阶段注错及启动日志重放。重启测试模拟未完成日志，未强杀真实应用|
|信源|PASS|sources-probe.json、sources-probe-final.json 均 89/89，默认国内 27/27，全球 29/29。只读探针，未改锁表|
|R9 质量与 R11 性能|PASS|原 tests/r9-clustering-benchmark.test.ts 门槛未变。performance-report.json 见下表|
|React Doctor|PASS|doctor-report.json，0 错误、199 告警，未扩大忽略范围。早期记录 203、201、198，最终值为 199|
|桌面综合|PASS / WARN|finalDesktopC.log 23/23。finalDesktop.log、finalDesktopB.log 曾在 1440×900 频道页测得非玻璃区移鼠 1 次绘制。最终脚本记录加载期绘制，稳定后 0 次|
|R7|PASS / WARN|finalR7b.log 8/8，finalR7.log 曾在等待第一条新闻时 15 秒超时。未修改超时，网络冷启动仍有波动|
|R9、R10 双尺寸|PASS / WARN|desktop-report.json。R9 第 3–5 轮各 8 项，R10 第 1–3 轮各 14 项，每轮 16 次回环调用。1440×900、1180×760 的五视图和推演共 36 组，宿主最多 6，稳定后静止、移鼠各 0，无横向溢出、控制台及页面错误|
|本地打包|PASS|packFinal.log。finalUnpacked.log 验证 v13 冷启动。finalUnpackedUpgrade.log 从合成 v12 升级，验证预加载桥、字体、离线样文、真实新闻、快捕、搜索、收藏、备份、重置、恢复与重开。对话框由测试接管|
|便携版|PASS / WARN|finalPortable.log、packaged-report.json。两次正常关闭退出码 0，分别读到 20、355 条非手动来源记录，原记录可查。直接用 Playwright 控制封装程序曾超时及文件占用，改用 Windows 原生父子进程与独立临时用户目录。详细工作台流程只在 win-unpacked 验证|
|包资源|PASS|dependency-notices-report.json，23 个直接依赖、47 个具名包清单、12 个模块格式描述、208 个 woff2 文件。检查图标、SDK 和字体许可文本及公告。记录两种 exe 的 SHA-256|
|工作台|PASS|workbench.log，GlassNews 顶层两个计划文件。git diff 639bb8d -- src/mobile/ 为空|
|真实付费服务、安装、签名、升级发布|NOT_RUN|本轮仅使用回环与合成凭据，未执行系统安装或修改开机自启|

R9 早期两次因高亮失去 mark 语义而失败，已恢复并加入键盘按钮。最终代码第 1 轮在首屏移鼠阶段测到 2 次绘制，原脚本仅等待首条记录。现等待前端首轮同步和字体就绪，保留原测量与失败记录。综合脚本原先只连续等待 12 帧，短于引擎 400 ms 采样间隔和 600 ms 指针邻近延迟。现在同时要求 24 帧、700 ms 无绘制，截止时间仍为 3.5 秒，测量阶段仍禁止任何绘制。加载期记录见 startupEvents。尚不能断言所有偶发绘制都由同一原因引起。

## 性能边界

固定 1000 和 5000 专题，每题一个来源与一份快照。每种查询预热一次、重复 20 次，下表为最后一次 R11 专项的 5000 组。时长单位 ms。

|操作|P50|P95|上限|
|---|---:|---:|---:|
|首批 200 条专题|2.37|2.60|100|
|单平台 80 条|2.20|2.26|50|
|已建索引常规检索|0.39|0.50|100|
|更新 100 条并维护索引|4.06|5.14|100|

首批序列化 188692 字节。该值不代表所有后续页或整窗初始化。未测长期真实磁盘、多来源大专题与完整渲染时延。

## 复跑

在独立测试环境顺序执行实窗脚本，避免不同窗口争用焦点。下列路径用于本地测试输出。重跑前保留现有验收证据。

```powershell
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e --list
pnpm verify:r11
pnpm verify:desktop
pnpm verify:r7
pnpm verify:r9
pnpm verify:r10
pnpm dlx react-doctor@0.9.23 --no-telemetry --verbose -y --json
node scripts/probe-sources.mjs --json
pnpm package:win --config.directories.output=artifacts/r11/final
node scripts/report-r11-resources.mjs
$env:GLASSNEWS_TEST_EXE = (Resolve-Path artifacts/r11/final/win-unpacked/GlassNews.exe).Path
try {
  node scripts/verify-r9-desktop.mjs --packaged
  pnpm test:e2e
} finally {
  Remove-Item Env:GLASSNEWS_TEST_EXE
}
pnpm verify:r11:portable
```

三轮光学复验需逐轮保存 artifacts/screenshots/r9-desktop-report.json 和 artifacts/r10-verify-report.json。打包态 E2E 需要先用 verify:r11 生成合成 v12 库。
