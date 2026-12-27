import './scripts/qa/force-scale-100.mjs'
import base from './playwright.config'

/** 与默认配置相同，仅把窗口固定为 100% 缩放。 */
export default { ...base, outputDir: 'artifacts/playwright-scale-100' }
