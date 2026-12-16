import { BrowserWindow, Menu, type MenuItemConstructorOptions } from 'electron'
import { mainT, type MainI18nKey } from './i18n-main'
import { readStoredSettings } from './settings-service'

export type MacMenuCommand = 'open-settings' | 'toggle-sidebar' | 'open-search'

function sendMenuCommand(command: MacMenuCommand): void {
  const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
  if (!win || win.isDestroyed() || win.webContents.isDestroyed()) return
  win.webContents.send('app:menu-command', command)
}

/**
 * 仅在 macOS 挂载原生应用菜单（About / 设置 Cmd+, / 编辑 / 显示 / 快捷搜索 / 窗口）；
 * Windows 与 Linux 返回 false，保持无原生菜单栏。
 */
export function installMacApplicationMenu(): boolean {
  if (process.platform !== 'darwin') return false
  let settings: unknown
  try {
    settings = readStoredSettings()
  } catch {
    settings = undefined
  }
  const t = (key: MainI18nKey): string => mainT(key, settings)
  const template: MenuItemConstructorOptions[] = [
    {
      label: 'GlassNews',
      submenu: [
        { role: 'about', label: t('menu.about') },
        { type: 'separator' },
        {
          label: t('menu.settings'),
          accelerator: 'Command+,',
          click: () => sendMenuCommand('open-settings'),
        },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide', label: t('menu.hide') },
        { role: 'hideOthers', label: t('menu.hideOthers') },
        { role: 'unhide', label: t('menu.showAll') },
        { type: 'separator' },
        { role: 'quit', label: t('menu.quit') },
      ],
    },
    {
      label: t('menu.edit'),
      submenu: [
        { role: 'undo', label: t('menu.undo') },
        { role: 'redo', label: t('menu.redo') },
        { type: 'separator' },
        { role: 'cut', label: t('menu.cut') },
        { role: 'copy', label: t('menu.copy') },
        { role: 'paste', label: t('menu.paste') },
        { role: 'selectAll', label: t('menu.selectAll') },
      ],
    },
    {
      label: t('menu.view'),
      submenu: [
        {
          label: t('menu.reload'),
          accelerator: 'Command+R',
          click: () => {
            const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0]
            if (win && !win.isDestroyed()) win.webContents.reload()
          },
        },
        {
          label: t('menu.toggleSidebar'),
          accelerator: 'Command+Shift+\\',
          click: () => sendMenuCommand('toggle-sidebar'),
        },
        {
          label: t('menu.quickSearch'),
          accelerator: 'Command+K',
          click: () => sendMenuCommand('open-search'),
        },
        { type: 'separator' },
        { role: 'togglefullscreen', label: t('menu.toggleFullScreen') },
      ],
    },
    {
      label: t('menu.window'),
      submenu: [
        { role: 'minimize', label: t('menu.minimize') },
        { role: 'zoom', label: t('menu.zoom') },
        { type: 'separator' },
        { role: 'front' },
        { role: 'close', label: t('menu.close') },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
  return true
}
