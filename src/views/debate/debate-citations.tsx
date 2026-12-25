import { formatCitationLabel } from '@/lib/editorial-display'
import type { TopicCluster } from '@/contracts/glassnews'

export function renderCitations(text: string, sources: TopicCluster['sources'], onJumpSource: (id: string) => void) {
  const seen = new Map<string, number>()
  return text.split(/(\[src_[\w-]+\])/g).map((part) => {
    if (!/^\[src_[\w-]+\]$/.test(part)) return part
    const id = part.slice(1, -1)
    const label = formatCitationLabel(id, sources)
    if (label === '[S#]') return label
    const occurrence = seen.get(id) ?? 0
    seen.set(id, occurrence + 1)
    return (
      <button key={`${id}-${occurrence}`} type="button" data-source-id={id}
        onClick={() => onJumpSource(id)} className="gn-meta text-[var(--accent)] hover:underline">{label}</button>
    )
  })
}
