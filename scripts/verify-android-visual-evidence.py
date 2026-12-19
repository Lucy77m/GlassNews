#!/usr/bin/env python3
"""Verify preserved W5 Android visual receipts without launching ADB, a browser or a device."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import struct

LOCALES = ("zh-CN", "en-US", "ja-JP", "ko-KR")
PAPERS = ("studio-white", "ivory-carbon", "newsprint-burgundy", "stone-pine", "charcoal-ink")
MATRIX_ROLES = ("phone", "tablet")
PERMISSIONS = (
    "INTERNET", "ACCESS_NETWORK_STATE", "FOREGROUND_SERVICE", "FOREGROUND_SERVICE_MEDIA_PLAYBACK",
    "POST_NOTIFICATIONS", "RECEIVE_BOOT_COMPLETED", "ACCESS_LOCAL_NETWORK",
)
CANVAS = dict(zip(PAPERS, ("#f3f4f6", "#f2efe9", "#f3eae1", "#edefec", "#131312")))
HEX64 = re.compile(r"[0-9a-f]{64}")
HEX40 = re.compile(r"[0-9a-f]{40}")
HEX32 = re.compile(r"[0-9a-f]{32}")
ORIGINAL_CAPTURE = "UiAutomation.takeScreenshot, entire Android display"
OPERATOR_CAPTURE = "Emulator host console screenrecord screenshot, entire Android display"
OPERATOR_PICK = "emulator-console-screenrecord-screenshot"
SCREENS = (Path(__file__).resolve().parents[1] / "artifacts/mobile-a5/screens").resolve()


def require(condition, why):
    if not condition:
        raise ValueError(why)


def checked_path(parent, filename):
    p = parent / filename
    require(not p.is_symlink() and p.resolve().parent == parent, "Evidence path is not a local regular entry")
    require(p.is_file(), "Missing evidence: " + filename)
    return p


def load_small(path, cap=2_000_000):
    require(path.stat().st_size <= cap, "Oversize evidence: " + path.name)
    return path.read_bytes()


def sha(blob):
    return hashlib.sha256(blob).hexdigest()


def png_dimensions(data):
    require(len(data) >= 45 and data[:16] == b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR",
            "Expected an original PNG from the Android compositor")
    width, height = struct.unpack(">II", data[16:24])
    require(0 < width <= 8192 and 0 < height <= 8192, "Implausible display dimensions")
    require(data[-12:] == b"\x00\x00\x00\x00IEND\xaeB\x60\x82", "PNG truncated or not an original capture")
    return width, height


def operator_capture_frames(root, log, device, receipt, entries, start_token, finish_token, receipt_sha):
    host = json.loads(load_small(checked_path(root, "host-capture.json")))
    identity = ("runId", "sourceCommit", "shape", "mode", "avdName", "serial", "adbServerPort", "appApkSha256", "testApkSha256")
    require(host["schema"] == 1 and host["result"] == "CAPTURED" and host["backend"] == OPERATOR_PICK
            and host["originalFullDisplay"] is True and host["uiAutomationScreenshot"] == "NOT_RUN"
            and host["guestOffline"] is True and host["ownedEmulator"] is True and host["privateProfile"] is True,
            "The host receipt is not the verified original emulator console screen capture")
    require(all(host[key] == device[key] for key in identity) and host["androidApi"] == device["api"]
            and host["deviceReceiptSha256"] == receipt_sha and host["posture"] == receipt["operatorPosture"],
            "The host console receipt does not match the device, APKs or live Android receipt")
    require(re.search(r"(?m)^INSTRUMENTATION_CODE: -1\s*$", log)
            and not re.search(r"(?m)^\s*INSTRUMENTATION_(?:FAILED|ABORTED)|^INSTRUMENTATION_STATUS_CODE: -", log),
            "The original Android test did not finish normally")
    host_frames = host["frames"]
    require(isinstance(host_frames, list) and len(host_frames) == len(entries), "Incomplete console frame receipts")
    lines = log.splitlines()
    frame_lines = [line for line in lines if re.match(r"INSTRUMENTATION_STATUS: a5Visual=A5_VISUAL_FRAME_(?:READY|ACK):", line)]
    previous = lines.index(start_token)
    used = set()
    run = receipt["runId"]
    require(len(frame_lines) == 2 * len(entries), "Missing, extra or replayed console frame exchanges")
    for ordinal, host_frame in enumerate(host_frames, start=1):
        stem = host_frame["stem"]
        nonce = host_frame["frameNonce"]
        require(HEX32.fullmatch(nonce) and nonce not in used and re.fullmatch(r"[A-Za-z0-9-]{1,100}", stem),
                "Reused frame nonce or unsafe console frame label")
        used.add(nonce)
        dimensions = ("displayWidthPx", "displayHeightPx", "webViewLeftPx", "webViewTopPx", "webViewWidthPx", "webViewHeightPx")
        require(all(type(host_frame[k]) is int for k in dimensions), "Console dimensions must be measured native pixels")
        w, h, x, y, vw, vh = [host_frame[key] for key in dimensions]
        ready = f"INSTRUMENTATION_STATUS: a5Visual=A5_VISUAL_FRAME_READY:{run}:{ordinal}:{stem}:{w}x{h}:{x},{y},{vw},{vh}:{nonce}"
        ack = f"INSTRUMENTATION_STATUS: a5Visual=A5_VISUAL_FRAME_ACK:{run}:{ordinal}:{nonce}:{host_frame['sha256']}"
        require(host_frame["ready"] == ready and host_frame["acknowledged"] == ack
                and frame_lines[2*(ordinal-1):2*ordinal] == [ready, ack],
                "The exact Android frame READY/ACK did not bracket this original PNG")
        require(previous < lines.index(ready) < lines.index(ack) < lines.index(finish_token),
                "The original compositor frame is outside its Android test window")
        previous = lines.index(ack)
    return host_frames


def verify_operator_item(ordinal, item, host_frame, dims):
    require(type(host_frame["sequence"]) is int and type(item["captureSequence"]) is int
            and host_frame["sequence"] == ordinal == item["captureSequence"]
            and host_frame["frameNonce"] == item["frameNonce"]
            and host_frame["file"] == item["file"] == host_frame["stem"] + ".png"
            and host_frame["consoleResponse"] == "OK" and host_frame["freshConsoleDirectory"] is True
            and re.fullmatch(r"Screenshot_[0-9]{6,18}\.png", host_frame["consoleFilename"]),
            "Console did not produce this original, unique frame")
    receipt_fields = ("sha256", "bytes", "displayWidthPx", "displayHeightPx", "webViewLeftPx", "webViewTopPx",
                      "webViewWidthPx", "webViewHeightPx", "sampledColorsInApp")
    require(all(host_frame[field] == item[field] for field in receipt_fields),
            "Host and Android differ about the exact frame bytes, crop or sampled colors")
    x, y, vw, vh = [item[attr] for attr in ("webViewLeftPx", "webViewTopPx", "webViewWidthPx", "webViewHeightPx")]
    require(x >= 0 and y >= 0 and vw >= 1 and vh >= 1 and x + vw <= dims[0] and y + vh <= dims[1]
            and type(item["sampledColorsInApp"]) is int and 5 <= item["sampledColorsInApp"] <= 32,
            "Operator capture did not sample the same non-blank, in-bounds native WebView")


def read_bundle(directory):
    root = directory.resolve(strict=True)
    require(root.is_dir() and root != SCREENS and root.is_relative_to(SCREENS), "Bundle must be in artifacts/mobile-a5/screens")
    receipt_bytes = load_small(checked_path(root, "receipt.json"))
    receipt = json.loads(receipt_bytes)
    device = json.loads(load_small(checked_path(root, "device.json")))
    raw_log = load_small(checked_path(root, "instrumentation.log"), 8_000_000).decode("utf-8-sig")
    run = receipt["runId"]
    rev = receipt["sourceCommit"]
    shape, mode = receipt["shape"], receipt["mode"]
    companion = receipt["companionFixture"]
    posture = receipt["operatorPosture"]
    require(receipt["schema"] == 1 and receipt["outcome"] == "PASS", "No passed Android screenshot receipt")
    require(re.fullmatch(r"[0-9a-f]{32}", run) and HEX40.fullmatch(rev), "Missing pinned run/source identifier")
    require(receipt["appId"] == "com.glassnews.app.mobile", "Wrong installed app")
    require(receipt["hardware"] in ("ranchu", "goldfish") and receipt["activeNetwork"] == "ABSENT", "Not the dedicated offline virtual hardware")
    capture = receipt.get("captureMode", "uiautomation")
    require(capture in ("uiautomation", "operator-png"), "Unknown real Android capture transport")
    if capture == "operator-png":
        require(receipt["captureMethod"] == OPERATOR_CAPTURE and receipt.get("uiAutomationScreenshot") == "NOT_RUN"
                and device.get("captureMode") == "operator-png", "No explicit operator-compositor capture mode")
    else:
        require(receipt["captureMethod"] == ORIGINAL_CAPTURE and receipt.get("uiAutomationScreenshot", "PASS") == "PASS"
                and device.get("captureMode", "uiautomation") == "uiautomation", "No actual Android screenshot API capture evidence")
    require(receipt["deviceClass"] == "Android emulator; not physical hardware", "Invalid device class")
    require(isinstance(receipt["androidApi"], int) and receipt["androidApi"] >= 24, "Missing Android system API")
    require(device["ownedEmulator"] is True and device["privateProfile"] is True and device["guestOffline"] is True,
            "No verified isolated emulator/profile/network receipt from the operator")
    require(device["runId"] == run and device["sourceCommit"] == rev and device["shape"] == shape
            and device["mode"] == mode and device["api"] == receipt["androidApi"], "Operator/device receipt mismatch")
    avd_name = device["avdName"]
    require(re.fullmatch(r"[A-Za-z0-9_.-]{1,80}", avd_name), "Unverifiable isolated AVD name")
    serial = re.fullmatch(r"emulator-([0-9]{4})", device["serial"])
    require(serial is not None and 5554 <= int(serial[1]) <= 5682 and int(serial[1]) % 2 == 0,
            "Not a configured isolated emulator serial")
    port = device["adbServerPort"]
    require(isinstance(port, int) and 1025 <= port <= 65535 and port not in (5037, int(serial[1]), int(serial[1]) + 1),
            "Not a private ADB server")
    apk_sha, tests_sha = device["appApkSha256"].lower(), device["testApkSha256"].lower()
    require(HEX64.fullmatch(apk_sha) and HEX64.fullmatch(tests_sha), "Expected exact APK identities")

    if mode == "matrix":
        require(shape in MATRIX_ROLES and not posture, "Matrix can only be a phone/tablet run")
    elif mode == "rotate":
        require(shape in MATRIX_ROLES and not posture, "Rotation requires a specified phone/tablet role")
    elif mode == "posture":
        require(shape == "fold" and posture in ("folded", "unfolded"), "Expected one genuine fold sample")
        require(device.get("posture") == posture and bool(device.get("observedAndroidDeviceState", "").strip()),
                "Fold sample lacks the operator's observed Android device state")
    else:
        raise ValueError("Unknown Android visual mode")

    entries = receipt["screenshots"]
    start_token = f"INSTRUMENTATION_STATUS: a5Visual=A5_VISUAL_START:{run}:{shape}:{mode}"
    finish_token = f"INSTRUMENTATION_STATUS: a5Visual=A5_VISUAL_PASS:{run}:{len(entries)}:{sha(receipt_bytes)}"
    require(raw_log.splitlines().count(start_token) == 1 and raw_log.splitlines().count(finish_token) == 1,
            "Missing live AndroidRunner receipt for this exact run and digest")
    require(raw_log.index(start_token) < raw_log.index(finish_token), "Out-of-order Android status lines")
    require(re.search(r"(?m)^\s*OK\s+\(1 test\)\s*$", raw_log) and "FAILURES!!!" not in raw_log, "AndroidRunner did not pass the actual visual test")

    names, cells, observed = set(), Counter(), {}
    expected_asset_source = "library" if companion.startswith("fixed synthetic Backup v4") else "hot"
    require(mode == "rotate" and companion == "none"
            or mode != "rotate" and (expected_asset_source == "library" or companion.startswith("explicit offline Hot empty-state")),
            "Unknown content fixture")
    if capture == "operator-png":
        operator_frames = operator_capture_frames(root, raw_log, device, receipt, entries, start_token, finish_token, sha(receipt_bytes))
    else:
        require(not (root / "host-capture.json").exists(), "Do not mix default screenshot API evidence with operator PNGs")
        require("a5Visual=A5_VISUAL_FRAME_READY:" not in raw_log and "a5Visual=A5_VISUAL_FRAME_ACK:" not in raw_log,
                "Unexpected host application frame exchange in the direct screenshot API receipt")
        operator_frames = None

    for ordinal, item in enumerate(entries, start=1):
        name = item["file"]
        require(re.fullmatch(r"[A-Za-z0-9-]+\.png", name) and name not in names, "Unsafe or duplicate screenshot path")
        png = load_small(checked_path(root, name), 64_000_000)
        dims = png_dimensions(png)
        require(HEX64.fullmatch(item["sha256"]) and sha(png) == item["sha256"] and len(png) == item["bytes"],
                "Screenshot digest or size mismatch")
        require(dims == (item["displayWidthPx"], item["displayHeightPx"]), "PNG size does not match the real device")
        if operator_frames is not None:
            verify_operator_item(ordinal, item, operator_frames[ordinal-1], dims)
        width = item["viewportWidth"]
        require(isinstance(width, int) and width > 0 and item["mainWidth"] > 0 and item["viewportHeight"] > 0
                and item["webViewWidthPx"] <= dims[0] and item["webViewHeightPx"] <= dims[1],
                "Invalid actual WebView/display bounds")
        require(item["wide"] == (width >= 768) and item["overflow"] <= 1 and item["sampledColorsInApp"] >= 5,
                "Invalid adaptive, blank, or horizontally overflowing screenshot")
        require(item["localOrigin"] in ("https://localhost", "http://localhost") and item["fontsSettled"] is True,
                "Not the installed local WebView")
        locale, paper, surface = item["locale"], item["paper"], item["surface"]
        require(locale in LOCALES and paper in PAPERS and CANVAS[paper] == item["canvas"], "Wrong actual locale or paper color")
        require(item["operatorPosture"] == posture and item["orientation"] in ("portrait", "landscape"), "Missing posture/orientation dimensions")
        if surface == "privacy":
            require(item["privacy"] is True and item["contentRows"] == 7 and tuple(item["permissions"]) == PERMISSIONS
                    and item["permissionNameMin"] >= 12, "The localized permission content is missing or too small")
        elif surface == "library":
            require(item["contentRows"] == 3, "No non-empty synthetic saved articles")
        elif surface == "hot":
            require(item["hot"] is True and item["contentRows"] == 0, "The explicitly requested offline empty state is not rendered")
        else:
            raise ValueError("Unknown screenshot surface")
        if mode == "matrix":
            require((width >= 768) == (shape == "tablet"), "Matrix names do not match real Android layout width")
            require(name == f"{shape}--{locale}--{paper}--{surface}.png", "Matrix image label mismatch")
        elif mode == "posture":
            require(name == f"fold--{posture}--{locale}--{paper}--{surface}.png", "Fold image label mismatch")
        names.add(name)
        cells[(locale, paper, surface)] += 1
        observed[name] = {"widthPx": dims[0], "heightPx": dims[1], "viewportWidthCssPx": width,
                          "viewportHeightCssPx": item["viewportHeight"], "contentRows": item["contentRows"], "orientation": item["orientation"],
                          "rotation": item["rotation"], "wide": item["wide"], "sha256": item["sha256"]}

    require({path.name for path in root.glob("*.png")} == names, "Unindexed or duplicate PNGs in the fresh bundle")
    if mode == "matrix":
        expected = Counter((locale, theme, surface) for locale in LOCALES for theme in PAPERS for surface in ("privacy", expected_asset_source))
        require(len(entries) == 40 and cells == expected, "Expected all 20 combinations, each with exactly two Android screens")
    elif mode == "posture":
        require(len(entries) == 2 and cells == Counter({("en-US", "charcoal-ink", s): 1 for s in ("privacy", expected_asset_source)}),
                "Incomplete actual fold sample")
    else:
        expected = {f"{shape}--rotate--{phase}.png" for phase in ("before", "turned", "restored")}
        require(len(names) == 3 and names == expected, "Incomplete actual Android rotation sequence")
        require(cells == Counter({("en-US", "charcoal-ink", "privacy"): 3}), "Settings did not persist across rotation")
        before, turned, restored = [observed[f"{shape}--rotate--{phase}.png"] for phase in ("before", "turned", "restored")]
        require(before["rotation"] == restored["rotation"] != turned["rotation"]
                and before["viewportWidthCssPx"] == restored["viewportWidthCssPx"] != turned["viewportWidthCssPx"]
                and before["orientation"] == restored["orientation"] != turned["orientation"], "No verified Android rotation and return")

    return {"bundle": str(root.relative_to(SCREENS)), "sourceCommit": rev, "runId": run, "shape": shape, "mode": mode,
            "androidApi": receipt["androidApi"], "androidRelease": receipt["androidRelease"], "avdName": avd_name,
            "captureMode": capture, "uiAutomationScreenshot": "NOT_RUN" if capture == "operator-png" else "PASS",
            "serial": device["serial"], "posture": posture, "observedAndroidDeviceState": device.get("observedAndroidDeviceState"),
            "apkSha256": apk_sha, "testApkSha256": tests_sha, "receiptSha256": sha(receipt_bytes), "count": len(entries),
            "companion": expected_asset_source if mode != "rotate" else None, "images": observed}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--bundle", type=Path, action="append", required=True, help="One operator-collected Android run directory; repeat for each role/posture")
    p.add_argument("--output", type=Path, help="Optional new JSON within artifacts/mobile-a5/screens; never overwrite")
    p.add_argument("--require-full-matrix", action="store_true", help="Return 2 if either required device role is missing")
    args = p.parse_args()
    try:
        reports = [read_bundle(path) for path in args.bundle]
        require(len({r["runId"] for r in reports}) == len(reports), "Duplicate run receipt")
        require(len({(r["sourceCommit"], r["apkSha256"], r["testApkSha256"]) for r in reports}) == 1,
                "Bundles belong to different mobile commits or APK pairs")
        roles = {r["shape"]: r for r in reports if r["mode"] == "matrix"}
        require(sum(r["mode"] == "matrix" for r in reports) == len(roles), "Duplicate matrix role")
        matrix_complete = all(role in roles for role in MATRIX_ROLES) and roles["phone"]["avdName"] != roles["tablet"]["avdName"]
        folds = [r for r in reports if r["mode"] == "posture"]
        require(len({r["posture"] for r in folds}) == len(folds), "Duplicate fold-state evidence")
        folded = {r["posture"]: r for r in folds}
        two_observed_fold_states = len(folded) == 2 and (
            folded["folded"]["avdName"] == folded["unfolded"]["avdName"]
            and folded["folded"]["observedAndroidDeviceState"] != folded["unfolded"]["observedAndroidDeviceState"]
        )
        out = {"scope": "Local verification of collected Android emulator PNGs and operator receipts; no browser fallback, no device launched",
               "privacyMatrix40": "PASS" if matrix_complete else "INCOMPLETE",
               "matrixCompanions": {role: r["companion"] for role, r in roles.items()},
               "matrixCaptureModes": {role: r["captureMode"] for role, r in roles.items()},
               "uiAutomationScreenshot": {r["runId"]: r["uiAutomationScreenshot"] for r in reports},
               "foldPostureSamples": "PASS" if two_observed_fold_states else "INCOMPLETE", "foldLiveContinuity": "NOT_CLAIMED",
               "rotationRoles": [r["shape"] for r in reports if r["mode"] == "rotate"],
               "physicalDevice": "NOT_RUN", "screenshots": sum(r["count"] for r in reports), "runs": reports}
        if args.output:
            output = args.output
            require(output.resolve().is_relative_to(SCREENS) and not output.is_symlink(), "Report must stay inside the evidence area")
            with output.open("x", encoding="utf-8") as fp:
                json.dump(out, fp, indent=2, ensure_ascii=False)
                fp.write("\n")
        print(json.dumps({k: v for k,v in out.items() if k != "runs"}, indent=2, ensure_ascii=False))
        return 2 if args.require_full_matrix and not matrix_complete else 0
    except (ValueError, OSError, KeyError, TypeError) as error:
        p.exit(1, f"Visual evidence NOT_VERIFIED: {error}\n")


if __name__ == "__main__":
    raise SystemExit(main())
