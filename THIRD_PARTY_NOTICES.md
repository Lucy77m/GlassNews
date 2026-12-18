# Third-Party Notices

GlassNews is licensed under the MIT License (see [LICENSE](./LICENSE)).
The tables below list direct packages. Bundled font files have separate OFL terms. No GPL or AGPL source code is included in this repository.

## R14 Additions (v0.1.1-dev)

- No new runtime dependencies were added for the local MCP server, `glassnews` CLI, i18n or bilingual reader: they use only Node.js built-ins (`node:sqlite`, `node:http`, `node:crypto`, `node:readline`, `node:zlib`) and existing locked packages.
- The CLI bundle (`out/cli/glassnews.mjs`) is produced with the already-locked `rolldown` toolchain; skill packaging uses a tiny built-in ZIP writer.
- Linux builds bundle `@fontsource-variable/noto-sans-sc` (SIL OFL 1.1, license shipped as `licenses/NotoSansSC-OFL.txt`).
- No GPL / AGPL source code or packages are included.

## Core Runtime Dependencies

| Package | License | Repository / Homepage |
| :--- | :--- | :--- |
| `electron` | MIT | https://github.com/electron/electron |
| `electron-updater` | MIT | https://github.com/electron-userland/electron-builder |
| `react` / `react-dom` | MIT | https://github.com/facebook/react |
| `@mozilla/readability` | Apache-2.0 | https://github.com/mozilla/readability |
| `linkedom` | ISC | https://github.com/WebReflection/linkedom |
| `@ui-sdk/core` / `@ui-sdk/react` | Apache-2.0 | https://www.npmjs.com/package/@ui-sdk/core |
| `bilalgursen/liquid-glass` implementation | MIT | https://github.com/bilalgursen/liquid-glass |
| `lucide-react` | ISC | https://github.com/lucide-icons/lucide |
| `@fontsource/inter` | SIL OFL 1.1 / MIT | https://github.com/fontsource/font-files |
| `@fontsource/newsreader` | SIL OFL 1.1 / MIT | https://github.com/fontsource/font-files |
| Noto Sans SC Variable (`@fontsource-variable/noto-sans-sc`) | SIL OFL 1.1 | https://github.com/notofonts/noto-cjk · license shipped as `licenses/NotoSansSC-OFL.txt` |
| `@capacitor/core` / `@capacitor/app` / `@capacitor/browser` / `@capacitor/status-bar` / `@capacitor/share` / `@capacitor/network` / `@capacitor/haptics` / `@capacitor/filesystem` / `@capacitor/splash-screen` | MIT | https://github.com/ionic-team/capacitor |
| `@capacitor-community/sqlite` | MIT | https://github.com/capacitor-community/sqlite |
| `@noble/hashes` | MIT | https://github.com/paulmillr/noble-hashes |

## Core Build, Styling & Verification Tooling

| Package | License | Repository / Homepage |
| :--- | :--- | :--- |
| `@capacitor/cli` / `@capacitor/android` | MIT | https://github.com/ionic-team/capacitor |
| `tailwindcss` / `@tailwindcss/vite` | MIT | https://github.com/tailwindlabs/tailwindcss |
| `vite` / `@vitejs/plugin-react` | MIT | https://github.com/vitejs/vite |
| `electron-vite` | MIT | https://github.com/alex8088/electron-vite |
| `electron-builder` | MIT | https://github.com/electron-userland/electron-builder |
| `typescript` | Apache-2.0 | https://github.com/microsoft/TypeScript |
| `vitest` | MIT | https://github.com/vitest-dev/vitest |
| `@playwright/test` | Apache-2.0 | https://github.com/microsoft/playwright |

## Android local JVM tests

- [Android JSON 0.0.20131108.vaadin1](https://repo.maven.apache.org/maven2/com/vaadin/external/google/android-json/0.0.20131108.vaadin1/android-json-0.0.20131108.vaadin1.pom) (Apache-2.0) provides the Android JSON implementation for local media codec tests. It is scoped to Gradle testImplementation and excluded from app runtime dependencies.

## Architectural & Protocol Credits

- Public hot-feed adapter conventions draw conceptual inspiration from open MIT feed aggregators (`newsnow`) while remaining independently implemented on Electron `net.fetch` and local `node:sqlite`.
- All full license texts for installed packages are available inside each package's directory in `node_modules/` and in their respective upstream repositories.
