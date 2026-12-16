#!/usr/bin/env python3
"""Produce an evidence ledger and same-viewport diffs. Needs Pillow for image operations."""
from argparse import ArgumentParser
import hashlib
import json
from pathlib import Path
from PIL import Image, ImageChops, ImageDraw, ImageOps

VISUAL_STATES = ("realtime", "channels", "reader", "github", "favorites", "search",
                 "settings", "settings-reading", "settings-model", "settings-sources", "settings-shortcuts",
                 "settings-diagnostics", "ai-debate", "ai-predictions", "swarm",
                 "top-menu", "capture", "reader-find", "swarm-empty")
GEOMETRY = ("shell", "rail", "main", "heading", "reader", "dialog")
INPUT_MATCH = ("viewport", "dpr", "language", "languageHtml", "paper", "density", "fontScale")

args = ArgumentParser(description=__doc__)
args.add_argument("baseline", type=Path, help="baseline report.json (from this harness)")
args.add_argument("candidate", type=Path, help="candidate report.json (from this harness)")
args.add_argument("--out", required=True, type=Path)
args.add_argument("--windows-public", type=Path, help="optional public v0.1.0 docs/assets folder, only for context")
opt = args.parse_args()
opt.out.mkdir(parents=True, exist_ok=True)
base = json.loads(opt.baseline.read_text(encoding="utf-8"))
candidate = json.loads(opt.candidate.read_text(encoding="utf-8"))
ledger = {"meta": {
    "baseline": base["label"], "baselineRuntime": base.get("runtime"),
    "candidate": candidate["label"], "candidateRuntime": candidate.get("runtime"),
    "baselineAsarSha256": base.get("asarSha256"), "candidateAsarSha256": candidate.get("asarSha256"),
    "zoomMatch": base.get("zoom") == candidate.get("zoom"),
    "fixtureMatch": base["fixtureSha256"] == candidate["fixtureSha256"],
    "harnessMatch": base["harnessSha256"] == candidate["harnessSha256"],
    "pixelPolicy": "R, G or B difference >24: marked red. Font/shell and rendering differences are not necessarily bugs.",
    "windowsPublic": "unmatched evidence for visual inspection only; no pixel scoring",
}, "behaviors": {}, "screens": {}}

def load_image(metadata, parent):
    filename = Path(metadata["file"])
    if filename.name != str(filename):
        raise ValueError("Unsafe screenshot name")
    path = parent / filename
    if hashlib.sha256(path.read_bytes()).hexdigest() != metadata["sha256"]:
        raise ValueError("Screenshot SHA mismatch: " + str(path))
    with Image.open(path) as opened:
        if tuple(metadata["viewport"]) != opened.size:
            raise ValueError(f"Screenshot size {opened.size} mismatches record {metadata['viewport']}")
        return opened.convert("RGB")

def delta(previous, next_):
    if previous is None or next_ is None:
        return None if previous == next_ else [previous, next_]
    return [round(y - x, 2) for x, y in zip(previous, next_)]

def plate(path, items, img_width=480, img_height=300):
    width = len(items) * img_width
    result = Image.new("RGB", (width, img_height + 30), "white")
    draw = ImageDraw.Draw(result)
    for i, (label, image) in enumerate(items):
        x = i * img_width
        draw.text((x + 6, 7), label[:72], fill=(15, 17, 28))
        # Match within dedicated cell. Never resize inputs for the actual comparison.
        result.paste(ImageOps.contain(image, (img_width, img_height)), (x, 30))
    result.save(path)

controls = all(ledger["meta"][k] for k in ("fixtureMatch", "harnessMatch", "zoomMatch"))
for name in VISUAL_STATES:
    a, b = base["screens"].get(name), candidate["screens"].get(name)
    if a is None or b is None:
        ledger["screens"][name] = {"status": "missing-capture", "baseline": a is not None, "candidate": b is not None}
        continue
    differences = [key for key in INPUT_MATCH if a.get(key) != b.get(key)]
    screen = {"status": "unmatched", "conditionDifferences": differences,
              "geometryDeltaPx": {k: delta(a.get(k), b.get(k)) for k in GEOMETRY},
              "headlineMatches": a.get("headline") == b.get("headline"),
              "fonts": {"baseline": a.get("platformFonts"), "candidate": b.get("platformFonts")},
              "glass": {"baseline": [a.get("glassHosts"), a.get("glassReady")],
                        "candidate": [b.get("glassHosts"), b.get("glassReady")]}}
    ledger["screens"][name] = screen
    aimg, bimg = load_image(a, opt.baseline.parent), load_image(b, opt.candidate.parent)
    comparisons = [(base["label"], aimg), (candidate["label"], bimg)]
    if controls and not differences and aimg.size == bimg.size:
        red, green, blue = ImageChops.difference(aimg, bimg).split()
        largest = ImageChops.lighter(ImageChops.lighter(red, green), blue)
        mask = largest.point(lambda value: 255 if value > 24 else 0)
        paint = Image.blend(Image.new("RGB", bimg.size, (245, 45, 45)), bimg, 0.24)
        overlay = Image.composite(paint, Image.blend(Image.new("RGB", bimg.size, "white"), bimg, 0.6), mask)
        overlay.save(opt.out / f"{name}-diff.png")
        screen.update(status="requires-visual-review", changedPercent=round(100 * mask.histogram()[255] /
                      (bimg.width * bimg.height), 2), diffBounds=mask.getbbox())
        comparisons.append(("Diff - >24 in any RGB channel", overlay))
    plate(opt.out / f"{name}-comparison.png", comparisons)
    if opt.windows_public and name in {"realtime", "channels", "reader", "github", "swarm"}:
        public = opt.windows_public / f"screenshot-{name}.png"
        if public.is_file():
            with Image.open(public) as official:
                plate(opt.out / f"{name}-public-reference.png",
                      [("Official Windows v0.1.0 - other data/session", official.convert("RGB")),
                       (candidate["label"] + " - controlled fixture", bimg)])
            screen["windowsPublicContext"] = public.name

left = {x["id"]: x["status"] for x in base["checks"]}
right = {x["id"]: x["status"] for x in candidate["checks"]}
for name in sorted(left.keys() | right.keys()):
    ledger["behaviors"][name] = {"baseline": left.get(name, "unrun"), "candidate": right.get(name, "unrun")}
(opt.out / "ledger.json").write_text(json.dumps(ledger, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(json.dumps(ledger["meta"], ensure_ascii=False))
print("Compared", sum(s["status"] == "requires-visual-review" for s in ledger["screens"].values()),
      "states. This is an evidence comparison, not an automatic parity verdict.")
