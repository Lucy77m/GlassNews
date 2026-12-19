# GlassNews · Mobile A5 W2 缺陷账本

## W5 开账 · 设备和跨端验证（2026-12-19）

**前置**：W4 产品 fb4bf59／交接 09cdf87，移动工作树干净。桌面 main 只读核对仍为 c17fed5；现有 plans/CURRENT.md 小改保留。W5 已获准按原范围进行，不扩大为系统重启、变更 Windows 虚拟化/防护、触碰私有设备或使用真实服务账户。

| 待验工作 | 隔离方法与实际门槛 | 起点 |
| --- | --- | --- |
| 官方模拟器、x86_64 镜像与三个 AVD | 只取官方 SDK 包，AVD 在 D 盘独立目录；手机、平板、折叠参考形态分别建档。官方包取不到如实报告，不引入替代镜像；条款、管理员或机器设置若需要另行确认。 | NOT_RUN |
| Android 行为与压力 | 只操作本波自建 AVD；独立 adb 服务、端口和显式/核对过的 serial，禁止无明确目标的 adb/connected 扫描。分别记录七权限、八插件、通知拒绝、进程恢复、旋转、折叠、monkey 及 FATAL/ANR/StrictMode 的证据与限制。 | NOT_RUN |
| 纸面 × 语言视觉检查 | 手机和平板分别 5 个纸面 × 4 语言，留存真实 Android 屏幕及身份／语言／主题证据；浏览器截图不可充作模拟器结果。 | NOT_RUN |
| 互通 | 隔离合成数据/临时凭据；本地 WebDAV 与本地桌面既有客户端/夹具，正常导入、条件写入与认证拒绝；不碰个人文件或公开上传，不做漏洞复现。桌面服务从移动源快照隔离运行，不在 main 或用户目录运行。 | NOT_RUN |
| 公开与实物边界 | 仅原授权的默认源、公开热议、RSS 嗅探只读请求，从真实手机 HTTP 栈记录成功或失败，不提交内容。真实耳机、Doze 长时触发、物理锁屏／桌面和手感保持 NOT_RUN，另列手测。 | NOT_RUN |

真实机器上的系统改动、超出既有依赖与权限、签名或发布均不在本波。设备只由一人一次启动与操作；其余工作可以并行准备隔离脚本、数据、视觉检查与收据。

**开账后的第一次验收**：

- 官方安装器只新增模拟器 37.3.10 与 Android 17 / API 37 AOSP x86_64 r6，未接受新条款。WHPX 可用，已创建手机、平板、折叠三套独立 AVD。首台手机的系统启动完成、名称、API 与断网状态已核；系统开机前段流量未监测，不能称整个开机过程无外连。
- 1ee9328：两份独立合成桌面 v23 SQLite 用真实 v4 与 .gnxfer 进出口验证手机/桌面双向、取消/重复和普通错口令；组内隔离 18/18 含旧回归。另有配对处理的内存报文互通，不是实际 Android LAN。
- 543b4eb：两个应用同步入口共用明确绑定 127.0.0.1 的一次性测试 HTTPS 服务器（TLS 1.3）；独立复跑 2/2，49 次正常与重试请求含一次 412，22 次认证／加密口令路径请求含一次 401；错误时不导入／上传，恢复后双方一致。未使用正式账号、系统 CA、生产密钥或任何第三方服务，非 Android 系统 WebDAV 过关。
- 1f4308f、b386683、f8ac5f6 分别增补公开只读取样清单／三项离线合成合同、Android 权限／生命周期用例、原生纸面及语言截图用例。编译与宿主回归通过不代表模拟器已执行；设备结果分项另记。

### W5-STORE-01（P0，调查中）：Android 17 全新安装落入存储错误页

- **实际损害**：新本地安装无法进入设置／阅读，后续通知、真实文件互通及公开读取未抵达，不是那些下游功能已有失败结论。
- **基线及证据**：6ec3e5f，手机 AOSP 37 x86_64、断网、稳定 system_server、正常本地 HTTPS origin；调试 APK 95976bee…；独立启动诊断在 0/1/3/6/12/19 秒均为 document complete、桥及入口模块存在、可见尺寸非零，但 root=storage_error、storage=open_error、retry=1、settings/nav=0。原始本地收据 device-phone-1f11fb25dd1647a9980ca4029b833699，诊断日志 SHA-256 6ccf6562430e70e76584517fb97b4989196f18b94116bee9ccba1a1ea9e5b045。无用户正文、真实数据或网络取证。
- **范围及完成条件**：沿生产 init、首次建表／读默认数据、原生桥等边界找真正失败点；先只验证现有接口，再做最小修复。不回退到代用内存、不吞异常、不清库、不改权限/依赖、持久格式或加密方案，不降低原门限。留可重复的修前失败；修后要在新的相同 Android AVD 到达正常界面并持久读写，保住已存在的库和重启恢复；随后恢复此前未执行的功能测试。

### W5-STORE-01 进一步验证 · 27c17de（首启已复验，恢复仍待实测）

- **根因与最小修复**：原生 SQLite 写接口不接受带返回行的语句；旧版应用自有进程报告 statement-returned-rows-in-exec。唯一本次产品变化是设置 WAL 时使用返回结果的查询接口。原外键开启、WAL 与外键独立读回、迁移和错误可见性均保留，不删数据、不用内存兜底。合成精确 Android 调用语义下旧用例 3 红；独立 12 套含此前库内容保留，49/49，通过 TypeScript 双端检查。
- **真实设备复验**：本地调试包 SHA-256 a66d7eb6a01eabf193b85fb821b19412b7df94063ee222d623a187cc2c9dada6、测试包 9337bdfd9ac704aec79fbc82d94df7bd54989f1a8b2f2f216c2e182934e87292，正式签名未使用，离线 JVM 59/59。原条件的全新 Android 17 断网模拟手机已出现可见的导航、引导及设置（device-phone-9a0c9262aed54bda9e826b453983cca0，收据 SHA-256 c90785eba43788bba547e6e96b0ecad686ada293d59124bf019f2987226118c6），本轮自有 SQLite 文件存在。另一独立手机已通过设置页写入唯一合成词；随后系统任务快照线程终止，未完成强停重读（device-phone-18c6634665754674bf5f16b2333e303a）。不把写入成功等同于恢复持久性。
- **独立图形故障**：相同软件 GLES 下，不安装应用也能得到相同的系统读屏错误。旧包真实画面已由同台模拟器的官方宿主截图取得：1080×2400，能看见旧版存储错误和重试。这一张只作诊断，不计入 40 个视觉组合；折叠模拟器已实际报告打开/闭合两种系统铰链状态，不等于应用折叠回归。

### W5-STORE-01 最终处置 · **已修并复验**（27c17de）

同一 27c17de 调试包已从全新 Android 17 手机进入正常界面。在真实设置写入独立合成关键词、显式强停并确认旧进程消失后，新应用进程读取了原词；未重装、清库或退回内存。 本轮 SHA 相同的 APK 在同一运行、同一合成 nonce 下先完成 Settings seed，随后系统确认 PID 4156 消失；重新打开后 PID 5812 在不重新导入输入的情况下读回，原 verify JUnit 一次正常完成。两阶段自有 SQLite 文件存在，本次只测其存在/大小、不读数据库正文。系统服务 PID 在真正复验前改变，已等系统重新稳定：这是此模拟环境的已知现象，不把它说成一次毫无扰动的自然生命周期。离线原始收据 device-phone-4eef6cab7ebb4d3e8a67f5d229177f9c，SHA-256 f5a56f88c7b8f19fbc7eb157c2767f2e6d86de8d5941cef872792246d3f621d4。不等于任意厂商 ROM 的持久性保证。

### W5 视觉阶段：手机 20 组合、40 个原始全屏 PNG 已验；平板另计

- 原生 UiAutomation、同一隔离手机及安卓运行 69202b116ad047a7bea0ec3f259d8628，1080×2400，5 个真实设置纸面 × 4 个真实语言 × 隐私/收藏。全部 40 个文件大小与 SHA-256 对得上，PNG 可完整解码，排除系统顶/底栏后中区也 40 个独立图像；无横向溢出，隐私七条权限名实测不小于 12 CSS px，收藏页各三个合成条目。界面来自设备，不是浏览器模拟或生成图。独立宿主凭证 lead/shape-proof-phone-matrix-69202b116ad047a7bea0ec3f259d8628.json（SHA-256 a49d5ae39f99c0c82a04a48aa9fce2b6ac5bbbab847cbdf841f9b03c8aa4d381）。
- 手机另一轮 da79d45c… 在来宾完成 40 帧，但只成功取回一张，保留为失败，不混用；那张中文白色纸面图上能看到合成资料导入后的短时提示，部分遮住 WebDAV 文字，真实截图与发布宣传图分开。不能从手机这一批推断平板、旋转、折叠、真实耳机或物理机已过。

### W5-UI-01（P2，无障碍／系统栏，修复前登记）

- 基线 27c17de、原生 Android 17 手机同一运行 69202b116ad047a7bea0ec3f259d8628 的 40 张原 PNG，按状态栏时钟和飞机标识实测。暖炭 8/8 帧为 #FFFFFF 图标／#F3F4F6 实际底，对比 1.1005:1；另四种每种 8 帧均黑图标／同底，19.082:1。暖炭 WebView 文档底实际为 #131312，不能用它代替系统栏底计算。源量测 ui-phone-69202b11-system-bar-contrast.json，SHA-256 a7583ad786636f1a80ab6e0a7cd0204d031c5bdd9decb79f085df6ed2e34ec50。
- 路径：既有移动纸面同步会请求 StatusBar.setStyle 与 setBackgroundColor；前者切到了白图标，后者在本次锁定插件与 API 37 上不能涂透明系统栏，WebView 顶部又为既有 inset 所避让，露出不随纸面变化的原生浅底。是产品集成缺陷，不是截图故障。
- 原则：用原生受支持的正常主题方法，让实际状态栏背景与图标保持可读，保持其余四纸面和旧版平台行为，不改导航栏、内容/键盘 inset、权限/依赖、用户系统设置或产品范围。要求保留真实红、定向单测；手机和平板重测五纸面，确认修后系统栏时钟/飞机标识与实际背景的对比、没有界面遮挡，未验不得预记 PASS。
- 同组另有前三张截图短暂呈现刚导入合成数据后的提示，其余 37 张无该提示。它是独立的测试画面洁净度问题，不是系统栏根因；原图不改。

### W5-ENV-02：本地一次性合成夹具文件继承的权限范围（修复前登记）

- **事实**：已在两处自建测试产物目录以只读方式核验 Windows 继承 ACL，存在通用本机用户组读权限；POSIX 创建模式并不足以证明 Windows 上的初始可见性。没有发现或使用真实凭据，不声称发生访问或泄露。
- **影响边界**：仅限有意生成的短时 AVD 夹具输入（合成 .gnxfer 口令／一次性配对交接），不改变 GlassNews 运行时、协议或七项权限。真实 AVD 此两项等待；宿主既有合成功能回归单列。
- **本波修复**：仅对本次全新、明确、非链接的测试子目录，创建时指定当前 Windows 用户及 SYSTEM 的可用权限；先验证不会多授后生成任何一次性值。不更改父目录或既有文件/Windows 配置，不提权，不读/复制旧一次性内容。验收检查实际 Windows ACL、重跑限定的正常文件／回环夹具并区分设备结果。

**修复已核：** f0cbc9d 的新局部测试目录在 Windows/NTFS 创建当刻起仅对当前用户和 SYSTEM 开放；在限定快照验证目录与输出叶的真实 ACL、拒绝宽权限旧目录及正常生成无账户合成资料；旧单次片语已按精确路径丢弃。复跑先创建普通非重解析、无敏感内容的 artifacts/mobile-a5/w5 父目录，新 RunId 目录才承载短时合成输入，绝不复用旧目录或修改父 ACL。尚不据此声称跨端设备互通。

### W5 第二次检查：真实设备的确证与未决项

- 使用实际 f8ac5f6 调试 APK 与 androidTest APK，本地离线 Gradle 254 项、JVM 59/59。同一手机 APK 在独立手机、平板都实际安装成功，其内 89 项网页资产（含设置、关于与隐私）逐项等于 W4 fb4bf59 已验收双包中的网页资产。
- 两个形态的原生 smoke 各 5/5，七权限、八个注册插件、实际非空的本地 WebView 根节点、组件资源及严格限定的反馈 Intent/内存里的合成剪贴内容均有实证。没有真正向第三方应用传送内容或读取物理剪贴板。
- 首次手机通知／平板矩阵紧接基础测试时，Android 测试运行被系统服务重启打断，不能据此归因产品。另一次独立手机测试确实进入测试函数，但一直未见首屏导航或引导按钮；22 秒后原断言失败，尚未弹系统通知框。普通启动返回 COLD/OK、存在 WebView，仅证明进程/组件启动。
- 图形读回是另一问题：正常 App 启动后的系统截图返回 72 字节的模拟器渲染断言，不是 PNG；同镜像/形态下未安装 App 时也得到逐字节相同的错误。裸机 35 秒系统进程稳定只是短对照。这两条都不替代实际截图，原失败日志保留。
- 2f5cf48/a6e80bf：仅在模拟器宿主回环准备真实桌面配对处理与 Android 显式前台操作程序；ae30a22/5c2a7f9：两份无凭据且独立的桌面 SQLite v23 合成导出、真实 Android 设置导入／重复／导回的前置；4880a8b：三项固定公开 GET 的独立 opt-in 测试，离线状态/nonce 不对不会放行。源码编译/合成验收不是设备完成。

## W4 关闭：设置页四项已交付

| 功能 | 本地提交 | 已验证 | 仍需设备验证 |
| --- | --- | --- | --- |
| 关于 | 6ac2755、46b4787、fb4bf59 | 设置入口；版本字段按安装态/网页预览分开，构建指纹可由产物复算；MIT、第三方清单和全文能离线打开。 | 已安装 APK 的实际 PackageInfo 与界面。 |
| 隐私 | fb4bf59 | 无一级新导航；手机/平板四语，准确七项权限，本地保存、BYOK/WebDAV 主动联网边界。原字体门槛不变。 | Android WebView 与辅助功能实感。 |
| 反馈 | fce83c5、fb4bf59 | 明确点击才复制白名单，成功才交系统浏览器，固定 Issues 不带行为参数或诊断。复制失败不打开，打开失败单独反馈。 | 不触碰现实剪贴板、不打开真实浏览器/发帖，此前仅合成系统交接。 |
| 手动更新 | 47ecca9、fb4bf59 | 共用桌面仓库常量；主动点击才 GET 固定公开接口，不接受跳转，不轮询/下载/安装。旧版、404、限流、取消和未知状态均有独立结果；浏览器预览诚实说明不查。 | Android 真实公开网络与系统界面。 |

完整结果和可复核产物见[本波验收](acceptance.md)。开账时的“待验”保留为历史基线，不是当前状态。

## W4 开账（2026-12-19，产品更改之前）

桌面 main 只读核对仍为 c17fed5，已跟踪变更仅 plans/CURRENT.md；用户明确允许保留此处已有改动，只继续 mobile，不把尚未合入的桌面工作计入移动分支。移动起始源码 2cc4766、W3 完整交接 3a0fd7e，移动工作区、暂存区在开账前均干净。W3 的 39 项修复与四项 P3 保留原判。

| W4 项目 | 验收边界 | 开账状态 |
| --- | --- | --- |
| 关于 | 安装版本、versionCode、构建信息有可复核来源；MIT 与真实第三方许可离线可读。浏览器预览不冒充已安装版本。 | 待验 |
| 隐私 | 四种语言、无账号无遥测；讲清本地存储、网络请求、可选 BYOK/WebDAV 与批准后的准确七项权限用途；第七项不在启动／后台申请。 | 待验 |
| 反馈 | 仅用户点击，一键复制白名单诊断后再交系统浏览器打开固定 Issues；无自动上传，不含凭据、地址、设备标识或新闻内容；失败不报成功。 | 待验 |
| 手动更新 | 复用桌面同源仓库设置，只有用户主动检查才请求公开 GitHub Releases；严格 HTTPS，诚实区分缺版本/404/限流/网络错误，不下载安装、不轮询。 | 待验 |

四个入口只在设置页，新视图懒加载；四语键与占位符保持等价。阻止新增生产依赖或权限；不抬高首屏主 chunk 819,200 字节或既有行数上限。验证仍分合成单测、真实浏览器、构建检查与 W5 才有的 Android 设备实测。未推送、无标签、无签名、无发布。

- **S04 / N17 · W3 §4 路由行为决定**：用户明确同意“地址无法核实时拒绝，不改直连”。共用原生路径（含 WebDAV）对目标必须经过显式代理且无法核实上游地址时拒绝，不能偷偷强制直连。独立 LAN 路径不在这项决定内；系统实际代理/VPN 兼容仍需设备验证。此项授权不取代代码门禁。

- **W3 §4 · PSL 单文件例外（2026-12-19）**：用户选择“只允许原样附带这份 MPL 数据”。仅限已核验的官方 OkHttp Android 5.5.1 AAR 内原样 PublicSuffixDatabase.list（132,737 B，SHA-256 c75ab827afd7ffff59a51b14729c25dbfc3b45237eb40ccf02bec7b7d44304a4）；随包保留 MPL-2.0 原文、精确对应且可取得的源码／数据来源及归属，验最终 APK、AAB 里的实际字节。OkHttp 代码仍按 Apache-2.0；不扩大其他许可、防火墙、桌面/npm 或权限，不发布。

- **S04 / N17 §4 用户选择（2026-12-19）**：现有 Android SDK 的公开 HttpURLConnection 不支持 WebDAV 需要的 MKCOL/PROPFIND。用户已明确允许仅 Android 引入 OkHttp 一项直接依赖及必要闭包，不是扩大到 npm、桌面、额外权限或其他库的授权。核定官方版本、已知安全公告、许可与闭包后才使用；保留系统 TLS／主机验证、地址约束、重定向约束、凭证范围、取消与响应上限；依赖和许可进真实 APK/AAB 核验，实际设备/真实 WebDAV 验证另列。

- **审查快照**：`bd6c0cac4adb4db4b0a80d4415555f951e275c7a`；`main` 仍为用户确认的 `c17fed5`。审查对象是 W1 合并后的源码与同源既有日志/产物，不是分支各自旧版本。
- **事实边界**：本轮只读审查加文档记录；不跑测试、设备、外网信源探针或真实服务，不访问真实账号、签名材料或受保护的本地素材。下列回归是未来验收条件，均未在 W2 执行。W1 合并编译与 7/7 浏览器 E2E 不等于 Android 设备实测，设备与外部评分仍为 NOT_RUN。
- **去重口径**：P0 阻塞并入，P1 严重，P2 一般，P3 建议。一个根因和相关表象只记一次；入口不同或落盘机制不同则分开。全为待处理，P3 只记不修。用真实事件观测来检验的结果另行记录，不把条件性静态链当作用户事故。

| 级别 | 条数 |
| --- | ---: |
| P0 | 4 |
| P1 | 16 |
| P2 | 19 |
| P3 | 4 |

## W3 · 执行检查点

W2 审查基线与计数不改。W3 从 6bb7145 继续：本地只动 mobile，main 和远端只读；本段是开工留证，不是通过报告。按缺陷簇记修前失败、修后通过、证据和提交号；记录未跑项与区分旧失败，原断言不放宽。

1. 先守住 B03 原生库初始化和 B04 已启用加密的失败边界；B01 手机 v4 到桌面须只写可表示的共有资产，再让 B02 两端已有 .gnxfer 形态复用同一无损适配。各簇独立提交，不能拿减少数据或空操作来证明通过。
2. 接续 P1：备份原子性与字段保留、工作区/墓碑、受限网络与凭据、后台与设备、安全签名、晨周报及串页。授权和数据安全守卫先于实际受影响构建/网络门禁；相关源码由单一负责人修改，公用路径移交前不能并发改。
3. 证据明确的 P2 按原范围收口，P3 只记录。只用合成数据、隔离缓存和指定验证目标；一批一批串行复验，不并发占用 UI/AVD。保持现有 npm/Gradle 最小年龄策略、版本与权限之外的所有红线，不复用曾为 W1 单独授权的临时例外。没有 W4 功能、实际设备验收、签名或发布授权。

两条会影响 W3 方案的用户原意：

- **S06**：只批准第七权限 ACCESS_LOCAL_NETWORK（原六项保留）。只在用户明确发起 LAN 配对或私有 WebDAV 连接时请求，并限于该动作；启动/后台不许弹权限，不绕过系统防护，拒绝后如实显示且不假报成功。其他权限或更广行为不获默许。
- **S15**：只有可证明是较晚的主动重新添加才可覆盖较旧墓碑；陈旧导入、相同/未知顺序或不能证明意图的资料仍被挡，不改 schema/格式，也不用全局时间优先替代旧保护。S16 本地原子性单独处理。


<!-- W3-REPAIR-RECEIPTS-START -->
### W3 已验证修复

每项使用同一确切提交为修前基线，新测试只叠在隔离副本；修后叠入该簇产品改动。记录不是后续设备验证或放宽门禁。

| ID | 修复提交 | 修前 → 修后 | 回归文件/收口 |
| --- | --- | --- | --- |
| B03 | `a80f118` | 4 failed (4) → 4 passed (4) | `tests/mobile-a5/w3-b03-native-storage.test.ts`。在原生事务外启用并核对 WAL/外键；已注册库失败时不切库，启动明确显示错误和可重试状态。 |
| B04 | `7dec1aa` | 1 failed 、 2 passed (3) → 3 passed (3) | `tests/mobile-a5/w3-b04-webdav-privacy.test.ts`。保护已开启而口令缺失时发送/应用前拒绝；保留不启保护的既有兼容路径。 |

原始日志分别留在本地忽略目录 artifacts/mobile-a5/w3/logs，设备与外部评分状态未因此改变。
<!-- W3-REPAIR-RECEIPTS-END -->

<!-- W3-RESUME-INTAKE -->
### 复工后按根因签收的提交

截至本地 `2cc4766`，W3 已逐项提交 **39/39**（P0 4/4、P1 16/16、P2 19/19）；全部 P0/P1/P2 已有代码和 W3 修前/修后收据。P3 四项只登记，未改。W4、W5 设备与 W6 最终发行门禁未开始。

每个编号只计一次；follow、stale 等补测不重复计数。旧、新端分别用同一行为断言；右列包含关联回归时不等于新增用例数。W3 验收不替代 W5 真实设备/互通或 W6 最终产物。

| 缺陷/补充 | 本地提交 | 修前 → 修后 | 测试或依据 |
| --- | --- | --- | --- |
| B01 | `eb08279` | 2 failed, 1 passed (3) → 3 passed (3) | w3-b01-desktop-subset.test.ts |
| B02 | `e0b8efc` | 3 failed (3) → 3 passed (3) | w3-b02-gnxfer-interop.test.ts |
| N01 | `3df86c1` | 1 failed (N01 Chrome) → N01 1/1 plus N08 negative control 1/1, Chrome; web typecheck passed | mobile-a5-ui.spec.ts |
| N02 | `c78f22e` | 3 failed (3) → 3 passed (3) | w3-mobile-a11y-states.test.ts |
| N03-N04 | `2e9c830` | 2 failed (2), Chrome → 2 passed (2), Chrome | mobile-a5-ui.spec.ts |
| N06 | `ec7e4ba` | 4 failed , 1 passed (5) → 5 passed (5) | w3-refresh-evidence.test.ts |
| N06-fixture | `4d9e7cd` | paired original receipt (safe-legacy-again.log) → 96 passed (96) | w3-refresh-evidence.test.ts |
| N07 | `ada88df` | 1 failed (1) → 1 passed (1) | w3-briefing-retry.test.ts |
| N08 | `061a7b2` | 2 failed , 1 passed (3) → 3 passed (3) | mobile-a5-ui.spec.ts, mobile-a3.spec.ts, mobile-a4.spec.ts, w3-e2e-honesty.test.ts |
| N08-follow | `3ba18a1` | 1 failed , 3 passed (4) → 4 passed (4) | mobile-a3.spec.ts, w3-e2e-honesty.test.ts |
| N09 | `2e312c4` | paired original receipt (before.log) → 3 passed (3) | w3-n09-offline-notices.test.ts |
| N09-okhttp | `b23a4b7` | 1 failed , 3 passed (4) → 4 passed (4) | w3-n09-offline-notices.test.ts |
| N10 | `28205b8` | N10 Chrome 2 failed (2) → N10 Chrome 2/2 plus A3/A4 3/3; web typecheck passed | mobile-a5-ui.spec.ts |
| N11 | `22360e8` | 2 failed (2) → 2 passed (2) | w3-channel-retry.test.ts |
| N12 | `a86ee99` | 1 failed (1) → 1 passed (1) | w3-bounded-media-updates.test.ts |
| N13 | `b33ec22` | 2 failed (2) → 2 passed (2) | w3-native-smoke-evidence.test.ts |
| N14 | `06fc1ff` | 1 failed , 1 passed (2) → 2 passed (2) | w3-n14-share-scope.test.ts |
| N15 | `2bb355b` | 2 failed (2) → 2 passed (2) | w3-n15-safe-diagnostics.test.ts |
| N16 | `9f8f3f6` | 2 failed (2) → 2 passed (2) | w3-n16-vault-status.test.ts |
| N18-r2 | `6b1eaee` | 4 failed (4) → 20 passed (20) | w3-s02-atomic-mobile-import.test.ts, w3-n18-sync-idempotence.test.ts |
| N19 | `c326cc8` | 5 failed , 1 passed (6) → 25 passed (25) | w3-n19-webdav-manifest-race.test.ts, w3-b04-webdav-privacy.test.ts, w3-s15-known-manual-readd.test.ts |
| S01 | `61ee454` | 2 failed (2) → 2 passed (2) | w3-s01-selective-mobile-import.test.ts |
| S02 | `05f2abc` | 3 failed (3) → 3 passed (3) | w3-s02-atomic-mobile-import.test.ts |
| S03 | `5f858f6` | 2 failed (2) → 2 passed (2) | w3-s03-desktop-lan-workspace.test.ts |
| S04-N17 | `2cc4766` | 6 failed (6) → 24 passed (24) | w3-s04-n17-bound-http.test.ts, w3-s04-native-reader-image.test.ts, w3-n17-native-abort.test.ts |
| S05-r2 | `e3d8935` | 3 failed , 2 passed (5) → 6 passed (6) | w3-s05-webdav-target.test.ts, w3-s05-byok-target.test.ts |
| S06 | `5c874b5` | 3 failed , 1 passed (4) → 4 passed (4) | w3-s06-scoped-lan-permission.test.ts |
| S07 | `8cbb14c` | 3 failed (3) → 3 passed (3) | w3-network-unknown.test.ts |
| S08-N05 | `29d109d` | 8 failed (8) → 8 passed (8) | w3-briefing-honesty.test.ts |
| S09 | `4fe8cca` | 3 failed (3) → 3 passed (3) | w3-device-gate.test.ts |
| S09-follow | `fc63997` | 1 failed (1) → 1 passed (1) | w3-android-isolated-homes.test.ts |
| S10 | `b97cc67` | 3 failed (3) → 3 passed (3) | w3-unsigned-release.test.ts |
| S11 | `52d1fb9` | 5 failed (5) → 5 passed (5) | w3-background-inbox.test.ts |
| S12 | `5f60435` | 2 failed (2) → 2 passed (2) | w3-background-job-control.test.ts |
| S13 | `d5242f1` | 3 failed (3) → 3 passed (3) | w3-reader-scope.test.ts |
| S14 | `7db84a1` | 3 failed (3) → 3 passed (3) | w3-s14-webdav-safe-address.test.ts |
| S15 | `3c8180b` | 3 failed , 7 passed (10) → 10 passed (10) | w3-s15-known-manual-readd.test.ts |
| S15-stale | `c8e13de` | 2 failed (2) → 26 passed (26) | w3-s15-stale-backup-after-delete.test.ts |
| S16 | `5bf7f79` | 2 failed (2) → 2 passed (2) | w3-s16-removal-tombstone.test.ts |

B03/B04 的原始独立提交与行为记录在上表之前。B01 另有历史桌面恢复连同本簇 35/35；B02、S03 的合成互通不是真实 LAN。S11/S12 的 JVM 纯逻辑 3/3、4/4；S06 不把合成回退及编译算成设备授权弹窗验证。N03/N04/N01/N10 的证据是隔离 Chrome，非 TalkBack。S15 只信本机保留的可核对主动重建证据，不改变交换格式；没有凭证的别机不会被宣称自动复活。N19 只对遵从条件写入的 WebDAV 提供冲突重试，不声称已测真实 NAS。
**最终 W3 总验收**（实际产品代码 `2cc4766`；之后只改交接文档）：A5 40 文件、126/126；旧 A1–A4 选定正常功能套件加 N06 21 文件、96/96；现有移动浏览器全配置 13/13，跳过 0。七权限、八个应用插件、无签名真包与真实 Gradle JVM 53/53。S04/N17 同属一个经过验证的原生传输根因，已各有独立断言，S04 覆盖目的判断和图片，N17 覆盖流式限长、截止与取消。W5、W6、W7 未被这些结果取代。
<!-- W3-RESUME-INTAKE-END -->



**W3 复工交接（2026-12-19）**：已核对 B03/B04 两个提交及被保留的原始修前/修后记录。B01/B02 及并行 P1/P2 暂存项不算交付；保留原阈值、失败日志和实机 NOT_RUN。

## P0

### B01 · 手机原生 v4 备份无法导入桌面

- **证据位置**：src/mobile/engine/interop-service.ts:188–259；electron/backup-import.ts:79–124,394,421–430,515–530；electron/backup-import-r21-r23.ts:248–258,331–375。
- **事实与影响**：移动原生导出没有桌面 v4 恢复必需的阅读分区、证据区及清单；桌面当前会先拒绝文件，不是已经删了用户数据。若只补空数组强行通过，桌面全量恢复逐表清理会清空移动端本来不能表示的内容。
- **最小处理与验证**：识别现有 v4 移动来源，单独做非破坏性选择导入，共有数据落盘；桌面原全量恢复与校验保持不变。合成非空两端夹具断言选入内容、来源及未映射的桌面表不变。需要改线格式或既有桌面恢复行为，先按 §4 停问。

### B02 · 两端 .gnxfer 文件导入形态不一致并可虚报成功

- **证据位置**：src/mobile/engine/lan-transfer-client-service.ts:339–347,437–451；electron/backend/lan-transfer-server.ts:680–694,781–824。
- **事实与影响**：手机导出扁平数据，桌面只读取嵌套备份；桌面导出嵌套备份，手机不拆包。有效的已有文件可被解密却没有导入期望数据，桌面还可能只因有设置对象而报已导入。此项与 B01 的原生 JSON 入口不同。
- **最小处理与验证**：识别现有 schema=1 两种形态，复用安全的选择写入，共有记录实际写入后再反馈，不声称不可表示的记录已迁。用真实导出→异端默认导入的合成对拍，查实际持久化结果和重复导入；不改变加密参数或现有文件格式，若必要则按 §4 停问。

### B03 · 非 WAL 的原生数据库可能在初始化后静默切到另一套库

- **证据位置**：src/mobile/storage/capacitor-sqlite-driver.ts:113–140；src/mobile/storage/index.ts:14–42；W1 锁定 @capacitor-community/sqlite 9.0.0：dist/esm/definitions.js:587–595、Android SQLite/Database.java:274–307,408–428。
- **事实与影响**：SQLCipher 打开分支没有主动开启 WAL，应用把切换 WAL 的 PRAGMA 交给默认带事务的执行；已有非 WAL 或初建需切换时会被拒绝。外层吞错后改用 IndexedDB，若再失败则仅写内存；旧库可能看似为空或新写入只留在另一个库。这是有条件的静态链，不是已在设备上复现或已删除旧库。
- **最小处理与验证**：仅在合适的非事务阶段初始化并查实际设置，保留外键与迁移事务；区分明确不可用与旧库错误，降级不得假作原库成功，内存态要显著标明非持久。以新库、原非 WAL 旧库和故障合成夹具确认实际驱动、旧资产保留与可恢复反馈；实际设备 W5 待测。

### B04 · 已开启 WebDAV 内层加密却可在缺口令时降明文

- **证据位置**：src/mobile/engine/webdav-sync-service.ts:935–948,1005–1012,1026–1033；src/core/sync-crypto-pure.ts:226–232；src/mobile/engine/interop-service.ts:242–247,438–439；src/mobile/views/MobileWebdavSyncCard.tsx:74–85。
- **事实与影响**：无密钥备份会保留保护标志；服务在口令缺失时走原本给未开启内层加密用户的正常明文分支，UI 只补其他字段还可能重置保护标志。配置明确要求内层加密时，私人同步内容有被以未加密载荷写出的风险；未接触过真实服务。
- **最小处理与验证**：保留已开启保护的意图，缺口令在网络与本机应用前明确拒绝并提示补齐，不触碰既有文件；未开启保护的既有兼容路径不改。用内存哨兵验证保护配置缺口令时零网络写入、已有远端资料不变；口令有效时只出现预期加密包。改变混合客户端契约/持久格式前停问。

## P1

### S01 · 桌面备份进手机漏共有字段，成功摘要不标出边界

- **证据位置**：src/mobile/engine/interop-service.ts:177–179,204–212,715–840,978–1077；electron/backup-types.ts:162–182,395–398。
- **事实与影响**：手机只按自己的字段读高亮、听读和订阅分组，漏认桌面对应区；移动自己导出的 weeklyReviews 也没有对应的导入写入。data.r23 不读、不保留，也不在摘要中标明。原始备份不会因此被删除；风险是目标缺资料但用户觉得已完整迁完。
- **最小处理与验证**：只做 v4 已有共有字段的无损映射，并报拒绝/跳过项；桌面专属 R23 明确未迁，不自动保存私人字段。合成带非空高亮、音频、分组、周报和 R23 的备份，检查落盘、摘要与源文件不变。要新增 R23 存放或格式契约，先问。

### S02 · 手机备份恢复失败可留下半份新状态

- **证据位置**：src/mobile/engine/interop-service.ts:528–565,687–840,1020–1077；src/mobile/views/MobileSettingsInteropCard.tsx:104–119。
- **事实与影响**：设置先保存，然后按组逐项提交，无覆盖整个恢复过程的事务或可恢复进度；中途失败可同时留下新设置与部分旧内容，UI 也无完整失败处理。独立于格式是否兼容。
- **最小处理与验证**：先完成输入校验，再在各持久驱动使用已有原子机制或可重入恢复方案，明确反馈完成/回退/待继续。用合成记录和失败注入核实旧状态保持或可靠续接；若不可避免要改 schema/数据格式，先问。

### S03 · 局域网直传的桌面接收端缺工作区写回

- **证据位置**：electron/backend/lan-transfer-server.ts:267–304,439–455；electron/backend/local-sync-merge.ts 的工作区回调；tests/mobile-a4-lan-transfer-and-migration.test.ts:317–355、tests/mobile-a4-desktop-lan-server.test.ts:127–163。
- **事实与影响**：真实默认桌面 provider 能读工作区并传给合并，却没有已存在的写回回调；仍返回完成，收藏/关注可能没有写入。现有夹具用手机仓库或替身，不能证实真实默认路径。此项是局域网实时 envelope，不是 B02 的文件导入。
- **最小处理与验证**：最小复用桌面已有工作区写回，只补直传兼容路径。默认 provider 合成对拍检查收藏/关注确实落盘、合并幂等及已有桌面记录不回退；改桌面既有工作流或取消保护前停问。

### S04 · 公共来源的原生请求未确认实际连接端点符合公共网络策略

- **证据位置**：src/core/url-safety.ts:283–315；src/mobile/native/http-bridge.ts:193–229,283–325,367–395,472–498；Android BackgroundSyncConfigCodec.java:570–653、GlassNewsBgSyncJobService.java:396–424。
- **事实与影响**：前台与后台公共路由的检查主要针对输入主机；未见实际连接地址同一策略的校验。现有 HTTPS、重定向约束和独立授权的自托管/局域网路径，不能替代这道防线；阅读器图片直接加载同样要核验此边界。没有进行外部探测、攻击试验或实际设备验证。
- **最小处理与验证**：在既有 HTTPS/重定向和明确私网例外边界内，让公共路由验证实际连接端点并在无法验证时拒绝，不能用放宽 TLS 或新增宽放行作替代。用受控的本地替身验证公私策略明确、拒绝发生在发送前；若确实需新依赖或行为取舍，先问。

### S05 · 移动 WebDAV/BYOK 的既存凭据未绑定到原服务目标

- **证据位置**：src/mobile/engine/webdav-sync-service.ts:893–915,935–948,978–987；src/mobile/engine/interop-service.ts:423–439,529–533；src/mobile/views/MobileByokCard.tsx:48–52,74–81,152–158；src/mobile/engine/ai-assistant-service.ts:298–311,454–468。
- **事实与影响**：普通改地址或导入无凭据备份能更换 WebDAV 目标，同时保留原密码；修改 BYOK 地址也可沿同 ID 复用旧密钥。后续认证会用旧值。不是发生过泄露的报告。与 B04 的内层加密不同，这是目标认证边界。
- **最小处理与验证**：改变目标后，未在此目标重新确认/配置的认证信息不得随请求发送；不清理用户已有原凭据。用合成目标和内存哨兵验证不同目标缺重新确认时零发送，原配置仍可用；永久信任格式、兼容策略若需变化先问。

### S06 · Android 17 的本地网络访问与六权限要求有待选择

- **证据位置**：android/app/src/main/AndroidManifest.xml:74–81；android/app/src/main/java/com/glassnews/app/mobile/GlassNewsLanTransferPlugin.java:158–187；W1 对应产物 merged manifest:7–9；[Android 官方本地网络权限](https://developer.android.com/privacy-and-security/local-network-permission)。
- **事实与影响**：W1 实际目标 SDK 为 37。Android 17 对目标 37 的应用限制直接访问本地网络；现行直接局域网/IP 配对缺少该系统流程。官方系统选择只适用于满足条件的被选设备，不能当作任意 IP 或私网 WebDAV 都可用。不能据此宣称 Android 14/15 也失败，也没有假称已实机。
- **最小处理与验证**：用户已按 §4 只批准新增 `ACCESS_LOCAL_NETWORK`：只在明确发起 LAN 配对或私有 WebDAV 连接时请求并用于该动作；启动或后台不得弹权限，拒绝后如实提示，不绕系统限制。尚未实现、未验证；W5 分开验证授予/拒绝及旧系统，不能把 API 35 报为 API 37。其他目标 SDK/权限/直连行为改变仍先问。

### S07 · 未知网络被当作 Wi-Fi，绕过用户的仅 Wi-Fi 选择

- **证据位置**：src/mobile/native/device-bridge.ts:140–155,177–181；src/mobile/hooks/useMobileWorkspace.ts:83–87；src/mobile/engine/sync-service.ts:720–731；src/mobile/engine/webdav-sync-service.ts:1115–1119；src/mobile/views/MobileReaderBlocks.tsx:390。
- **事实与影响**：原生网络查询失败或仅知道 Web online 时伪作 Wi-Fi，首开状态也如此；自动刷新和同步可因此在非 Wi-Fi 时放行，图片省流只拦明确蜂窝。未称已观察到具体流量。
- **最小处理与验证**：保留未知状态，仅 Wi-Fi 自动路径等待确认；已有手动行为与允许任意网络的设置保持清晰。比较原生查询拒绝、Web online、确认 Wi-Fi 和蜂窝的合成情况。

### S08 · 晨报与周报会把旧缓存和未更新的关注议题写成新进展

- **证据位置**：src/mobile/engine/briefing-and-stats-service.ts:154–169,189–203,224–264；src/core/briefing-stats-pure.ts:38–50；src/mobile/views/MobileBriefingView.tsx:115,155,165。
- **事实与影响**：移动端没有按所选日/周与有效内容修订分别过滤；仅是关注列表也能被写成新变化，旧周可能用了当前热点。与 N05 的显示语言不同。
- **最小处理与验证**：只在移动端以当地日/周窗口、可核验观测和有效修订生成描述，无可靠新变化就如实说；旧缓存可读但不能冒充当天，桌面原有排名不动。固定时间覆盖全旧、新修订、无更新关注和跨界场景。

### S09 · Android 设备门禁可能跑错目标并用无关结果假通过

- **证据位置**：scripts/verify-android-device.ps1:143–150,166–199,244–292。
- **事实与影响**：已有设备可盖过期望的 AVD；选定序列没有约束 Gradle 的实际目标，报告可混入其他设备；启动与清退分支也缺少自建目标身份绑定。风险包括碰到用户实机或将旧 XML 计作本轮通过；没有执行设备动作。
- **最小处理与验证**：只允许本次隔离 AVD/端口和明确身份；实际 Gradle 目标及同次指定用例报告都匹配，清理只针对本次创建的进程。探测与构建有总截止、日志有界；用合成 ADB/Gradle 替身证明异名、他机与历史报告均不计通过；不运行用户真机。

### S10 · 无签名要求没有在 Gradle 配置与产物两端同时封闭

- **证据位置**：android/app/build.gradle:13–22,39–62；scripts/build-android-release.ps1:215–225,261–268。
- **事实与影响**：配置阶段即会尝试读已配置的正式签名设置，Debug 也可能经过；脚本又允许选到旧候选，未证明实际 Release APK/AAB 未签名、清单不可调试。W1 精确隔离产物不等于下一次普通命令天然安全；没有打开正式签名文件。
- **最小处理与验证**：限定 A5 未签名构建在配置读取前就短路正式签名路径，仅验证本次新产物，校验 APK/AAB 签名和打包清单。用户日后的正式签名流程不改、不接触真实材料；使用隔离合成空配置及已知合成产物检查。

### S11 · 后台收件箱超过前 50 条或中断可静默丢记录

- **证据位置**：android/app/src/main/java/com/glassnews/app/mobile/BackgroundSyncConfigCodec.java:39；GlassNewsBgSyncJobService.java:244–254；GlassNewsBgSyncPlugin.java:77–104；src/mobile/engine/automation-rules-service.ts:710–721,787–804。
- **事实与影响**：原生可留下 100 条却把整份先清除；手机只消费前 50 条再分次落盘。余下条目确定不会被该批消费，任意中途终止也可丢已取未存条目。
- **最小处理与验证**：保留已有 JSON/schema，原生原子写，按批读取，持久层成功后按稳定 ID 确认移除；重试幂等、并发新增不可被误删。测试 51/100 项、失败后重进与并发追加；如果需改格式或加依赖先问。

### S12 · 后台调度失败或被系统取消仍报成功或继续干活

- **证据位置**：android/app/src/main/java/com/glassnews/app/mobile/GlassNewsBgSyncJobService.java:78–129,142–149,396–428；GlassNewsBgSyncPlugin.java:57–66；src/mobile/views/MobileBackgroundSyncCard.tsx:85–92。
- **事实与影响**：重复提交可取消原有健康作业，忽略新调度拒绝却回报保存；系统发停机信号后工作仍可继续取源、写箱或发通知。没有实测 Doze、电量或后台触发率。
- **最小处理与验证**：核对调度结果，相同配置幂等，失败时保留健康作业/明确反馈；增加总时限和取消链，停止后禁止写入或通知。用合成调度拒绝/取消与 W5 真实系统条件分别验证。

### S13 · 快速切换文章可能显示上一页的正文或摘要

- **证据位置**：src/mobile/views/MobileMainRouter.tsx:159–197；src/mobile/hooks/useMobileReaderController.ts:92,158–185,425–433；src/mobile/views/MobileReaderView.tsx:102。
- **事实与影响**：共享阅读器实例会换 URL，异步请求不校验代际，旧结果可覆盖新页；摘要也没有在转换文章时及时解除旧绑定。可能把别篇内容误当作当前文章。
- **最小处理与验证**：将正文、错误和摘要与规范 URL 及本次请求绑定，丢弃过期结果并保存已有正确缓存。用受控延迟的两篇合成文章及两份合成摘要验证归属，不调用真实模型或网络账户。

### S14 · 地址中的内嵌凭据可进入标称无凭据的备份

- **证据位置**：src/mobile/views/MobileWebdavSyncCard.tsx:79–85；src/mobile/storage/driver.ts:293–299；src/mobile/engine/interop-service.ts:242–247,423–439。
- **事实与影响**：WebDAV 地址原样保存、导出和恢复；运营时拒用带凭据地址的逻辑不能保护已经落盘或导出的值。这与 S05 的认证目标绑定不同，没有查看真实配置。
- **最小处理与验证**：保存和进口时拒绝地址内认证部分，导出再按源字段防御性净化。用合成哨兵查备份，不扫描用户旧配置、不改 v4。

### S15 · 远端旧墓碑可撤销用户明确重新收藏或关注

- **证据位置**：src/mobile/engine/library-service.ts:54–69,90–100；src/core/local-sync-merge-pure.ts:174–181。
- **事实与影响**：显式重新添加只清本机墓碑，另一设备旧副本仍会优先于任何版本；另一方面该规则阻止旧副本擅自复活。
- **最小处理与验证**：用户在 W2 汇报后按 §4 明确批准：仅能证明是用户在较旧墓碑之后主动重新添加的事件，才可覆盖该旧墓碑；陈旧导入、非明确重建、相同或未知顺序仍保留原防复活规则。不改 schema 或格式；现有证据不足时不放行。不用全局时间优先替代。用合成夹具分别检验明确且更晚的重建、陈旧导入和无法确定顺序。

### S16 · 删除与记墓碑分两次提交，终止可截断删除意图

- **证据位置**：src/mobile/engine/library-service.ts:41–49,79–87。
- **事实与影响**：本机删除成功后才写墓碑，两者之间的中断会让旧记录有机会重现；无论 S15 规则取舍如何，这条本地写入都应可恢复。
- **最小处理与验证**：用现有事务或可续接机制一起记录删除与墓碑；合成中断后重启和同步旧副本验证。必须改数据格式或 schema 时先问。

## P2

### N01 · 系统返回与局部对话框的焦点/取消边界不协同

- **证据位置**：src/mobile/MobileApp.tsx:68–93；src/mobile/native/device-bridge.ts:207–219；src/mobile/views/MobileConfirmSheet.tsx:33–50、MobilePinchLightbox.tsx:100–107,205–212。
- **事实与影响**：返回只看路由和 Tab，不优先处理局部对话框；直接 open 的对话框未建立原生模态焦点隔离，可能在填表或灯箱中直接退路由。
- **最小处理与验证**：按最上层对话框先处理、保留忙碌和取消语义，模态时约束并恢复焦点。先做键盘/back 行为回归，真实 TalkBack 留 W5。

### N02 · 个别开关缺功能名、选中与当前页仅靠视觉

- **证据位置**：src/mobile/views/MobileReadingAudioCard.tsx:26–93；MobileSettingsTab.tsx:117–128,139–202；MobileTabBar.tsx:26–39；MobileAdaptiveShell.tsx:58,61。
- **事实与影响**：部分控件的可访问名字只是 ON/OFF，功能文字未关联；选项和当前 Tab 缺状态语义，双栏部分标签也未本地化。
- **最小处理与验证**：关联本地化功能名及当前状态，测试按无障碍名称定位和切换。真实读屏、顺序和焦点不以静态断言代替。

### N03 · 两个热点操作按钮的源码尺寸不足 44px 基线

- **证据位置**：src/mobile/mobile.css:78–104；src/mobile/views/MobileHotControls.tsx:42–58。
- **事实与影响**：热点操作用独立 capsule，没有使用已有的 44px 触摸类；声明尺寸静态约 27px，不是设备测量。
- **最小处理与验证**：沿用现有触摸尺寸，不改视觉层级；以实际元素 bounds 验收 44px，不只 grep 样式类。

### N04 · 暗色纸面的小号错误文字对比不足

- **证据位置**：src/mobile/views/MobileDiagnosticsSheet.tsx:95–97；src/mobile/mobile.css:60–64；src/styles/palette.ts:291–294。
- **事实与影响**：诊断小字红色在对应暗卡纸面按源码值估算约 3.54:1，低于 4.5:1；未经设备测量。
- **最小处理与验证**：为错误文字选各纸面合格的语义色，按五纸面实际前景与背景验收，不放宽 4.5:1。

### N05 · 移动简报生成语句绕开四语词典

- **证据位置**：src/mobile/engine/briefing-and-stats-service.ts:193,252–266；src/core/briefing-stats-pure.ts:38–56。
- **事实与影响**：英文、日文、韩文界面仍能展示硬编码中文的系统生成句；外部报道原文不是这个问题。
- **最小处理与验证**：只在移动呈现层用当前 locale 模板，已有存储继续可读；核对四语变量和无真实内容时的文案。若需改共享桌面模板/持久格式先问。

### N06 · 全败或部分失败时刷新反馈与成功时间戳不准确

- **证据位置**：src/mobile/hooks/useMobileWorkspace.ts:188–207；src/mobile/engine/sync-service.ts:549–564,729–744。
- **事实与影响**：全败仍可触发成功反馈并进入冷却；部分失败用户会看到失败横幅，但成功 toast 没区分；零合格结果也可能写成源成功。并非页面完全不报失败。
- **最小处理与验证**：分别反馈全败、部分和成功，失败不写成功时间；已抓取零合格条目、旧缓存和离线空态分开，保留源级隔离并验证下次启动行为。

### N07 · 简报统计读取失败后可一直显示加载

- **证据位置**：src/mobile/views/MobileBriefingView.tsx:31–59,146–147,281–282。
- **事实与影响**：读取 Promise 失败没有错误状态；数据仍是 null 便反复呈加载界面，没有当前页面重试。
- **最小处理与验证**：提供明确的错误和重试、正确清理加载状态；用合成首次失败／重试成功证明行为。

### N08 · 移动浏览器 E2E 条件分支可静默跳过已承诺的音频场景

- **证据位置**：e2e/mobile-a4.spec.ts:25–37,284–315,451–455；e2e/mobile-a3.spec.ts:61–82；playwright.mobile.config.ts:20；tests/mobile-a4-bundle-csp-and-i18n.test.ts:181–185。
- **事实与影响**：明确有音频的夹具有分支允许控件不存在而不执行队列/睡眠验证，CSS 字符串不证实实际触控；非 CI 可复用已有服务，宽泛过滤资源失败也可能遮住本应成功的本地资产。历史 7/7 不证明每个分支都执行了。
- **最小处理与验证**：隔离测试端口并确认构建版本，必有音频的夹具务必定位控件后运行行为；空音频另设反例，只忽略明确设计的合成网络失败；触控行为归 N03。只能加强，不删除、弱化或跳过现有断言。

### N09 · 移动 AAR 与字体的第三方许可归属闭环不足

- **证据位置**：THIRD_PARTY_NOTICES.md:25–36,45–52；android/app/build.gradle:68–72；W1 APK/AAB 的只读归档目录。
- **事实与影响**：文档覆盖若干直接包但缺 AndroidX 直用项与实际 SQLCipher 闭包归属；归档内有这些类库和字体，未见共同 NOTICE 与两套字体授权文本。不是已对外发包违规，也不代填未核实的 SPDX。
- **最小处理与验证**：W6 以实际解析包和归档闭包核准归属、授权文本与离线可用位置，保持 GPL/AGPL 防火墙；不加依赖，把归档内容断言纳入出包验收。

### N10 · 平板阅读进度依据 window 而不是实际分栏滚动宿主

- **证据位置**：src/mobile/mobile.css:330–363；src/mobile/hooks/useMobileReaderController.ts:187–227；useMobileScrollMemory.ts:19–36,46–68；e2e/mobile-a4.spec.ts:469–524。
- **事实与影响**：分栏由独立滚动容器接收动作，存取仍看 window；离开过快还可能清掉未落盘的尾值。现有宽屏 E2E 证了独立滚动结构，不证真实文章进度持久。
- **最小处理与验证**：从实际滚动宿主存取，折叠变化保留锚点，离开/隐藏写尾部；用长文章验证手机版与分栏下保存、返回及重开。

### N11 · 单源重试可能同时触发无关的联网与状态更新

- **证据位置**：src/mobile/engine/sync-service.ts:626–666,682–704。
- **事实与影响**：目标覆盖仅限基础 RSS/适配器阶段，同一单源入口仍会调度已配置的外部同步、Watch 或其他后台状态。用户只重试某一来源，不期待这些副作用。
- **最小处理与验证**：只让单源操作执行目标抓取和必要的本地归并；外部并行工作各自门控。用注入网络替身证明未指定的目标零请求、目标失败不拖累别的来源。

### N12 · 播放器进度事件重复更新媒体会话与前台通知

- **证据位置**：src/mobile/engine/audio-controller.ts:184–251,445–451；android/app/src/main/java/com/glassnews/app/mobile/GlassNewsMediaService.java:58–70,190–201。
- **事实与影响**：常规进度事件反复设置相同媒体处理器和元数据，原生链路频繁更新媒体前台服务/通知；实际频率、耗电未测。
- **最小处理与验证**：只在状态或元数据变化时更新，位置有界节流，保留暂停、播放、跳转即时反馈。以合成事件序列校验；真实耳机、锁屏和耗电仍待设备。

### N13 · 原生冒烟中若干断言与‘已验证’名称不符

- **证据位置**：android/app/src/androidTest/java/com/glassnews/app/mobile/GlassNewsMobileSmokeTest.java:91–106,183–187。
- **事实与影响**：WebView URL 等待耗尽无明确断言，小组件路径创建 RemoteViews 但未应用到实际视图；设备拒权、进程恢复、旋转和折叠也未覆盖。通过编译不证明曾执行这些设备行为。
- **最小处理与验证**：保留现有断言，增补真实渲染可见、系统状态、同轮设备用例结果；W5 在批准的隔离设备上验证，不靠改阈值或删用例。

### N14 · FileProvider 路径比实际分享用途宽

- **证据位置**：android/app/src/main/res/xml/file_paths.xml:2–4；AndroidManifest.xml:63–70；src/mobile/native/device-bridge.ts:393–419、card-share.ts:9–19。
- **事实与影响**：已知分享只用缓存 exports；授权根更宽。Provider 已不导出，靠临时授权；没有实际泄漏证据。
- **最小处理与验证**：缩到实际出口子目录，核两种分享仍可用且无关目录不在授权范围。

### N15 · 异常与对端错误未按安全字段封口

- **证据位置**：src/mobile/engine/webdav-sync-service.ts:962–975,1080–1083；lan-transfer-client-service.ts:108–118,236–238。
- **事实与影响**：异常原文可进 SQLite，对端文本可作错误码；截断不是脱敏。未见实际用户密钥泄露。
- **最小处理与验证**：限制落盘为已定义错误码/状态，用合成哨兵查 DB、界面与导出，保留足够定位信息。

### N16 · Keystore 可用即被标为‘硬件支持’

- **证据位置**：src/mobile/native/vault-bridge.ts:51–56,68–76；src/mobile/views/MobileWebdavSyncCard.tsx:196–205；Android GlassNewsVaultPlugin.java:128–153。
- **事实与影响**：插件存在不证明其安全级别；不否定原生保险箱或加密已使用。
- **最小处理与验证**：区分系统密钥库可用和硬件级别已确认，不查真实密钥值或擅改策略，未知时如实展示。

### N17 · 原生响应穿桥前未见有界长度，JS 超时不保证原生取消

- **证据位置**：src/mobile/native/http-bridge.ts:128–170,204–214,294–325。
- **事实与影响**：先让原生取得响应、后做 JS 限长，保护不到上游；JS 超时没有证明对应原生任务停止。
- **最小处理与验证**：既有原生读取层有界并贯通取消；用合成流验证超限即停。维持现有阈值和依赖，不做真实流量压力。

### N18 · 配置重复同步可掩盖真实改动并清空本机监测状态

- **证据位置**：src/mobile/engine/webdav-sync-service.ts:399–405,769–793；watches-and-discovery-service.ts:414–417。
- **事实与影响**：每次导出设置用当前时刻，可能压过远端真实改动；重复应用同一搜索监测会重置本机用量和执行记录。
- **最小处理与验证**：保留真正变更版本和本机运行状态，只合并受同步控制的配置；合成重复应用与两端真正改动验证幂等。

### N19 · 新清单首次并发创建可遗漏其他设备

- **证据位置**：src/mobile/engine/webdav-sync-service.ts:998–1010,1045–1059；src/core/webdav-client-pure.ts:147–165。
- **事实与影响**：已有清单有匹配条件，首次创建却没有；两端可能都收到成功但一方没登记。独立设备文件并不必然丢失。
- **最小处理与验证**：对支持的服务使用条件创建并冲突后重读合并，明确不支持或失败，不谎报首次登记；本地合成并发夹具验证。

## P3

### I01 · 部分相对日期之外的短时间格式固定

- **证据位置**：src/mobile/views/time-format.ts:6–15。
- **事实与影响**：短时间使用固定 MM-DD HH:mm，未根据语言习惯展示；未见数据实际时间因此改变。
- **最小处理与验证**：保留为后续建议；W3 不处理。

### I02 · 快捷方式、Widget 的动作归属可再收敛

- **证据位置**：AndroidManifest.xml:51–61；Android GlassNewsAppShortcutsPlugin.java:29–55、GlassNewsWidgetPlugin.java:29–57。
- **事实与影响**：已有显式不可变 PendingIntent 和动作白名单，未证实任意动作可执行。
- **最小处理与验证**：保留建议：核实已经递达的动作原子出栈和系统广播范围；W3 不修。

### I03 · 后台 XML 解析的安全假设可显式固定

- **证据位置**：Android GlassNewsBgSyncJobService.java:435–449。
- **事实与影响**：未发现实际读取外部实体的证据，默认解析器策略未在设备验证。
- **最小处理与验证**：以后补拒绝外部来源、零额外网络的解析守卫验收；只记建议。

### I04 · 全量快照与交叉查找需用合成长库先量化

- **证据位置**：src/mobile/hooks/useMobileWorkspace.ts:120–147,225–231；src/mobile/storage/capacitor-sqlite-driver.ts:271–285,325–329,400–403；src/mobile/engine/sync-service.ts:435–438；src/mobile/views/MobileMainRouter.tsx:122–124。
- **事实与影响**：首启和部分刷新读取完整快照，部分候选相互遍历；没有实测延迟、内存或耗电超标。
- **最小处理与验证**：先在 W5 量化；若需要，再做索引/局部投影，不砍可用内容掩盖问题。

## 13 个审查视角

| 视角 | 本波实读/抽查与限制 | 进入账本 |
| --- | --- | --- |
| 1 安全 | 核对 Capacitor/WebView/CSP、应用组件声明、PendingIntent/FileProvider/白名单与公共请求链、阅读器净化和日志静态边界。未接触真实凭据或做外部探测。 | S04、S14、N14、N15、N17、I02、I03；其余属静态抽查，不替代 W5。 |
| 2 密钥与加密 | 核对四前缀、同步加密可选分支、.gnxfer 口令处理与固定参数、LAN 指纹比较和导入边界。没有真的换账号或回拨真实服务。 | B04、S05、S14、N15、N16；B02 是解密后的格式分歧。 |
| 3 数据完整性 | 核对逐版本建表与事务顺序、三驱动降级和墓碑调用、非原子恢复及备份往返。IndexedDB 的 versionchange 建库是事务内，但后置写/删分开；内存驱动不是持久迁移证据。 | B01、B03、S01、S02、S11、S15、S16；真实杀进程、断电恢复 NOT_RUN。 |
| 4 桌面互通 | 逐条比对 v23/V4 数据形态、R23 可选区域、.gnxfer、LAN 默认 provider 和 WebDAV 合并路径。原完整恢复按原契约保留。 | B01、B02、B04、S01、S03、S06、S15、S16、N18、N19；设备/WebDAV 与桌面真正对拍 NOT_RUN。 |
| 5 信源与网络诚实性 | 抽查默认源包、离线缓存/空态、源隔离、重试、时间窗口和反馈，无证据不把旧缓存称为新数据。 | S04、S07、S08、N06、N11、N17、N18；默认信源外网探针 W5 NOT_RUN。 |
| 6 Android 生命周期 | 核对原生权限、后台/媒体、返回、JobService、开机接收器、目标版本与设备报告链。W1 同源 APK 清单确认 minSdk 26 / targetSdk 37；未见 target 变为低版，不将缺显式声明报为当前故障。 | S06、S09、S11、S12、S13、N01、N13。预测返回手感、杀进程、Doze、拒权、Insets 仍须设备实测。 |
| 7 性能与耗电 | W1 首屏已实测 501,449/819,200 B 和包体；检查后台取消边界、音频进度更新和分栏滚动路径。 | S12、N10、N12、N17、I04；冷启动、长列表、内存增长、实际耗电 NOT_RUN。 |
| 8 体验与视觉 | 读五纸面/四语的既有浏览器矩阵、UI 路由与视口样式。历史 E2E 不是本波重跑。 | S13、N01、N03、N04、N10；手机/平板/折叠屏、横屏、系统 200%、遮挡的实际系统行为留 W5。 |
| 9 无障碍 | 核对可访问名、当前状态、焦点模态和尺寸/色值。源码尺寸与对比估算不是 TalkBack 或设备测量。 | N01–N04；TalkBack、44px 实际 bounds、实机对比演练 NOT_RUN。 |
| 10 国际化 | 四语 776 个单行移动消息键及占位符、Android 23 个可译键及格式占位符已静态比对；4 个非语言常量不计漏译。核对界面绕开词典、日期规则与字体的使用边界。 | N02、N05、I01；日韩实际字体选中 NOT_RUN。 |
| 11 接线与诚实反馈 | 核对按钮处理、反馈、生成简报、同步与错误态，没有把历史 7/7 当作接线全覆盖。 | S08、S13、N06、N07、N11、N16；不宣称所有按钮或全部生产源已核。 |
| 12 测试质量 | 审 W1 受控实测与静态/行为断言差异、条件分支和原生报告。旧 R22 受保护素材的隔离失败仍按原记录，不列为本波新缺陷，不伪造、不跳过。 | N08、N13，S09/S03 补真实目标与默认 provider 断言。设备安装 NOT_RUN。 |
| 13 发布与许可 | 核对现成归档、版本 0.1.1 / Android versionCode 102、com.glassnews.app.mobile 和 R8 保活源；W1 同源 Release 不是 Debug，清单 allowBackup/明文网络保持 false。没动正式签名。 | S10、N09；完整授权闭包、R8 运行保活、签名后的安装与商店分发未核。 |

## 进入 W3 前的决定与 §4 停问

W2 不授权开始实现。W3 仅处理 P0/P1 与有确凿证据的 P2，按缺陷簇先落账、保持原断言、另行留回归；P3 只记录。A5 本地并入不得用静态推断、旧报告或跳过顶替设备和数据门禁。

- **现有备份、桌面专属资料**：先走既有 v4/已有加密包形态的非破坏性兼容；不把缺区当空区、不覆盖桌面专属行。若要新格式、把未表示的 R23 资料持久化或改变惯用桌面恢复，请先给出事实、影响和可选方案让用户决定。
- **Android 17（S06，W2 严重项汇报后的用户批准）**：仅新增 `ACCESS_LOCAL_NETWORK` 作为第七项，只在明确发起 LAN 配对或私有 WebDAV 连接时请求并在该动作范围内使用，不在启动/后台弹窗，拒绝时如实提示，不绕系统限制。W1 的实测仍是六项，W2 没改清单。没有额外目录/存储授权。
- **墓碑语义（S15，W2 汇报后用户批准）**：只有可证明是较晚的用户主动重建，才可覆盖较旧墓碑。陈旧导入、无法确认先后或不明意图继续被挡，不改数据格式或 schema。S16 的本地原子性仍独立处理。
- **严格停止**：需要改变用户可见行为（纯缺陷修复除外）；改数据格式或 schema（v4 内的无损修复除外）；新增未经授权的权限（原六项 `INTERNET`、`ACCESS_NETWORK_STATE`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK`、`POST_NOTIFICATIONS`、`RECEIVE_BOOT_COMPLETED`，以及上述一项有场景限制的批准）；新增 Gradle 或 npm 运行时依赖；放宽红线、断言、阈值或跳过；改桌面既有行为（仅合并兼容的最小适配除外）；无法裁决的语义冲突；`main` 新提交或桌面主工作树有已跟踪改动；任何破坏性/不可逆操作。遇到以上任一项，先陈述事实、影响与建议，等用户决定。

本地始终不推送、不打标签、不发 Release。历史证据对照见 [A5 验收](acceptance.md)、[W1 合并审计](merge-audit.md)。
