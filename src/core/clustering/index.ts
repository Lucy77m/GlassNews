/**
 * 统一聚类共享内核（纯 TS，零 Node / Electron 依赖）。
 * 桌面侧通过 electron/backend/clustering.ts 装配并注入离线双语词典；
 * 移动端经 src/core/sources-bridge.ts 复用同一实现且不打包词典（跨语分支返回 null）。
 */

export * from './types'
export * from './ontology'
export * from './features'
export * from './xlingual-engine'
export * from './scoring'
export * from './candidate-index'
export * from './category-and-heat'
