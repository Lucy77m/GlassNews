// Root-local entry for the mobile Vite app.
// vite.mobile.config.ts sets `root: mobile/`, and Vite only serves/transforms
// modules under that root (via /@fs/ for explicitly allowed paths). Referencing
// the source entry from outside the root with a relative path in index.html
// resolves to /src/mobile/main.tsx, which falls back to index.html (text/html)
// and breaks ES module loading. This shim lives inside the root and re-exports
// the real application entry, so dev and build both resolve it deterministically.
import '../src/mobile/main.tsx'
