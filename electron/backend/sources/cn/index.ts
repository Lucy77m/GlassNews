import { dongqiudiAdapter } from './dongqiudi'
import type { SourceAdapter } from '../types'
import { aibaseAdapter } from './aibase'
import { baiduAdapter } from './baidu'
import { bilibiliAdapter } from './bilibili'
import { chinanewsAdapter } from './chinanews'
import { clsAdapter } from './cls'
import { douyinAdapter } from './douyin'
import { eastmoneyAdapter } from './eastmoney'
import { geekparkAdapter } from './geekpark'
import { gelonghuiAdapter } from './gelonghui'
import { hupuAdapter } from './hupu'
import { ifengAdapter } from './ifeng'
import { ithomeAdapter } from './ithome'
import { jin10Adapter } from './jin10'
import { juejinAdapter } from './juejin'
import { kr36Adapter } from './kr36'
import { neteaseAdapter } from './netease'
import { qbitaiAdapter } from './qbitai'
import { qqnewsAdapter } from './qqnews'
import { smzdmAdapter } from './smzdm'
import { sspaiAdapter } from './sspai'
import { thepaperAdapter } from './thepaper'
import { tiebaAdapter } from './tieba'
import { toutiaoAdapter } from './toutiao'
import { v2exAdapter } from './v2ex'
import { wallstreetcnAdapter } from './wallstreetcn'
import { weiboAdapter } from './weibo'
import { zhihuAdapter } from './zhihu'
import { zhihuDailyAdapter } from './zhihu-daily'

export const CN_DIRECT_ADAPTERS: SourceAdapter[] = [
  dongqiudiAdapter,
  clsAdapter,
  thepaperAdapter,
  zhihuAdapter,
  weiboAdapter,
  baiduAdapter,
  toutiaoAdapter,
  bilibiliAdapter,
  douyinAdapter,
  ithomeAdapter,
  sspaiAdapter,
  juejinAdapter,
  qbitaiAdapter,
  aibaseAdapter,
  wallstreetcnAdapter,
  qqnewsAdapter,
  neteaseAdapter,
  kr36Adapter,
  jin10Adapter,
  gelonghuiAdapter,
  eastmoneyAdapter,
  ifengAdapter,
  chinanewsAdapter,
  v2exAdapter,
  geekparkAdapter,
  tiebaAdapter,
  hupuAdapter,
  smzdmAdapter,
  zhihuDailyAdapter,
]

export {
  aibaseAdapter,
  baiduAdapter,
  bilibiliAdapter,
  chinanewsAdapter,
  clsAdapter,
  douyinAdapter,
  eastmoneyAdapter,
  geekparkAdapter,
  gelonghuiAdapter,
  hupuAdapter,
  ifengAdapter,
  ithomeAdapter,
  jin10Adapter,
  juejinAdapter,
  kr36Adapter,
  neteaseAdapter,
  qbitaiAdapter,
  qqnewsAdapter,
  smzdmAdapter,
  sspaiAdapter,
  thepaperAdapter,
  tiebaAdapter,
  toutiaoAdapter,
  v2exAdapter,
  wallstreetcnAdapter,
  weiboAdapter,
  zhihuAdapter,
  zhihuDailyAdapter,
}
