# A5 W5: desktop ↔ Android offline file interoperability

This is an **emulator-only** integration test. A host interoperability test, a Java compile, an APK build and an emulator boot are useful prerequisites but do not count as this test passing. The normal installed Android Settings/Library controls and Capacitor SQLite are exercised. The system picker result and the final chooser response are controlled by instrumentation; no external app is opened.

## Inputs and isolation

- Only the designated Android operator may use the owned private ADB server and the verified D-drive AOSP x86_64 phone AVD. Follow the [offline preparation procedure](w5-android-runner-reproduction.md) for an exact local mobile commit and two hashed debug APKs. First obtain a successful `startup` receipt from that exact pair, including entry to the local UI and evidence of the native SQLite file. File interop uses a separate fresh guest with first-run onboarding and no installed GlassNews app. Never clear an existing profile or use a physical device, real account, backup, clipboard or recipient.
- Prepare a **new** desktop fixture in the isolated, detached snapshot `artifacts/mobile-a5/w5/avd-files-build-<40-hex-commit>`, using the desktop fixture runner's `prepare` mode. The fixture has its own 32-lowercase-hex ID. The runner takes only the matching private `avd-files-<fixture-id>` directory, checks its preparation receipt and ACL, and verifies both desktop exports against the independently approved SHA-256 of `desktop-fixtures.json`. These are synthetic SQLite v23 exports with no real credentials. Do not substitute a previous fixture or a backup from the desktop installation.
- Only the wrapper stages the four recognized leaves under the target app's private `files/a5/<new-android-test-id>/`: the index, the desktop backup, the migration package and its one-use synthetic passphrase. The passphrase goes through non-echoing binary stdin, never through arguments, saved logs or a clipboard. It may not be reused after the fixture is claimed. Do not enumerate or copy unrelated app files. The runner checks the owned guest and absence of an active default network before app actions and proof reads; this is not a measurement of all OS network traffic.

## Operator invocation

Use the scoped runner from the mobile repository, not a direct `am instrument` command:

~~~powershell
pwsh -NoProfile -File scripts/verify-android-device.ps1 -TryHeadlessAvd `
  -W5Shape phone -W5Plan file-interop -W5BuildCommit $SourceCommit `
  -W5ReadyStartupRunId $ReadyStartupRunId -W5FileFixtureRunId $FileFixtureRunId `
  -W5FileInteropFixtureIndexSha256 $DesktopFixtureIndexSha256
~~~

`$SourceCommit` is the exact 40-lowercase-hex build revision; `$ReadyStartupRunId` identifies its prior verified startup run. `$FileFixtureRunId` identifies this newly prepared desktop fixture, and `$DesktopFixtureIndexSha256` is its 64-lowercase-hex index SHA-256. The wrapper allocates separate owner-session and Android-test IDs and supplies the exact fixture ID to instrumentation. Never reuse one ID as another or substitute the live test's ID for the prior startup proof.

Keep the bounded phase summary in `file-interop.instrumentation.log` and the verified runner, Android and handoff JSON receipts. The phase summary is not raw instrumentation stdout/stderr. The wrapper reads back only `interop-receipt.json` and `mobile-backup.json` for the exact Android-test ID once JUnit has completed normally. It does not pull raw failure output. No partial log, skip, client timeout or missing acceptance receipt counts as a pass.

After the attempt the wrapper removes only the claimed passphrase leaf and its staged guest copy, with the appropriate ownership checks. It will not sign the Android handoff if either removal is unproven. Preserve the status (for example, deferred cleanup), not the passphrase or the raw failure text. Retain the verified, sanitized backup and receipt bytes in their dedicated evidence locations; this action does not delete the fixture directories or reset a device.

## Required observations

| Step | Expected on the Android route |
| --- | --- |
| Fresh Library | 0 bookmarks; verified Android Capacitor SQLite, no web/in-memory fallback |
| Settings → Import Backup v4, twice | Product invokes the native WebView picker, and the test supplies the isolated fixture's FileProvider content URI as its result; the real production callback awaits each completed import. Exactly the two expected bookmarks after each run |
| Settings → LAN transfer & migration → Import .gnxfer, twice | Actual existing package/passphrase inputs and import button; completed activity history increments; UI reports zero applied credentials. The encrypted package adds one entry, not a second copy of its shared entry, and repeat import remains at three |
| Reopen Android activity | All three exact synthetic bookmark titles still present; activity relaunch, not an OS force-stop or physical cold boot |
| Settings → Export Sanitized Backup v4 | Product builds real mobile JSON and hands a readable, single, per-run FileProvider file to Android's native chooser. Verify name, authority, new timestamp, read-only grant, no text body, exact URL/title pairs and format/source. The chooser is intercepted; no share recipient and no Web Share/clipboard fallback |
| Desktop receives the Android bytes | Independently hand that exact exported `mobile-backup.json` to the isolated existing desktop import runner. On real SQLite v23 restore, verify the three expected URLs, duplicate replay, retention of the receiver-only bookmark and the desktop integrity result. This requires its own receipt; Android cannot mark it complete |

An Android pass requires all ordered stages, the nonce-matched `A5_FILE_INTEROP_PASS` with its receipt SHA-256, the exact non-skipped JUnit test's normal exit and `OK (1 test)`, and matching byte count and SHA-256 for the actual export on guest and host. After cleanup the Android runner returns `ANDROID_PASS_DESKTOP_RETURN_NOT_RUN`; a zero exit code from that runner is not a full round trip.

Keep desktop restore and replay separate. Verify the receiver's SQLite v23 integrity, the three expected rows, zero added on replay, and preservation of the receiver-only data. A full round trip additionally needs a desktop receipt or independent evidence that binds the **bytes actually consumed** to the Android handoff's SHA-256 and the same fixture. A generic desktop `verified` status without that binding is evidence of a host import, not a completed round trip. Report failed or unverified phases by name.

This work does not verify physical transfer, the visible OS picker/share sheet, permissions outside the isolated run, live LAN transfer, WebDAV or any app-store deliverable.
