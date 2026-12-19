# A5 W5 · Android 公开只读取证与实物手测清单

只在本波授权、与日用环境隔离的测试 Android 镜像和合成库执行；不使用用户设备、账户、同步服务、钥匙、用户剪贴板或私人数据。网页、桌面、Node／浏览器转接和模拟响应都不是实际 Android 公网证据。

## 2026-12-19 实测

**后续归因**。独立 DNS 对照 `device-phone-647b3176faeb4db4bef7d9e7d1d9fe55`（744092ac，11:27–11:28 UTC）在通过 Android 网络验证后，用系统解析器各查一次原两域名。两者通过代理前置检查，所有返回值均属于 198.18.0.0/15，生产 `BoundHttpClient.checkedLookup` 对两组原答案均报 BENCHMARK_REFUSED。宿主系统解析分类一致。此版与 ff4406fd 的 Android 主代码、移动与核心源码无差异。原生桥收到 GET 不表示已发到网站，这个环境在连接前即可复现拒绝。没有重发 GET，也没有证据还原此前每次的具体异常、判断代理软件品牌或证明其他网络的可用性。

保留生产地址限制。下次获准在正常返回公网地址的隔离网络复验时，分别核对单次 GET、HTTP、UI 和收据，仍不绕代理、不换 DNS、不追补本轮。切勿将本次诊断计入成功率。

三个独立的 API 37 x86_64 手机来宾，ff4406fd，调试 APK SHA-256 `9579236ad3218f7507ab364db0002a1cb206935a051e7652e245ab3b512c4e65`。各从 0 条开始，实际点击一次，原生桥各接收一次指定 GET 并结束，均恢复离线并完成 JUnit。三次 HTTP 状态都为 UNKNOWN，无法证明已到达远端服务器。下表目录相对 `artifacts/mobile-a5/w5/`，每次留有设备回执和独立的 prepared.json、receipt.json。

| 入口 | UTC | 耗时 | 结果 | 目录 |
| --- | --- | ---: | --- | --- |
| BBC Sport 单频道刷新 | 11:05:50 | 1455 ms | ADDITIONAL_REQUEST_NOT_FOLLOWED_BY_SCOPE，另两次桥请求被阻止 | device-phone-d3fbd662ac4749ba997456fcd44d8996 |
| Hacker News 公开讨论 | 11:07:24 | 273 ms | EMPTY_OR_ERROR_UNKNOWN，离线前置阻止三次正文读取 | device-phone-17fb15bd9ad54c028b5a231db33e59a8 |
| BBC Technology 直接 RSS 嗅探 | 11:08:54 | 309 ms | EMPTY_OR_ERROR_UNKNOWN | device-phone-25d42e6652384eebb48099ba94b3551f |

共执行 3 项，有结果 0/3，已证空 0，已证 HTTP 或传输失败 0，仅缓存 0，无法判定 3（含范围受限 1），未测 0。三次均未满足真实内容成功条件，不推断网站可用率。更早的 764a1e8e… 仅离线准备，授权过期，未发请求。现将仪器子进程标准输入独立关闭，控制台只向操作者读取单次授权；未重发任何已放行样本。

## 开始前

1. 由当前唯一设备操作者确认 Android 测试镜像、APK 版本与 SHA-256。记录 AVD 测试标签、API 和候选提交，不记设备 ID 或 IP。若没有启动正常、可装包的独立测试机，就停在 `NOT_RUN`；不要转去试实体设备。
2. 首次打开测试 App 时保持隔离离线。设置 → 阅读／省流和音频 → 关「在 Wi-Fi 上启动时自动刷新」；确认未配置任何账号、BYOK 或 WebDAV，后台摘要和自动化未启用。默认设置可能在启动时整批同步，不要先放公网再配。仅在回到目标入口时，按本波已批准的范围开放正常公网；不改证书、代理、DNS、安全策略，不补链路。
3. 三项串行，每项一次主动操作，不重试、不换目标、不进行首页整包刷新；不用任何 HEAD/GET 工具替被测 App 发请求。需要正常 DNS、TLS、系统代理风险边界与原生 HTTP 栈都可用。若隔离策略不能安全限制本次窗口则记 `NOT_RUN`，不要临时扩大范围。
4. 限定以下具体来源和用户操作；不登录、不传入凭据、不点赞、不发言、不对新闻做模型分析、不订阅。RSS 嗅探直接输入出版社公布的 feed，不输入站点首页、不手动试常见路径。仅在确知是标准 RSS 时跑这一条；若目标返回异常 HTML 并可能扩至未知路径，立即停止该路、记范围阻塞，不用候补路径碰别的资源。

## 三项最小路径

| 项 | 已有 Android 入口与固定公开数据 | 记录什么 |
| --- | --- | --- |
| D · 一个内置默认源 | 在「设置」选 **Global**，不触碰全局刷新。频道 → 内置频道 **BBC Sport** → 只按该频道里的「刷新」一次。对应 `rss-preset:bbc-sport`，[BBC Sport RSS](https://feeds.bbci.co.uk/sport/rss.xml)。频道刷新只给 `syncSingleChannel` 一个已有计划项。 | 点击前与结果后的频道条数、是否已见缓存、成功／空或失败的 UI 文案类别。当前结果有新增条目且原生网络运行得到证据，才能记有结果；如果只是显示原来条目，记缓存，不能冒充当前公网上游可用。 |
| H · 一篇新闻的公开热议 | 只使用 [Hacker News 公开帖 43279239](https://news.ycombinator.com/item?id=43279239)。用只含此公开 URL 的预设测试分享文本经 Android 系统分享接收路径打开到阅读器；阅读器内点一次「公开讨论」。既有入口请求 `https://hn.algolia.com/api/v1/items/43279239`，不打开原帖的外站链接，不点翻译／研判／刷新评论。若不能在隔离设备中从公开 URL 走到对应阅读器，不替换链接或读取真实剪贴板，记 `NOT_RUN`。 | 区分打开阅读器和展开热议两步；热议标记缓存／新取回、Hacker News 归属与可见评论数，不保留内容或作者。打开阅读器成功不等于评论 API 成功，显示无评论也不直接等于 HTTP 200。 |
| R · 一个直接 RSS 嗅探 | 频道 → 订阅生态区 →「嗅探 RSS」，只输入 [BBC Technology RSS](https://feeds.bbci.co.uk/news/technology/rss.xml)，点一次。已有 `discoverMobileFeeds` 使用原生 transport；正常直接返回可解析 RSS 后结束，不应出现额外候选请求。不点「订阅」。 | RSS 格式、候选数和条数；不保留标题或全文。若只有「未找到」且没有受控状态证据，记「无有效候选，原因未观测」，不要将其归为 DNS、超时、限流或 200。 |

实现入口：[`MobileChannelFeedView`](../../../src/mobile/views/MobileChannelFeedView.tsx)、[`syncSingleChannel`](../../../src/mobile/engine/sync-service.ts)、[`MobileCommentsPanel`](../../../src/mobile/views/MobileCommentsPanel.tsx)、[`fetchMobileArticleComments`](../../../src/mobile/engine/comments-service.ts)、[`MobileEcosystemCard`](../../../src/mobile/views/MobileEcosystemCard.tsx)、[`discoverMobileFeeds`](../../../src/mobile/engine/watches-and-discovery-service.ts)。在原生环境下，上面三个服务都走 [`createMobileFetch`](../../../src/mobile/native/http-bridge.ts)；此引用关系仅用于复跑，不能证明某次设备调用真的发生。

### 独占操作者的两段验收（Android 测试包专用）

**默认不联网。** 不带本组参数时，普通设备测试只把此独立用例列为 `NOT_RUN`／跳过。真实取样只由当前自建 API 37 x86_64 模拟器的独占操作员在其已核准的私有 Android 测试会话明确选择 `com.glassnews.app.mobile.GlassNewsMobilePublicReadTest#readsOnlyOneExplicitlyAuthorizedPublicItem`，一次选一个。不要用系统默认设备或整套 connected 测试来做在线取样。

- 在来宾仍无活动网络时，运行专属用例；传 `a5Fixture=owned-avd`、`a5RunId=<32位小写hex>`、`a5PublicCommit=<40位小写hex>`、`a5PublicApkSha256=<64位小写hex>`、`a5PublicGrant=one-scoped-public-get`，并只选 `a5PublicProbe=bbc-sport`、`hn-thread` 或 `bbc-technology-rss` 之一。候选 debug APK 的摘要会在设备读其自身安装包后确认。操作员另外把运行绑定到自己的 AVD、隔离端口和 APK 构建收据；普通用户的设备或资料不得参与。
- 等本应用真实 UI 完成离线前置，确认并等待私有目录 `files/a5-public/<nonce>/<probe>/prepared.json` 与对应 `A5_PUBLIC_READY`。它说明启动刷新已关闭、后台任务不待运行、固定入口上的结果基线为零，**不是网络证据**。HN 先在来宾离线时以合成的固定公开 URL 走系统分享目标；正文请求在测试里阻止，在线只点公开评论。
- 只有在核对 READY 和 nonce 后，操作员才可在该私有目录放 `allow-online.txt`，唯一内容 `ALLOW:<nonce>:<probe>`；在同一应用私有目录写入完整临时文件后原子改名，以免遇到半写标记，**先放标记，然后开放来宾公网**。测试仍一直阻拦应用请求，直到确证来宾网络可用并且正要点击该按钮，才允许所选固定 URL 的第一条普通原生 public GET。若无法做到这一步就不放行；缺标记、设备不合、前置失败和没有匹配调用均不算绿。不要为了拿到结果改 Windows 防护、证书或代理。
- 仅测试 APK 的此轮页面防误层关闭浏览器网络加载，禁止鉴权、正文、非公开范围，以及所有非本次 URL、重试、候补和重定向下一跳；第一条被允许的请求仍原封不动进入既有原生 HTTP 实现，响应也不被代造、改写或保存。转向、重复、候补被阻断要明标「取样边界未跟进」，不能冒称正常用户自由重定向时同样的结果。收据不声称整个 Android 来宾操作系统零外连。
- 以同 nonce 的 `A5_PUBLIC_RESULT` 与 `receipt.json` 对出状态、摘要、受控发送次数、可见条数和观察耗时；没观察真实状态仍写 `UNKNOWN`。只要最后没有可信 nonce 收据，不论测试框架显示何结果，都不算 Android 公网实测。在可读结果或错误后尽快关闭来宾网络，保持串行；不要为了绿灯重复运行已尝试样本。不要复制完整设备日志、请求或新闻内容。

## 收据口径

- 每条仅记：UTC 时间、候选提交／APK SHA-256、隔离镜像的测试标签及 API、入口步骤、固定公开来源、是否实际点击、可观察到的原生证据类型、耗时、是否缓存、可见结果数、精确 HTTP 状态（若现有安全证据可观察）、失败类别和一句不包含正文的说明。没有 HTTP 值就写 `UNKNOWN`，绝不补 200。不要抓包、留整份设备日志、报真实主机地址或读取凭据来补证。
- `SUCCESS_WITH_ITEMS`：实际 Android 新请求完成且 UI 显示至少一项，无已知缓存冒充。HTTP 状态只有在可观察时才填写；否则保持 `UNKNOWN`。 `RESPONSE_EMPTY`：有证据说明真实成功响应为空。 `EMPTY_OR_ERROR_UNKNOWN`：只看到空 UI／通用失败，无法区别响应为空与故障。
- `TIMEOUT` / `RATE_LIMITED` / `NETWORK_BLOCKED` / `HTTP_ERROR`：只依实际观察到的原生错误或响应分类；若只见超时迹象或估计等待时间，写不明而非断言。429 不是失败后重打的理由；遇 401/403、强制登录、代理或安全限制就停。只有缓存时单列 `CACHE_ONLY`。有模拟器但未执行某项仍是 `NOT_RUN`。三项是小样本线索，不是硬门禁或所有源的通过率。
- 报告汇总「有结果／已证空／失败／缓存／无法判定／未测」及实际执行数；不把未执行、缓存或夹具算成功。W5 发过一项也不能外推其他源或宣称对外网站恢复。

## W5 实物手测清单（无对应真实收据时均为 NOT_RUN）

| 项 | 在什么条件下才算测过 | 不可以替代 |
| --- | --- | --- |
| 真耳机与实体音频按键 | 一台获准测试的实体 Android，用实体有线／蓝牙耳机触发播放、暂停、下一条，确认无重复、无错路由 | JVM、模拟器播放器、浏览器播放 |
| 系统锁屏媒体控制手感 | 真实锁屏后，用系统媒体面板和耳机切换，睁屏／解锁不会丢队列或越过用户控制 | 测试 Activity 展示组件、媒体会话对象存在 |
| Doze 真实触发与网络／耗电 | 独立测试设备在实际锁屏、静置及电源条件下进入系统确认的 Doze，记录延迟后的可见状态与恢复；真正 Wi-Fi／移动网络转换另记 | 强制设置、实验室手动开关、模拟时钟 |
| 实体桌面小组件刷新 | 在已获准的一台实体机的真实系统 Launcher 放置 4×2 小组件，经历刷新周期或实际重启，确认内容与一次点击去向 | 静态截图、包内 XML、模拟器 Launcher |
| 实体触屏手感 | 手机上试快滚、手势返回、横竖旋转、长按、捏合，记录误触和滚动，折叠屏实物铰链感受另记 | 用鼠标拖动、截图或模型视觉判断 |

不借用户设备、不为了填清单改 Windows 保护设置、不代用户授权其他系统。模拟器同类结果可以单列，不解除上述实物缺口。

## W6 复验顺序与证据要求

1. 使用隔离的 Debug 与 androidTest 同源包，记录提交、两包哈希、设备形态、系统版本及实际用例数。安装和启动通过只覆盖基础冒烟。不得选用已有个人设备。
2. 继续保留 W5 的公网 0/3 记录。仅在解析与网络条件恢复且另获公开探针授权后复测正文、评论与 RSS，分别记录新内容、缓存和失败。禁止绕过地址过滤。
3. 先在无应用的系统设置确认旋转正常，再测阅读位置和返回栈。折叠必须记录前后可用宽度及双栏变化。仅姿态改变不能判重排通过。
4. LAN 先确认无公网默认路由且隔离对端可达，再验主动申请、拒绝、授权、指纹不符终止及双向配对。另测私有 WebDAV、旧系统兼容、TalkBack 和放大字体。文件往返不能替代网络配对。
5. 上表实体设备项目逐项保留。复验前记录授权、测试身份和系统版本，证据去除路径、凭据及个人信息。未执行记 NOT_RUN，环境阻塞单列原因，不用历史结果补本轮通过数。
