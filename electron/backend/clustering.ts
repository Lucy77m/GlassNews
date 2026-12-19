/**
 * 桌面聚类兼容入口：导入即装配桌面离线词典，随后透传共享聚类内核 src/core/clustering/。
 * 既有导入路径与导出签名保持不变。
 */

import './clustering-xlingual'

export * from '../../src/core/clustering/index'
