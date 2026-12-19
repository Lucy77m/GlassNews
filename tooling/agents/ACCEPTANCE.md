# 开发工具验收记录

基于 200bfd4 的本地 main。工具验证与产品 R26 分开记账。本地证据根目录为 artifacts/agent-tooling，未随 Git 分发。下列命令均从项目根执行。

## 通过的验证

- T0 型检、skill-sync、Markdown 和历史红线前测通过。两份旧技能原件在 originals，备份时逐份核对 SHA-256。旧工作树和未跟踪素材未改动。
- T1–T2 新建九项 GlassNews 技能与项目级 React Doctor。node tooling/agents/check.mjs 验证只读预览、重复运行、同名保护、错误摘要、越界拒绝。官方助手写权限列出聚类纠偏。首次契约测试捕获漏项，后续区分调用清单与解释文字。三文件定向测试 18 项通过，见 target.log。
- T3 Inspector 2.20.0 使用隔离 Node 24.24.0，工具、资源、提示的名称集合与原生枚举一致，计数 51/9/7。空目录写入返回 WRITE_DISABLED，未生成主库。只测 stdio。WinApp 0.8.0 首次浅层交互树为空，强制渲染无障碍后读到导航，窗口最小化和恢复通过，见 winapp-test.log。窗口动作由 Playwright 驱动，WinApp 读取控件树。
- Chrome DevTools 在隔离回环预览完成重载跟踪，单次 LCP 153 ms。浏览器工具的工作区边界拒绝保存原始轨迹，仅保留会话观察。未连接 Electron CDP。React Doctor 0.9.23 本地退出 0，仅列 38 项可维护性警告；外部评分未运行。见 doctor.log。
- T4 清单覆盖十份仓库技能和十份外部技能。GitHub API 限流后改用 Git 固定提交与稀疏检出。原 Vercel 安装不含根 metadata.json，恢复脚本明确排除该文件。十项外部内容经重新下载校验，见 fetch4.log。全套恢复到空目录后再次运行得到 20 个 OK。当前项目目录另有两项不归清单管理。
- T5 类型、i18n、构建、CLI 构建、移动构建均通过。移动 JS 入口 502.54 kB。A5 定向测试 237 项通过。默认和双 worker 单测最终均为 1446 通过、22 跳过。首次默认运行发现移动配置字面量守卫失败及 R9/R20 计时超限。恢复移动原始配置，未改断言或预算。分别见 default.log、final-default.log、final-controlled.log。
- 桌面入口首次误收移动测试，17 项缺少默认 Chromium。改为两套入口各自运行，桌面 13/13、移动网页 17/17。复跑时用公共名单，恢复移动配置字面量后用 --list 复核仍为 13 和 17，新增 boundaries.mjs 校验两边清单。见 desktop.log、desktop2.log、mobile2.log。
- 复制现有视觉矩阵脚本到证据目录，仅改变输出位置并增加一次 UIA 观察，40/40 通过。见 matrix.log、visual-matrix.json。无障碍测试覆盖纸面、焦点和对比度，未做人工读屏认证。
- T6 静态检查各打包入口和 Android 源清单七权限。R25 历史包五项摘要及内存损坏反例通过。不代表 R26 安装包或 APK 验收。

## 未验证与处理决定

- Android 只安装项目级 android-cli、android-emulator-qa、android-performance 技能文件。未全局启用插件，未安装额外 SDK。设备选择器正反例通过。scripts/android-w5-scope.ps1 限定旧 mobile 工作树或特定候选目录，当前 AGENTS.md 禁止改动该树。原生三形态、设备截图、性能采样待独立受控入口。禁止通过取消身份检查来运行。
- 新会话是否实际触发各项技能仍需客户端验证。外部技能只作本机引用，不重分发源码。上游 LICENSE 文件未全部确认。无权限确认的内容不纳入产品。当前辅助检查覆盖声明和清单，不验证最终安装包。
- Mobile MCP 未证明能绑定专用 ADB 并拒绝错误回退。暂不接设备。Capacitor Skills 主要面向插件生成和迁移。Agent Browser 与现有 Electron 自动化重复。Web Quality 与专项审查重叠。MCP SDK 技能目前无 SDK 迁移场景。五项均未常驻，未作运行时横评。
- 不注册真实库、不接真实推送。未执行外部实网信源全量双轮、R6 全链、真实睡眠、系统断网、真实安装卸载或跨语重新计分。沿用 R26 原工作安排。既有网络超时与历史计时波动保留原记录，不据此改变产品。
