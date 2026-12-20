"""CI-only checks for the merged release manifest and the actual APKs."""
import os
from pathlib import Path
import re
import subprocess
import xml.etree.ElementTree as ET

ALLOWED = {
    "INTERNET", "ACCESS_NETWORK_STATE", "FOREGROUND_SERVICE",
    "FOREGROUND_SERVICE_MEDIA_PLAYBACK", "POST_NOTIFICATIONS",
    "RECEIVE_BOOT_COMPLETED", "ACCESS_LOCAL_NETWORK",
}
FORBIDDEN = {
    "CAMERA", "WAKE_LOCK", "VIBRATE", "USE_BIOMETRIC", "USE_FINGERPRINT",
    "READ_EXTERNAL_STORAGE", "REQUEST_INSTALL_PACKAGES",
}
ANDROID = "{http://schemas.android.com/apk/res/android}"


def check(label, permissions):
    actual = set(permissions)
    banned = actual & {"android.permission." + name for name in FORBIDDEN}
    expected = {"android.permission." + name for name in ALLOWED}
    if banned or actual != expected:
        raise ValueError(f"{label}: banned={banned}, difference={actual ^ expected}")


def main():
    build = Path("android/app/build")
    merged = build / "intermediates/merged_manifests/release"
    manifest, = merged.rglob("AndroidManifest.xml")
    root = ET.parse(manifest).getroot()
    check(manifest, [node.attrib[ANDROID + "name"] for node in root
                     if node.tag.startswith("uses-permission")])
    app = root.find("application")
    for flag in ("allowBackup", "usesCleartextTraffic"):
        if app.get(ANDROID + flag) != "false":
            raise ValueError(f"{flag} must be false")

    tools = Path(os.environ["ANDROID_HOME"]) / "build-tools"
    versions = [p for p in tools.iterdir() if re.fullmatch(r"\d+\.\d+\.\d+", p.name)]
    aapt = max(versions, key=lambda p: tuple(map(int, p.name.split(".")))) / "aapt2"
    for name in ("debug/app-debug.apk", "release/app-release-unsigned.apk"):
        apk = build / "outputs/apk" / name
        output = subprocess.check_output([aapt, "dump", "permissions", apk], text=True)
        permissions = []
        for line in output.splitlines():
            if line.strip().startswith("uses-permission"):
                match = re.search(r"\bname='([^']+)'", line)
                if not match:
                    raise ValueError(f"Unknown aapt2 output: {line}")
                permissions.append(match[1])
        check(apk, permissions)


if __name__ == "__main__":
    main()
