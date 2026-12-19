import { readFileSync } from 'node:fs'

export function readGlobalStyles() {
  const entry = new URL('../src/styles/globals.css', import.meta.url)
  return readFileSync(entry, 'utf8').replace(
    /@import '([.]\/global\/[^']+[.]css)';/g,
    (_, file: string) => readFileSync(new URL(file, entry), 'utf8'),
  )
}
