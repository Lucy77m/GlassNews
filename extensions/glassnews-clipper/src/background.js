(function () {
  'use strict'

  if (typeof importScripts === 'function') {
    try {
      importScripts('clip-builder.js')
    } catch (e) {
      // Firefox background scripts are listed in manifest order instead.
    }
  }

  var MENU_ROOT = 'gn-clip-root'
  var INTENT_MENU = [
    ['gn-clip-read', 'read', 'menuClipRead'],
    ['gn-clip-later', 'later', 'menuClipLater'],
    ['gn-clip-dossier', 'dossier', 'menuClipDossier'],
    ['gn-clip-feed', 'feed', 'menuClipFeed'],
  ]
  var COMMAND_INTENTS = {
    'clip-read': 'read',
    'clip-later': 'later',
    'clip-dossier': 'dossier',
    'clip-feed': 'feed',
  }

  function msg(key) {
    try {
      return chrome.i18n.getMessage(key) || key
    } catch (e) {
      return key
    }
  }

  function createMenus() {
    if (!chrome.contextMenus) return
    try {
      chrome.contextMenus.removeAll(function () {
        void chrome.runtime.lastError
        try {
          chrome.contextMenus.create({
            id: MENU_ROOT,
            title: msg('menuRoot'),
            contexts: ['page', 'selection'],
          })
          for (var i = 0; i < INTENT_MENU.length; i += 1) {
            var entry = INTENT_MENU[i]
            chrome.contextMenus.create({
              id: entry[0],
              parentId: MENU_ROOT,
              title: msg(entry[2]),
              contexts: ['page', 'selection'],
            })
          }
        } catch (e) {
          // ignore duplicate creation races
        }
      })
    } catch (e) {
      // ignore
    }
  }

  function contextStorage() {
    try {
      if (chrome.storage && chrome.storage.session) return chrome.storage.session
    } catch (e) {
      // fall through
    }
    return chrome.storage ? chrome.storage.local : null
  }

  function openClipWindow(tabId, selectionText, intent) {
    var area = contextStorage()
    if (!area) return
    var pending = {
      tabId: tabId,
      selectionText: typeof selectionText === 'string' ? selectionText : '',
      intent: intent || null,
      createdAt: Date.now(),
    }
    try {
      area.set({ gnPendingContext: pending }, function () {
        void chrome.runtime.lastError
        try {
          chrome.windows.create({
            url: chrome.runtime.getURL('popup.html?source=context'),
            type: 'popup',
            width: 420,
            height: 680,
          }, function () {
            void chrome.runtime.lastError
          })
        } catch (e) {
          // ignore
        }
      })
    } catch (e) {
      // ignore
    }
  }

  try {
    chrome.runtime.onInstalled.addListener(createMenus)
  } catch (e) {
    // ignore
  }
  try {
    if (chrome.runtime.onStartup) chrome.runtime.onStartup.addListener(createMenus)
  } catch (e) {
    // ignore
  }
  try {
    if (chrome.contextMenus && chrome.contextMenus.onClicked) {
      chrome.contextMenus.onClicked.addListener(function (info, tab) {
        var matched = null
        for (var i = 0; i < INTENT_MENU.length; i += 1) {
          if (INTENT_MENU[i][0] === info.menuItemId) {
            matched = INTENT_MENU[i]
            break
          }
        }
        if (!matched || !tab || typeof tab.id !== 'number') return
        openClipWindow(tab.id, info.selectionText || '', matched[1])
      })
    }
  } catch (e) {
    // ignore
  }
  try {
    if (chrome.commands && chrome.commands.onCommand) {
      chrome.commands.onCommand.addListener(function (command, tab) {
        var intent = COMMAND_INTENTS[command]
        if (!intent) return
        if (tab && typeof tab.id === 'number') {
          openClipWindow(tab.id, '', intent)
          return
        }
        try {
          chrome.tabs.query({ active: true, currentWindow: true }, function (tabs) {
            void chrome.runtime.lastError
            var active = Array.isArray(tabs) && tabs[0]
            if (active && typeof active.id === 'number') openClipWindow(active.id, '', intent)
          })
        } catch (e) {
          // ignore
        }
      })
    }
  } catch (e) {
    // ignore
  }
})()
