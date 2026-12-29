const drawings = {
  documents: [
    'M18 28v-7q0-3 3-3h11l6 7h34q4 0 4 4v7M18 28l-5 25q-1 5 5 5h51q4 0 5-4l8-19H30l-8 23',
    'M38 34l3-22 26 4-3 18M46 20l14 2m-15 4 9 1',
  ],
  history: [
    'M48 22Q35 13 16 18v36q17-5 32 4 15-9 32-4V18q-19-5-32 4v36M23 27q9-2 17 2m-17 6q9-2 17 2m-17 6q9-2 17 2',
    'M59 18v20l6-5 6 5V16H59z',
  ],
  highlights: [
    'M18 18h43m6 0h11M18 28h13m6 0h41M18 38h53M18 48h8m39 0h13M18 58h35',
    'M32 47h27m-28 4 29-1',
  ],
  dossier: [
    'M25 16h44q4 0 4 4v36H25zM20 23l-4 32 6 1m11 5 38 3 6-34M33 32h22m-22 8h31m-31 8h18',
    'M58 23V12a6 6 0 0 1 12 0v12a4 4 0 0 1-8 0V13',
  ],
  watch: [
    'M41 42 24 61l20-16M38 60h30M72 60h5',
    'M47 14l23 20 4-5-23-20zM50 17l-13 8q-7-2-12 4l28 24q6-5 3-12l10-10',
  ],
  trends: [
    'M14 57h68M22 53V35h12v18m7 0V22h12v31',
    'M60 53V12h12v41',
  ],
}

export type Art = keyof typeof drawings

export function EmptyArt({ art }: { art: Art }) {
  const [outline, accent] = drawings[art]
  return (
    <svg aria-hidden="true" viewBox="0 0 96 72" width="96" height="72" fill="none" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" className="mx-auto mb-4">
      <path d={outline} stroke="var(--ink-subtle)" />
      <path d={accent} stroke="var(--accent)" />
    </svg>
  )
}
