import { useEffect, useState, type FormEvent } from 'react'
import { getPlatformAdapter } from '@/platform'

const PAT_KEY = 'github-pat'

export function GitHubPatSettings() {
  const [masked, setMasked] = useState('')
  const [draft, setDraft] = useState('')
  const [status, setStatus] = useState('')
  const [pending, setPending] = useState(false)
  const adapter = getPlatformAdapter()

  useEffect(() => {
    if (!adapter.desktop?.github) return
    let active = true
    void adapter.credentials.list().then((credentials) => {
      if (active) setMasked(credentials[PAT_KEY]?.masked ?? '')
    }).catch(() => {
      if (active) setStatus('无法读取 GitHub PAT 配置。')
    })
    return () => { active = false }
  }, [adapter])

  if (!adapter.desktop?.github) return null

  async function save(event: FormEvent) {
    event.preventDefault()
    setPending(true)
    try {
      const result = await adapter.credentials.save(PAT_KEY, draft)
      if (!result.ok) {
        setStatus(result.error)
        return
      }
      setDraft('')
      setMasked(result.summary.masked)
      setStatus('已加密保存。')
    } catch {
      setStatus('保存失败，请重试。')
    } finally {
      setPending(false)
    }
  }

  async function clear() {
    setPending(true)
    try {
      await adapter.credentials.remove(PAT_KEY)
      const remaining = (await adapter.credentials.list())[PAT_KEY]
      setMasked(remaining?.masked ?? '')
      setStatus(remaining ? '清除失败，请重试。' : '已清除。')
    } catch {
      setStatus('清除失败，请重试。')
    } finally {
      setPending(false)
    }
  }

  return (
    <details className="rounded-[var(--r-md)] border border-[var(--rule)] bg-[var(--surface-tint)] px-4 py-3">
      <summary className="gn-ui cursor-pointer font-semibold">GitHub 搜索配额（可选）</summary>
      <p className="gn-caption mt-2 text-[var(--ink-muted)]">公开仓库可直接搜索。添加 GitHub PAT 可提高 API 搜索配额。</p>
      <form onSubmit={(event) => void save(event)} className="mt-3 flex flex-wrap items-center gap-2">
        <input type="password" autoComplete="new-password" spellCheck={false} value={draft}
          aria-label="GitHub PAT" placeholder={masked || '输入 PAT'}
          onChange={(event) => setDraft(event.target.value)} maxLength={512}
          className="gn-input min-w-0 flex-1 rounded border border-[var(--rule)] bg-[var(--sheet)] px-3 py-1.5" />
        <button type="submit" className="gn-github-button" disabled={!draft.trim() || pending}>保存 PAT</button>
        {masked && <button type="button" className="gn-github-button" disabled={pending} onClick={() => void clear()}>清除 PAT</button>}
      </form>
      {status && <p role="status" className="gn-caption mt-2">{status}</p>}
    </details>
  )
}
