import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { exportMobileTextFile } from '@/mobile/native/device-bridge'
import { shareRenderedCard } from '@/mobile/native/card-share'

vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE' }, Encoding: { UTF8: 'utf8' }, Filesystem: { writeFile: vi.fn() },
}))
vi.mock('@capacitor/share', () => ({ Share: { share: vi.fn() } }))

describe('A5 native shareable files', () => {
  it('only exposes the cache exports subdirectory', () => {
    const xml = readFileSync(resolve('android/app/src/main/res/xml/file_paths.xml'), 'utf8')
    const roots = [...xml.matchAll(/<([\w-]+-path)\b[^>]*\bpath="([^"]+)"/g)]
      .map(([, type, path]) => [type, path.replace(/\/+$/, '')])
    expect(roots).toEqual([['cache-path', 'exports']])
  })
  it('document and image shares write inside the declared cache directory', async () => {
    const writeFile = vi.fn().mockResolvedValue({ uri: 'file:///fixture/exports/story.txt' })
    const getUri = vi.fn().mockResolvedValue({ uri: 'file:///fixture/exports/story.txt' })
    const share = vi.fn().mockResolvedValue({})
    await expect(exportMobileTextFile({ filename: 'story.txt', content: 'fixture', mime: 'text/plain' }, {
      isNative: true, nowMs: 101, filesystem: { writeFile, getUri, deleteFile: vi.fn() }, share: { share },
    })).resolves.toBe('shared')
    expect(writeFile).toHaveBeenCalledWith(expect.objectContaining({ directory: Directory.Cache, path: 'exports/101-story.txt' }))
    vi.mocked(Filesystem.writeFile).mockResolvedValue({ uri: 'file:///fixture/exports/story.png' })
    vi.mocked(Share.share).mockResolvedValue({})
    await expect(shareRenderedCard({ filename: 'story.png', dataUrl: 'data:image/png;base64,QQ==' } as Parameters<typeof shareRenderedCard>[0], 'Story')).resolves.toBe(true)
    expect(Filesystem.writeFile).toHaveBeenCalledWith(expect.objectContaining({ directory: Directory.Cache, path: 'exports/story.png' }))
    expect(Share.share).toHaveBeenCalledOnce()
  })
})
