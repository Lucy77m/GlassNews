import { useId } from 'react'

export function GlassNewsMark({ size = 20 }: { size?: number }) {
  const prism = useId()
  const print = useId()

  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden
      className="shrink-0" data-brand-mark="">
      <defs>
        <clipPath id={prism}>
          <rect x="9.4" y="2.8" width="5.2" height="18.4" rx="2.6" transform="rotate(24 12 12)" />
        </clipPath>
        <g id={print}>
          <path d="M5 6.6h14 M5 10.1h7 M5 13.7h7 M5 17.3h5.6" stroke="var(--ink)"
            strokeWidth="1.65" strokeLinecap="round" />
          <rect x="14" y="9.2" width="5.7" height="9" rx="1" fill="var(--accent)" />
        </g>
      </defs>
      <rect x="1" y="1" width="22" height="22" rx="5.2" fill="var(--sheet)" stroke="var(--rule-strong)" />
      <path d="M5.2 2.4h13.6" stroke="white" strokeLinecap="round" />
      <use href={`#${print}`} />
      <g clipPath={`url(#${prism})`}>
        <rect x="1" y="1" width="22" height="22" fill="var(--sheet)" opacity=".74" />
        <use href={`#${print}`} transform="translate(.45 -.45)" opacity=".75" />
        <path d="M14.2 4.1l-6 14.2" stroke="white" strokeWidth=".9" strokeLinecap="round" />
      </g>
      <rect x="9.4" y="2.8" width="5.2" height="18.4" rx="2.6" transform="rotate(24 12 12)"
        stroke="var(--accent)" strokeOpacity=".6" strokeWidth=".7" />
    </svg>
  )
}
