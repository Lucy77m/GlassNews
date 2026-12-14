export function GlassNewsWordmark({ size = 'sidebar' }: { size?: 'sidebar' | 'display' }) {
  return (
    <span className="gn-wordmark" data-size={size} aria-label="GlassNews">
      <span className="gn-wordmark-glass">Glass</span>
      <span className="gn-wordmark-prism" aria-hidden />
      <span className="gn-wordmark-news">News</span>
    </span>
  )
}
