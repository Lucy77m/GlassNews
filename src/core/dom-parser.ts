/**
 * Runtime-agnostic HTML document parser.
 * - Browser / WebView: uses native DOMParser (zero dependencies, zero linkedom/canvas.cjs).
 * - Node / Electron: registers linkedom via electron/backend/dom-parser-node.ts.
 */

export interface HtmlElementLike {
  nodeType: number
  tagName?: string
  textContent: string | null
  childNodes?: Iterable<HtmlElementLike>
  parentElement?: HtmlElementLike | null
  getAttribute(name: string): string | null
  setAttribute?(name: string, value: string): void
  querySelector(selector: string): HtmlElementLike | null
  querySelectorAll(selector: string): Iterable<HtmlElementLike>
}

export interface HtmlDocumentLike {
  documentElement: HtmlElementLike | null
  head?: (HtmlElementLike & { prepend?: (node: unknown) => void }) | null
  body: HtmlElementLike | null
  createElement?(tagName: string): HtmlElementLike
  querySelector(selector: string): HtmlElementLike | null
  querySelectorAll(selector: string): Iterable<HtmlElementLike>
}

export type HtmlDocumentParser = (html: string, baseUrl?: string) => HtmlDocumentLike

let registeredParser: HtmlDocumentParser | null = null

export function registerHtmlDocumentParser(parser: HtmlDocumentParser | null): void {
  registeredParser = parser
}

export function hasRegisteredHtmlDocumentParser(): boolean {
  return registeredParser !== null
}

export function parseHtmlDocument(html: string, baseUrl?: string): HtmlDocumentLike {
  if (registeredParser) {
    return registeredParser(html, baseUrl)
  }
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(html, 'text/html')
    if (baseUrl && !doc.querySelector('base')) {
      const base = doc.createElement('base')
      base.setAttribute('href', baseUrl)
      doc.head?.prepend(base)
    }
    return doc as unknown as HtmlDocumentLike
  }
  throw new Error('HTML parser not registered for non-DOM runtime')
}
