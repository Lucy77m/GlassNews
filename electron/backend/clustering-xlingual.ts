/**
 * 桌面跨语装配层：加载压缩离线双语词典并注入共享跨语引擎（src/core/clustering/xlingual-engine.ts）。
 * 保留既有导出签名供 IPC、任务与测试使用；移动端不打包本文件与词典。
 */

import { BILINGUAL_ENTITIES } from './data/bilingual-entities'
import { BILINGUAL_EVENT_VERBS } from './data/bilingual-event-verbs'
import { configureXlingualLexicon } from '../../src/core/clustering/xlingual-engine'

configureXlingualLexicon({ entities: BILINGUAL_ENTITIES, verbs: BILINGUAL_EVENT_VERBS })

export * from '../../src/core/clustering/xlingual-engine'
export type {
  BilingualEntity,
  BilingualVerbFamily,
  ScriptLanguage,
  XlingualInput,
  XlingualLexicon,
} from '../../src/core/clustering/types'
