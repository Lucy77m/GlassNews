# Third-Party Notices

GlassNews is licensed under the MIT License (see [LICENSE](./LICENSE)).
The tables below list direct packages. Bundled font files have separate OFL terms. No GPL or AGPL source code is included in this repository.

## Desktop distribution and bundled material

- The local MCP server, `glassnews` CLI, i18n and bilingual reader were introduced using Node.js built-ins (`node:sqlite`, `node:http`, `node:crypto`, `node:readline`, `node:zlib`) and then-existing locked packages. The current CLI bundle (`out/cli/glassnews.mjs`) is produced with the locked `rolldown` toolchain; skill packaging uses a built-in ZIP writer.
- Desktop package configuration includes the Noto Sans SC Variable font's SIL OFL 1.1 text as `licenses/NotoSansSC-OFL.txt`. The license is checked in Linux resources and inside the final macOS DMGs by their respective workflows. Those checks refer to the actual builds; the presence of a configuration entry is not a receipt for an unbuilt installer.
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

## Rust v2 Runtime Dependencies (Windows / Tauri v2)

| Crate | License | Repository / Homepage |
| :--- | :--- | :--- |
| `tauri` / `tauri-specta` / `rfd` | MIT OR Apache-2.0 | https://github.com/tauri-apps/tauri |
| `rusqlite` / `libsqlite3-sys` (bundled SQLite) | MIT (SQLite public domain) | https://github.com/rusqlite/rusqlite |
| `reqwest` / `axum` / `tokio` / `serde` / `thiserror` / `zeroize` / `url` / `sha2` / `proptest` | MIT OR Apache-2.0 | https://crates.io |
| `rustls` / `ring` / `rustls-platform-verifier` / `rcgen` | Apache-2.0 / ISC / MIT | https://github.com/rustls/rustls |
| `feed-rs` / `dom_smoothie` / `scraper` / `encoding_rs` / `quick-xml` | MIT OR Apache-2.0 | https://crates.io |
| `typst` / `typst-layout` / `typst-pdf` / `tiny-skia` / `ab_glyph` / `image` | Apache-2.0 / BSD-3-Clause / MIT | https://github.com/typst/typst |
| `scrypt` / `aes-gcm` / `hmac` / `pbkdf2` | MIT OR Apache-2.0 | https://github.com/RustCrypto |
| `webpki-root-certs` (pure CA-root data bundle; narrow `deny.toml` exception) | CDLA-Permissive-2.0 | https://github.com/rustls/webpki-roots |
| `target-lexicon` / `ar_archive_writer` (narrow `deny.toml` exception) | Apache-2.0 WITH LLVM-exception | https://crates.io |
| `cssparser` / `cssparser-macros` / `dtoa-short` / `option-ext` / `selectors` (Tauri v2 / `dom_query` / `dirs` transitive; narrow `deny.toml` exception — file-level copyleft, NOT GPL/AGPL/LGPL) | MPL-2.0 | https://crates.io |

> Rust v2 Windows packages ship `LICENSE`, `THIRD_PARTY_NOTICES.md`, and `licenses/NotoSansSC-OFL.txt` alongside the desktop binary and are audited by `cargo deny check` (0 GPL/AGPL/LGPL, 0 unknown licenses).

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

## Android application (offline notices)

The Android app carries this document at `licenses/THIRD_PARTY_NOTICES.md`. All file names in this section are relative to that directory in the installed application's bundled web assets; opening the notices does not require a network request. `LICENSE` is the app's MIT license. `web-bundle.json` is Vite's inventory of packages actually included in the mobile web bundle, not every package installed on the build computer. The Android entries below supplement it. The bundle checks apply separately to Debug, unsigned Release and the actual signed APK; results for one build do not certify a different build.

| Distributed component | Attribution and offline text |
| :--- | :--- |
| Capacitor Android bridge, JS core and native app/browser/filesystem/haptics/network/share/splash-screen/status-bar plugins; Capacitor Community SQLite | MIT; individual upstream grants in `capacitor-<name>-MIT.txt` and `capacitor-community-sqlite-MIT.txt`. These packages are distinct from the native SQLite library's terms. [Capacitor](https://github.com/ionic-team/capacitor), [plugins](https://github.com/ionic-team/capacitor-plugins), [SQLite plugin](https://github.com/capacitor-community/sqlite). |
| AndroidX appcompat 1.8.0, coordinatorlayout 1.3.0, core-splashscreen 1.2.0; other AndroidX and Maven artifacts | Apache 2.0 for these three (matching AAR texts and published POMs). See `Apache-2.0.txt`, `Android-Maven-Notices.txt` and the per-coordinate `Android-Maven-Inventory.txt`; do not assume one license covers all artifacts. The Ionic native filesystem 2.0.0 grant is [MIT](https://github.com/ionic-team/ion-android-filesystem/blob/2.0.0/LICENSE) (`Ionic-Filesystem-MIT.txt`). |
| SQLCipher for Android, `net.zetetic:sqlcipher-android:4.21.0` | The versioned [Android distribution README](https://github.com/sqlcipher/sqlcipher-android/tree/v4.21.0#application-integration) explicitly identifies the Maven Central artifact as the Community edition. The publisher's [licensing overview](https://www.zetetic.net/sqlcipher/license/) covers multiple editions; the POM's generic “license” label is not itself a grant. The actual [Android grant](https://github.com/sqlcipher/sqlcipher-android/blob/v4.21.0/LICENSE) and its [pinned core grant](https://github.com/sqlcipher/sqlcipher/blob/367f8d64f4252a7c1dd478a56ebe4b31c66b1867/LICENSE.md) are reproduced separately in `Sqlcipher-Android-LICENSE.txt` and `Sqlcipher-Core-LICENSE.txt`. Copyright 2008–2023 and 2025, respectively, Zetetic LLC. |
| SQLCipher's Android distribution credits | Based on SQLite and the SQLite Android bindings, [public domain](https://www.sqlite.org/copyright.html). The publisher's default Android build uses LibTomCrypt; the Android release's [pinned source grant](https://github.com/sqlcipher/libtomcrypt/blob/476a9579ae94f32b9ea9e2747bfb04b302370259/LICENSE) is included in `LibTomCrypt-LICENSE.txt`. We do not attribute every optional library or commercial edition mentioned on the publisher's general page to this binary. |
| OkHttp for Android 5.5.1 and required Okio 3.18.1 | The libraries' [OkHttp](https://github.com/lysine-dev/okhttp/blob/parent-5.5.1/LICENSE.txt) and [Okio](https://github.com/lysine-dev/okio/blob/parent-3.18.1/LICENSE.txt) source distributions are Apache-2.0. See the full `Apache-2.0.txt` and the corresponding versions/coordinates in `Android-Maven-Inventory.txt`. This does **not** make the separate data below Apache-2.0. |
| Public Suffix List data file carried unchanged by OkHttp Android 5.5.1 | Mozilla Public License 2.0 applies to `assets/PublicSuffixDatabase.list` only. Full text: `PublicSuffixList-MPL-2.0.txt`. Original notice: `OkHttp-PublicSuffixList-NOTICE.txt`. The [exact preferred source form](https://raw.githubusercontent.com/publicsuffix/list/bf32ba1ae6228a185ebf297d636f1c6541149c45/public_suffix_list.dat) is available publicly at no charge without a login (Public Suffix List snapshot `bf32ba1ae6228a185ebf297d636f1c6541149c45`). See [upstream's import format](https://github.com/lysine-dev/okhttp/blob/parent-5.5.1/okhttp/src/jvmTest/kotlin/okhttp3/internal/publicsuffix/PublicSuffixListGenerator.kt). GlassNews does not modify or relicense this data, and this single-file exception does not change the app's MIT license. |
| Kotlin JVM standard library | JetBrains Apache-2.0; the [2.2.21 upstream inventory](https://github.com/JetBrains/kotlin/blob/v2.2.21/license/README.md) also identifies portions derived from GWT (Google Inc.) and Guava (the Guava Authors) under Apache-2.0, ThreeTenBP (Stephen Colebourne and Michael Nascimento Santos) under BSD-3-Clause (`Kotlin-ThreeTen-BSD-3-Clause.txt`), and Boost-derived JVM math (Eric Ford and Hubert Holin) under BSL-1.0 (`Kotlin-Boost-BSL-1.0.txt`). These notices describe the JVM library input, not Kotlin compiler tools, JS or Native distributions, or a claim that R8 retained every class. |
| Inter and Newsreader: actual Latin WOFF2 font subsets | SIL Open Font License 1.1, including font-specific copyrights, in `Inter-OFL.txt` and `Newsreader-OFL.txt`. © 2016 The Inter Project Authors; © 2020 The Newsreader Project Authors. [Inter](https://github.com/rsms/inter), [Newsreader](https://github.com/productiontype/Newsreader). The Linux Noto Sans SC entry above does not imply the Android APK contains that font. |

`Android-Maven-Inventory.txt` enumerates resolved **Maven metadata**, including BOMs and variant coordinates; a dash means Gradle recorded no binary digest, not a missing runtime file. Local Capacitor projects and web assets are listed separately. During the A5 audit, the W1 AAB recorded 85 coordinates (70 binary digests). Corresponding POMs, the Guava parent POM and versioned license sources were checked; the 70 digests matched cached JAR/AAR files. SQLCipher's four ABI slices matched the actual AAR, APK and AAB bytes. That historical bundle lacked the new offline index and both font-license texts. A later release is only verified by running the archive gate on **its own** APK and AAB; code metadata listings alone do not prove device UI accessibility.

The OkHttp-enabled W3 AAB records **89 Maven coordinates**, of which 72 carry a binary digest and 17 are metadata-only. OkHttp and Okio each contribute one binary variant and one metadata-only root coordinate, not duplicate runtime binaries. The existing AndroidX Startup and Kotlin JVM standard library resolve to 1.2.0 and 2.2.21 respectively in place of 1.1.1 and 2.2.20. The other 83 coordinates and recorded binary digests remain unchanged. The inventory describes the build inputs declared by the actual AAB and does not imply that Android's optimizer kept every JAR class.

One upstream inconsistency is preserved rather than silently choosing a grant: `@capacitor/synapse@1.0.4` declares ISC in `package.json`, but its distributed `LICENSE.md` says MIT (© 2025 Ionic). Both the declared identifier and the actual text appear in `web-bundle.json`. See the [immutable package metadata](https://unpkg.com/@capacitor/synapse@1.0.4/package.json) and [distributed license](https://unpkg.com/@capacitor/synapse@1.0.4/LICENSE.md).

## Android local JVM tests

- [Android JSON 0.0.20131108.vaadin1](https://repo.maven.apache.org/maven2/com/vaadin/external/google/android-json/0.0.20131108.vaadin1/android-json-0.0.20131108.vaadin1.pom) (Apache-2.0) provides the Android JSON implementation for local media codec tests. It is scoped to Gradle testImplementation and excluded from app runtime dependencies.

## Architectural & Protocol Credits

- Public hot-feed adapter conventions draw conceptual inspiration from open MIT feed aggregators (`newsnow`) while remaining independently implemented on Electron `net.fetch` and local `node:sqlite`.
- For installed JavaScript packages, consult the distributed package files and their upstream repositories. Android users can consult the bundled offline documents listed above; they do not need `node_modules/` or the build computer.

## Offline bilingual entity labels

The bilingual lexicon in `electron/backend/data/bilingual-entities.json` includes English and Chinese labels from [Wikidata](https://www.wikidata.org/) under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The QIDs identify the source items. GlassNews also contributes local aliases and event verbs. The bundled runtime data is generated by `scripts/build-entity-lexicon.mjs`.

## JSZip 3.10.2

GlassNews uses JSZip under the MIT option.

```text
The MIT License
===============

Copyright (c) 2009-2016 Stuart Knightley, David Duponchel, Franz Buchinger, António Afonso

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```
