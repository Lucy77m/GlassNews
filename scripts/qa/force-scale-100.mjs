/**
 * 以 100% 缩放运行既有实窗脚本：只追加一个 Chromium 启动参数，不改断言与阈值。
 * 高 DPI 主机上 1180×760 会舍入成 1180×761，使旧脚本停在尺寸等待。
 *
 *   pnpm test:e2e:100
 *   node --import ./scripts/qa/force-scale-100.mjs scripts/verify-r7-desktop.mjs
 */
import { _electron } from '@playwright/test'

const FLAG = '--force-device-scale-factor'
const launch = _electron.launch.bind(_electron)

_electron.launch = (options = {}) => {
  const args = options.args ?? []
  // 自带缩放参数的用例（如 DPR 1.25 / 1.5）保持原样。
  return launch(args.some((arg) => arg.startsWith(FLAG)) ? options : { ...options, args: [...args, `${FLAG}=1`] })
}
