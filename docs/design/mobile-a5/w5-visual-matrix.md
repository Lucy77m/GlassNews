# A5 W5: isolated Android visual receipts

This is an emulator-only check. A compiled test APK, a browser image, a host mock, and an AVD that never booted do not count. Only the Android operator may start the emulator, isolated ADB server or Gradle; the verifier never starts them.

## Preconditions

- Use a fresh, disposable, operator-owned D-drive AVD with the approved Android image. Confirm its name, serial, private ADB server and boot state. Never select a USB device or reuse a real user profile.
- Install the debug APK and debug test APK of the named isolated checkout. Record both file hashes and the exact 40-hex source commit. No production signature or release build is needed.
- Disconnect all guest networks before opening the app. The test checks that Android reports no active network before launch and every capture. Wi-Fi auto-refresh starts by default; a connected guest is not an offline visual run.
- Specify an explicit visual run. A broad test invocation without its visual run token skips this **separate** gate and produces no evidence. Use one new lowercase 32-hex run ID per isolated execution.

## Operator-only invocation

With the already verified operator variables:

~~~powershell
& $Adb -P $PrivatePort -s $OwnedSerial shell am instrument -w -r -e class com.glassnews.app.mobile.GlassNewsMobileVisualMatrixTest -e a5RunId $UniqueRunId -e a5SourceCommit $ExactCommit -e a5Shape phone -e a5VisualMode matrix com.glassnews.app.mobile.test/androidx.test.runner.AndroidJUnitRunner
~~~

Repeat on the separately verified tablet AVD with a fresh token. The test requires actual CSS width below 768 px on the phone and at least 768 px on the tablet, not just matching names. It sends Android touch events to Settings language, paper and Privacy controls. The installed WebView is used for DOM geometry, control scrolling and assertions only. Snapshots come from **UiAutomation.takeScreenshot**, whose pixels include the composited Android display.

Each matrix execution captures 20 paper/locale cells with Privacy and Library in each cell: phone+tablet yield **40 Privacy screens and 40 companion screens, 80 original PNGs**. Privacy must render genuine localized text, seven permission labels, and no permission name below 12 CSS px. Library must render three fixed synthetic saved-news titles. The test submits a Backup v4 File at the production Settings file input; the installed app's real importer does the rest. This is **not** an Android file-picker or an article body fetch test; it writes no database rows directly. It refuses a profile that already has bookmarks. If the fixture input proves unavailable, record the failed run first. A separately named retry may explicitly choose **a5VisualCompanion=hot** for the genuine offline empty state. Never silently replace or label that view as populated. The test waits for any temporary setup toast to expire naturally before framing; it does not change or dismiss the product toast, and does not alter pixels after capture.

After a run, verify the named emulator still belongs to the private server. Pull precisely the files referenced in **files/a5/\<runId\>/receipt.json** with debug-target **run-as com.glassnews.app.mobile** scoped to that verified serial. Use the process stdout **binary stream** for PNGs. Do not enumerate or copy other app data. Keep the unchanged receipt, named original PNGs, full instrumentation.log and operator device.json in a new bundle directory below **artifacts/mobile-a5/screens/**. The target debug app’s private files are used because the instrumentation executes under the target UID; no production debug route or additional storage permission is needed.

The operator’s **device.json** records actual checks:

| Field | Value |
| --- | --- |
| runId, sourceCommit, shape, mode | Same as this execution |
| avdName, serial, adbServerPort | Verified owned D-drive AVD, exact serial, private ADB port |
| ownedEmulator, privateProfile, guestOffline | True only after those checks |
| api | Running Android API, integer |
| appApkSha256, testApkSha256 | Hashes of the two installed files |
| posture, observedAndroidDeviceState | Fold samples only, requested label and separately observed Android/AVD state |

Use **python scripts/verify-android-visual-evidence.py --bundle artifacts/mobile-a5/screens/\<phone-run\> --bundle artifacts/mobile-a5/screens/\<tablet-run\> --require-full-matrix**. The verifier checks the fresh live receipt digest, APK identity, PNG bytes/dimensions and closed paper/locale/surface matrix. An optional --output must be a new JSON in the same evidence tree. Review the original screenshots for legibility; derived contact sheets never replace evidence.

## Explicit optional `operator-png` transport (emulator only)

The default remains `UiAutomation.takeScreenshot()` and never changes method automatically. A failed direct API run stays failed for that API. On a **new** verified, offline AVD run, the sole operator may explicitly select `-W5VisualCaptureMode operator-png` with an existing visual plan. This is available only with the corresponding Android test APK and the owner runner's operator workload. Both modes use the original Settings/Library clicks, locale/paper/content checks, dimensions, width/overflow thresholds and frame counts. Rotation still requests Android rotation through UiAutomation; the alternate mode does not call its screenshot API.

The actual installed app holds each original assertion-checked frame in the foreground. The test announces its generated run ID, ordinal, fixed label, native display/crop geometry and fresh per-frame nonce (`A5_VISUAL_FRAME_READY`). The owner runner rechecks the isolated serial and offline state, asks the official emulator console `emu screenrecord screenshot` to capture to a new, empty local folder, verifies its PNG readback dimensions and its **same non-blank app crop**, and preserves its entire unchanged display bytes. The guest acknowledges the exact nonce and SHA after confirming the local WebView, route, locale, paper, scroll and geometry remained the same. Only then can it move to the next case. A missing/stale/duplicate ACK, spinner-only uniform crop, resize, crash, or shifted view is a failed run, not a partial pass. No WebView drawing, browser artifact, image resizing, system-app share, or historical frame is accepted.

In this mode the PNG originals are already in the bundle; do not pull different PNGs from the guest. Also preserve `host-capture.json`, containing the verified APK/AVD match, original frame dimensions/byte counts/SHA, console OK results, sampled colors and the exact Android READY/ACK pairs. Pull the guest `receipt.json` and verify its live PASS SHA. The verifier cross-checks all three receipts, the paired protocol log and the original bytes, and reports **operator-png** separately from **uiautomation**. It always reports the `UiAutomation.takeScreenshot` method as **NOT_RUN** for this alternate transport. This is still an Android emulator display result; physical device behavior and tactile/gesture experience are not measured.

## Optional one-tap tablet paper diagnosis

For the original, default tablet matrix only, the owned runner may pass `-e a5TabletPaperProbe 1` to the test. The first ivory-carbon selection still needs the original exact applied theme and canvas within the unchanged 18-second wait. All normal touch steps first verify stable DOM geometry and pane scroll, intersect it with the actual focused Android WebView bounds and recheck the same live hit target without scrolling again, then send one Android DOWN/UP. No app handlers are called directly.

The optional helper records only bounded numbers and known control/state codes in `A5_TABLET_PAPER_PROBE` phases `before`, `motion`, `returned` and `final`. A trusted touch/click reaching the expected paper button is allowed through the same real handler. While this one opt-in capture is attached, wrong or untrusted pointer/click targets are recorded and blocked **before** their unwanted callbacks (such as opening Feedback). That diagnostic frame fails rather than substituting a click or style change, and the listener is removed immediately. No arbitrary text, URL, account, article contents, system clipboard or user profile is observed. If the one real tap and its original assertions pass, the same isolated instrumentation continues with all untouched matrix rows, not a separate selective pass.

## Rotation and fold

- Use **a5VisualMode=rotate** on the verified phone or tablet with a new run token. Test requests an actual Android display rotation, waits for changed Android and WebView geometry, checks that the same Privacy route, paper and language persist, then restores the original orientation. Three frames: before, turned, restored.
- For **a5Shape=fold**, use **a5VisualMode=posture** plus **a5Posture=folded** or **a5Posture=unfolded**. The operator first uses the isolated foldable’s actual posture mechanism and records the observed system state. Two frames per posture. Distinct posture runs show sampled layouts, **not** live continuity across a hinge transition. Changing display resolution or browser CSS alone is not a fold test.
- Missing official prerequisites, no verified boot/ownership, incomplete instrumentation, no captured images or unknown posture must remain failed or NOT_RUN for the affected scope. No website image makes up a missing frame. Physical-device behavior and untested lifecycle cases remain unverified.
