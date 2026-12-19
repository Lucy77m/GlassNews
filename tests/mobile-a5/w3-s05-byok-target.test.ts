import { expect, it, vi } from 'vitest'
import { canEditMobileByokTarget } from '@/mobile/native/webdav-target-policy'

it('allows a BYOK address edit only after its old key is absent, and does not read that key', async () => {
  const provider = { kind: 'openai-compatible', id: 'fixture', baseUrl: 'https://model-a.example.com' }
  const other = 'https://model-b.example.com'
  const hasSecret = vi.fn().mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(false)
  await expect(canEditMobileByokTarget(provider, provider.baseUrl, { hasSecret })).resolves.toBe(true)
  expect(hasSecret).not.toHaveBeenCalled()
  for (const expected of [false, false, true]) {
    await expect(canEditMobileByokTarget(provider, other, { hasSecret })).resolves.toBe(expected)
  }
})
