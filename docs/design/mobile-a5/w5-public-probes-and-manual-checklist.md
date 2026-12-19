# A5 W5 · Android 公开只读取证与实物手测清单

这份清单用于执行和记录，不宣称已经通过。只在本波授权、与日用环境隔离的测试 Android 镜像和合成库执行；不使用用户设备、账户、同步服务、钥匙、用户剪贴板或私人数据。网页、桌面、Node／浏览器转接和模拟响应都不是实际 Android 公网证据。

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
