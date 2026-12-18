# ADR R25：壳层身份与短时系统通知

**状态：已决策，实施与实测另记。** Windows 任务栏将图标、启动器和 AUMID 作为同一身份使用；仅对 BrowserWindow 设置图标并不能证明 Shell 采用了它。窗口标题维持 GlassNews。

| 形态 | AUMID | 启动器 / 图标 |
| --- | --- | --- |
| dev | com.glassnews.app.dev | 开发 Electron + appPath，build/icon.ico 索引 0，GlassNews (Dev).lnk |
| 解包 / 安装 | com.glassnews.app | 本体 GlassNews.exe，应用随包图标；不能回退到开发 Electron。 |
| 便携 | com.glassnews.app.portable | 原便携 exe 本身与其图标，不得持久指向解压临时目录。 |

开发态成套指定重启命令、显示名、AUMID、图标路径/索引；主窗与快捕同时采用非空 nativeImage 和 setIcon。只在 Windows 非测试开发态维护开始菜单；Vitest、Playwright、禁用标记、临时 user-data-dir 任一命中即不得访问真实快捷方式。迁移前读取目标/AUMID，只碰确属本仓的旧 Electron.lnk；不确定或无权限保留原件，不清理其他应用。W7 用真实 HWND 从 IPropertyStore 读属性、用 WM_GETICON 取图标句柄，分别验证三种形态，另做安装形态契约检查。

原生系统通知归口 desktop-notice，不改变应用内 Toast 设置。四处调用者都走免打扰和暂停判断；成功展示后强引用通知，3000ms 调用 close，同时从 Windows 通知中心移除（已接受的权衡）。关闭、失败、点击与退出都幂等释放；点击先取消计时器、恢复主窗，再执行如到期复盘导航。标题归一后 60 秒去重，同时最多三条（汇总亦占名额）；积压只出一条四语汇总。守卫扫描与假时钟用例分别防止绕过入口及计时竞态。
