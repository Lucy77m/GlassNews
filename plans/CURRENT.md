# Stage R13 · `v0.1.0` 开源公开准备、更新通道绑定与门面升级（进行中）

2026-12-15。基线：R12 收口后 `main`（57 条本地提交已完成历史隐私脱敏与邮箱归一化）。版本保持 `0.1.0`，SQLite 保持 schema v13，工作台备份保持 v4，`src/mobile/` 冻结，MIT 协议防火墙与 Zero-AI First 不动摇。

> 本轮只执行 **Stage A（全部本地工作）**：不创建远端仓库、不添加 remote、不推送代码或 Tag、不发布 Release；全部本地验收通过并生成发布套件后停下等待用户确认 Stage B。

## R13 目标边界

1. **Wave 1 · 历史隐私脱敏**：外部备份包 + `git filter-branch` 清洗全部 57 条历史（邮箱归一为 GitHub noreply、提交信息中性化、文本文件路径/外部私密项目名脱敏、不动二进制），`refs/original` 清理与 `gc`，零泄露自检与静态回归。
2. **Wave 0 · 账本先行**：更新本文件切入 Stage R13。
3. **Wave 2 · 仓库身份与更新通道**：开源元数据、版权、`electron-builder.yml` GitHub publish、`electron/release-config.ts` 默认 GitHub 通道与 `GLASSNEWS_DISABLE_UPDATE_CHANNEL=1` 关闭开关、`updater-service.ts` 补齐 `provider: 'github'` 绑定与单测、转正 `SECURITY.md` / `CHANGELOG.md`、`.github/` CI/Issue/PR 模板与 `CONTRIBUTING.md`。
4. **Wave 3 · 视觉与门面**：双主题宽幅 SVG Banner、5 张 1440×900 实窗截图、`1280×640` Social Preview、轻松有梗的中文 `README.md` 与同规格 `README.en.md`、同步现行文档中的更新通道与路径描述。
5. **Wave 4 · 全量顺序验收与发布套件**：顺序跑通全部静态/单测/实窗/打包/便携门禁，重打包并校验 4 件产物与 `latest.yml`，生成 `SHA256SUMS.txt`、双语 Release Notes 与 Stage B 幂等发布脚本，二次零泄露与仓库卫生核验。

## 阶段状态

- [x] Wave 1 · 外部备份 + 57 条历史隐私脱敏与邮箱归一化
- [x] Wave 0 · 账本先行（本提交）
- [ ] Wave 2 · 仓库身份绑定、GitHub 自动更新通道与 `.github/` 社区套件
- [ ] Wave 3 · 视觉资产升级 + 双语 README + 现行文档同步
- [ ] Wave 4 · 顺序全量验收、重打包与 Stage B 发布套件

## R13 硬边界速查

- 目标公开仓库 `https://github.com/Lucy77m/GlassNews`，署名 `Lucy77m`。
- 应用版本 `0.1.0`；SQLite v13；备份 v4；保留全部既有 IPC；不扩默认源池；不调用真实付费模型。
- 打包态更新地址：`GLASSNEWS_UPDATE_FEED_URL` 仅放行 loopback；`GLASSNEWS_DISABLE_UPDATE_CHANNEL=1` 显式关闭；默认 GitHub `Lucy77m/GlassNews`。
- 开发态（未打包且未启用 dev update config）停在 `dev`，不请求 GitHub API。
- 核心文件行数上限：`electron/main.ts ≤ 350`、`electron/backend-service.ts ≤ 250`、`src/app/App.tsx ≤ 450`、正文阅读器 `≤ 500`、信源设置容器 `≤ 420`、`src/views/swarm/SwarmView.tsx ≤ 380`。
- 光学护栏：单视口活跃 `[data-glass-host] ≤ 8`；1440×900 与 1180×760 稳定后静止与非玻璃区移鼠 WebGL2 绘制 = 0。
