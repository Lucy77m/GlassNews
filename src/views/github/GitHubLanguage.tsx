/** Language name with a dot in one of the paper's category colors, so it stays readable on all ten papers. */
export function GitHubLanguage({ name }: { name: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="gn-lang-dot" data-lang={name} aria-hidden />
      {name}
    </span>
  )
}
