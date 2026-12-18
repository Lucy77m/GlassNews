import { splitTextForSpotlight } from '@/core'

interface SpotlightTextProps {
  text: string
  keywords: readonly string[]
}

/**
 * Pure React text-splitting spotlight highlighter (zero dangerouslySetInnerHTML).
 */
export function SpotlightText({ text, keywords }: SpotlightTextProps) {
  if (!text) return null
  if (!keywords || keywords.length === 0) {
    return <>{text}</>
  }
  const segments = splitTextForSpotlight(text, keywords)
  return (
    <>
      {segments.map((seg, idx) =>
        seg.highlighted ? (
          <mark key={`${idx}-${seg.text}`} className="gn-mobile-spotlight">
            {seg.text}
          </mark>
        ) : (
          <span key={`${idx}-${seg.text}`}>{seg.text}</span>
        ),
      )}
    </>
  )
}
