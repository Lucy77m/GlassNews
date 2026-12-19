import { afterEach, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Capacitor } from '@capacitor/core'
import { MobileReaderBlocks } from '@/mobile/views/MobileReaderBlocks'
afterEach(() => vi.restoreAllMocks())
it('does not give the native WebView a raw external image URL before the checked adapter returns', () => {
  vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true)
  const url = 'https://images.example.net/diagram.png'
  const markup = renderToStaticMarkup(createElement(MobileReaderBlocks, {
    blocks: [{ type:'image' as const, originalUrl:url, proxyUrl:url, alt:'Fixture diagram' }],
    mode:'original' as const, translations:{}, wifiOnlyImages:true, isWifi:true, t:(key:string) => key,
  }))
  expect(markup).not.toContain('reader-cellular-image-placeholder')
  expect(markup).not.toContain(url)
})
