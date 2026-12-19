# A5 W5: desktop ↔ Android offline file interoperability

This is an **emulator-only** integration test. A host interoperability test, a Java compile, an APK build and an emulator boot are useful prerequisites but do not count as this test passing. The normal installed Android Settings/Library controls and Capacitor SQLite are exercised. The system picker result and the final chooser response are controlled by instrumentation; no external app is opened.

## Inputs and isolation

- Only the sole Android operator may use Gradle, the owned private ADB server and the named, verified D-drive AOSP x86_64 AVD. Use a fresh, disposable app installation with empty bookmarks and first-run onboarding. Never use a USB/physical device, real user profile, network, clipboard, account or app backup.
- Build/install the app and test APK from the same precise 40-hex local mobile commit and hash both installed files. Disable guest networking before launching the app. The test checks Android's active-network result repeatedly and rejects non-debug installs, unsupported runtimes and a previously used evidence run.
- Under that installation's app-private `files/a5/<new 32-lowercase-hex run id>/`, stage exactly the four files from the isolated desktop-factory output: `desktop-fixtures.json`, `desktop-backup.json`, `desktop-mobile.gnxfer` and `desktop-mobile-passphrase.txt`. The factory uses separate synthetic SQLite v23 source libraries and the actual desktop exporters. Record the fixture index's SHA-256 **independently of the emulator staging**. Its manifest declares no credentials.
- The passphrase leaf is synthetic and short-lived. Copy it only as bytes through the verified owned session, never print the value, put it in arguments, copy to a clipboard or include it with proof. Remove only that known temporary leaf on host and guest after the run and readiness for return proof. Do not read or enumerate unrelated private app files. The class will not accept a different fixture merely to make a test green.

## Operator invocation

With the already verified operator variables:

~~~powershell
& $Adb -P $PrivatePort -s $OwnedSerial shell am instrument -w -r -e class com.glassnews.app.mobile.GlassNewsMobileFileInteropTest -e a5FileInterop 1 -e a5RunId $RunId -e a5SourceCommit $SourceCommit -e a5DesktopManifestSha256 $DesktopFixtureIndexSha256 com.glassnews.app.mobile.test/androidx.test.runner.AndroidJUnitRunner
~~~

Without the explicit opt-in the class skips; this is not a pass. Preserve raw instrumentation stdout. Pull only `interop-receipt.json`, `mobile-backup.json` or the failure leaf `interop-failure.json` under that exact ID, via debug run-as scoped to the confirmed serial. Keep APK hashes, API, verified AVD name/private port/serial, isolation state and the full instrumentation log with the evidence. Stop on mismatch.

## Required observations

| Step | Expected on the Android route |
| --- | --- |
| Fresh Library | 0 bookmarks; verified Android Capacitor SQLite, no web/in-memory fallback |
| Settings → Import Backup v4, twice | Product invokes the native WebView picker, and the test supplies the isolated fixture's FileProvider content URI as its result; the real production callback awaits each completed import. Exactly the two expected bookmarks after each run |
| Settings → LAN transfer & migration → Import .gnxfer, twice | Actual existing package/passphrase inputs and import button; completed activity history increments; UI reports zero applied credentials. The encrypted package adds one entry, not a second copy of its shared entry, and repeat import remains at three |
| Reopen Android activity | All three exact synthetic bookmark titles still present; activity relaunch, not an OS force-stop or physical cold boot |
| Settings → Export Sanitized Backup v4 | Product builds real mobile JSON and hands a readable, single, per-run FileProvider file to Android's native chooser. Verify name, authority, new timestamp, read-only grant, no text body, exact URL/title pairs and format/source. The chooser is intercepted; no share recipient and no Web Share/clipboard fallback |
| Desktop receives the Android bytes | Independently hand that exact exported `mobile-backup.json` to the isolated existing desktop import runner. On real SQLite v23 restore, verify the three expected URLs, duplicate replay, retention of the receiver-only bookmark and the desktop integrity result. This requires its own receipt; Android cannot mark it complete |

An Android pass requires all stages, the nonce-matched `A5_FILE_INTEROP_PASS` status with the full Android receipt's SHA-256, and the actual runner summary `OK (1 test)`. Require the exported file's byte size and digest to match that receipt and the digest consumed by the independent desktop import. Failure, absent device receipt, pick/share result not observed or an absent desktop return receipt remains failed/NOT_RUN at the relevant stage. This work does not verify physical transfer, the visible OS picker/share sheet, permissions outside the isolated run, live LAN transfer, WebDAV or any app-store deliverable.
